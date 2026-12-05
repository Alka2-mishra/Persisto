import mongoose from 'mongoose'

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  lastActiveWorkspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', default: null },
  lastActiveWorkspaceAt: { type: Date, default: null },
}, { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } })

userSchema.virtual('displayName').get(function getDisplayName() { return this.name })

export default mongoose.models.User ?? mongoose.model('User', userSchema)
