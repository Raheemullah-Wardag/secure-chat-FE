import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MessageDeque } from '../src/services/deque.js'
import { createMockService } from '../src/services/mock.js'
import { createLimiter, demoCredentials, FILE_LIMIT, MESSAGE_LIMIT, validateFile, validateMessage, validateRegistration } from '../src/services/rules.js'

test('deque retains chronological order and rejects duplicate messages from both ends', () => {
  const deque = new MessageDeque()
  deque.prependPage([{ id: '3' }, { id: '4' }])
  assert.equal(deque.append({ id: '4' }), false)
  deque.append({ id: '5' })
  deque.prependPage([{ id: '1' }, { id: '2' }, { id: '3' }])
  deque.prependPage([{ id: '2' }, { id: '3' }])
  assert.deepEqual(deque.values().map(message => message.id), ['1', '2', '3', '4', '5'])
})

test('message and attachment validation handle configured boundaries', () => {
  assert.ok(validateMessage(' \t '))
  assert.equal(validateMessage('a'.repeat(MESSAGE_LIMIT)), '')
  assert.ok(validateMessage('a'.repeat(MESSAGE_LIMIT + 1)))
  assert.equal(validateFile({ name: 'notes.txt', size: FILE_LIMIT }), '')
  assert.ok(validateFile({ name: 'notes.txt', size: FILE_LIMIT + 1 }))
  assert.ok(validateFile({ name: 'notes.ExE. ', size: 1 }))
  assert.ok(validateFile({ name: 'notes.PS1', size: 1 }))
})

test('registration validation returns field-specific feedback and rate limits return wait time', () => {
  const errors = validateRegistration({ username: 'x', displayName: '', email: 'bad', password: 'bad', confirm: 'other' })
  assert.deepEqual(Object.keys(errors), ['username', 'displayName', 'email', 'password', 'confirm'])
  const spend = createLimiter(2, 1)
  assert.equal(spend(), 0)
  assert.equal(spend(), 0)
  assert.equal(spend(), 1)
})

test('demo directory, existing conversations, paginated history, unread and drafts', async () => {
  const service = createMockService()
  await service.auth.login(demoCredentials.identifier, demoCredentials.password)
  try {
    assert.deepEqual((await service.directory.search('s')).items, [])
    const search = await service.directory.search('sa')
    assert.equal(search.items.length, 5)
    assert.equal(search.more, true)
    assert.ok(search.items.every(item => !Object.hasOwn(item, 'email')))
    const id = service.chat.open('sara')
    assert.equal(service.chat.open('sara'), id)
    assert.equal(service.snapshot().conversations.filter(item => item.id === id).length, 1)
    const current = await service.chat.history(id)
    const older = await service.chat.history(id, current.items[0].id)
    assert.equal(current.items.length, 30)
    assert.equal(current.more, true)
    assert.equal(older.items.length, 12)
    assert.equal(older.more, false)
    assert.ok(older.items.at(-1).at < current.items[0].at)
    service.demo.receive('umar')
    assert.equal(service.snapshot().conversations[0].unread, 3)
    service.chat.read('umar')
    assert.equal(service.snapshot().conversations[0].unread, 0)
    service.chat.setDraft(id, 'In progress')
    service.demo.expireSession()
    assert.equal(service.snapshot().notice, 'expired')
    await service.auth.login(demoCredentials.identifier, demoCredentials.password)
    assert.equal(service.chat.getDraft(id), 'In progress')
  } finally { service.auth.signOut() }
})

test('demo account changes are isolated and downloads require real available bytes', async () => {
  const service = createMockService()
  const form = { username: 'reader1', displayName: 'Reader One', email: 'reader@example.test', password: 'Reader123', confirm: 'Reader123' }
  try {
    assert.deepEqual(await service.auth.register(form), {})
    assert.equal(service.snapshot().conversations.length, 0)
    assert.equal(service.snapshot().user.password, undefined)
    service.auth.updateProfile('Reader Two')
    assert.deepEqual(service.auth.changePassword('Reader123', 'Changed123', 'Changed123'), {})
    service.auth.signOut()
    await assert.rejects(service.auth.login(form.username, form.password), /incorrect/)
    await service.auth.login(form.email, 'Changed123')
    assert.equal(service.snapshot().user.displayName, 'Reader Two')
    service.auth.signOut()
    await service.auth.login(demoCredentials.identifier, demoCredentials.password)
    assert.match(await service.transfers.download('brief').blob.text(), /SecureChat project brief/)
    assert.throws(() => service.transfers.download('wireframes'), /expired/)
    service.demo.offline()
    assert.throws(() => service.chat.send('sara', 'A message'), /Reconnect/)
  } finally { service.auth.signOut() }
})
