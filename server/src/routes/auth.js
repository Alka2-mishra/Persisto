import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { Router } from 'express'
import jwt from 'jsonwebtoken'
import User from '../models/User.js'
import { authenticate } from '../middleware/authenticate.js'
import { createDemoWorkspace } from '../seed/demo-workspace.js'

const router = Router()
const scrypt = promisify(scryptCallback)

async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const derived = await scrypt(password, salt, 64)
  return `${salt}:${derived.toString('hex')}`
}

async function verifyPassword(password, storedHash) {
  const [salt, key] = storedHash.split(':')
  const expected = Buffer.from(key, 'hex')
  const actual = await scrypt(password, salt, expected.length)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

function createToken(userId) {
  if (!process.env.JWT_SECRET) {
    const error = new Error('Authentication is not configured. Set JWT_SECRET in server/.env.')
    error.statusCode = 503
    throw error
  }

  return jwt.sign({ sub: userId }, process.env.JWT_SECRET, { expiresIn: '7d' })
}

function serializeUser(user) {
  return { id: user.id, email: user.email, displayName: user.displayName }
}

router.post('/register', async (request, response) => {
  const email = typeof request.body.email === 'string' ? request.body.email.trim().toLowerCase() : ''
  const displayName = typeof request.body.displayName === 'string' ? request.body.displayName.trim() : ''
  const password = typeof request.body.password === 'string' ? request.body.password : ''

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    response.status(400).json({ error: 'Enter a valid email address.' })
    return
  }
  if (displayName.length < 1 || displayName.length > 60) {
    response.status(400).json({ error: 'Name must be between 1 and 60 characters.' })
    return
  }
  if (password.length < 8 || password.length > 128) {
    response.status(400).json({ error: 'Password must be between 8 and 128 characters.' })
    return
  }

  if (await User.exists({ email })) {
    response.status(409).json({ error: 'An account with that email already exists.' })
    return
  }

  const user = await User.create({ email, displayName, passwordHash: await hashPassword(password) })
  await createDemoWorkspace(user.id)
  response.status(201).json({ token: createToken(user.id), user: serializeUser(user) })
})

router.post('/login', async (request, response) => {
  const email = typeof request.body.email === 'string' ? request.body.email.trim().toLowerCase() : ''
  const password = typeof request.body.password === 'string' ? request.body.password : ''
  const user = await User.findOne({ email }).select('+passwordHash')

  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    response.status(401).json({ error: 'Email or password is incorrect.' })
    return
  }

  response.json({ token: createToken(user.id), user: serializeUser(user) })
})

router.get('/me', authenticate, async (request, response) => {
  const user = await User.findById(request.userId)
  if (!user) {
    response.status(401).json({ error: 'Account no longer exists.' })
    return
  }
  response.json({ user: serializeUser(user) })
})

export default router