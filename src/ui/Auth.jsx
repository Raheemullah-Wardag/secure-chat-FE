import React, { useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Check, FileText, MessageCircle, Moon, Sun, Zap } from 'lucide-react'
import { motion } from 'motion/react'
import { Brand, Field, IconButton, useDemo } from './common.jsx'
import { service } from '../services/mock.js'
import { copy } from '../content/en.js'

const blank = { identifier: '', username: '', displayName: '', email: '', password: '', confirm: '' }

export function Auth({ register = false, dark, toggleTheme }) {
  const { user, notice } = useDemo()
  const location = useLocation()
  const [form, setForm] = useState(blank)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  if (user) return <Navigate to={location.state?.returnTo ?? '/chat'} replace />

  const field = (name, props = {}) => ({
    name, value: form[name], error: errors[name],
    onChange: event => {
      setForm({ ...form, [name]: event.target.value })
      setErrors({ ...errors, [name]: '' })
      setError('')
    }, ...props,
  })
  async function submit(event) {
    event?.preventDefault()
    setError('')
    setErrors({})
    if (!register && (!form.identifier.trim() || !form.password)) {
      setErrors({ identifier: !form.identifier.trim() ? copy.missingIdentifier : '', password: !form.password ? copy.missingPassword : '' })
      return
    }
    setPending(true)
    try {
      if (register) setErrors(await service.auth.register(form))
      else await service.auth.login(form.identifier, form.password)
    } catch (failure) { setError(failure.message) }
    finally { setPending(false) }
  }
  return <main className="auth-layout">
    <section className="auth-art" aria-label={copy.about}>
      <Brand />
      <div className="auth-art-content">
        <div className="art-scene" aria-hidden="true">
          <div className="art-orbit outer" /><div className="art-orbit inner" />
          <div className="art-chip chat"><MessageCircle size={26} /></div>
          <div className="art-chip doc"><FileText size={25} /></div>
          <div className="art-chip pulse"><Zap size={18} /></div>
          <div className="art-card"><span className="art-file"><FileText size={23} /></span><div><i /><i /></div><span className="art-check"><Check size={17} /></span></div>
        </div>
        <h1>{copy.artHeadingFirst}<br /><span>{copy.artHeadingSecond}</span></h1>
        <p>{copy.artDescription}</p>
      </div>
      <div className="art-footer"><span />{' ' + copy.frontendDemo}</div>
    </section>
    <section className="auth-area">
      <div className="auth-top"><span className="mobile-brand"><Brand /></span>
        <IconButton icon={dark ? Sun : Moon} label={dark ? copy.themeLight : copy.themeDark} onClick={toggleTheme} />
      </div>
      <motion.div className="auth-form-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <p className="eyebrow">{copy.brand}</p>
        <h2>{register ? copy.createAccount : copy.welcomeBack}</h2>
        <p className="muted">{register ? copy.createAccountDescription : copy.welcomeDescription}</p>
        {notice === 'expired' && <div className="callout" role="alert">{copy.expired}</div>}
        {error && <div className="callout danger" role="alert">{error}</div>}
        <form className="auth-form" noValidate onSubmit={submit}>
          {register ? <>
            <div className="form-pair"><Field label={copy.username} {...field('username', { autoComplete: 'username', maxLength: 32 })} />
            <Field label={copy.displayName} {...field('displayName', { autoComplete: 'name', maxLength: 80 })} /></div>
            <Field label={copy.email} {...field('email', { type: 'email', autoComplete: 'email', maxLength: 254 })} />
          </> : <Field label={copy.usernameOrEmail} {...field('identifier', { autoComplete: 'username', maxLength: 254 })} />}
          <Field label={copy.password} {...field('password', {
          type: 'password', autoComplete: register ? 'new-password' : 'current-password', hint: register ? copy.passwordHint : undefined, maxLength: 72,
          })} />
          {register && <Field label={copy.confirmPassword} {...field('confirm', { type: 'password', autoComplete: 'new-password', maxLength: 72 })} />}
          <button className="primary" disabled={pending} type="submit">{pending ? copy.pleaseWait : register ? copy.createAccount : copy.signIn}</button>
        </form>
        <p className="auth-switch">{register ? copy.alreadyRegistered : copy.newUser}{' '}
          <Link to={register ? '/login' : '/register'} state={location.state}>{register ? copy.signIn : copy.createAccount}</Link>
        </p>
        <p className="auth-footnote">{copy.sampleCredentials}</p>
      </motion.div>
    </section>
  </main>
}
