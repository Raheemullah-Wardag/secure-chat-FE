import React, { useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useMatch, useNavigate } from 'react-router-dom'
import { CircleHelp, FlaskConical, FolderOpen, LogOut, MessageCircle, Moon, Plus, Search, Sun, User, WifiOff, X } from 'lucide-react'
import { Auth } from './Auth.jsx'
import { Conversation } from './Conversation.jsx'
import { DemoControls, Details, Directory, FilesPage, Settings } from './Panels.jsx'
import { Avatar, Brand, Empty, IconButton, formatDate, formatTime, useDemo } from './common.jsx'
import { service } from '../services/mock.js'
import { copy } from '../content/en.js'

function initialTheme() {
  try { return localStorage.getItem('securechat-theme') === 'dark' } catch { return false }
}

function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 1099px)').matches)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1099px)')
    const listener = () => setNarrow(media.matches)
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [])
  return narrow
}

function ConversationList({ state, selected, onNew }) {
  const [query, setQuery] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const key = query.trim().toLowerCase()
  const unread = state.conversations.reduce((count, item) => count + item.unread, 0)
  const list = state.conversations.map(item => ({ ...item, person: state.contacts.find(person => person.id === item.contactId) }))
    .filter(item => (!unreadOnly || item.unread) && [item.person.name, item.person.username, item.last?.body].some(value => value?.toLowerCase().includes(key)))
  return <aside className="conversations-panel" aria-label={copy.conversations}>
    <div className="list-intro">
      <div className="list-heading"><div><h1>{copy.messages}</h1><p className="muted">{copy.yourConversations}</p></div>
        <IconButton icon={Plus} label={copy.newConversation} className="new-button" onClick={onNew} />
      </div>
      <label className="search-box"><Search size={17} /><input aria-label={copy.searchConversations} placeholder={copy.searchConversations} value={query}
        onChange={event => setQuery(event.target.value)} /></label>
      <div className="segmented" aria-label={copy.filterConversations}>
        <button type="button" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>{copy.allChats}</button>
        <button type="button" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>{copy.unread + ' '}{unread > 0 && <span className="filter-count">{unread}</span>}</button>
      </div>
    </div>
    <div className="conversation-list">
      {!list.length && <Empty icon={MessageCircle} title={key || unreadOnly ? copy.noMatchingConversations : copy.noConversations}>
        {key || unreadOnly ? copy.changeConversationFilter : <button className="text-button" onClick={onNew}>{copy.startConversation}</button>}
      </Empty>}
      {list.map(item => <Link key={item.id} className={'conversation-link ' + (selected === item.id ? 'active' : '')}
        aria-current={selected === item.id ? 'page' : undefined} to={'/chat/' + item.id}>
        <Avatar name={item.person.name} color={item.person.color} online={item.person.online} />
        <div className="link-body">
          <div className="link-top"><strong>{item.person.name}</strong><small>{item.last && (new Date(item.updatedAt).toDateString() === new Date().toDateString() ? formatTime(item.updatedAt) : formatDate(item.updatedAt))}</small></div>
          <div className="link-bottom"><span>{item.last?.kind === 'file' ? (copy.attachment + ' ') + state.files[item.last.fileId]?.name : item.last?.body || copy.noMessages}</span>
            {item.unread > 0 && <span className="unread-count" title={item.unread + (' ' + copy.unreadCount)} aria-label={item.unread + (' ' + copy.unreadCount)}>{item.unread}</span>}
          </div>
        </div>
        <span className="sr-only">{item.person.online ? copy.onlineSimulated : copy.offlineSimulated}</span>
      </Link>)}
    </div>
    <div className="list-footer"><span className="footer-dot" />{' ' + copy.oneToOne}</div>
  </aside>
}

const navItems = [
  { path: '/chat', name: copy.messages, icon: MessageCircle },
  { path: '/files', name: copy.files, icon: FolderOpen },
  { path: '/settings', name: copy.profile, icon: User },
]

function NotFound({ signedIn = false }) {
  return <section className={'not-found ' + (signedIn ? 'in-workspace' : '')}>
    {!signedIn && <Brand />}
    <Empty icon={CircleHelp} title={copy.notFound}>
      <p>{copy.pageUnavailable}</p>
      <Link className="primary" to={signedIn ? '/chat' : '/login'}>{signedIn ? copy.backToMessages : copy.backToSignIn}</Link>
    </Empty>
  </section>
}

function Workspace({ dark, toggleTheme }) {
  const state = useDemo()
  const location = useLocation()
  const navigate = useNavigate()
  const match = useMatch('/chat/:id')
  const page = location.pathname.split('/')[1]
  const narrow = useNarrow()
  const [panelOpen, setPanelOpen] = useState(true)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [modal, setModal] = useState('')
  const [notice, setNotice] = useState('')
  const user = state.user
  const selected = state.conversations.find(item => item.id === match?.params.id)
  const connected = state.connection === 'connected'
  const detailsOpen = narrow ? drawerOpen : panelOpen
  const showDetails = Boolean(selected && detailsOpen)
  const person = state.contacts.find(contact => contact.id === selected?.contactId)
  useEffect(() => { setDrawerOpen(false) }, [selected?.id, narrow])
  useEffect(() => {
    if (!notice) return
    const duration = setTimeout(() => setNotice(''), 7000)
    return () => clearTimeout(duration)
  }, [notice])
  if (!user) return <Navigate to="/login" replace state={state.notice === 'expired' ? { returnTo: location.pathname } : undefined} />

  const listFiles = ids => ids.map(id => state.files[id]).filter(Boolean)
  const allFiles = state.conversations.flatMap(item => listFiles(item.fileIds).map(file => ({
    file, name: state.contacts.find(contact => contact.id === item.contactId)?.name,
  })))
  function signOut() {
    service.auth.signOut()
    navigate('/login', { replace: true })
  }
  const chat = page === 'chat'
  const notFound = (chat && match && !selected) || !navItems.some(item => item.path === '/' + page) ||
    (!chat && !navItems.some(item => item.path === location.pathname)) ||
    (chat && !match && location.pathname !== '/chat')
  const defaultChat = state.conversations[0]?.id
  const hideMobileList = Boolean(selected)
  const topStatus = connected ? copy.statusOnline : state.connection === 'reconnecting' ? copy.statusReconnecting : copy.statusOffline

  return <div className={'app-shell ' + (hideMobileList ? 'mobile-chat-open' : '')}>
    <span className="skip-link"><a href="#main-workspace" onClick={event => {
      event.preventDefault()
      document.getElementById('main-workspace')?.focus()
    }}>{copy.skipToWorkspace}</a></span>
    <nav className="rail" aria-label={copy.mainNavigation}>
      <Link to="/chat" className="rail-logo" aria-label={copy.home}><Brand compact /></Link>
      <div className="rail-links">{navItems.map(({ path, name, icon: Icon }) => <Link key={path} to={path}
        aria-current={path === '/' + page ? 'page' : undefined} className={path === '/' + page ? 'active' : ''} title={name}>
        <Icon size={22} strokeWidth={1.85} /><span>{name}</span></Link>)}</div>
      <div className="rail-bottom">
        <IconButton icon={dark ? Sun : Moon} label={dark ? copy.themeLight : copy.themeDark} onClick={toggleTheme} />
        <IconButton icon={LogOut} label={copy.signOut} onClick={signOut} />
      </div>
    </nav>
    <header className="topbar">
      <Link to="/chat" aria-label={copy.home} className="topbar-brand"><Brand /><span className="mobile-account-name">{user.displayName}</span></Link>
      <div className="topbar-actions">
        <span className={'connection-pill ' + (connected ? 'live' : '')} role="status">{connected ? <i /> : <WifiOff size={14} />}{topStatus}</span>
        {!state.backendMode && <button type="button" className="demo-button" onClick={() => setModal('demo')}><FlaskConical size={16} /><span>{copy.demo}</span></button>}
        <Link to="/settings" className="account-link" aria-label={(copy.profileFor + ' ') + user.displayName}>
          <Avatar name={user.displayName} size="small" online={connected} /><span>{user.displayName}</span>
        </Link>
        <IconButton className="mobile-signout" icon={LogOut} label={copy.signOut} onClick={signOut} />
      </div>
    </header>
    <main id="main-workspace" tabIndex={-1} className={'workspace ' + (chat && !notFound ? 'chat-workspace' : '') + (showDetails && !narrow ? ' has-details' : '')}>
      {notFound ? <NotFound signedIn /> : chat ? <>
        <ConversationList state={state} selected={selected?.id} onNew={() => setModal('directory')} />
        {selected ? <>
          <Conversation key={user.id + ':' + selected.id} conversation={selected} person={person} files={state.files} connection={state.connection}
            detailsOpen={showDetails} onError={setNotice} onBack={() => navigate('/chat')}
            onDetails={() => narrow ? setDrawerOpen(!drawerOpen) : setPanelOpen(!panelOpen)} />
          {showDetails && <Details person={person} files={listFiles(selected.fileIds)} connected={connected} drawer={narrow}
            onClose={() => narrow ? setDrawerOpen(false) : setPanelOpen(false)} onError={setNotice} />}
        </> :
          <div className="chat-placeholder">
            <Empty icon={MessageCircle} title={copy.yourConversations}>{defaultChat ?
              <Link className="secondary" to={'/chat/' + defaultChat}>{copy.openLatest}</Link> :
              <button className="primary" onClick={() => setModal('directory')}>{copy.newConversation}</button>}
            </Empty>
          </div>}
      </> : page === 'files' ? <FilesPage items={allFiles} connected={connected} onError={setNotice} /> :
        <Settings user={user} dark={dark} onTheme={toggleTheme} onSignOut={signOut} />}
    </main>
    {notice && <div className="toast" role="alert"><span>{notice}</span><IconButton icon={X} label={copy.dismissNotification} onClick={() => setNotice('')} /></div>}
    {modal === 'directory' && <Directory onClose={() => setModal('')} onOpen={id => {
      setModal('')
      navigate('/chat/' + id)
    }} />}
    {modal === 'demo' && <DemoControls key={selected?.id ?? 'no-chat'} state={state} conversation={selected} onError={setNotice} onClose={() => setModal('')} />}
  </div>
}

function ChatEntry() {
  const state = useDemo()
  if (!state.user) return <Navigate to="/login" replace />
  const latest = state.conversations[0]?.id
  return <Navigate to={latest && window.matchMedia('(min-width: 761px)').matches ? '/chat/' + latest : '/chat'} replace />
}

export function App() {
  const [dark, setDark] = useState(initialTheme)
  const state = useDemo()
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    try { localStorage.setItem('securechat-theme', dark ? 'dark' : 'light') } catch { /* Storage is optional. */ }
  }, [dark])
  const theme = { dark, toggleTheme: () => setDark(value => !value) }
  const location = useLocation()
  const auth = (register = false) => state.user && !location.state?.returnTo ?
    <Navigate to="/open" replace /> : <Auth key={register ? 'register' : 'login'} register={register} {...theme} />
  return <Routes>
    <Route path="/" element={<Navigate to={state.user ? '/open' : '/login'} replace />} />
    <Route path="/login" element={auth()} />
    <Route path="/register" element={auth(true)} />
    <Route path="/open" element={<ChatEntry />} />
    <Route path="*" element={state.user || /^\/(chat|files|settings)(\/|$)/.test(location.pathname) ?
      <Workspace {...theme} /> : <NotFound />} />
  </Routes>
}
