import { HubConnectionBuilder, LogLevel } from '@microsoft/signalr'

const apiBaseUrl = (import.meta.env?.VITE_API_URL ?? '').replace(/\/$/, '')

async function responseError(response) {
  let message = `Request failed (${response.status}).`
  const text = await response.text()
  if (!text) return message

  try {
    const body = JSON.parse(text)
    return body.detail ?? body.message ?? body.title ?? message
  } catch {
    return text.trim() || message
  }
}

async function request(path, { token, ...options } = {}) {
  const response = await fetch(apiBaseUrl + path, {
    ...options,
    headers: {
      ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  })

  if (!response.ok) {
    let message = await responseError(response)
    if (response.status === 429) {
      const retryAfter = response.headers.get('Retry-After')
      if (retryAfter) message += ` Try again in ${retryAfter} seconds.`
    }
    throw new Error(message)
  }

  return response.status === 204 ? null : response.json()
}

async function requestBlob(path, { token, ...options } = {}) {
  const response = await fetch(apiBaseUrl + path, {
    ...options,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  })

  if (!response.ok) {
    throw new Error(await responseError(response))
  }

  return response.blob()
}

export const backend = {
  authenticate(path, payload) {
    return request(`/api/Auth/${path}`, { method: 'POST', body: JSON.stringify(payload) })
  },
  get(path, token) {
    return request(path, { token })
  },
  createDirect(userId, token) {
    return request(`/api/Conversations/direct/${userId}`, { method: 'POST', token })
  },
  messages(conversationId, page, pageSize, token) {
    const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
    return request(`/api/Conversations/${conversationId}/messages?${query}`, { token })
  },
  getIceServers(token) {
    return request('/api/WebRtc/ice-servers', { token })
  },
  getPresence(userId, token) {
    return request(`/api/WebRtc/presence/${userId}`, { token })
  },
  getOnlineUserIds(token) {
    return request('/api/WebRtc/presence', { token })
  },
  uploadFallback(conversationId, file, token, ttlMinutes) {
    const body = new FormData()
    body.append('conversationId', conversationId)
    body.append('file', file, file.name)
    if (ttlMinutes) body.append('ttlMinutes', String(ttlMinutes))
    return request('/api/Files/upload', { method: 'POST', body, token })
  },
  downloadStored(fileId, token) {
    return requestBlob(`/api/Files/${fileId}/download`, { token })
  },
  connect(token, handlers) {
    const connection = new HubConnectionBuilder()
      .withUrl(`${apiBaseUrl}/hubs/chat`, { accessTokenFactory: () => token })
      .withAutomaticReconnect()
      .configureLogging(LogLevel.Warning)
      .build()

    connection.on('ReceiveMessage', handlers.onMessage)
    connection.on('UserPresenceChanged', handlers.onPresenceChanged)
    connection.on('ReceiveWebRtcOffer', handlers.onWebRtcOffer)
    connection.on('ReceiveWebRtcAnswer', handlers.onWebRtcAnswer)
    connection.on('ReceiveIceCandidate', handlers.onIceCandidate)
    connection.onreconnecting(handlers.onReconnecting)
    connection.onreconnected(handlers.onReconnected)
    connection.onclose(handlers.onClose)
    return connection
  },
}
