import mongoose from 'mongoose'
import { autoPlatforms } from '../../shared/social.js'

const { Schema } = mongoose
const timestamps = { timestamps: true }
// The app each platform gives us. `secret` is encrypted.
export const SocialApp = mongoose.model('SocialApp', new Schema({ provider: { type: String, unique: true }, clientId: String, secret: String, configId: String }, timestamps))
// The Google account that keeps the CRM's files. `endsAt` is set only when Google limits the access.
export const DriveConnection = mongoose.model('DriveConnection', new Schema({ key: { type: String, unique: true }, secret: String, email: String, endsAt: Date, connectedAt: Date, connectedBy: String }, timestamps))
// Every Page, channel or profile that was connected. Clients choose theirs from this list.
const account = new Schema({
  platform: { type: String, enum: autoPlatforms }, externalId: String, name: String, handle: String, picture: String, url: String,
  secret: String, expiresAt: Date, problem: String, connectedBy: String
}, timestamps)
account.index({ platform: 1, externalId: 1 }, { unique: true })
export const SocialAccount = mongoose.model('SocialAccount', account)
const profile = { _id: false, link: String, account: String }
export const ClientSocial = mongoose.model('ClientSocial', new Schema({ client: { type: String, unique: true },
  profiles: Object.fromEntries(autoPlatforms.map(platform => [platform, { type: new Schema(profile, { _id: false }), default: undefined }])) }, timestamps))
// Remembers who started a sign-in, so its answer cannot be used by someone else.
export const SocialSignIn = mongoose.model('SocialSignIn', new Schema({ state: { type: String, unique: true }, user: String, provider: String, client: String, invite: String, verifier: String,
  expires: { type: Date, expires: 0 } }))
// A link for a client to connect their own channel. The link itself is not saved, only its fingerprint.
export const SocialInvite = mongoose.model('SocialInvite', new Schema({ hash: { type: String, unique: true }, client: String, platform: String, createdBy: String, used: { type: Date, default: null }, channel: String, choices: String, chooser: String, chooseBy: Date,
  expires: { type: Date, expires: 0 } }, timestamps))
export const SocialImage = mongoose.model('SocialImage', new Schema({ owner: String, bytes: Buffer }, timestamps))
// One post on one platform. The account is looked up when posting, so a change in the client's profiles is always followed.
const post = new Schema({
  item: String, client: String, platform: { type: String, enum: autoPlatforms }, files: [Number], order: Number, title: String, text: String, ownText: Boolean,
  type: String, privacy: String, madeForKids: Boolean, thumbnail: String,
  // Instagram only: the video that goes out, when `files` is the creative used as its cover. It can belong to other content of the same client.
  video: { type: new Schema({ item: String, index: Number, fileId: String, name: String, title: String }, { _id: false }), default: undefined }, date: String, time: String, at: Date, createdBy: String,
  state: { type: String, enum: ['scheduled', 'working', 'published', 'failed', 'check'], default: 'scheduled' }, runAt: Date, lease: Date, attempts: { type: Number, default: 0 },
  sending: Boolean, started: Date, progress: { type: Schema.Types.Mixed, default: {} }, error: String, note: String, url: String, externalId: String, publishedAt: Date
}, { ...timestamps, minimize: false })
post.index({ item: 1 })
post.index({ 'video.item': 1 })
post.index({ state: 1, runAt: 1 })
export const SocialPost = mongoose.model('SocialPost', post)
export const socialModels = [SocialApp, SocialAccount, ClientSocial, SocialSignIn, SocialInvite, SocialImage, SocialPost, DriveConnection]
