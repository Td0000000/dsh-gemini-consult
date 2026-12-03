/**
 * Serial FIFO queue + anti-ban rate limiter + cooldown manager.
 * Concurrency is hardcoded to 1 and cannot be increased by config.
 */

const ONE_HOUR_MS = 60 * 60 * 1000
const ONE_DAY_MS = 24 * 60 * 60 * 1000
const MIN_FLOOR_INTERVAL_MS = 5000
const DEFAULT_MAX_AUTO_WAIT_MS = 90_000

export class ConsultQueueError extends Error {
  constructor(code, message, extra = {}) {
    super(message)
    this.name = 'ConsultQueueError'
    this.code = code
    Object.assign(this, extra)
  }
}

function sleepAbortable(ms, signal) {
  if (ms <= 0) return Promise.resolve()
  if (signal?.aborted) {
    return Promise.reject(new ConsultQueueError('aborted', 'Request was aborted while waiting in queue.'))
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      cleanup()
      reject(new ConsultQueueError('aborted', 'Request was aborted while waiting in queue.'))
    }
    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export class ConsultQueue {
  /**
   * @param {{
   *   store: import('./store.js').ConsultStore,
   *   getConfig: () => Record<string, any>,
   *   now?: () => number,
   *   random?: () => number,
   *   sleep?: (ms: number, signal?: AbortSignal) => Promise<void>,
   *   maxAutoWaitMs?: number,
   * }} options
   */
  constructor(options) {
    this.store = options.store
    this.getConfig = options.getConfig
    this.now = options.now ?? (() => Date.now())
    this.random = options.random ?? (() => Math.random())
    this.sleep = options.sleep ?? sleepAbortable
    this.maxAutoWaitMs = options.maxAutoWaitMs ?? DEFAULT_MAX_AUTO_WAIT_MS

    // Strictly serial: concurrency = 1.
    this.busy = false
    this.waiting = []
    this.nextAllowedAt = 0
  }

  /**
   * Compute randomized interval in ms: minIntervalSec ± jitterSec (floored at 5s).
   * @param {Record<string, any>} cfg
   * @returns {number}
   */
  computeIntervalMs(cfg) {
    const offset = (this.random() * 2 - 1) * cfg.jitterSec
    const sec = cfg.minIntervalSec + offset
    return Math.max(MIN_FLOOR_INTERVAL_MS, Math.round(sec * 1000))
  }

  async checkLimitsUpfront(cfg, { countsQuota }) {
    const nowMs = this.now()
    const cooldown = await this.store.getCooldown()
    if (cooldown.cooldownUntil > nowMs) {
      const retryAfterSec = Math.ceil((cooldown.cooldownUntil - nowMs) / 1000)
      throw new ConsultQueueError(
        'cooldown_active',
        `Gemini consultation is in safety cooldown for ${retryAfterSec}s (${cooldown.cooldownReason || 'manual or safety pause'}).`,
        { retryAfterSec, reason: cooldown.cooldownReason },
      )
    }

    if (!countsQuota) return

    const timestamps = await this.store.getTimestamps()
    const dayCut = nowMs - ONE_DAY_MS
    const hourCut = nowMs - ONE_HOUR_MS
    const inDay = timestamps.filter(ts => ts > dayCut).sort((a, b) => a - b)
    const inHour = inDay.filter(ts => ts > hourCut)

    if (inDay.length >= cfg.maxPerDay) {
      const retryAfterSec = Math.max(1, Math.ceil((inDay[0] + ONE_DAY_MS - nowMs) / 1000))
      throw new ConsultQueueError(
        'rate_limited',
        `Daily Gemini consultation cap reached (${inDay.length}/${cfg.maxPerDay}). Retry after ${retryAfterSec}s.`,
        { scope: 'day', retryAfterSec, used: inDay.length, limit: cfg.maxPerDay },
      )
    }

    if (inHour.length >= cfg.maxPerHour) {
      const retryAfterSec = Math.max(1, Math.ceil((inHour[0] + ONE_HOUR_MS - nowMs) / 1000))
      throw new ConsultQueueError(
        'rate_limited',
        `Hourly Gemini consultation cap reached (${inHour.length}/${cfg.maxPerHour}). Retry after ${retryAfterSec}s.`,
        { scope: 'hour', retryAfterSec, used: inHour.length, limit: cfg.maxPerHour },
      )
    }

    // Also fail fast if the remaining interval already exceeds maxAutoWaitMs and queue is idle.
    if (!this.busy && this.nextAllowedAt > nowMs) {
      const waitMs = this.nextAllowedAt - nowMs
      if (waitMs > this.maxAutoWaitMs) {
        const retryAfterSec = Math.ceil(waitMs / 1000)
        throw new ConsultQueueError(
          'rate_limited',
          `Minimum interval pause active; retry after ${retryAfterSec}s.`,
          { scope: 'interval', retryAfterSec },
        )
      }
    }
  }

  /**
   * Run a task serially (concurrency = 1).
   * @template T
   * @param {(info: { queueWaitMs: number }) => Promise<T>} taskFn
   * @param {{ countsQuota?: boolean, signal?: AbortSignal }} [opts]
   * @returns {Promise<T>}
   */
  async enqueue(taskFn, opts = {}) {
    const countsQuota = opts.countsQuota ?? true
    const signal = opts.signal
    const cfg = this.getConfig()

    if (signal?.aborted) {
      throw new ConsultQueueError('aborted', 'Request was aborted before queuing.')
    }

    // Claim or join the serial FIFO queue synchronously before any await so arrival order is strictly preserved.
    if (this.busy && this.waiting.length >= (cfg.maxQueueSize ?? 5)) {
      throw new ConsultQueueError(
        'queue_full',
        `Gemini consultation queue is full (max waiting: ${cfg.maxQueueSize ?? 5}). Try again shortly.`,
      )
    }

    const enqueuedAt = this.now()
    if (this.busy) {
      await new Promise((resolve, reject) => {
        const entry = {
          resolve: () => {
            signal?.removeEventListener('abort', onAbort)
            resolve()
          },
          reject: (err) => {
            signal?.removeEventListener('abort', onAbort)
            reject(err)
          },
        }
        const onAbort = () => {
          const idx = this.waiting.indexOf(entry)
          if (idx >= 0) this.waiting.splice(idx, 1)
          reject(new ConsultQueueError('aborted', 'Request was aborted while queued.'))
        }
        signal?.addEventListener('abort', onAbort, { once: true })
        this.waiting.push(entry)
      })
    } else {
      this.busy = true
    }

    let attempted = false
    try {
      const latestCfg = this.getConfig()
      await this.checkLimitsUpfront(latestCfg, { countsQuota })

      if (countsQuota && this.nextAllowedAt > this.now()) {
        const waitMs = this.nextAllowedAt - this.now()
        if (waitMs > this.maxAutoWaitMs) {
          const retryAfterSec = Math.ceil(waitMs / 1000)
          throw new ConsultQueueError(
            'rate_limited',
            `Minimum interval pause active; retry after ${retryAfterSec}s.`,
            { scope: 'interval', retryAfterSec },
          )
        }
        await this.sleep(waitMs, signal)
      }

      // Re-check cooldown after interval sleep in case a sibling or user triggered cooldown.
      await this.checkLimitsUpfront(this.getConfig(), { countsQuota })

      if (countsQuota) {
        attempted = true
        await this.store.recordAttempt(this.now())
      }

      const queueWaitMs = Math.max(0, this.now() - enqueuedAt)
      return await taskFn({ queueWaitMs })
    } finally {
      if (attempted && countsQuota) {
        const finishedCfg = this.getConfig()
        this.nextAllowedAt = this.now() + this.computeIntervalMs(finishedCfg)
      }
      const next = this.waiting.shift()
      if (next) {
        next.resolve()
      } else {
        this.busy = false
      }
    }
  }

  async triggerCooldown(minutes, reason) {
    const until = this.now() + Math.max(1, minutes) * 60 * 1000
    await this.store.setCooldown(until, reason)
    return until
  }

  async clearCooldown() {
    await this.store.setCooldown(0, '')
  }

  async getStatus() {
    const cfg = this.getConfig()
    const nowMs = this.now()
    const timestamps = await this.store.getTimestamps()
    const hourCut = nowMs - ONE_HOUR_MS
    const dayCut = nowMs - ONE_DAY_MS
    const cooldown = await this.store.getCooldown()
    const cooldownActive = cooldown.cooldownUntil > nowMs
    return {
      busy: this.busy,
      waitingCount: this.waiting.length,
      usedLastHour: timestamps.filter(ts => ts > hourCut).length,
      maxPerHour: cfg.maxPerHour,
      usedLastDay: timestamps.filter(ts => ts > dayCut).length,
      maxPerDay: cfg.maxPerDay,
      nextAllowedInSec: this.nextAllowedAt > nowMs ? Math.ceil((this.nextAllowedAt - nowMs) / 1000) : 0,
      cooldownActive,
      cooldownUntil: cooldownActive ? cooldown.cooldownUntil : 0,
      cooldownRemainingSec: cooldownActive ? Math.ceil((cooldown.cooldownUntil - nowMs) / 1000) : 0,
      cooldownReason: cooldownActive ? cooldown.cooldownReason : '',
    }
  }
}
