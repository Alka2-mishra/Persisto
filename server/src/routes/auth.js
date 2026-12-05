import { createHash, randomBytes } from 'node:crypto'
import { Router } from 'express'
import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import User from '../models/User.js'
import RefreshToken from '../models/RefreshToken.js'
import { authenticate } from '../middleware/authenticate.js'
import { createDemoWorkspace } from '../seed/demo-workspace.js'

const router = Router()
const ACCESS_COOKIE = 'persisto_access'
const REFRESH_COOKIE = 'persisto_refresh'
const accessTtlMs = 15 * 60 * 1000
const refreshTtlMs = 30 * 24 * 60 * 60 * 1000
const production = process.env.NODE_ENV === 'production'
const sameSite = process.env.COOKIE_SAME_SITE ?? 'lax'
const secure = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : production
const cookieOptions = { httpOnly: true, secure, sameSite, path: '/' }

function setSessionCookies(response, userId, refreshToken) {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    const error = new Error('Authentication is not configured. Set a JWT_SECRET of at least 32 characters.')
    error.statusCode = 503
    throw error
  }
  const accessToken = jwt.sign({ sub: userId }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '15m', issuer: 'persisto' })
  response.cookie(ACCESS_COOKIE, accessToken, { ...cookieOptions, maxAge: accessTtlMs })
  response.cookie(REFRESH_COOKIE, refreshToken, { ...cookieOptions, path: '/api/auth', maxAge: refreshTtlMs })
}

function clearSessionCookies(response) {
  response.clearCookie(ACCESS_COOKIE, cookieOptions)
  response.clearCookie(REFRESH_COOKIE, { ...cookieOptions, path: '/api/auth' })
}

function readCookie(request, name) {
  const prefix = `${name}=`
  const part = request.headers.cookie?.split(';').map((item) => item.trim()).find((item) => item.startsWith(prefix))
  return part ? decodeURIComponent(part.slice(prefix.length)) : null
}

function readAccessToken(request) {
  const authorization = request.get('authorization') ?? ''
  const [scheme, token] = authorization.split(' ')
  return readCookie(request, ACCESS_COOKIE) ?? (scheme === 'Bearer' ? token : null)
}

function hashToken(token) { return createHash('sha256').update(token).digest('hex') }
function serializeUser(user) { return { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt, updatedAt: user.updatedAt } }
function validEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 }
function ensureConfigured() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    const error = new Error('Authentication is not configured. Set a JWT_SECRET of at least 32 characters.')
    error.statusCode = 503
    throw error
  }
}

// Simple per-process limiter. Use a shared store when running multiple API instances.
const attempts = new Map()
function rateLimit(request, response, next) {
  const now = Date.now()
  if (attempts.size > 2000) {
    for (const [key, value] of attempts) if (value.resetAt <= now) attempts.delete(key)
  }
  const key = `${request.ip}:${request.baseUrl}${request.path}`
  const record = attempts.get(key)
  if (!record || record.resetAt <= now) attempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 })
  else if (++record.count > 10) {
    response.set('Retry-After', String(Math.ceil((record.resetAt - now) / 1000)))
    response.status(429).json({ error: 'Too many authentication attempts. Please try again later.' })
    return
  }
  next()
}

router.post('/register', rateLimit, async (request, response) => {
  ensureConfigured()
  const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : ''
  const name = typeof request.body?.name === 'string' ? request.body.name.trim() : (typeof request.body?.displayName === 'string' ? request.body.displayName.trim() : '')
  const password = typeof request.body?.password === 'string' ? request.body.password : ''
  if (!validEmail(email)) return response.status(400).json({ error: 'Enter a valid email address.' })
  if (name.length < 1 || name.length > 60) return response.status(400).json({ error: 'Name must be between 1 and 60 characters.' })
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) return response.status(400).json({ error: 'Password must be at least 8 characters and no more than 72 bytes.' })
  if (await User.exists({ email })) return response.status(409).json({ error: 'An account with that email already exists.' })
  const user = await User.create({ email, name, passwordHash: await bcrypt.hash(password, 12) })
  await createDemoWorkspace(user.id)
  const refreshToken = randomBytes(48).toString('base64url')
  await RefreshToken.create({ user: user.id, tokenHash: hashToken(refreshToken), expiresAt: new Date(Date.now() + refreshTtlMs) })
  setSessionCookies(response, user.id, refreshToken)
  return response.status(201).json({ user: serializeUser(user) })
})

router.post('/login', rateLimit, async (request, response) => {
  ensureConfigured()
  const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : ''
  const password = typeof request.body?.password === 'string' ? request.body.password : ''
  const user = await User.findOne({ email }).select('+passwordHash')
  const validPassword = user ? await bcrypt.compare(password, user.passwordHash) : await bcrypt.compare(password || 'invalid-password', '$2a$12$C6UzMDM.H6dfI/f/IKcEe.4xB8QaX7I3/lK7KhmY0JZY4JdRZk4dK')
  if (!user || !validPassword) return response.status(401).json({ error: 'Email or password is incorrect.' })
  const refreshToken = randomBytes(48).toString('base64url')
  await RefreshToken.create({ user: user.id, tokenHash: hashToken(refreshToken), expiresAt: new Date(Date.now() + refreshTtlMs) })
  setSessionCookies(response, user.id, refreshToken)
  return response.json({ user: serializeUser(user) })
})

router.post('/refresh', rateLimit, async (request, response) => {
  ensureConfigured()
  const rawToken = readCookie(request, REFRESH_COOKIE)
  if (!rawToken) return response.status(401).json({ error: 'Refresh session is missing or expired.' })
  const replacement = randomBytes(48).toString('base64url')
  const current = await RefreshToken.findOneAndUpdate(
    { tokenHash: hashToken(rawToken), expiresAt: { $gt: new Date() } },
    { $set: { tokenHash: hashToken(replacement), expiresAt: new Date(Date.now() + refreshTtlMs) } },
    { returnDocument: 'after' },
  )
  if (!current) { clearSessionCookies(response); return response.status(401).json({ error: 'Refresh session is invalid or expired.' }) }
  setSessionCookies(response, current.user.toString(), replacement)
  return response.json({ ok: true })
})

router.get('/session', async (request, response) => {
  const accessToken = readAccessToken(request)
  if (accessToken) {
    try {
      const payload = jwt.verify(accessToken, process.env.JWT_SECRET, { algorithms: ['HS256'], issuer: 'persisto' })
      const user = await User.findById(payload.sub)
      if (user) return response.json({ user: serializeUser(user) })
    } catch {
      // An expired or invalid access cookie can still have a valid refresh cookie.
    }
  }

  const rawToken = readCookie(request, REFRESH_COOKIE)
  if (!rawToken) return response.json({ user: null })
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    const error = new Error('Authentication is not configured. Set a JWT_SECRET of at least 32 characters.')
    error.statusCode = 503
    throw error
  }
  const replacement = randomBytes(48).toString('base64url')
  const current = await RefreshToken.findOneAndUpdate(
    { tokenHash: hashToken(rawToken), expiresAt: { $gt: new Date() } },
    { $set: { tokenHash: hashToken(replacement), expiresAt: new Date(Date.now() + refreshTtlMs) } },
    { returnDocument: 'after' },
  )
  if (!current) {
    clearSessionCookies(response)
    return response.json({ user: null })
  }
  setSessionCookies(response, current.user.toString(), replacement)
  const user = await User.findById(current.user)
  if (!user) {
    clearSessionCookies(response)
    return response.json({ user: null })
  }
  return response.json({ user: serializeUser(user) })
})

router.post('/logout', async (request, response) => {
  const rawToken = readCookie(request, REFRESH_COOKIE)
  if (rawToken) await RefreshToken.deleteOne({ tokenHash: hashToken(rawToken) })
  clearSessionCookies(response)
  return response.status(204).end()
})

router.get('/me', authenticate, async (request, response) => {
  const user = await User.findById(request.userId)
  if (!user) return response.status(401).json({ error: 'Account no longer exists.' })
  return response.json({ user: serializeUser(user) })
})

export default router
