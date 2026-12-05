import mongoose from 'mongoose'

const workspaceSnapshotSchema = new mongoose.Schema({
  snapshotId: { type: String, required: true, unique: true },
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  version: { type: Number, required: true },
  operationId: { type: String, default: null },
  deviceId: { type: String, default: null },
  workspace: { type: mongoose.Schema.Types.Mixed, required: true },
  captureState: { type: mongoose.Schema.Types.Mixed, default: null },
}, { timestamps: { createdAt: true, updatedAt: false } })

workspaceSnapshotSchema.index({ workspaceId: 1, version: -1 }, { unique: true })

export default mongoose.models.WorkspaceSnapshot ?? mongoose.model('WorkspaceSnapshot', workspaceSnapshotSchema)
