import { Router } from 'express'
import mongoose from 'mongoose'
import { randomUUID } from 'node:crypto'
import { authenticate } from '../middleware/authenticate.js'
import Workspace from '../models/Workspace.js'
import WorkspaceSnapshot from '../models/WorkspaceSnapshot.js'
import User from '../models/User.js'
import { applyWorkspaceChanges, threeWayMergeWorkspace, workspaceChangedPaths } from '../../../shared/workspaceMerge.js'
import { normalizeWorkspaceState, reconstructWorkspaceState } from '../../../shared/workspaceState.js'

const router = Router()
const allowedWidgetTypes = new Set(['revenueChart', 'userAnalytics', 'transactionTable', 'activityFeed', 'notes', 'taskChecklist'])
const allowedStatuses = new Set(['active', 'paused', 'syncing'])
const allowedSizes = new Set(['medium', 'wide'])
const allowedOperationTypes = new Set(['workspace.update', 'capture.update'])

function validCaptureState(state, workspaceId) {
  if (!validObject(state) || state.schemaVersion !== 1 || typeof state.stateId !== 'string' || state.stateId.length > 100) return false
  if (typeof state.capturedAt !== 'string' || !Number.isFinite(Date.parse(state.capturedAt))) return false
  const saved = state.workspace
  const ui = state.ui
  if (!validObject(saved) || saved.id !== workspaceId || typeof saved.name !== 'string' || !allowedStatuses.has(saved.status)) return false
  if (!Array.isArray(saved.tabOrder) || saved.tabOrder.length < 1 || saved.tabOrder.length > 10 || new Set(saved.tabOrder).size !== saved.tabOrder.length) return false
  if (!validObject(saved.tabsById) || !validObject(saved.widgetsById) || !saved.tabsById[saved.activeTabId]) return false
  const referencedWidgets = new Set()
  for (const tabId of saved.tabOrder) {
    const tab = saved.tabsById[tabId]
    if (!validObject(tab) || tab.id !== tabId || typeof tab.name !== 'string' || !Array.isArray(tab.widgetIds) || tab.widgetIds.length > 24) return false
    if (new Set(tab.widgetIds).size !== tab.widgetIds.length) return false
    for (const widgetId of tab.widgetIds) {
      const widget = saved.widgetsById[widgetId]
      if (!validObject(widget) || typeof widget.sourceId !== 'string' || widget.tabId !== tabId || !allowedWidgetTypes.has(widget.type)) return false
      if (!allowedSizes.has(widget.size) || !Number.isInteger(widget.position) || widget.position < 0 || !validObject(widget.settings) || !validObject(widget.filters)) return false
      referencedWidgets.add(widgetId)
    }
  }
  if (referencedWidgets.size !== Object.keys(saved.widgetsById).length) return false
  if (!validObject(ui) || ui.activeWorkspaceId !== workspaceId || typeof ui.searchQuery !== 'string' || ui.searchQuery.length > 500) return false
  if (typeof ui.sidebarOpen !== 'boolean' || !Array.isArray(ui.selectedWidgetIds) || ui.selectedWidgetIds.some((id) => !referencedWidgets.has(id))) return false
  if (!validObject(ui.scrollPositions) || Object.values(ui.scrollPositions).some((position) => !Number.isFinite(position) || position < 0)) return false
  return true
}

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
      const settings = widget.settings === undefined ? {} : widget.settings
      const filters = widget.filters === undefined ? {} : widget.filters
      if (!validObject(settings) || !validObject(filters)) return null
      widgetIds.add(widget.id)
      widgets.push({
        id: widget.id,
        type: widget.type,
        title: widget.title.trim(),
        size: widget.size,
        position: widget.position,
        settings,
        filters,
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

function publicWorkspace(workspace) {
  return {
    _id: String(workspace._id),
    name: workspace.name,
    status: workspace.status,
    tabs: workspace.tabs,
    activeTabId: workspace.activeTabId,
    syncVersion: workspace.syncVersion,
    updatedAt: workspace.updatedAt,
  }
}

export async function recordWorkspaceSnapshot(workspace, ownerId, operation = {}) {
  const workspaceId = String(workspace._id)
  const version = workspace.syncVersion ?? 0
  const snapshotId = `${workspaceId}:${version}`
  const value = typeof workspace.toObject === 'function' ? workspace.toObject() : workspace
  await WorkspaceSnapshot.updateOne(
    { workspaceId, version },
    { $setOnInsert: {
      snapshotId, workspaceId, ownerId, version,
      operationId: operation.operationId ?? null,
      deviceId: operation.deviceId ?? null,
      workspace: {
        _id: workspaceId, name: value.name, status: value.status,
        tabs: value.tabs, activeTabId: value.activeTabId, syncVersion: version,
      },
      captureState: value.captureState ?? null,
    } },
    { upsert: true },
  )
  await WorkspaceSnapshot.deleteMany({ workspaceId, version: { $lt: Math.max(0, version - 49) } })
}

export async function processWorkspaceOperation(workspaceId, ownerId, body) {
  if (!mongoose.isValidObjectId(workspaceId)) return { status: 404, payload: { error: 'Workspace not found.' } }
  if (!validObject(body) || typeof body.operationId !== 'string' || body.operationId.length < 1 || body.operationId.length > 100
    || body.workspaceId !== workspaceId || typeof body.deviceId !== 'string' || body.deviceId.length < 1 || body.deviceId.length > 120
    || !Number.isInteger(body.baseVersion) || body.baseVersion < 0 || !allowedOperationTypes.has(body.operationType)
    || !validObject(body.payload) || !['pending', 'sending'].includes(body.status)
    || typeof body.createdAt !== 'string' || !Number.isFinite(Date.parse(body.createdAt))) {
    return { status: 400, payload: { error: 'Workspace operation is invalid.' } }
  }
  const changes = {}
  let localWorkspace = null
  if (body.operationType === 'workspace.update') {
    const input = body.payload.changes
    const allowedFields = new Set(['name', 'status', 'tabs', 'activeTabId'])
    if (!validObject(input) || Object.keys(input).length === 0 || Object.keys(input).some((key) => !allowedFields.has(key))) {
      return { status: 400, payload: { error: 'Workspace update operation is invalid.' } }
    }
    if ('name' in input) {
      if (typeof input.name !== 'string' || input.name.trim().length < 1 || input.name.trim().length > 80) {
        return { status: 400, payload: { error: 'Workspace name must be between 1 and 80 characters.' } }
      }
      changes.name = input.name.trim()
    }
    if ('status' in input) {
      if (!allowedStatuses.has(input.status)) return { status: 400, payload: { error: 'Choose a valid workflow status.' } }
      changes.status = input.status
    }
    if ('tabs' in input) {
      const tabs = sanitizeTabs(input.tabs)
      if (!tabs) return { status: 400, payload: { error: 'Dashboard tabs or widgets are invalid.' } }
      changes.tabs = tabs
    }
    if ('activeTabId' in input) {
      if (typeof input.activeTabId !== 'string') return { status: 400, payload: { error: 'Choose a valid active tab.' } }
      changes.activeTabId = input.activeTabId
    }
    if (body.payload.baseWorkspace !== undefined) {
      const base = body.payload.baseWorkspace
      if (!validObject(base) || String(base._id) !== workspaceId || !Array.isArray(base.tabs) || !sanitizeTabs(base.tabs)) {
        return { status: 400, payload: { error: 'Workspace operation base state is invalid.' } }
      }
      localWorkspace = applyWorkspaceChanges(base, changes)
    }
  } else {
    if (!validCaptureState(body.payload.state, workspaceId)) return { status: 400, payload: { error: 'Workspace capture state is invalid.' } }
    changes.captureState = body.payload.state
  }

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const workspace = await Workspace.findOne({ _id: workspaceId, owner: ownerId })
    if (!workspace) return { status: 404, payload: { error: 'Workspace not found.' } }
    const priorOperation = workspace.appliedOperations.find((operation) => operation.operationId === body.operationId)
    if (priorOperation) {
      await recordWorkspaceSnapshot(workspace, ownerId, body)
      return { status: 200, payload: { acknowledged: true, version: priorOperation.version, duplicate: true } }
    }
    const currentVersion = workspace.syncVersion ?? 0
    let acceptedChanges = changes
    let effectiveBaseVersion = body.baseVersion
    let changedPaths = body.operationType === 'workspace.update'
      ? workspaceChangedPaths(
        { name: workspace.name, status: workspace.status, tabs: workspace.tabs.map((tab) => tab.toObject()), activeTabId: workspace.activeTabId },
        { name: workspace.name, status: workspace.status, tabs: workspace.tabs.map((tab) => tab.toObject()), activeTabId: workspace.activeTabId, ...changes },
      )
      : ['/captureState']

    if (body.operationType === 'capture.update') {
      if (body.baseVersion > currentVersion) {
        return { status: 409, payload: conflictPayload(body, workspace, null, [{ path: '/captureState', reason: 'future-base-version' }], null) }
      }
      const captured = reconstructWorkspaceState(body.payload.state)
      const latest = {
        _id: String(workspace._id), name: workspace.name, status: workspace.status,
        tabs: workspace.tabs.map((tab) => tab.toObject()), activeTabId: workspace.activeTabId,
      }
      const rebased = normalizeWorkspaceState(latest, captured.ui)
      const selectedWidgetIds = new Set(latest.tabs.flatMap((tab) => tab.widgets.map((widget) => `${tab.id}:${widget.id}`)))
      rebased.ui.selectedWidgetIds = rebased.ui.selectedWidgetIds.filter((id) => selectedWidgetIds.has(id))
      rebased.stateId = body.payload.state.stateId
      rebased.capturedAt = body.payload.state.capturedAt
      acceptedChanges = { captureState: rebased }
      effectiveBaseVersion = currentVersion
    } else if (currentVersion !== body.baseVersion) {
      const history = workspace.operationHistory.filter((entry) => entry.version > body.baseVersion)
      const historyComplete = body.baseVersion < currentVersion
        && history.length > 0
        && history.length === currentVersion - body.baseVersion
        && history[0].version === body.baseVersion + 1
        && history.at(-1).version === currentVersion
      if (!localWorkspace || !historyComplete) {
        return { status: 409, payload: conflictPayload(body, workspace, localWorkspace, [{ path: '/workspace', reason: 'base-version-unavailable' }], null) }
      }
      const remote = { _id: String(workspace._id), name: workspace.name, status: workspace.status, tabs: workspace.tabs.map((tab) => tab.toObject()), activeTabId: workspace.activeTabId }
      const merged = threeWayMergeWorkspace(body.payload.baseWorkspace, remote, localWorkspace)
      if (merged.conflicts.length) {
        return { status: 409, payload: conflictPayload(body, workspace, localWorkspace, merged.conflicts, merged.workspace) }
      }
      acceptedChanges = Object.fromEntries(['name', 'status', 'tabs', 'activeTabId'].filter((key) => JSON.stringify(merged.workspace[key]) !== JSON.stringify(remote[key])).map((key) => [key, merged.workspace[key]]))
      changedPaths = workspaceChangedPaths(remote, merged.workspace)
    }

    const finalTabs = acceptedChanges.tabs ?? workspace.tabs
    if (!finalTabs.some((tab) => tab.id === (acceptedChanges.activeTabId ?? workspace.activeTabId))) {
      return { status: 400, payload: { error: 'The active tab must exist in the workspace.' } }
    }
    const version = currentVersion + 1
    const audit = {
      operationId: body.operationId,
      deviceId: body.deviceId,
      version,
      baseVersion: effectiveBaseVersion,
      operationType: body.operationType,
      changedPaths,
      resolution: body.payload.resolution ?? null,
      createdAt: new Date(),
    }
    const updated = await Workspace.findOneAndUpdate(
      { _id: workspaceId, owner: ownerId, syncVersion: currentVersion, 'appliedOperations.operationId': { $ne: body.operationId } },
      { $set: acceptedChanges, $inc: { syncVersion: 1 }, $push: {
        appliedOperations: { $each: [{ operationId: body.operationId, version }], $slice: -2000 },
        operationHistory: { $each: [audit], $slice: -2000 },
      } },
      { returnDocument: 'after', projection: { appliedOperations: 0, operationHistory: 0 } },
    )
    if (updated) {
      await recordWorkspaceSnapshot(updated, ownerId, body)
      return {
      status: 200,
      payload: { acknowledged: true, version: updated.syncVersion, merged: body.baseVersion !== currentVersion, workspace: publicWorkspace(updated) },
      accepted: true,
      workspace: publicWorkspace(updated),
      audit,
      }
    }
  }
  const latest = await Workspace.findOne({ _id: workspaceId, owner: ownerId })
  const applied = latest?.appliedOperations.find((operation) => operation.operationId === body.operationId)
  if (applied) return { status: 200, payload: { acknowledged: true, version: applied.version, duplicate: true } }
  return { status: 409, payload: conflictPayload(body, latest, localWorkspace, [{ path: '/workspace', reason: 'concurrent-update' }], null) }
}

function conflictPayload(operation, workspace, localWorkspace, conflicts, mergedWorkspace) {
  const current = workspace ? publicWorkspace(workspace) : null
  return {
    error: 'Workspace has overlapping changes that need a decision.',
    conflict: {
      operationId: operation.operationId,
      baseVersion: operation.baseVersion,
      currentVersion: workspace?.syncVersion ?? 0,
      currentWorkspace: current,
      localWorkspace,
      mergedWorkspace,
      conflicts,
      history: (workspace?.operationHistory ?? []).filter((entry) => entry.version > operation.baseVersion).map((entry) => ({
        operationId: entry.operationId, deviceId: entry.deviceId, version: entry.version,
        changedPaths: entry.changedPaths, createdAt: entry.createdAt,
      })),
    },
    currentVersion: workspace?.syncVersion ?? 0,
  }
}

router.use(authenticate)

router.get('/', async (request, response) => {
  const query = typeof request.query.q === 'string' ? request.query.q.trim().slice(0, 80) : ''
  const filter = { owner: request.userId }
  if (query) filter.name = { $regex: escapeRegex(query), $options: 'i' }
  const workspaces = await Workspace.find(filter).select('-captureState -appliedOperations').sort({ updatedAt: -1 }).lean()
  response.json({ workspaces })
})

router.get('/recovery/last-active', async (request, response) => {
  const user = await User.findById(request.userId).select('lastActiveWorkspaceId lastActiveWorkspaceAt')
  let workspaceId = user?.lastActiveWorkspaceId
  let workspace = workspaceId
    ? await Workspace.findOne({ _id: workspaceId, owner: request.userId }).select('_id name status syncVersion updatedAt')
    : null
  if (!workspace) {
    workspace = await Workspace.findOne({ owner: request.userId }).select('_id name status syncVersion updatedAt').sort({ updatedAt: -1 })
    workspaceId = workspace?._id ?? null
  }
  response.json({ workspaceId: workspaceId ? String(workspaceId) : null, lastActiveAt: user?.lastActiveWorkspaceAt ?? null })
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
  await recordWorkspaceSnapshot(workspace, request.userId, { operationId: 'workspace:create', deviceId: 'server' })
  response.status(201).json({ workspace })
})

router.post('/:workspaceId/activate', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.workspaceId)) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  const workspace = await Workspace.findOne({ _id: request.params.workspaceId, owner: request.userId })
  if (!workspace) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  await recordWorkspaceSnapshot(workspace, request.userId, { operationId: 'workspace:activated', deviceId: 'server' })
  await User.updateOne({ _id: request.userId }, { $set: { lastActiveWorkspaceId: workspace._id, lastActiveWorkspaceAt: new Date() } })
  response.status(204).end()
})

router.get('/:workspaceId/recovery', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.workspaceId)) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  const workspace = await Workspace.findOne({ _id: request.params.workspaceId, owner: request.userId }).select('-owner -appliedOperations -operationHistory')
  if (!workspace) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  const snapshots = await WorkspaceSnapshot.find({ workspaceId: workspace._id, ownerId: request.userId })
    .select('-ownerId -_id -__v').sort({ version: -1 }).limit(50).lean()
  response.json({ workspace, snapshots })
})

router.get('/:workspaceId', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.workspaceId)) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  const workspace = await Workspace.findOne({ _id: request.params.workspaceId, owner: request.userId }).select('-appliedOperations')
  if (!workspace) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  response.json({ workspace })
})

router.get('/:workspaceId/history', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.workspaceId)) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  const workspace = await Workspace.findOne({ _id: request.params.workspaceId, owner: request.userId }).select('operationHistory syncVersion')
  if (!workspace) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  response.json({ version: workspace.syncVersion ?? 0, history: workspace.operationHistory })
})

router.post('/:workspaceId/operations', async (request, response) => {
  const result = await processWorkspaceOperation(request.params.workspaceId, request.userId, request.body)
  if (result.accepted) {
    request.app.get('io')?.to(`workspace:${request.params.workspaceId}`).emit('workspace:updated', {
      workspaceId: request.params.workspaceId,
      operationId: request.body.operationId,
      deviceId: request.body.deviceId,
      version: result.payload.version,
      workspace: result.workspace,
    })
  }
  response.status(result.status).json(result.payload)
})

router.put('/:workspaceId/state', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.workspaceId)) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  const state = request.body?.state
  if (!validCaptureState(state, request.params.workspaceId)) {
    response.status(400).json({ error: 'Workspace capture state is invalid.' })
    return
  }
  const before = await Workspace.findOne({ _id: request.params.workspaceId, owner: request.userId }).select('syncVersion operationHistory')
  if (!before) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  if (before.operationHistory.some((entry) => entry.operationId === `capture:${state.stateId}`)) {
    response.status(204).end()
    return
  }
  const version = (before.syncVersion ?? 0) + 1
  const audit = { operationId: `capture:${state.stateId}`, deviceId: 'http', version, baseVersion: before.syncVersion ?? 0, operationType: 'capture.update', changedPaths: ['/captureState'], createdAt: new Date() }
  const updated = await Workspace.findOneAndUpdate(
    { _id: request.params.workspaceId, owner: request.userId, syncVersion: before.syncVersion ?? 0 },
    { $set: { captureState: state }, $inc: { syncVersion: 1 }, $push: { operationHistory: { $each: [audit], $slice: -2000 } } },
    { returnDocument: 'after', projection: { appliedOperations: 0, operationHistory: 0 } },
  )
  if (!updated) {
    const latest = await Workspace.findOne({ _id: request.params.workspaceId, owner: request.userId }).select('syncVersion')
    response.status(latest ? 409 : 404).json(latest ? { error: 'Workspace changed on another device.', currentVersion: latest.syncVersion } : { error: 'Workspace not found.' })
    return
  }
  await recordWorkspaceSnapshot(updated, request.userId, audit)
  request.app.get('io')?.to(`workspace:${request.params.workspaceId}`).emit('workspace:updated', {
    workspaceId: request.params.workspaceId, operationId: audit.operationId, deviceId: audit.deviceId,
    version: updated.syncVersion, workspace: publicWorkspace(updated),
  })
  response.status(204).end()
})

router.patch('/:workspaceId', async (request, response) => {
  const workspace = await findOwnedWorkspace(request)
  if (!workspace) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }

  const before = { name: workspace.name, status: workspace.status, tabs: workspace.tabs.map((tab) => tab.toObject()), activeTabId: workspace.activeTabId }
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

  workspace.syncVersion = (workspace.syncVersion ?? 0) + 1
  const after = { name: workspace.name, status: workspace.status, tabs: workspace.tabs.map((tab) => tab.toObject()), activeTabId: workspace.activeTabId }
  const audit = { operationId: `api:${randomUUID()}`, deviceId: 'http', version: workspace.syncVersion, baseVersion: workspace.syncVersion - 1, operationType: 'workspace.update', changedPaths: workspaceChangedPaths(before, after), createdAt: new Date() }
  workspace.operationHistory.push(audit)
  if (workspace.operationHistory.length > 2000) workspace.operationHistory.splice(0, workspace.operationHistory.length - 2000)
  await workspace.save()
  await recordWorkspaceSnapshot(workspace, request.userId, audit)
  request.app.get('io')?.to(`workspace:${request.params.workspaceId}`).emit('workspace:updated', {
    workspaceId: request.params.workspaceId, operationId: audit.operationId, deviceId: audit.deviceId,
    version: workspace.syncVersion, workspace: publicWorkspace(workspace),
  })
  response.json({ workspace })
})

router.delete('/:workspaceId', async (request, response) => {
  const workspace = await findOwnedWorkspace(request)
  if (!workspace) {
    response.status(404).json({ error: 'Workspace not found.' })
    return
  }
  await WorkspaceSnapshot.deleteMany({ workspaceId: workspace._id, ownerId: request.userId })
  await workspace.deleteOne()
  response.status(204).end()
})

export default router
