export function notFoundHandler(request, response, next) {
  const error = new Error(`Route not found: ${request.method} ${request.originalUrl}`)
  error.statusCode = 404
  next(error)
}

export function errorHandler(error, request, response, next) {
  const statusCode = error.statusCode ?? 500

  if (response.headersSent) {
    next(error)
    return
  }

  response.status(statusCode).json({
    error: statusCode === 500 ? 'Internal server error' : error.message,
  })
}