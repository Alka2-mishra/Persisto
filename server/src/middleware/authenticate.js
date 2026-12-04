import jwt from 'jsonwebtoken'

export function authenticate(request, response, next) {
  const authorization = request.get('authorization') ?? ''
  const [scheme, token] = authorization.split(' ')

  if (scheme !== 'Bearer' || !token) {
    response.status(401).json({ error: 'Authentication required.' })
    return
  }

  if (!process.env.JWT_SECRET) {
    response.status(503).json({ error: 'Authentication is not configured.' })
    return
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET)
    request.userId = payload.sub
    next()
  } catch {
    response.status(401).json({ error: 'Authentication token is invalid or expired.' })
  }
}