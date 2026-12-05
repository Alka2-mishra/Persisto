import express from 'express'
import cors from 'cors'
import { errorHandler, notFoundHandler } from './middleware/error-handler.js'
import authRouter from './routes/auth.js'
import healthRouter from './routes/health.js'
import workspaceRouter from './routes/workspaces.js'

const app = express()
const allowedOrigins = (process.env.CORS_ORIGINS ?? '')
	.split(',')
	.map((origin) => origin.trim())
	.filter(Boolean)

app.use(cors({
	origin(origin, callback) {
		if (!origin) return callback(null, true)
		return callback(null, allowedOrigins.includes(origin))
	},
	credentials: true,
}))
app.use(express.json())
app.use((request, response, next) => {
	if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.get('origin')) {
		if (!allowedOrigins.includes(request.get('origin'))) {
			response.status(403).json({ error: 'Request origin is not allowed.' })
			return
		}
	}
	next()
})
app.use('/api/auth', authRouter)
app.use('/api/health', healthRouter)
app.use('/api/workspaces', workspaceRouter)
app.use(notFoundHandler)
app.use(errorHandler)

export default app
