const CHUNK_SIZE = 64 * 1024
const BUFFER_LIMIT = 1024 * 1024
const CONNECTION_TIMEOUT = 30 * 1000;
const TRANSFER_TIMEOUT = 5 * 60 * 1000

export class PeerTransferManager {
  constructor(connection, loadIceServers, callbacks) {
    this.connection = connection
    this.loadIceServers = loadIceServers
    this.callbacks = callbacks
    this.iceServers = null
    this.transfers = new Map()
    this.pendingCandidates = new Map()
  }

  async sendFile(conversationId, targetUserId, file) {
    const type = file.type || 'application/octet-stream'
    const initiation = await this.connection.invoke(
      'InitiateFileTransfer',
      conversationId,
      targetUserId,
      file.name,
      file.size,
      type,
    )
    if (!initiation.accepted || !initiation.transferId) {
      throw new Error(initiation.reason || 'The peer declined the file transfer.')
    }

    const context = await this.createContext(initiation.transferId, {
      conversationId,
      remoteUserId: targetUserId,
      direction: 'send',
      file,
      fileName: file.name,
      fileSizeBytes: file.size,
      contentType: type,
      receivedChunks: [],
      receivedBytes: 0,
    })
    context.channel = context.peer.createDataChannel('securechat-file')
    this.attachChannel(context, context.channel)

    try {
      const offer = await context.peer.createOffer()
      await context.peer.setLocalDescription(offer)
      await this.connection.invoke(
        'SendWebRtcOffer',
        conversationId,
        targetUserId,
        context.transferId,
        context.peer.localDescription.sdp,
      )
      context.signalReady = true
      await this.flushLocalCandidates(context)
      return context.transferId
    } catch (failure) {
      this.fail(context, failure)
      throw failure
    }
  }

  async receiveOffer(offer) {
    if (this.transfers.has(offer.transferId)) return
    let context
    try {
      context = await this.createContext(offer.transferId, {
        conversationId: offer.conversationId,
        remoteUserId: offer.senderId,
        direction: 'receive',
        receivedChunks: [],
        receivedBytes: 0,
      })
      context.peer.ondatachannel = event => {
        context.channel = event.channel
        this.attachChannel(context, event.channel)
      }
      await context.peer.setRemoteDescription({ type: 'offer', sdp: offer.sdpOffer })
      await this.flushRemoteCandidates(context)
      const answer = await context.peer.createAnswer()
      await context.peer.setLocalDescription(answer)
      await this.connection.invoke(
        'SendWebRtcAnswer',
        context.conversationId,
        context.remoteUserId,
        context.transferId,
        context.peer.localDescription.sdp,
      )
      context.signalReady = true
      await this.flushLocalCandidates(context)
    } catch (failure) {
      if (context) this.fail(context, failure)
      else this.callbacks.onError(failure)
    }
  }

  async receiveAnswer(answer) {
    const context = this.transfers.get(answer.transferId)
    if (!context || context.direction !== 'send') return

    try {
      await context.peer.setRemoteDescription({ type: 'answer', sdp: answer.sdpAnswer })
      await this.flushRemoteCandidates(context)
    } catch (failure) {
      this.fail(context, failure)
    }
  }

  async receiveCandidate(signal) {
    let candidate
    try { candidate = JSON.parse(signal.candidateJson) }
    catch {
      this.callbacks.onError(new Error('Received an invalid ICE candidate.'))
      return
    }

    const context = this.transfers.get(signal.transferId)
    if (!context || !context.peer.remoteDescription) {
      const queued = this.pendingCandidates.get(signal.transferId) ?? []
      queued.push(candidate)
      this.pendingCandidates.set(signal.transferId, queued)
      return
    }

    try { await context.peer.addIceCandidate(candidate) }
    catch (failure) { this.fail(context, failure) }
  }

  close() {
    for (const context of this.transfers.values()) {
      context.complete = true
      this.cleanup(context)
    }
    this.pendingCandidates.clear()
  }

  cancel(transferId) {
    const context = this.transfers.get(transferId)
    if (!context) return
    context.complete = true
    this.callbacks.onCancelled(context)
    this.cleanup(context)
  }

  async createContext(transferId, values) {
    const iceServers = this.iceServers ?? await this.loadIceServers()
    this.iceServers = iceServers
    const context = {
      transferId,
      ...values,
      peer: new RTCPeerConnection({ iceServers }),
      localCandidates: [],
      signalReady: false,
      complete: false,
    }
    context.connectionTimeout = setTimeout(() => {
      if (!context.complete && context.channel?.readyState !== 'open') {
        this.fail(context, new Error(
          'Could not establish a direct peer-to-peer connection within 30 seconds. This network may require a TURN relay.',
        ))
      }
    }, CONNECTION_TIMEOUT)
    context.peer.onconnectionstatechange = () => {
      if (context.peer.connectionState === 'failed') {
        this.fail(context, new Error(
          'The direct peer-to-peer connection failed. Check network connectivity; a TURN relay may be required.',
        ))
      }
    }
    context.peer.onicecandidate = event => {
      if (!event.candidate) return
      context.localCandidates.push(event.candidate.toJSON())
      if (context.signalReady) {
        void this.flushLocalCandidates(context).catch(failure => this.fail(context, failure))
      }
    }
    context.timeout = setTimeout(() => {
      if (!context.complete) this.fail(context, new Error('The peer-to-peer transfer timed out.'))
    }, TRANSFER_TIMEOUT)
    this.transfers.set(transferId, context)
    this.callbacks.onStarted(context)
    return context
  }

  attachChannel(context, channel) {
    channel.binaryType = 'arraybuffer'
    channel.bufferedAmountLowThreshold = BUFFER_LIMIT / 2
    channel.onopen = () => {
      clearTimeout(context.connectionTimeout)
      if (context.direction === 'send') void this.sendChunks(context)
    }
    channel.onmessage = event => { void this.receiveData(context, event.data) }
    channel.onerror = () => this.fail(context, new Error('The peer-to-peer data channel failed.'))
    channel.onclose = () => {
      if (!context.complete) this.fail(context, new Error('The peer-to-peer connection closed before the file was received.'))
    }
  }

  async sendChunks(context) {
    const { channel, file } = context
    if (context.sending) return
    context.sending = true

    try {
      channel.send(JSON.stringify({
        kind: 'file-start',
        transferId: context.transferId,
        fileName: file.name,
        fileSizeBytes: file.size,
        contentType: context.contentType,
      }))
      for (let offset = 0; offset < file.size; offset += CHUNK_SIZE) {
        await this.waitForBuffer(channel)
        const chunk = await file.slice(offset, offset + CHUNK_SIZE).arrayBuffer()
        channel.send(chunk)
        this.callbacks.onProgress(context, Math.min(99, Math.round(((offset + chunk.byteLength) / file.size) * 100)))
      }

      channel.send(JSON.stringify({ kind: 'file-complete', transferId: context.transferId }))
      await this.connection.invoke(
        'CompleteP2PFileTransfer',
        context.conversationId,
        context.transferId,
        file.name,
        file.size,
        context.contentType,
      )
      context.complete = true
      this.callbacks.onProgress(context, 100)
      this.callbacks.onSent(context)
      this.cleanup(context)
    } catch (failure) {
      this.fail(context, failure)
    }
  }

  async receiveData(context, data) {
    try {
      await this.processData(context, data)
    } catch (failure) {
      this.fail(context, failure)
    }
  }

  async processData(context, data) {
    if (typeof data === 'string') {
      let packet
      try { packet = JSON.parse(data) }
      catch {
        this.fail(context, new Error('Received an invalid file-transfer packet.'))
        return
      }

      if (packet.kind === 'file-start' && packet.transferId === context.transferId) {
        context.fileName = packet.fileName
        context.fileSizeBytes = packet.fileSizeBytes
        context.contentType = packet.contentType
        context.receivedChunks = []
        context.receivedBytes = 0
        this.callbacks.onMetadata(context)
      } else if (packet.kind === 'file-complete' && packet.transferId === context.transferId) {
        if (context.receivedBytes !== context.fileSizeBytes) {
          this.fail(context, new Error('The received file size does not match the transfer metadata.'))
          return
        }
        context.complete = true
        this.callbacks.onReceived(context, new Blob(context.receivedChunks, { type: context.contentType }))
        this.cleanup(context)
      }
      return
    }

    const chunk = data instanceof Blob ? await data.arrayBuffer() : data
    context.receivedChunks.push(chunk)
    context.receivedBytes += chunk.byteLength
    this.callbacks.onProgress(
      context,
      context.fileSizeBytes ? Math.min(99, Math.round((context.receivedBytes / context.fileSizeBytes) * 100)) : 0,
    )
  }

  async waitForBuffer(channel) {
    while (channel.readyState === 'open' && channel.bufferedAmount > BUFFER_LIMIT) {
      await new Promise((resolve, reject) => {
        const onLow = () => {
          channel.removeEventListener('close', onClose)
          resolve()
        }
        const onClose = () => {
          channel.removeEventListener('bufferedamountlow', onLow)
          reject(new Error('The peer-to-peer data channel closed.'))
        }
        channel.addEventListener('bufferedamountlow', onLow, { once: true })
        channel.addEventListener('close', onClose, { once: true })
      })
    }
    if (channel.readyState !== 'open') throw new Error('The peer-to-peer data channel is not open.')
  }

  async flushLocalCandidates(context) {
    while (context.localCandidates.length) {
      const candidate = context.localCandidates.shift()
      await this.connection.invoke(
        'SendIceCandidate',
        context.conversationId,
        context.remoteUserId,
        context.transferId,
        JSON.stringify(candidate),
      )
    }
  }

  async flushRemoteCandidates(context) {
    const queued = this.pendingCandidates.get(context.transferId) ?? []
    this.pendingCandidates.delete(context.transferId)
    for (const candidate of queued) await context.peer.addIceCandidate(candidate)
  }

  fail(context, failure) {
    if (context.complete) return
    context.complete = true
    this.callbacks.onFailed(context, failure)
    this.cleanup(context)
  }

  cleanup(context) {
    clearTimeout(context.connectionTimeout)
    clearTimeout(context.timeout)
    context.channel?.close()
    context.peer.close()
    this.transfers.delete(context.transferId)
    this.pendingCandidates.delete(context.transferId)
  }
}
