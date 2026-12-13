import { copy } from '../content/en.js'
import React, { useEffect, useRef, useSyncExternalStore } from 'react'
import { Cloud, Download, File, FileArchive, FileText, Shield, X, Zap } from 'lucide-react'
import { service } from '../services/mock.js'

export const useDemo = () => useSyncExternalStore(service.subscribe, service.snapshot)
export const formatTime = at => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(at)
export const formatDate = at => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(at)
export const formatSize = bytes => {
  if (bytes < 1000) return Math.round(bytes) + ' B'
  if (bytes < 1_000_000) return (bytes / 1000).toFixed(1) + ' KB'
  return (bytes / 1_000_000).toFixed(1) + ' MB'
}

export function Brand({ compact = false }) {
  return <span className="brand"><span className="logomark"><Shield size={20} fill="none" strokeWidth={2.4} /></span>{!compact && copy.brand}</span>
}

export function IconButton({ icon: Icon, label, className = '', ...rest }) {
  return <button type="button" className={'icon-button ' + className} title={label} aria-label={label} {...rest}><Icon size={19} strokeWidth={1.85} /></button>
}

export function Avatar({ name, color = 'blue', online, size = 'normal' }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0].toUpperCase()).join('')
  return <span aria-hidden="true" className={'avatar ' + color + ' ' + size}>
    {initials}
    {online != null && <span className={'presence-dot ' + (online ? 'online' : '')} />}
  </span>
}

export function Field({ label, error, hint, ...props }) {
  const id = React.useId()
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <input id={id} {...props} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? id + '-help' : undefined} />
    {(error || hint) && <small id={id + '-help'} className={error ? 'error-text' : 'muted'}>{error || hint}</small>}
  </div>
}

export function Modal({ title, children, onClose, drawer = false }) {
  const ref = useRef(null)
  const id = React.useId()
  useEffect(() => {
    const dialog = ref.current
    const trigger = document.activeElement
    if (!dialog.open) dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
      if (trigger?.isConnected) trigger.focus()
    }
  }, [])
  return <dialog ref={ref} className={drawer ? 'modal drawer' : 'modal'} aria-labelledby={id}
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === ref.current) onClose() }}>
    <div className="modal-inner">
      <header className="modal-header"><h2 id={id}>{title}</h2><IconButton icon={X} label={copy.closeDialog} onClick={onClose} /></header>
      {children}
    </div>
  </dialog>
}

export function Empty({ icon: Icon, title, children }) {
  return <div className="empty"><span><Icon size={24} strokeWidth={1.8} /></span><h3>{title}</h3>{children && <div className="muted">{children}</div>}</div>
}

function fileIcon(name) {
  if (/\.(zip|rar|7z)$/i.test(name)) return FileArchive
  if (/\.(txt|pdf|docx?|md)$/i.test(name)) return FileText
  return File
}

export function FileCard({ file, compact = false, onError, connected = true }) {
  if (!file) return null
  const Icon = fileIcon(file.name)
  const Route = file.route === 'Direct' ? Zap : Cloud
  const expires = file.expiresAt && file.expiresAt <= Date.now()
  const status = expires ? 'Expired' : file.state
  async function download() {
    try {
      const { blob, name } = await service.transfers.download(file.id)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      document.body.append(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) { onError(error.message) }
  }
  return <div className={'file-card ' + (compact ? 'compact' : '')}>
    <div className="file-row">
      <span className={'file-icon ' + (file.route === 'Stored' ? 'stored' : '')}><Icon size={19} /></span>
      <div className="file-info">
        <strong title={file.name}>{file.name}</strong>
        <div className="file-meta"><span>{formatSize(file.size)}</span><span className="file-route"><Route size={12} />{copy.transferRoutes[file.route]}</span></div>
      </div>
      {file.available && !expires && <IconButton icon={Download} label={(copy.download + ' ') + file.name} disabled={!connected} onClick={download} />}
    </div>
    <div className="file-state">
      <span className={status === 'Failed' || status === 'Expired' ? 'error-text' : status === 'Completed' ? 'success-text' : 'muted'}>
        {status === 'Expired' ? copy.fileExpired : status === 'Completed' && file.route === 'Stored' ? copy.available : copy.transferStates[status]}
      </span>
      {status === 'Transferring' && <span className="muted">{file.progress}% · {formatSize(file.speed)}/s</span>}
      {status === 'Failed' && <button type="button" className="text-button" disabled={!connected} onClick={async () => {
        try { await service.transfers.retry(file.id) } catch (error) { onError(error.message) }
      }}>{copy.retry}</button>}
    </div>
    {status === 'Transferring' && <div className="transfer-line">
      <progress value={file.progress} max={100} aria-label={(copy.transferProgress + ' ') + file.name} />
      <button type="button" className="text-button" onClick={() => service.transfers.cancel(file.id)}>{copy.cancel}</button>
    </div>}
    {status === 'Failed' && file.error && <small className="error-text">{file.error}</small>}
    {file.fallback && <small className="muted">{copy.transferFallback}</small>}
    {status === 'Completed' && file.expiresAt && <small className="muted" title={new Date(file.expiresAt).toLocaleString()}>{copy.expires + ' '}{formatDate(file.expiresAt)}{' ' + copy.expiresAtConnector + ' '}{formatTime(file.expiresAt)}</small>}
  </div>
}
