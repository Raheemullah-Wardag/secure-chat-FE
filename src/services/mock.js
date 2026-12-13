import { copy } from '../content/en.js'
import { contacts, createSeed } from './seed.js'
import { createLimiter, demoCredentials, passwordValid, STORAGE_TTL, validateFile, validateMessage, validateRegistration } from './rules.js'
import { backend } from './backend.js'
import { PeerTransferManager } from './p2p.js'

const wait = (ms = 180) => new Promise(resolve => setTimeout(resolve, ms))
const newId = () => crypto.randomUUID()
const loginError = copy.invalidCredentials
const rateError = seconds => new Error((copy.rateLimit + ' ') + seconds + (' ' + copy.rateLimitSeconds))
const normalize = value => value.trim().toLowerCase()
const sessionKey = 'securechat-session'

function readSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(sessionKey) ?? 'null')
    if (!saved?.token || !saved?.user || Date.parse(saved.expiresAt) <= Date.now()) {
      localStorage.removeItem(sessionKey)
      return null
    }
    return saved
  } catch {
    return null
  }
}

function saveSession(session) {
  try { localStorage.setItem(sessionKey, JSON.stringify(session)) }
  catch { throw new Error('Unable to save your sign-in session in this browser.') }
}

const storedSession = readSession()

export function createMockService({ useBackend = false } = {}) {
  const listeners = new Set()
  const demo = {
    id: 'alex', username: 'alex', displayName: 'Alex Morgan', email: 'alex@example.test', password: demoCredentials.password,
  }
  // Credentials and all content exist only for the current JavaScript session.
  const accounts = new Map([[demo.id, demo]])
  const workspaces = new Map()
  const timers = new Map()
  const loginLimits = new Map()
  let sessionTimer, reconnectTimer, hubConnection, peerTransfers
  let backendSession = useBackend ? storedSession : null
  const historyPages = new Map()
  const fallbackUploads = new Map()
  const people = contacts.map(contact => ({ ...contact }))
  let state = {
    user: backendSession?.user ?? null, connection: backendSession ? 'reconnecting' : 'connected',
    notice: '', backendMode: Boolean(backendSession), contacts: backendSession ? [] : people,
    conversations: [], files: {}, scenario: 'auto',
  }
  const publish = patch => {
    state = { ...state, ...patch }
    listeners.forEach(listener => listener())
  }
  const workspace = () => workspaces.get(state.user?.id)
  const publicUser = ({ id, username, displayName, email }) => ({ id, username, displayName, email })
  const fileView = file => {
    const { blob, ...view } = file
    return {
      ...view,
      available: Boolean(
        (blob || file.storedFileId) &&
        file.state === 'Completed' &&
        (!file.expiresAt || file.expiresAt > Date.now())
      ),
    }
  }
  const refresh = (area = workspace()) => {
    if (!area || workspace() !== area) return
    publish({
      conversations: [...area.conversations.values()]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(({ messages, ...item }) => ({ ...item, last: messages.at(-1) })),
      files: Object.fromEntries([...area.files].map(([id, file]) => [id, fileView(file)])),
    })
  }
  const endSession = (notice = '') => {
    clearTimeout(sessionTimer)
    clearTimeout(reconnectTimer)
    if (hubConnection) {
      void hubConnection.stop()
      hubConnection = null
    }
    peerTransfers?.close()
    peerTransfers = null
    backendSession = null
    historyPages.clear()
    try { localStorage.removeItem(sessionKey) } catch { /* Storage is optional during sign-out. */ }
    publish({ user: null, notice, backendMode: false, conversations: [], files: {}, connection: 'connected', scenario: 'auto' })
  }
  const signIn = account => {
    if (!workspaces.has(account.id)) {
      const seed = account.id === demo.id ? createSeed() : { conversations: [], files: [] }
      workspaces.set(account.id, {
        conversations: new Map(seed.conversations.map(item => [item.id, item])),
        files: new Map(seed.files.map(item => [item.id, item])),
        drafts: new Map(), sendLimit: createLimiter(20, 2), fileLimit: createLimiter(10, 0.2),
      })
    }
    clearTimeout(sessionTimer)
    publish({ user: publicUser(account), notice: '', connection: 'connected' })
    refresh()
    const expiresIn = backendSession ? Date.parse(backendSession.expiresAt) - Date.now() : 60 * 60 * 1000
    sessionTimer = setTimeout(() => endSession('expired'), Math.max(0, expiresIn))
  }
  const backendMessage = message => ({
    id: message.id,
    kind: message.type === 1 || message.type === 'File' ? 'file' : 'text',
    fileId: message.type === 1 || message.type === 'File' ? message.id : undefined,
    transferId: message.transferId,
    body: message.content,
    mine: message.senderId === state.user?.id,
    at: Date.parse(message.sentAtUtc),
    delivery: 'Sent',
  })
  const fileFromBackendMessage = (message, existing = {}) => ({
    ...existing,
    id: message.id,
    transferId: message.transferId,
    storedFileId: message.storedFileId,
    conversationId: message.conversationId,
    name: message.fileName || message.content,
    size: message.fileSizeBytes,
    route: message.storedFileId ? 'Stored' : 'Direct',
    state: 'Completed',
    progress: 100,
    speed: 0,
    expiresAt: message.fileExpiresAtUtc ? Date.parse(message.fileExpiresAtUtc) : undefined,
    fallback: Boolean(message.storedFileId),
  })
  const findTransferFile = (area, transferId) =>
    [...area.files.entries()].find(([, file]) => file.transferId === transferId)
  const findStoredFile = (area, storedFileId) =>
    [...area.files.entries()].find(([, file]) => file.storedFileId === storedFileId)
  const updateTransferFile = (area, transferId, patch) => {
    const [existingId, existing] = area.files.has(transferId)
      ? [transferId, area.files.get(transferId)]
      : findTransferFile(area, transferId) ?? [transferId, { id: transferId, transferId }]
    const updated = { ...existing, ...patch, id: existingId, transferId }
    area.files.set(existingId, updated)
    return updated
  }
  const backendConversation = item => {
    const peer = item.participants.find(participant => participant.id !== state.user?.id)
    return {
      id: item.id,
      contactId: peer?.id,
      messages: [],
      fileIds: [],
      updatedAt: Date.parse(item.createdAtUtc),
      unread: 0,
    }
  }
  const refreshBackend = area => {
    if (workspace() !== area) return
    publish({
      contacts: area.contacts,
      conversations: [...area.conversations.values()]
        .sort((a, b) => (b.messages.at(-1)?.at ?? b.updatedAt) - (a.messages.at(-1)?.at ?? a.updatedAt))
        .map(({ messages, ...item }) => ({ ...item, last: messages.at(-1) })),
      files: Object.fromEntries([...area.files].map(([id, file]) => [id, fileView(file)])),
    })
  }
  const acceptBackendMessage = incoming => {
    const area = workspace()
    const conversation = area?.conversations.get(incoming.conversationId)
    if (!conversation) return
    const message = backendMessage(incoming)
    if (message.kind === 'file') {
      const current = incoming.transferId
        ? findTransferFile(area, incoming.transferId)
        : incoming.storedFileId ? findStoredFile(area, incoming.storedFileId) : null
      if (current) area.files.delete(current[0])
      area.files.set(message.id, fileFromBackendMessage(incoming, current?.[1]))
      if (incoming.transferId) {
        conversation.fileIds = conversation.fileIds.filter(id => id !== incoming.transferId)
      }
      if (current) {
        conversation.fileIds = conversation.fileIds.filter(id => id !== current[0])
      }
      if (!conversation.fileIds.includes(message.id)) conversation.fileIds.unshift(message.id)
      if (incoming.transferId) {
        conversation.messages = conversation.messages.filter(item => item.transferId !== incoming.transferId)
      }
    }
    if (!conversation.messages.some(item => item.id === message.id)) {
      conversation.messages.push(message)
      conversation.messages.sort((a, b) => a.at - b.at)
      if (!message.mine && window.document.visibilityState !== 'visible') conversation.unread++
    }
    refreshBackend(area)
  }
  const uploadFallbackFile = async (conversationId, blob, existingId) => {
    const key = `${conversationId}:${blob.name}:${blob.size}`
    const pending = fallbackUploads.get(key)
    if (pending) return pending

    const upload = (async () => {
      const area = workspace()
      if (!area || !backendSession) throw new Error(copy.signInAgain)
      const message = await backend.uploadFallback(conversationId, blob, backendSession.token)
      const existing = existingId ? area.files.get(existingId) : null
      if (existing) {
        const stored = fileFromBackendMessage(message, existing)
        stored.id = existingId
        area.files.set(existingId, stored)
      }
      acceptBackendMessage(message)
      return message
    })()

    fallbackUploads.set(key, upload)
    try {
      return await upload
    } finally {
      fallbackUploads.delete(key)
    }
  }
  const hydrateBackend = async () => {
    if (!backendSession) return
    const session = backendSession
    const [users, conversations, onlineUserIds] = await Promise.all([
      backend.get('/api/Users', session.token),
      backend.get('/api/Conversations', session.token),
      backend.getOnlineUserIds(session.token),
    ])
    if (backendSession !== session) return
    const area = workspace()
    const onlineUsers = new Set(onlineUserIds)
    area.contacts = users.map(user => ({
      id: user.id,
      username: user.username,
      name: user.username,
      email: user.email,
      color: 'blue',
      online: onlineUsers.has(user.id),
    }))
    const loaded = await Promise.all(conversations.map(async item => {
      const conversation = backendConversation(item)
      const page = await backend.messages(item.id, 1, 30, session.token)
      for (const message of page.items) {
        if (message.type === 1 || message.type === 'File') {
          area.files.set(message.id, fileFromBackendMessage(message))
          conversation.fileIds.unshift(message.id)
        }
      }
      conversation.messages = page.items.map(backendMessage)
      conversation.updatedAt = conversation.messages.at(-1)?.at ?? conversation.updatedAt
      historyPages.set(item.id, 1)
      return conversation
    }))
    if (backendSession !== session) return
    area.conversations = new Map(loaded.map(item => [item.id, item]))
    refreshBackend(area)
  }
  const startBackendSession = async () => {
    const session = backendSession
    if (!session) return
    hubConnection = backend.connect(session.token, {
      onMessage: acceptBackendMessage,
      onPresenceChanged: presence => {
        const area = workspace()
        if (!area) return
        area.contacts = area.contacts.map(person =>
          person.id === presence.userId ? { ...person, online: presence.isOnline } : person)
        refreshBackend(area)
      },
      onWebRtcOffer: offer => { void peerTransfers?.receiveOffer(offer) },
      onWebRtcAnswer: answer => { void peerTransfers?.receiveAnswer(answer) },
      onIceCandidate: candidate => { void peerTransfers?.receiveCandidate(candidate) },
      onReconnecting: () => publish({ connection: 'reconnecting' }),
      onReconnected: () => publish({ connection: 'connected' }),
      onClose: () => { if (backendSession === session) publish({ connection: 'offline' }) },
    })
    peerTransfers = new PeerTransferManager(
      hubConnection,
      () => backend.getIceServers(session.token),
      {
        onStarted: context => {
          if (context.direction !== 'send') return
          const area = workspace()
          const conversation = area?.conversations.get(context.conversationId)
          if (!conversation) return
          area.files.set(context.transferId, {
            id: context.transferId,
            transferId: context.transferId,
            conversationId: context.conversationId,
            name: context.fileName,
            size: context.fileSizeBytes,
            blob: context.file,
            route: 'Direct',
            state: 'Transferring',
            progress: 0,
            speed: 0,
          })
          conversation.fileIds.unshift(context.transferId)
          conversation.messages.push({
            id: context.transferId,
            transferId: context.transferId,
            kind: 'file',
            fileId: context.transferId,
            mine: true,
            at: Date.now(),
            delivery: 'Sending',
          })
          refreshBackend(area)
        },
        onMetadata: context => {
          const area = workspace()
          const conversation = area?.conversations.get(context.conversationId)
          if (!area || !conversation) return
          updateTransferFile(area, context.transferId, {
            conversationId: context.conversationId,
            route: 'Direct',
            state: 'Transferring',
            progress: 0,
            speed: 0,
            name: context.fileName,
            size: context.fileSizeBytes,
            contentType: context.contentType,
          })
          if (!conversation.fileIds.includes(context.transferId)) conversation.fileIds.unshift(context.transferId)
          refreshBackend(area)
        },
        onProgress: (context, progress) => {
          const area = workspace()
          if (!area) return
          updateTransferFile(area, context.transferId, { progress, speed: 0 })
          refreshBackend(area)
        },
        onSent: context => {
          const area = workspace()
          if (!area) return
          updateTransferFile(area, context.transferId, {
            state: 'Completed', progress: 100, speed: 0, blob: context.file,
          })
          refreshBackend(area)
        },
        onReceived: (context, blob) => {
          const area = workspace()
          const conversation = area?.conversations.get(context.conversationId)
          if (!area || !conversation) return
          updateTransferFile(area, context.transferId, {
            conversationId: context.conversationId,
            name: context.fileName,
            size: context.fileSizeBytes,
            contentType: context.contentType,
            blob,
            route: 'Direct',
            state: 'Completed',
            progress: 100,
            speed: 0,
          })
          if (!conversation.fileIds.includes(context.transferId)) conversation.fileIds.unshift(context.transferId)
          refreshBackend(area)
        },
        onFailed: (context, failure) => {
          const area = workspace()
          if (!area) return
          updateTransferFile(area, context.transferId, {
            state: 'Failed', speed: 0, error: failure.message,
          })
          refreshBackend(area)
          if (context.direction === 'send' && context.file) {
            void uploadFallbackFile(context.conversationId, context.file, context.transferId)
              .catch(error => publish({ transferError: error.message }))
          }
        },
        onCancelled: context => {
          const area = workspace()
          if (!area) return
          updateTransferFile(area, context.transferId, { state: 'Cancelled', speed: 0 })
          refreshBackend(area)
        },
        onError: failure => publish({ transferError: failure.message }),
      },
    )
    try {
      await hydrateBackend()
      if (backendSession !== session) return
      await hubConnection.start()
      if (backendSession === session) publish({ connection: 'connected' })
    } catch (failure) {
      if (backendSession === session) publish({ connection: 'offline' })
      throw failure
    }
  }
  if (backendSession) {
    signIn(storedSession.user)
    backendSession = storedSession
    publish({ backendMode: true, connection: 'reconnecting', contacts: [], conversations: [], files: {} })
    void startBackendSession().catch(() => publish({ connection: 'offline' }))
  }
  const requireConnection = () => {
    if (!workspace()) throw new Error(copy.signInAgain)
    if (state.connection !== 'connected') throw new Error(copy.reconnectToContinue)
  }
  const append = (area, id, message, unread = false) => {
    const conversation = area.conversations.get(id)
    conversation.messages.push(message)
    conversation.updatedAt = message.at
    if (unread) conversation.unread++
    refresh(area)
  }
  const updateFile = (area, id, patch) => {
    Object.assign(area.files.get(id), patch)
    refresh(area)
  }
  const stopTimer = id => {
    clearInterval(timers.get(id))
    timers.delete(id)
  }
  const startTransfer = (area, file, scenario) => {
    stopTimer(file.id)
    const contactId = area.conversations.get(file.conversationId).contactId
    const online = state.contacts.find(person => person.id === contactId)?.online
    const route = online && scenario !== 'stored' ? 'Direct' : 'Stored'
    const owner = state.user.id
    updateFile(area, file.id, { route, state: 'Transferring', progress: 0, speed: 0, expiresAt: undefined })
    let previous = Date.now()
    timers.set(file.id, setInterval(() => {
      if (owner === state.user?.id && state.connection !== 'connected') {
        previous = Date.now()
        return
      }
      const now = Date.now()
      const elapsed = Math.max(0.1, (now - previous) / 1000)
      previous = now
      const peerOnline = state.contacts.find(person => person.id === contactId)?.online
      if (file.route === 'Direct' && (!peerOnline || (scenario === 'fallback' && file.progress >= 30))) {
        updateFile(area, file.id, { route: 'Stored', progress: 0, speed: 0, fallback: true })
        return
      }
      if (scenario === 'failure' && file.progress >= 45) {
        stopTimer(file.id)
        updateFile(area, file.id, { state: 'Failed', speed: 0 })
        return
      }
      const progress = Math.min(100, file.progress + 8)
      const speed = file.size * (progress - file.progress) / 100 / elapsed
      if (progress < 100) {
        updateFile(area, file.id, { progress, speed })
        return
      }
      stopTimer(file.id)
      const expiresAt = file.route === 'Stored' ? now + STORAGE_TTL : undefined
      updateFile(area, file.id, { progress, speed: 0, expiresAt, state: 'Completed' })
    }, 270))
  }
  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => state,
    auth: {
      async login(identifier, password) {
        if (!useBackend) {
          await wait()
          const key = normalize(identifier)
          if (!loginLimits.has(key)) loginLimits.set(key, createLimiter(5, 1 / 30))
          const retry = loginLimits.get(key)()
          if (retry) throw rateError(retry)
          const account = [...accounts.values()].find(item => key === normalize(item.username) || key === normalize(item.email))
          if (!account || account.password !== password) throw new Error(loginError)
          signIn(account)
          return
        }
        const result = await backend.authenticate('login', {
          usernameOrEmail: identifier.trim(),
          password,
        })
        const account = {
          id: result.userId,
          username: result.username,
          displayName: result.username,
          email: result.email,
        }
        const session = { user: account, token: result.token, expiresAt: result.expiresAt }
        saveSession(session)
        backendSession = session
        signIn(account)
        publish({ backendMode: true, contacts: [], conversations: [], files: {}, connection: 'reconnecting' })
        void startBackendSession().catch(() => publish({ connection: 'offline' }))
      },
      async register(form) {
        const errors = validateRegistration(form)
        if (!useBackend) {
          await wait()
          const username = form.username.trim()
          const email = form.email.trim()
          if ([...accounts.values()].some(item => normalize(item.username) === normalize(username)) || people.some(item => normalize(item.username) === normalize(username))) errors.username = copy.duplicateUsername
          if ([...accounts.values()].some(item => normalize(item.email) === normalize(email))) errors.email = copy.duplicateEmail
          if (Object.keys(errors).length) return errors
          signIn({ id: newId(), username, displayName: form.displayName.trim(), email, password: form.password })
          accounts.set(state.user.id, { ...state.user, password: form.password })
          return {}
        }
        if (Object.keys(errors).length) return errors
        const result = await backend.authenticate('register', {
          username: form.username.trim(),
          email: form.email.trim(),
          password: form.password,
        })
        const account = {
          id: result.userId,
          username: result.username,
          displayName: form.displayName.trim() || result.username,
          email: result.email,
        }
        const session = { user: account, token: result.token, expiresAt: result.expiresAt }
        saveSession(session)
        backendSession = session
        signIn(account)
        publish({ backendMode: true, contacts: [], conversations: [], files: {}, connection: 'reconnecting' })
        void startBackendSession().catch(() => publish({ connection: 'offline' }))
        return {}
      },
      signOut: () => endSession(),
      updateProfile(displayName) {
        if (!displayName.trim()) throw new Error(copy.missingDisplayName)
        if (backendSession) throw new Error('Profile updates are not available from the backend yet.')
        const account = accounts.get(state.user.id)
        account.displayName = displayName.trim()
        publish({ user: publicUser(account) })
      },
      changePassword(current, next, confirm) {
        if (backendSession) return { current: 'Password changes are not available from the backend yet.' }
        const account = accounts.get(state.user.id)
        if (account.password !== current) return { current: copy.incorrectCurrentPassword }
        if (!passwordValid(next)) return { next: copy.weakPassword }
        if (next !== confirm) return { confirm: copy.mismatchedNewPassword }
        account.password = next
        return {}
      },
    },
    directory: {
      async search(query, page = 1) {
        const account = state.user
        if (backendSession) {
          const key = normalize(query)
          if (key.length < 2) return { items: [], more: false }
          const matches = state.contacts.filter(person =>
            normalize(person.username).includes(key) || normalize(person.name).includes(key))
          return { items: matches.slice((page - 1) * 5, page * 5), more: matches.length > page * 5 }
        }
        await wait(200)
        const key = normalize(query)
        if (key.length < 2 || !account || state.user?.id !== account.id) return { items: [], more: false }
        const matches = state.contacts.filter(person =>
          normalize(person.username) !== normalize(account.username)
          && (normalize(person.username).includes(key) || normalize(person.name).includes(key)))
        return { items: matches.slice((page - 1) * 5, page * 5), more: matches.length > page * 5 }
      },
    },
    chat: {
      open(contactId) {
        requireConnection()
        const area = workspace()
        const person = state.contacts.find(contact => contact.id === contactId)
        if (!person || normalize(person.username) === normalize(state.user.username)) throw new Error(copy.invalidContact)
        if (backendSession) {
          return backend.createDirect(contactId, backendSession.token).then(conversation => {
            const existing = area.conversations.get(conversation.id)
            if (!existing) {
              const opened = backendConversation(conversation)
              area.conversations.set(opened.id, opened)
              historyPages.set(opened.id, 0)
              refreshBackend(area)
            }
            return conversation.id
          })
        }
        if (!area.conversations.has(contactId)) {
          area.conversations.set(contactId, { id: contactId, contactId, messages: [], fileIds: [], updatedAt: Date.now(), unread: 0 })
          refresh(area)
        }
        return contactId
      },
      read(id) {
        const conversation = workspace()?.conversations.get(id)
        if (!conversation?.unread) return
        conversation.unread = 0
        if (backendSession) refreshBackend(workspace())
        else refresh()
      },
      async history(id, before, size = 30) {
        const conversation = workspace()?.conversations.get(id)
        if (backendSession) {
          const pageNumber = before == null ? 1 : (historyPages.get(id) ?? 1) + 1
          const page = await backend.messages(id, pageNumber, size, backendSession.token)
          historyPages.set(id, pageNumber)
          const items = page.items.map(backendMessage)
          for (const message of items) {
            if (!conversation.messages.some(existing => existing.id === message.id)) conversation.messages.push(message)
          }
          conversation.messages.sort((a, b) => a.at - b.at)
          conversation.updatedAt = conversation.messages.at(-1)?.at ?? conversation.updatedAt
          refreshBackend(workspace())
          return { items, more: page.hasMore }
        }
        await wait(320)
        const messages = conversation?.messages ?? []
        const found = before == null ? messages.length : messages.findIndex(message => message.id === before)
        const end = Math.max(0, found)
        return { items: messages.slice(Math.max(0, end - size), end), more: end > size }
      },
      delivery(id, messageId) {
        return workspace()?.conversations.get(id)?.messages.find(message => message.id === messageId)?.delivery
      },
      since(id, after) {
        const messages = workspace()?.conversations.get(id)?.messages ?? []
        return messages.slice(messages.findIndex(message => message.id === after) + 1)
      },
      send(id, body) {
        requireConnection()
        if (backendSession && body.trim().length > 2000) {
          throw new Error('Message must be between 1 and 2000 characters.')
        }
        const errors = validateMessage(body)
        if (errors) throw new Error(errors)
        const area = workspace()
        if (backendSession) {
          return hubConnection.invoke('SendMessage', id, body.trim())
        }
        const retry = area.sendLimit()
        if (retry) throw rateError(retry)
        const message = { id: newId(), kind: 'text', body: body.trim(), mine: true, at: Date.now(), delivery: 'Sending' }
        append(area, id, message)
        const contact = state.contacts.find(person => person.id === area.conversations.get(id).contactId)
        for (const [delay, status] of [[300, 'Sent'], [1000, 'Delivered'], [2300, 'Read']]) {
          setTimeout(() => {
            const online = state.contacts.find(person => person.id === contact.id)?.online
            if (status !== 'Sent' && !online) return
            message.delivery = status
            refresh(area)
          }, delay)
        }
      },
      async reconnect() {
        if (!backendSession) return service.demo.reconnect()
        publish({ connection: 'reconnecting' })
        try {
          if (hubConnection.state === 'Disconnected') await hubConnection.start()
          await hydrateBackend()
          publish({ connection: 'connected' })
        } catch (failure) {
          publish({ connection: 'offline' })
          throw failure
        }
      },
      getDraft: id => workspace()?.drafts.get(id) ?? '',
      setDraft: (id, value) => workspace()?.drafts.set(id, value),
    },
    transfers: {
      async send(conversationId, blob) {
        requireConnection()
        const error = validateFile(blob)
        if (error) throw new Error(error)
        const area = workspace()
        if (backendSession) {
          const conversation = area.conversations.get(conversationId)
          if (!conversation || !peerTransfers) throw new Error(copy.invalidContact)
          try {
            return await peerTransfers.sendFile(conversationId, conversation.contactId, blob)
          } catch (failure) {
            const message = await uploadFallbackFile(conversationId, blob)
            return message.storedFileId
          }
        }
        const file = { id: newId(), conversationId, name: blob.name, size: blob.size, blob }
        area.files.set(file.id, file)
        area.conversations.get(conversationId).fileIds.unshift(file.id)
        startTransfer(area, file, state.scenario)
        append(area, conversationId, { id: newId(), kind: 'file', fileId: file.id, mine: true, at: Date.now() })
      },
      cancel(id) {
        const area = workspace()
        if (area?.files.get(id)?.state !== 'Transferring') return
        if (backendSession) {
          peerTransfers?.cancel(id)
          return
        }
        stopTimer(id)
        updateFile(area, id, { state: 'Cancelled', speed: 0 })
      },
      retry(id) {
        requireConnection()
        const area = workspace()
        const file = area.files.get(id)
        if (file?.state !== 'Failed') return
        if (backendSession) {
          if (!file.blob) throw new Error('This file cannot be retried after reloading the page.')
          return peerTransfers.sendFile(file.conversationId, area.conversations.get(file.conversationId).contactId, file.blob)
        }
        updateFile(area, id, { fallback: false })
        startTransfer(area, file, 'auto')
      },
      download(id) {
        requireConnection()
        const area = workspace()
        const file = area.files.get(id)
        if (file?.expiresAt && file.expiresAt <= Date.now()) {
          updateFile(area, id, { state: 'Expired', blob: undefined })
          throw new Error(copy.expiredDownload)
        }
        if (!file || !fileView(file).available) throw new Error(copy.fileUnavailable)
        const retry = area.fileLimit()
        if (retry) throw rateError(retry)
        if (backendSession && file.storedFileId) {
          return backend.downloadStored(file.storedFileId, backendSession.token)
            .then(blob => ({ blob, name: file.name }))
        }
        return { blob: file.blob, name: file.name }
      },
    },
    demo: {
      scenario: scenario => publish({ scenario }),
      expireSession: () => endSession('expired'),
      offline() {
        clearTimeout(reconnectTimer)
        publish({ connection: 'offline' })
      },
      reconnect() {
        clearTimeout(reconnectTimer)
        publish({ connection: 'reconnecting' })
        reconnectTimer = setTimeout(() => publish({ connection: 'connected' }), 950)
      },
      togglePresence(id) {
        publish({ contacts: state.contacts.map(person => person.id === id ? { ...person, online: !person.online } : person) })
      },
      receive(id) {
        requireConnection()
        append(workspace(), id, { id: newId(), body: 'Thanks for the update! I’ll take a look.', kind: 'text', at: Date.now(), mine: false }, true)
      },
      expireFile(id) {
        const area = workspace()
        const file = area?.files.get(id)
        if (file?.route === 'Stored' && file.state === 'Completed') {
          updateFile(area, id, { state: 'Expired', blob: undefined, expiresAt: Date.now() })
        }
      },
    },
  }
}
export const service = createMockService({ useBackend: true })
