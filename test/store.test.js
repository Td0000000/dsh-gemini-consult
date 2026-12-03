import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { DEFAULTS } from '../lib/config-defaults.js'
import { GeminiConsultService } from '../lib/service.js'
import { ConsultStore } from '../lib/store.js'

test('ConsultStore persists and recovers cleanly from corrupted JSON', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-gc-store-'))
  try {
    const s1 = new ConsultStore({ dataDir: dir })
    await s1.setSessionConversation('sess-1', 'https://gemini.google.com/app/abc123')
    await s1.setTaskSpaceId(42)

    const s2 = new ConsultStore({ dataDir: dir })
    assert.equal(await s2.getSessionConversation('sess-1'), 'https://gemini.google.com/app/abc123')
    assert.deepEqual(await s2.getTaskSpace(), { id: 42, name: 'DSH Gemini Consult' })

    // Corrupt file should gracefully reset instead of crashing
    await writeFile(join(dir, 'state.json'), '{bad json', 'utf8')
    const s3 = new ConsultStore({ dataDir: dir })
    assert.equal(await s3.getSessionConversation('sess-1'), undefined)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('GeminiConsultService routes session conversations and caches web options', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-gc-svc-'))
  try {
    const store = new ConsultStore({ dataDir: dir })
    const askCalls = []
    let listCalls = 0

    const fakeAdapter = {
      id: 'ego',
      label: 'Fake Ego',
      async detect() { return { id: 'ego', label: 'Fake Ego', available: true, detail: 'ok' } },
      async listOptions() {
        listCalls += 1
        return {
          ok: true,
          spaceId: 9,
          currentUrl: 'https://gemini.google.com/app',
          currentModel: '4 Hydrogen',
          currentThinking: '低 快速、高效',
          hasThinkingMenu: true,
          models: [
            { id: '56fdd199312815e2', shortName: '4 Hydrogen', subtitle: '日常帮助', label: '4 Hydrogen (日常帮助)', selected: true, locked: false },
            { id: 'e6fa609c3fa255c0', shortName: '4 Neon', subtitle: '更深入的分析', label: '4 Neon (更深入的分析)', selected: false, locked: false },
            { id: 'upsell_MODE_CATEGORY_ULTRA', shortName: '4 Carbon', subtitle: '代码', label: '4 Carbon (代码)', selected: false, locked: true },
          ],
          thinkingLevels: [
            { id: '低', label: '低 快速、高效', shortLabel: '低', selected: true },
            { id: '高', label: '高 超级详尽', shortLabel: '高', selected: false },
          ],
          fetchedAt: Date.now(),
        }
      },
      async getCurrentConversation() {
        return { ok: true, spaceId: 9, url: 'https://gemini.google.com/app/conv999', title: 'Test', isConversation: true }
      },
      async ask(args) {
        askCalls.push(args)
        return {
          ok: true,
          spaceId: 9,
          answer: 'Mocked advice',
          partial: false,
          hasThoughts: false,
          actualModel: '4 Neon',
          actualThinking: '高 超级详尽',
          conversationUrl: args.targetUrl || 'https://gemini.google.com/app/sessA111',
          warnings: [],
          durationMs: 123,
          timings: { prepareMs: 20, generateMs: 80, settleMs: 13, postReadMs: 10 },
        }
      },
    }

    const fakeRegistry = {
      get: (id) => (id === 'ego' ? fakeAdapter : undefined),
      detectAll: async () => [await fakeAdapter.detect()],
    }

    const cfg = { ...DEFAULTS, minIntervalSec: 5, jitterSec: 0 }
    const service = new GeminiConsultService({
      store,
      adapterRegistry: fakeRegistry,
      getConfig: () => cfg,
    })

    // 1. listOptions caches after first call
    const o1 = await service.listOptions({ refresh: true })
    assert.equal(o1.ok, true)
    assert.equal(o1.cached, false)
    const o2 = await service.listOptions({ refresh: false })
    assert.equal(o2.cached, true)
    assert.equal(listCalls, 1)

    // 2. Reject locked model
    await assert.rejects(
      service.ask({ question: 'test', model: 'upsell_MODE_CATEGORY_ULTRA', sessionId: 's1' }),
      (e) => e.code === 'model_unavailable',
    )

    // 3. First ask in session s1 creates new chat & persists mapping + formats role/tried + passes timings
    const r1 = await service.ask({
      role: '分布式系统架构师',
      context: '单节点队列吞吐 200 RPS',
      tried: '- 已试过扩大本地内存队列，OOM 风险升高',
      question: '1. 是否引入分片队列？（能 / 不能 / 有条件能）',
      model: '4 Neon',
      thinking: '高',
      sessionId: 's1',
    })
    assert.equal(r1.ok, true)
    assert.deepEqual(r1.timings, { prepareMs: 20, generateMs: 80, settleMs: 13, postReadMs: 10 })
    assert.equal(askCalls[0].forceNewChat, true)
    assert.equal(askCalls[0].modelId, 'e6fa609c3fa255c0')
    assert.match(askCalls[0].prompt, /角色：你是分布式系统架构师，请基于客观事实给出机制级独立判断/)
    assert.match(askCalls[0].prompt, /## 背景\n单节点队列吞吐 200 RPS/)
    assert.match(askCalls[0].prompt, /## 已确认的结论（不必再建议）\n- 已试过扩大本地内存队列/)
    assert.match(askCalls[0].prompt, /## 问题\n1\. 是否引入分片队列/)
    assert.equal(await store.getSessionConversation('s1'), 'https://gemini.google.com/app/sessA111')

    // Bypass wait interval cleanly by adjusting timestamps directly via queue clear/nextAllowedAt
    service.queue.nextAllowedAt = 0

    // 4. Second ask in session s1 omits role & tried -> falls back to cfg.defaultRole, drops empty tried section & reuses mapped URL
    const r2 = await service.ask({ question: 'q2', sessionId: 's1' })
    assert.equal(r2.ok, true)
    assert.equal(askCalls[1].forceNewChat, false)
    assert.equal(askCalls[1].targetUrl, 'https://gemini.google.com/app/sessA111')
    assert.match(askCalls[1].prompt, new RegExp(`角色：你是${DEFAULTS.defaultRole}，请基于客观事实给出机制级独立判断`))
    assert.ok(!askCalls[1].prompt.includes('## 已确认的结论'))

    // 5. Empty models list from adapter must NOT overwrite cached webOptions
    fakeAdapter.listOptions = async () => ({ ok: true, spaceId: 9, models: [], thinkingLevels: [] })
    const emptyRes = await service.listOptions({ refresh: true })
    assert.equal(emptyRes.ok, false)
    assert.equal(emptyRes.code, 'empty_options')
    const stillCached = await store.getWebOptions()
    assert.equal(stillCached.models.length, 3)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
