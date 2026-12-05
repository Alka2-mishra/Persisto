import mongoose from 'mongoose'

const widgetSchema = new mongoose.Schema({
  id: { type: String, required: true },
  type: { type: String, required: true, enum: ['revenueChart', 'userAnalytics', 'transactionTable', 'activityFeed', 'notes', 'taskChecklist'] },
  title: { type: String, required: true, maxlength: 80 },
  size: { type: String, enum: ['medium', 'wide'], default: 'medium' },
  position: { type: Number, min: 0, required: true },
  settings: { type: mongoose.Schema.Types.Mixed, default: {} },
  filters: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { _id: false })

const tabSchema = new mongoose.Schema({
  id: { type: String, required: true },
  name: { type: String, required: true, maxlength: 50 },
  widgets: { type: [widgetSchema], default: [] },
}, { _id: false })

const appliedOperationSchema = new mongoose.Schema({
  operationId: { type: String, required: true },
  version: { type: Number, required: true },
}, { _id: false })

const operationHistorySchema = new mongoose.Schema({
  operationId: { type: String, required: true },
  deviceId: { type: String, required: true },
  version: { type: Number, required: true },
  baseVersion: { type: Number, required: true },
  operationType: { type: String, required: true },
  changedPaths: { type: [String], default: [] },
  resolution: { type: String, default: null },
  createdAt: { type: Date, default: Date.now },
}, { _id: false })

const workspaceSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
  status: { type: String, enum: ['active', 'paused', 'syncing'], default: 'active' },
  tabs: { type: [tabSchema], default: [] },
  activeTabId: { type: String, required: true },
  captureState: { type: mongoose.Schema.Types.Mixed, default: null },
  syncVersion: { type: Number, default: 0, min: 0 },
  appliedOperations: { type: [appliedOperationSchema], default: [] },
  operationHistory: { type: [operationHistorySchema], default: [] },
}, { timestamps: true })

export default mongoose.models.Workspace ?? mongoose.model('Workspace', workspaceSchema)
