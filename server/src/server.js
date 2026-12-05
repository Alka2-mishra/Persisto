import dotenv from 'dotenv'
import { fileURLToPath } from 'node:url'

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) })

const [{ default: app }, { connectDatabase }] = await Promise.all([
  import('./app.js'),
  import('./config/database.js'),
])

const port = Number(process.env.PORT ?? 3000)

app.listen(port, () => {
  console.info(`Persisto API listening on http://localhost:${port}`)
})

connectDatabase().catch((error) => {
  console.error('MongoDB connection failed:', error.message)
})
