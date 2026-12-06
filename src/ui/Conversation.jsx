import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, CheckCheck, Clock, FolderOpen, Info, MessageCircle, Paperclip, Send, X } from 'lucide-react'
import { motion } from 'motion/react'
import { Avatar, Empty, FileCard, IconButton, formatDate, formatTime } from './common.jsx'
import { service } from '../services/mock.js'
import { MessageDeque } from '../services/deque.js'
import { MESSAGE_LIMIT } from '../services/rules.js'
import { copy } from '../content/en.js'

const dayKey = at => new Date(at).toDateString()
const dayLabel = at => {
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  return dayKey(at) === today.toDateString() ? copy.today : dayKey(at) === yesterday.toDateString() ? copy.yesterday : formatDate(at)
}

function Delivery({ state }) {
  if (!state) return null
  const Icon = state === 'Sending' ? Clock : state === 'Sent' ? Check : CheckCheck
  return <span title={copy.deliverySimulation + ' ' + copy.deliveryStates[state]} className={state === 'Read' ? 'delivery read' : 'delivery'}>
    <Icon size={14} aria-hidden="true" /><span className="sr-only">{copy.deliveryStates[state]} {copy.simulated}</span>
  </span>
}

export function Conversation({ conversation, person, files, connection, detailsOpen, onDetails, onBack, onError }) {
  const id = conversation.id
  const connected = connection === 'connected'
  const scroller = useRef(null)
  const picker = useRef(null)
  const dragDepth = useRef(0)
  const deque = useRef(new MessageDeque())
  const loading = useRef(false)
  const adjustment = useRef(null)
  const busy = useRef(true)
  const alive = useRef(true)
  const [messages, setMessages] = useState([])
  const [status, setStatus] = useState('initial')
  const [more, setMore] = useState(false)
  const [draft, setDraft] = useState(() => service.chat.getDraft(id))
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const latestId = conversation.last?.id
  const messageLimit = service.snapshot().backendMode ? 2000 : MESSAGE_LIMIT

  useEffect(() => {
    alive.current = true
    service.chat.history(id).then(page => {
      if (!alive.current) return
      deque.current.prependPage(page.items)
      adjustment.current = { bottom: true }
      setMessages(deque.current.values())
      setMore(page.more)
      busy.current = false
      setStatus('ready')
    }).catch(failure => {
      if (!alive.current) return
      busy.current = false
      setStatus('error')
      setError(failure.message)
    })
    return () => { alive.current = false }
  }, [id])

  useEffect(() => {
    if (busy.current || !latestId || deque.current.values().at(-1)?.id === latestId) return
    const node = scroller.current
    const nearBottom = node && node.scrollHeight - node.clientHeight - node.scrollTop < 120
    const tail = service.chat.since(id, deque.current.values().at(-1)?.id)
    tail.forEach(message => deque.current.append(message))
    if (nearBottom || tail.at(-1)?.mine) adjustment.current = { bottom: true }
    setMessages(deque.current.values())
  }, [id, latestId, status])

  useEffect(() => {
    const readVisible = () => {
      if (document.visibilityState === 'visible') service.chat.read(id)
    }
    readVisible()
    document.addEventListener('visibilitychange', readVisible)
    return () => document.removeEventListener('visibilitychange', readVisible)
  }, [id, conversation.unread])

  useLayoutEffect(() => {
    const node = scroller.current
    const mark = adjustment.current
    if (!node || !mark) return
    node.scrollTop = mark.bottom ? node.scrollHeight : mark.top + node.scrollHeight - mark.height
    adjustment.current = null
  }, [messages])

  async function loadOlder() {
    if (!connected || !more || loading.current || !messages.length) return
    loading.current = true
    setStatus('older')
    try {
      const page = await service.chat.history(id, messages[0].id)
      if (!alive.current) return
      const node = scroller.current
      adjustment.current = { height: node.scrollHeight, top: node.scrollTop }
      deque.current.prependPage(page.items)
      setMessages(deque.current.values())
      setMore(page.more)
    } catch (failure) { if (alive.current) setError(failure.message) }
    finally {
      loading.current = false
      if (alive.current) setStatus('ready')
    }
  }

  function updateDraft(value) {
    setDraft(value)
    service.chat.setDraft(id, value)
    if (error) setError('')
  }

  async function send(event) {
    event?.preventDefault()
    try {
      await service.chat.send(id, draft)
      updateDraft('')
    } catch (failure) { setError(failure.message) }
  }

  function addFiles(items) {
    const failures = []
    for (const file of items) {
      try { service.transfers.send(id, file) }
      catch (failure) { failures.push(file.name + ' — ' + failure.message) }
    }
    setError(failures.join(' '))
  }

  return <section className="conversation" aria-label={(copy.chatWith + ' ') + person.name} onDragEnter={event => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    dragDepth.current++
    setDragging(true)
  }} onDragOver={event => {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault()
  }} onDragLeave={() => {
    if (dragDepth.current > 0 && --dragDepth.current === 0) setDragging(false)
  }} onDrop={event => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    addFiles(event.dataTransfer.files)
  }}>
    <header className="conversation-header">
      <IconButton className="mobile-back" icon={ArrowLeft} label={copy.backToMessages} onClick={onBack} />
      <Avatar name={person.name} color={person.color} online={person.online} />
      <div className="chat-name"><h2>{person.name}</h2><span className={person.online ? 'success-text' : 'muted'}>{person.online ? copy.online : copy.offlineContact}</span></div>
      <IconButton icon={Info} label={copy.conversationDetails} aria-expanded={detailsOpen} className={detailsOpen ? 'selected' : ''} onClick={onDetails} />
    </header>
    {connection !== 'connected' && <div className="connection-banner" role="status">
      <span>{connection === 'offline' ? copy.offline : copy.reconnecting}</span>
      {connection === 'offline' && <button className="text-button" onClick={async () => {
        try { await service.chat.reconnect() } catch (failure) { setError(failure.message) }
      }}>{copy.reconnect}</button>}
    </div>}
    <div className="message-window" ref={scroller} tabIndex={0} aria-label={copy.history} onScroll={event => {
      if (event.currentTarget.scrollTop < 36) void loadOlder()
    }}>
      {status === 'initial' ? <div className="history-status" role="status">{copy.loadingMessages}</div> :
        messages.length ? <>
          <div className="history-status">
            {status === 'older' ? <span role="status">{copy.loadingOlder}</span> : more ?
              <button className="text-button" disabled={!connected} onClick={loadOlder}>{copy.loadOlder}</button> : <span>{copy.historyStart}</span>}
          </div>
          <div className="message-flow" role="list" aria-label={copy.messages}>
            {messages.map((message, index) => {
              const newDay = index === 0 || dayKey(messages[index - 1].at) !== dayKey(message.at)
              const showAvatar = !message.mine && (newDay || messages[index - 1]?.mine)
              return <React.Fragment key={message.id}>
                {newDay && <div className="day-divider"><span>{dayLabel(message.at)}</span></div>}
                <motion.div role="listitem" aria-label={message.mine ? copy.you : person.name} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className={'message ' + (message.mine ? 'mine' : 'incoming')}>
                  {!message.mine && <span className="message-avatar">{showAvatar && <Avatar name={person.name} color={person.color} size="tiny" />}</span>}
                  <div className="message-content">
                    {message.kind === 'file' ?
                      <FileCard file={files[message.fileId]} onError={onError} connected={connected} /> :
                      <div className="bubble">{message.body}</div>}
                    <div className="message-meta"><time dateTime={new Date(message.at).toISOString()}>{formatTime(message.at)}</time>
                      {message.mine && <Delivery state={service.chat.delivery(id, message.id)} />}
                    </div>
                  </div>
                </motion.div>
              </React.Fragment>
            })}
          </div>
        </> : status === 'error' ? <Empty icon={MessageCircle} title={copy.loadFailed} /> :
          <Empty icon={MessageCircle} title={(copy.sayHello + ' ') + person.name.split(' ')[0]}>{copy.emptyChat}</Empty>}
    </div>
    <footer className="composer-wrap">
      {error && <div role="alert" className="composer-error"><span>{error}</span><IconButton icon={X} label={copy.dismissMessageError} onClick={() => setError('')} /></div>}
      <form className="composer" onSubmit={send}>
        <input ref={picker} type="file" multiple hidden disabled={service.snapshot().backendMode} onChange={event => {
          addFiles(event.target.files)
          event.target.value = ''
        }} />
        <IconButton icon={Paperclip} label={copy.attachFiles} disabled={!connected || service.snapshot().backendMode} onClick={() => picker.current.click()} />
        <textarea rows={1} aria-label={copy.message} aria-describedby="compose-hint" value={draft}
          onChange={event => updateDraft(event.target.value)}
          placeholder={copy.messagePlaceholder} onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && connected) {
              event.preventDefault()
              if (draft.trim()) void send()
            }
          }} />
        <button type="submit" className="send-button" title={copy.sendMessage} aria-label={copy.sendMessage} disabled={!connected || !draft.trim()}><Send size={18} /></button>
      </form>
      <div className="composer-help"><span id="compose-hint">{copy.keyboardHint}</span>
        <span className={draft.length > messageLimit ? 'error-text' : ''}>{draft.length.toLocaleString()} / {messageLimit.toLocaleString()}</span>
      </div>
    </footer>
    {dragging && <div className="drop-overlay"><FolderOpen size={36} /><strong>{copy.dropFiles}</strong><span>{copy.fileHint}</span></div>}
  </section>
}
