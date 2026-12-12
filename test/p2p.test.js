import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PeerTransferManager } from '../src/services/p2p.js'

test('a failed ICE connection fails the transfer immediately with a useful reason', async () => {
  const originalPeerConnection = globalThis.RTCPeerConnection
  const failed = []
  let peer

  globalThis.RTCPeerConnection = class {
    constructor() {
      peer = this
      this.connectionState = 'connecting'
    }

    createDataChannel() {
      return {
        readyState: 'connecting',
        close() { this.readyState = 'closed' },
      }
    }

    async createOffer() { return { type: 'offer', sdp: 'offer-sdp' } }
    async setLocalDescription(description) { this.localDescription = description }
    close() { this.connectionState = 'closed' }
  }

  const manager = new PeerTransferManager(
    { invoke: async method => method === 'InitiateFileTransfer'
      ? { accepted: true, transferId: 'transfer-id' }
      : undefined },
    async () => [],
    {
      onStarted() {},
      onFailed(_context, error) { failed.push(error.message) },
    },
  )

  try {
    await manager.sendFile('conversation-id', 7, {
      name: 'file.txt',
      size: 1,
      type: 'text/plain',
    })
    peer.connectionState = 'failed'
    peer.onconnectionstatechange()

    assert.equal(failed.length, 1)
    assert.match(failed[0], /TURN relay may be required/)
    assert.equal(manager.transfers.size, 0)
  } finally {
    manager.close()
    globalThis.RTCPeerConnection = originalPeerConnection
  }
})
