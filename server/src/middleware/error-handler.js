export function notFoundHandler(request, response, next) {
  const error = new Error(`Route not found: ${request.method} ${request.originalUrl}`)
  error.statusCode = 404
  next(error)
}

export function errorHandler(error, request, response, next) {
  const statusCode = error.statusCode ?? error.status ?? (error.code === 11000 ? 409 : error.name === 'ValidationError' ? 400 : 500)

  if (response.headersSent) {
    next(error)
    return
  }

  response.status(statusCode).json({
    error: statusCode === 500 ? 'Internal server error' : statusCode === 409 ? 'An account with that email already exists.' : error.message,
  })
}
