import dotenv from 'dotenv'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) })

const [{ default: app }, { connectDatabase }, { configureWorkspaceSockets }] = await Promise.all([
  import('./app.js'),
  import('./config/database.js'),
  import('./realtime/workspaceSockets.js'),
])

const port = Number(process.env.PORT ?? 3000)
const httpServer = createServer(app)
configureWorkspaceSockets(httpServer, app)

httpServer.listen(port, () => {
  console.info(`Persisto API listening on http://localhost:${port}`)
})

connectDatabase().catch((error) => {
  console.error('MongoDB connection failed:', error.message)
})
