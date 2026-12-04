import { Router } from 'express'
import mongoose from 'mongoose'
import { authenticate } from '../middleware/authenticate.js'
import Workspace from '../models/Workspace.js'

const router = Router()
const allowedWidgetTypes = new Set(['revenueChart', 'userAnalytics', 'transactionTable', 'activityFeed', 'notes', 'taskChecklist'])
const allowedStatuses = new Set(['active', 'paused', 'syncing'])
const allowedSizes = new Set(['medium', 'wide'])

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function validObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function sanitizeTabs(tabs) {
  if (!Array.isArray(tabs) || tabs.length < 1 || tabs.length > 10) return null
  const tabIds = new Set()
  const sanitized = []

  for (const tab of tabs) {
    if (!validObject(tab) || typeof tab.id !== 'string' || tab.id.length > 80 || tab.id.length < 1) return null
    if (typeof tab.name !== 'string' || tab.name.trim().length < 1 || tab.name.trim().length > 50) return null
    if (tabIds.has(tab.id) || !Array.isArray(tab.widgets) || tab.widgets.length > 24) return null
    tabIds.add(tab.id)

    const widgetIds = new Set()
    const widgets = []
    for (const widget of tab.widgets) {
      if (!validObject(widget) || typeof widget.id !== 'string' || widget.id.length < 1 || widget.id.length > 80) return null
      if (widgetIds.has(widget.id) || !allowedWidgetTypes.has(widget.type)) return null
      if (typeof widget.title !== 'string' || widget.title.trim().length < 1 || widget.title.trim().length > 80) return null
      if (!allowedSizes.has(widget.size) || !Number.isInteger(widget.position) || widget.position < 0) return null
      if (!validObject(widget.settings) || !validObject(widget.filters)) return null
      widgetIds.add(widget.id)
      widgets.push({
        id: widget.id,
        type: widget.type,
        title: widget.title.trim(),
        size: widget.size,
        position: widget.position,
        settings: widget.settings,
        filters: widget.filters,
      })
    }

    sanitized.push({ id: tab.id, name: tab.name.trim(), widgets })
  }

  return sanitized
}

async function findOwnedWorkspace(request) {
  if (!mongoose.isValidObjectId(request.params.workspaceId)) return null
  return Workspace.findOne({ _id: request.params.workspaceId, owner: request.userId })
}

router.use(authenticate)

router.get('/', async (request, response) => {
  const query = typeof request.query.q === 'string' ? request.query.q.trim().slice(0, 80) : ''
  const filter = { owner: request.userId }
  if (query) filter.name = { $regex: escapeRegex(query), $options: 'i' }
  const workspaces = await Workspace.find(filter).sort({ updatedAt: -1 }).lean()
  response.json({ workspaces })
})

router.post('/', async (request, response) => {
  const name = typeof request.body.name === 'string' ? request.body.name.trim() : 'Untitled workspace'
  if (name.length < 1 || name.length > 80) {
    response.status(400).json({ error: 'Workspace name must be between 1 and 80 characters.' })
    return
  }

  const workspace = await Workspace.create({
    owner: request.userId,
    name,
    activeTabId: 'overview',
    tabs: [{ id: 'overview', name: 'Overview', widgets: [] }],
  })
  response.status(201).json({ workspace })
})

router.get('/:workspaceId', async (request, response) => {
  const workspace = await findOwnedWorkspace(request)
  if (!workspace) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  response.json({ workspace })
})

router.patch('/:workspaceId', async (request, response) => {
  const workspace = await findOwnedWorkspace(request)
  if (!workspace) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }

  const body = request.body
  const allowedFields = new Set(['name', 'status', 'tabs', 'activeTabId'])
  if (!validObject(body) || Object.keys(body).length === 0 || Object.keys(body).some((key) => !allowedFields.has(key))) {
    response.status(400).json({ error: 'Provide valid workspace fields to update.' })
    return
  }

  if ('name' in body) {
    if (typeof body.name !== 'string' || body.name.trim().length < 1 || body.name.trim().length > 80) {
      response.status(400).json({ error: 'Workspace name must be between 1 and 80 characters.' })
      return
    }
    workspace.name = body.name.trim()
  }

  if ('status' in body) {
    if (!allowedStatuses.has(body.status)) {
      response.status(400).json({ error: 'Choose a valid workflow status.' })
      return
    }
    workspace.status = body.status
  }

  if ('tabs' in body) {
    const tabs = sanitizeTabs(body.tabs)
    if (!tabs) {
      response.status(400).json({ error: 'Dashboard tabs or widgets are invalid.' })
      return
    }
    workspace.tabs = tabs
  }

  if ('activeTabId' in body) {
    if (typeof body.activeTabId !== 'string') {
      response.status(400).json({ error: 'Choose a valid active tab.' })
      return
    }
    workspace.activeTabId = body.activeTabId
  }

  if (!workspace.tabs.some((tab) => tab.id === workspace.activeTabId)) {
    response.status(400).json({ error: 'The active tab must exist in the workspace.' })
    return
  }

  await workspace.save()
  response.json({ workspace })
})

router.delete('/:workspaceId', async (request, response) => {
  const workspace = await findOwnedWorkspace(request)
  if (!workspace) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  await workspace.deleteOne()
  response.status(204).end()
})

export default router