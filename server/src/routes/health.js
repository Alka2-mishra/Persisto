import { Router } from 'express'
import mongoose from 'mongoose'

const router = Router()

router.get('/', (request, response) => {
  const databaseState = mongoose.connection.readyState

  response.json({
    status: 'ok',
    service: 'persisto-api',
    database: {
      configured: Boolean(process.env.MONGODB_URI),
      state: ['disconnected', 'connected', 'connecting', 'disconnecting'][databaseState],
    },
  })
})

export default router