import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { DEFAULTS, readConfigSnapshot } from '../lib/config-defaults.js'
import {
  buildSystemPromptSection,
  ConsultValidationError,
  formatConsultPrompt,
  truncateAnswer,
  validateAttachments,
} from '../lib/prompt.js'

test('formatConsultPrompt substitutes placeholders and omits empty context line', () => {
  const withCtx = formatConsultPrompt(DEFAULTS.askStyle, {
    context: 'Migrating SQLite schema',
    question: 'Should we rebuild FTS5 index?',
  })
  assert.match(withCtx, /Migrating SQLite schema/)
  assert.match(withCtx, /Should we rebuild FTS5 index\?/)

  const noCtx = formatConsultPrompt(DEFAULTS.askStyle, {
    context: '',
    question: 'Pick A or B?',
  })
  assert.ok(!noCtx.includes('{context}'))
  assert.ok(!noCtx.includes('背景：'))
  assert.match(noCtx, /Pick A or B\?/)
})

test('formatConsultPrompt appends sections when askStyle has no placeholders', () => {
  const res = formatConsultPrompt('Keep answer under 100 words.', {
    context: 'Node 22 service',
    question: 'Use worker threads?',
  })
  assert.match(res, /^Keep answer under 100 words\./)
  assert.match(res, /【背景】\nNode 22 service/)
  assert.match(res, /【问题】\nUse worker threads\?/)
})

test('buildSystemPromptSection includes whenToAsk, askStyle, and safety guardrail', () => {
  const cfg = readConfigSnapshot({
    whenToAsk: { get: () => 'Ask before deleting prod data.' },
    askStyle: { get: () => 'Bullet points only.' },
    defaultModel: { get: () => 'e6fa609c3fa255c0' },
  })
  const text = buildSystemPromptSection(cfg)
  assert.match(text, /Ask before deleting prod data\./)
  assert.match(text, /Bullet points only\./)
  assert.match(text, /defaultModel=e6fa609c3fa255c0/)
  assert.match(text, /advisory/i)
})

test('truncateAnswer preserves short text and marks truncated long text', () => {
  const short = truncateAnswer('hello', 100)
  assert.equal(short.truncated, false)
  assert.equal(short.text, 'hello')

  const long = truncateAnswer('x'.repeat(1000), 600)
  assert.equal(long.truncated, true)
  assert.equal(long.originalChars, 1000)
  assert.ok(long.text.length <= 600)
  assert.match(long.text, /Truncated: returned 600 of 1000 characters/)
})

test('validateAttachments rejects relative/missing paths and accepts valid files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-gc-att-'))
  try {
    const file = join(dir, 'sample.txt')
    await writeFile(file, 'hello', 'utf8')

    await assert.rejects(
      validateAttachments(['relative/path.txt']),
      (e) => e instanceof ConsultValidationError && e.code === 'invalid_attachment',
    )
    await assert.rejects(
      validateAttachments([join(dir, 'missing.txt')]),
      (e) => e instanceof ConsultValidationError && e.code === 'invalid_attachment',
    )
    const ok = await validateAttachments([file])
    assert.deepEqual(ok, [file])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
