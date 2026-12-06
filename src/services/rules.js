import { copy } from '../content/en.js'
export const MESSAGE_LIMIT = 4000
export const FILE_LIMIT = 100_000_000
export const STORAGE_TTL = 7 * 24 * 60 * 60 * 1000
const executables = /\.(exe|bat|cmd|msi|msp|scr|ps1|psm1|com|pif|cpl|dll|vbs|vbe|js|jse|wsf|wsh|hta|lnk|reg|sh|app|apk|jar)$/i
const username = /^[a-z0-9_-]{3,32}$/i
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const demoCredentials = { identifier: 'alex', password: 'DemoPass123' }
export const passwordValid = value => value.length >= 8 && /[A-Z]/.test(value) && /[a-z]/.test(value) && /\d/.test(value)

export function validateRegistration(form) {
  const errors = {}
  if (!username.test(form.username.trim())) errors.username = copy.invalidUsername
  if (!form.displayName.trim()) errors.displayName = copy.missingDisplayName
  if (!email.test(form.email.trim())) errors.email = copy.invalidEmail
  if (!passwordValid(form.password)) errors.password = copy.weakPassword
  if (!form.confirm || form.confirm !== form.password) errors.confirm = copy.mismatchedPassword
  return errors
}

export function validateFile(file) {
  if (file.size > FILE_LIMIT) return copy.fileTooLarge
  if (executables.test(file.name.replace(/[.\s]+$/, ''))) return copy.fileTypeBlocked
  return ''
}

export function validateMessage(text) {
  if (!text.trim()) return copy.missingMessage
  if (text.length > MESSAGE_LIMIT) return copy.messageTooLong
  return ''
}

export function createLimiter(capacity, refillPerSecond) {
  let tokens = capacity
  let last = Date.now()
  return () => {
    const now = Date.now()
    tokens = Math.min(capacity, tokens + (now - last) * refillPerSecond / 1000)
    last = now
    if (tokens < 1) return Math.ceil((1 - tokens) / refillPerSecond)
    tokens -= 1
    return 0
  }
}

