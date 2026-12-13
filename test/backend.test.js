import assert from 'node:assert/strict'
import { test } from 'node:test'
import { backend } from '../src/services/backend.js'

test('backend adapter sends auth and chat requests with the expected routes and bearer token', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), options })
    const body = requests.length === 1
      ? { userId: 7, username: 'reader', email: 'reader@example.test', role: 'User', token: 'jwt', expiresAt: '2026-12-06T09:00:00Z' }
      : requests.length === 2
        ? { id: 'conversation-id' }
        : { items: [], hasMore: false }
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }

  try {
    await backend.authenticate('login', { usernameOrEmail: 'reader', password: 'Reader123' })
    await backend.createDirect(9, 'jwt')
    await backend.messages('conversation-id', 2, 30, 'jwt')

    assert.equal(requests[0].url, '/api/Auth/login')
    assert.equal(requests[0].options.headers['Content-Type'], 'application/json')
    assert.deepEqual(JSON.parse(requests[0].options.body), { usernameOrEmail: 'reader', password: 'Reader123' })
    assert.equal(requests[1].url, '/api/Conversations/direct/9')
    assert.equal(requests[1].options.headers.Authorization, 'Bearer jwt')
    assert.equal(requests[2].url, '/api/Conversations/conversation-id/messages?page=2&pageSize=30')
    assert.equal(requests[2].options.headers.Authorization, 'Bearer jwt')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('backend adapter uploads fallback files and downloads stored blobs', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), options })
    if (requests.length === 1) {
      return new Response(JSON.stringify({
        id: 'message-id',
        storedFileId: 'file-id',
        fileExpiresAtUtc: '2026-12-12T10:00:00Z',
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })

    }
    return new Response(new Blob(['stored bytes']), { status: 200 })
  }

  try {
    const file = new File(['document'], 'document.txt', { type: 'text/plain' })
    const upload = await backend.uploadFallback('conversation-id', file, 'jwt', 60)
    const download = await backend.downloadStored('file-id', 'jwt')

    assert.equal(requests[0].url, '/api/Files/upload')
    assert.equal(requests[0].options.method, 'POST')
    assert.equal(requests[0].options.headers.Authorization, 'Bearer jwt')
    assert.equal(requests[0].options.headers['Content-Type'], undefined)
    assert.equal(requests[0].options.body.get('conversationId'), 'conversation-id')
    assert.equal(requests[0].options.body.get('ttlMinutes'), '60')
    assert.equal(requests[0].options.body.get('file').name, 'document.txt')
    assert.equal(upload.storedFileId, 'file-id')
    assert.equal(requests[1].url, '/api/Files/file-id/download')
    assert.equal(requests[1].options.headers.Authorization, 'Bearer jwt')
    assert.equal(await download.text(), 'stored bytes')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('backend adapter exposes non-JSON server errors', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(
    'System.InvalidOperationException: upload failed',
    { status: 500, headers: { 'Content-Type': 'text/plain' } },
  )

  try {
    await assert.rejects(
      backend.uploadFallback('conversation-id', new File(['x'], 'x.txt'), 'jwt'),
      /System.InvalidOperationException: upload failed/,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})
