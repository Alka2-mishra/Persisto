import jwt from 'jsonwebtoken'

export function authenticate(request, response, next) {
  const authorization = request.get('authorization') ?? ''
  const [scheme, token] = authorization.split(' ')
  const cookieToken = request.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith('persisto_access='))?.slice('persisto_access='.length)
  const accessToken = cookieToken ? decodeURIComponent(cookieToken) : (scheme === 'Bearer' ? token : null)

  if (!accessToken) {
    response.status(401).json({ error: 'Authentication required.' })
    return
  }

  if (!process.env.JWT_SECRET) {
    response.status(503).json({ error: 'Authentication is not configured.' })
    return
  }

  try {
    const payload = jwt.verify(accessToken, process.env.JWT_SECRET, { algorithms: ['HS256'], issuer: 'persisto' })
    request.userId = payload.sub
    next()
  } catch {
    response.status(401).json({ error: 'Authentication token is invalid or expired.' })
  }
}
