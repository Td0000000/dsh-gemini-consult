import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { DEFAULTS } from '../lib/config-defaults.js'
import { ConsultQueue, ConsultQueueError } from '../lib/queue.js'
import { ConsultStore } from '../lib/store.js'

async function createTestQueue(overrides = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-gc-queue-'))
  let fakeNow = overrides.startNow ?? 1_700_000_000_000
  const store = new ConsultStore({ dataDir: dir, now: () => fakeNow })
  const cfg = {
    ...DEFAULTS,
    minIntervalSec: 30,
    jitterSec: 15,
    maxPerHour: 20,
    maxPerDay: 100,
    maxQueueSize: 2,
    ...(overrides.cfg || {}),
  }
  const slept = []
  const queue = new ConsultQueue({
    store,
    getConfig: () => cfg,
    now: () => fakeNow,
    random: overrides.random ?? (() => 0.5),
    sleep: async (ms) => {
      slept.push(ms)
      fakeNow += ms
    },
    maxAutoWaitMs: overrides.maxAutoWaitMs ?? 90_000,
  })
  return {
    queue,
    store,
    slept,
    advance: (ms) => { fakeNow += ms },
    cleanup: () => rm(dir, { recursive: true, force: true }),
  }
}

test('ConsultQueue enforces strict serial execution (concurrency = 1)', async () => {
  const ctx = await createTestQueue({ cfg: { minIntervalSec: 5, jitterSec: 0 } })
  try {
    let active = 0
    let maxActive = 0
    const order = []

    const makeTask = (id) => ctx.queue.enqueue(async () => {
      active += 1
      maxActive = Math.max(maxActive, active)
      order.push(`start:${id}`)
      await new Promise(r => setTimeout(r, 20))
      order.push(`end:${id}`)
      active -= 1
      return id
    })

    const results = await Promise.all([makeTask(1), makeTask(2), makeTask(3)])
    assert.deepEqual(results, [1, 2, 3])
    assert.equal(maxActive, 1)
    assert.deepEqual(order, ['start:1', 'end:1', 'start:2', 'end:2', 'start:3', 'end:3'])
  } finally {
    await ctx.cleanup()
  }
})

test('ConsultQueue rejects when waiting queue is full', async () => {
  const ctx = await createTestQueue({ cfg: { maxQueueSize: 1 } })
  try {
    let releaseFirst
    const p1 = ctx.queue.enqueue(() => new Promise((r) => { releaseFirst = () => r('first') }))
    // Yield microtask so p1 enters taskFn and sets busy = true.
    await new Promise(r => setTimeout(r, 5))

    const p2 = ctx.queue.enqueue(async () => 'second')
    await assert.rejects(
      ctx.queue.enqueue(async () => 'third'),
      (err) => err instanceof ConsultQueueError && err.code === 'queue_full',
    )

    releaseFirst()
    assert.equal(await p1, 'first')
    assert.equal(await p2, 'second')
  } finally {
    await ctx.cleanup()
  }
})

test('ConsultQueue applies minInterval ± jitter and enforces hourly/daily caps', async () => {
  // random = 0 => offset = -jitterSec => 30 - 15 = 15s
  const ctx = await createTestQueue({
    cfg: { minIntervalSec: 30, jitterSec: 15, maxPerHour: 2, maxPerDay: 3 },
    random: () => 0,
  })
  try {
    await ctx.queue.enqueue(async () => 'a')
    await ctx.queue.enqueue(async () => 'b')
    assert.equal(ctx.slept[0], 15_000)

    // 3rd call within hour -> rate_limited (hour)
    await assert.rejects(
      ctx.queue.enqueue(async () => 'c'),
      (err) => err instanceof ConsultQueueError && err.code === 'rate_limited' && err.scope === 'hour',
    )

    // Advance 61 minutes -> hour quota clears, 3rd call succeeds, 4th hits day cap (3/3)
    ctx.advance(61 * 60 * 1000)
    await ctx.queue.enqueue(async () => 'c')
    await assert.rejects(
      ctx.queue.enqueue(async () => 'd'),
      (err) => err instanceof ConsultQueueError && err.code === 'rate_limited' && err.scope === 'day',
    )
  } finally {
    await ctx.cleanup()
  }
})

test('ConsultQueue blocks during cooldown until cleared', async () => {
  const ctx = await createTestQueue()
  try {
    await ctx.queue.triggerCooldown(10, 'CAPTCHA detected')
    await assert.rejects(
      ctx.queue.enqueue(async () => 'nope'),
      (err) => err instanceof ConsultQueueError && err.code === 'cooldown_active' && err.retryAfterSec > 0,
    )

    await ctx.queue.clearCooldown()
    const res = await ctx.queue.enqueue(async () => 'ok')
    assert.equal(res, 'ok')
  } finally {
    await ctx.cleanup()
  }
})
