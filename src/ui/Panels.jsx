import React, { useEffect, useState } from 'react'
import { Cloud, FileText, FlaskConical, FolderOpen, Moon, Search, Sun, User, Wifi, WifiOff, X, Zap } from 'lucide-react'
import { Avatar, Empty, Field, FileCard, IconButton, Modal } from './common.jsx'
import { service } from '../services/mock.js'
import { copy } from '../content/en.js'

export function Directory({ onClose, onOpen }) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState({ items: [], more: false })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const valid = query.trim().length >= 2
  useEffect(() => {
    if (!valid) return
    let current = true
    setPending(true)
    service.directory.search(query, page).then(found => {
      if (current) setResult(found)
    }).catch(failure => {
      if (current) setError(failure.message)
    }).finally(() => { if (current) setPending(false) })
    return () => { current = false }
  }, [page, query, valid])
  return <Modal title={copy.newConversation} onClose={onClose}>
    <label className="search-box"><Search size={17} /><input autoFocus aria-label={copy.searchPeople} placeholder={copy.directoryPlaceholder} value={query}
      onChange={event => {
        setQuery(event.target.value)
        setPage(1)
        setError('')
        setPending(event.target.value.trim().length >= 2)
      }} /></label>
    {error && <p className="callout danger" role="alert">{error}</p>}
    {!valid ? <p className="muted directory-note">{copy.searchHint}</p> :
      pending ? <p className="muted directory-note" role="status">{copy.searching}</p> :
      !result.items.length ? <Empty icon={Search} title={copy.noPeople}>{copy.changeDirectoryQuery}</Empty> :
        <ol className="directory-list">{result.items.map(person => <li key={person.id}>
          <Avatar name={person.name} color={person.color} online={person.online} />
          <span><strong>{person.name}</strong><small className="muted">@{person.username} · {person.online ? copy.online : copy.offlineContact}</small></span>
          <button className="secondary" onClick={async () => {
            try { onOpen(await service.chat.open(person.id)) } catch (failure) { setError(failure.message) }
          }} aria-label={(copy.startChatWith + ' ') + person.name}>{copy.startChat}</button>
        </li>)}</ol>}
    {valid && (page > 1 || result.more) && <div className="pagination">
      <button className="secondary" disabled={page === 1 || pending} onClick={() => setPage(page - 1)}>{copy.previous}</button>
      <span className="muted">{copy.page + ' '}{page}</span>
      <button className="secondary" disabled={!result.more || pending} onClick={() => setPage(page + 1)}>{copy.next}</button>
    </div>}
  </Modal>
}

export function Details({ person, files, connected, onClose, onError, drawer = false }) {
  const content = <>
    <div className="details-person">
      <Avatar name={person.name} color={person.color} online={person.online} size="large" />
      <h3>{person.name}</h3><p className="muted">@{person.username}</p>
      <span className={'presence-label ' + (person.online ? 'success-text' : 'muted')}><i className={person.online ? 'on' : ''} />{person.online ? copy.online : copy.offlineContact}</span>
    </div>
    <section className="shared-section" aria-label={copy.conversationFiles}>
      <div className="section-heading"><h3><FolderOpen size={17} />{' ' + copy.sharedFiles}</h3><span>{files.length}</span></div>
      {!files.length && <Empty icon={FileText} title={copy.noFiles}>{copy.attachmentsEmpty}</Empty>}
      <div className="file-stack">{files.map(file => <FileCard key={file.id} file={file} compact connected={connected} onError={onError} />)}</div>
    </section>
  </>
  return drawer ? <Modal title={copy.conversationDetails} drawer onClose={onClose}>{content}</Modal> :
    <aside className="details-panel" aria-label={copy.conversationDetails}>
      <header><h2>{copy.conversationDetails}</h2><IconButton icon={X} label={copy.closeDetails} onClick={onClose} /></header>
      {content}
    </aside>
}

export function FilesPage({ items, connected, onError }) {
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const visible = items.filter(({ file }) => (filter === 'all' || file.route === filter) && file.name.toLowerCase().includes(query.trim().toLowerCase()))
  return <section className="workspace-page">
    <div className="page-title"><span className="page-icon"><FolderOpen size={23} /></span><h1>{copy.sharedFiles}</h1><p className="muted">{copy.sharedFilesDescription}</p></div>
    <div className="file-tools">
      <div className="segmented" aria-label={copy.filterFiles}>
        {Object.entries({ all: copy.allFiles, ...copy.transferRoutes }).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>
        ))}
      </div>
      <label className="search-box"><Search size={17} /><input aria-label={copy.searchSharedFiles} placeholder={copy.searchFilesPlaceholder} value={query} onChange={event => setQuery(event.target.value)} /></label>
    </div>
    {visible.length ? <div className="files-grid">{visible.map(({ file, name }) => <div key={file.id}>
      <FileCard file={file} connected={connected} onError={onError} /><p className="file-context muted">{copy.conversationWith + ' '}{name}</p>
    </div>)}</div> : <Empty icon={FolderOpen} title={items.length ? copy.noMatchingFiles : copy.noFiles}>{items.length ? copy.changeFileFilter : copy.shareFilesEmpty}</Empty>}
  </section>
}

export function Settings({ user, dark, onTheme, onSignOut }) {
  const [name, setName] = useState(user.displayName)
  const [password, setPassword] = useState({ current: '', next: '', confirm: '' })
  const [profileMessage, setProfileMessage] = useState('')
  const [profileError, setProfileError] = useState('')
  const [passwordMessage, setPasswordMessage] = useState('')
  const [errors, setErrors] = useState({})
  const passwordField = (key, autoComplete) => ({
    type: 'password', maxLength: 256, autoComplete, value: password[key], error: errors[key],
    onChange: event => { setPassword({ ...password, [key]: event.target.value }); setErrors({ ...errors, [key]: '' }); setPasswordMessage('') },
  })
  return <section className="workspace-page settings-page">
    <div className="page-title"><span className="page-icon"><User size={23} /></span><h1>{copy.settings}</h1><p className="muted">{copy.settingsDescription}</p></div>
    <div className="settings-grid">
      <form className="settings-card" onSubmit={event => {
        event.preventDefault()
        try { service.auth.updateProfile(name); setProfileMessage(copy.profileUpdated); setProfileError('') }
        catch (failure) { setProfileError(failure.message); setProfileMessage('') }
      }}>
        <h2>{copy.profileTitle}</h2>
        <Field label={copy.displayName} autoComplete="name" maxLength={80} value={name} error={profileError} onChange={event => {
          setName(event.target.value); setProfileError(''); setProfileMessage('')
        }} />
        <Field label={copy.username} readOnly value={user.username} />
        <Field label={copy.email} readOnly value={user.email} />
        <div className="settings-action"><button className="primary" type="submit">{copy.saveProfile}</button><span role="status" className="success-text">{profileMessage}</span></div>
      </form>
      <form className="settings-card" onSubmit={event => {
        event.preventDefault()
        const found = service.auth.changePassword(password.current, password.next, password.confirm)
        setErrors(found)
        setPasswordMessage('')
        if (!Object.keys(found).length) {
          setPassword({ current: '', next: '', confirm: '' })
          setPasswordMessage(copy.passwordUpdated)
        }
      }}>
        <h2>{copy.changeDemoPassword}</h2>
        <Field label={copy.currentPassword} {...passwordField('current', 'current-password')} />
        <Field label={copy.newPassword} hint={copy.passwordHint} {...passwordField('next', 'new-password')} />
        <Field label={copy.confirmNewPassword} {...passwordField('confirm', 'new-password')} />
        <div className="settings-action"><button className="primary" type="submit">{copy.changePassword}</button><span role="status" className="success-text">{passwordMessage}</span></div>
      </form>
      <div className="settings-card preferences">
        <h2>{copy.appearance}</h2>
        <button className="secondary" onClick={onTheme}>{dark ? <Sun size={17} /> : <Moon size={17} />}{dark ? copy.themeLight : copy.themeDark}</button>
        <button className="secondary signout" onClick={onSignOut}>{copy.signOut}</button>
      </div>
    </div>
  </section>
}

export function DemoControls({ state, conversation, onError, onClose }) {
  const [incomingId, setIncomingId] = useState(conversation?.id ?? state.conversations[0]?.id ?? '')
  const stored = conversation?.fileIds.map(id => state.files[id]).find(file => file?.route === 'Stored' && file.available)
  const person = state.contacts.find(contact => contact.id === conversation?.contactId)
  return <Modal title={copy.demoControls} onClose={onClose}>
    <p className="muted demo-intro"><FlaskConical size={17} />{copy.demoNotice}</p>
    <div className="demo-actions">
      <button className="secondary" onClick={state.connection === 'connected' ? service.demo.offline : service.demo.reconnect}>
        {state.connection === 'connected' ? <WifiOff size={17} /> : <Wifi size={17} />}
        {state.connection === 'connected' ? copy.goOffline : copy.reconnect} 
      </button>
      <button className="secondary" onClick={service.demo.expireSession}>{copy.expireSession}</button>
      <button className="secondary" disabled={!person} onClick={() => service.demo.togglePresence(person.id)}>{person?.online ? copy.setContactOffline : copy.setContactOnline}</button>
      <button className="secondary" disabled={!stored} onClick={() => service.demo.expireFile(stored.id)}>{copy.expireStoredFile}</button>
    </div>
    {state.conversations.length > 0 && <div className="incoming-demo">
      <label className="field"><span>{copy.incomingFrom}</span>
        <select value={incomingId} onChange={event => setIncomingId(event.target.value)}>
          {state.conversations.map(item => <option key={item.id} value={item.id}>
            {state.contacts.find(contact => contact.id === item.contactId)?.name}
          </option>)}
        </select>
      </label>
      <button className="secondary" disabled={!incomingId || state.connection !== 'connected'} onClick={() => {
        try { service.demo.receive(incomingId); onClose() } catch (error) { onError(error.message) }
      }}>{copy.simulateIncoming}</button>
    </div>}
    <label className="field scenario"><span>{copy.nextTransfer}</span>
      <select value={state.scenario} onChange={event => service.demo.scenario(event.target.value)}>
        <option value="auto">{copy.automaticRoute}</option>
        <option value="stored">{copy.forceStored}</option>
        <option value="fallback">{copy.directFallbackOption}</option>
        <option value="failure">{copy.simulateFailure}</option>
      </select>
    </label>
    <p className="route-help muted"><Zap size={14} /> {copy.transferRoutes.Direct} <Cloud size={14} /> {copy.transferRoutes.Stored}</p>
  </Modal>
}
