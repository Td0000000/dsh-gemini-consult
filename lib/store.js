/**
 * Persistent JSON state store for @local/dsh-gemini-consult.
 * Stores session->Gemini URL mappings, cached live web options, rate-limit timestamps, and cooldown state
 * outside the DSH session log so session logs remain untouched and portable.
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const ONE_DAY_MS = 24 * 60 * 60 * 1000
const MAX_SESSION_ENTRIES = 200
const DEFAULT_TASK_SPACE_NAME = 'DSH Gemini Consult'

export function resolveDefaultDataDir() {
  const dshHome = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
  return join(dshHome, 'plugin-data', 'gemini-consult')
}

function emptyState() {
  return {
    version: 1,
    sessionConversations: {},
    webOptions: null,
    taskSpace: { id: null, name: DEFAULT_TASK_SPACE_NAME },
    timestamps: [],
    cooldownUntil: 0,
    cooldownReason: '',
  }
}

function normalizeState(raw) {
  const base = emptyState()
  if (!raw || typeof raw !== 'object') return base

  if (raw.sessionConversations && typeof raw.sessionConversations === 'object') {
    for (const [k, v] of Object.entries(raw.sessionConversations)) {
      if (v && typeof v === 'object' && typeof v.url === 'string' && v.url) {
        base.sessionConversations[k] = {
          url: v.url,
          updatedAt: typeof v.updatedAt === 'number' && Number.isFinite(v.updatedAt) ? v.updatedAt : 0,
        }
      }
    }
  }

  if (raw.webOptions && typeof raw.webOptions === 'object') {
    base.webOptions = raw.webOptions
  }

  if (raw.taskSpace && typeof raw.taskSpace === 'object') {
    base.taskSpace = {
      id: typeof raw.taskSpace.id === 'number' && Number.isFinite(raw.taskSpace.id) ? raw.taskSpace.id : null,
      name: typeof raw.taskSpace.name === 'string' && raw.taskSpace.name ? raw.taskSpace.name : DEFAULT_TASK_SPACE_NAME,
    }
  }

  if (Array.isArray(raw.timestamps)) {
    base.timestamps = raw.timestamps.filter(t => typeof t === 'number' && Number.isFinite(t))
  }

  if (typeof raw.cooldownUntil === 'number' && Number.isFinite(raw.cooldownUntil)) {
    base.cooldownUntil = raw.cooldownUntil
  }
  if (typeof raw.cooldownReason === 'string') {
    base.cooldownReason = raw.cooldownReason
  }

  return base
}

export class ConsultStore {
  /**
   * @param {{ dataDir?: string, now?: () => number }} [options]
   */
  constructor(options = {}) {
    this.dataDir = options.dataDir || resolveDefaultDataDir()
    this.filePath = join(this.dataDir, 'state.json')
    this.now = options.now ?? (() => Date.now())
    this.state = emptyState()
    this.loaded = false
    this.writeTail = Promise.resolve()
  }

  async load() {
    if (this.loaded) return this.state
    try {
      const text = await readFile(this.filePath, 'utf8')
      this.state = normalizeState(JSON.parse(text))
    } catch {
      this.state = emptyState()
    }
    this.pruneTimestamps()
    this.loaded = true
    return this.state
  }

  pruneTimestamps(nowMs = this.now()) {
    const cutoff = nowMs - ONE_DAY_MS
    this.state.timestamps = this.state.timestamps.filter(ts => ts > cutoff && ts <= nowMs + 60_000)
  }

  async save() {
    const payload = JSON.stringify(this.state, null, 2)
    this.writeTail = this.writeTail.then(async () => {
      await mkdir(dirname(this.filePath), { recursive: true })
      const tmpPath = `${this.filePath}.tmp.${process.pid}.${randomUUID()}`
      await writeFile(tmpPath, payload, 'utf8')
      await rename(tmpPath, this.filePath)
    })
    return this.writeTail
  }

  async getSessionConversation(sessionId) {
    if (!sessionId) return undefined
    await this.load()
    return this.state.sessionConversations[sessionId]?.url
  }

  async setSessionConversation(sessionId, url) {
    if (!sessionId || !url) return
    await this.load()
    this.state.sessionConversations[sessionId] = {
      url,
      updatedAt: this.now(),
    }
    const entries = Object.entries(this.state.sessionConversations)
    if (entries.length > MAX_SESSION_ENTRIES) {
      entries.sort((a, b) => a[1].updatedAt - b[1].updatedAt)
      const removeCount = entries.length - MAX_SESSION_ENTRIES
      for (let i = 0; i < removeCount; i++) {
        delete this.state.sessionConversations[entries[i][0]]
      }
    }
    await this.save()
  }

  async getWebOptions() {
    await this.load()
    return this.state.webOptions
  }

  async setWebOptions(webOptions) {
    await this.load()
    this.state.webOptions = webOptions
    await this.save()
  }

  async getTaskSpace() {
    await this.load()
    return { ...this.state.taskSpace }
  }

  async setTaskSpaceId(id) {
    await this.load()
    this.state.taskSpace = {
      id: typeof id === 'number' && Number.isFinite(id) ? id : null,
      name: this.state.taskSpace.name || DEFAULT_TASK_SPACE_NAME,
    }
    await this.save()
  }

  async getTimestamps() {
    await this.load()
    this.pruneTimestamps()
    return [...this.state.timestamps]
  }

  async recordAttempt(ts = this.now()) {
    await this.load()
    this.pruneTimestamps(ts)
    this.state.timestamps.push(ts)
    await this.save()
  }

  async getCooldown() {
    await this.load()
    return {
      cooldownUntil: this.state.cooldownUntil,
      cooldownReason: this.state.cooldownReason,
    }
  }

  async setCooldown(untilMs, reason) {
    await this.load()
    this.state.cooldownUntil = untilMs
    this.state.cooldownReason = reason || ''
    await this.save()
  }
}
