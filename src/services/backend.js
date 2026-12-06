import { HubConnectionBuilder, LogLevel } from '@microsoft/signalr'

const apiBaseUrl = (import.meta.env?.VITE_API_URL ?? '').replace(/\/$/, '')

async function request(path, { token, ...options } = {}) {
  const response = await fetch(apiBaseUrl + path, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  })

  if (!response.ok) {
    let message = `Request failed (${response.status}).`
    try {
      const body = await response.json()
      message = body.detail ?? body.message ?? body.title ?? message
    } catch { /* The response may not contain JSON. */ }
    if (response.status === 429) {
      const retryAfter = response.headers.get('Retry-After')
      if (retryAfter) message += ` Try again in ${retryAfter} seconds.`
    }
    throw new Error(message)
  }

  return response.status === 204 ? null : response.json()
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
