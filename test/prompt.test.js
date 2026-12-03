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

test('formatConsultPrompt substitutes {role}, {context}, {tried}, {question} and enforces mechanism-level 4-slot recipe', () => {
  const full = formatConsultPrompt(DEFAULTS.askStyle, {
    role: '数据库性能资深工程师',
    context: 'SQLite FTS5 查询耗时 850ms，WAL 模式已开启，单机写入 300 RPS。',
    tried: '- 已加复合索引，未命中 FTS 查询\n- 已调高 cache_size 至 64MB，P99 仅降 8%',
    question: '1. 拆分为独立索引库能否将 P99 降到 150ms 内？（能 / 不能 / 有条件能）',
  })
  assert.match(full, /角色：你是数据库性能资深工程师，请基于客观事实给出机制级独立判断，不要泛泛的原则。/)
  assert.match(full, /你可以直接说“这条路走不通”，只要说清为什么、替代路径是什么。/)
  assert.match(full, /## 背景\nSQLite FTS5 查询耗时 850ms/)
  assert.match(full, /## 已确认的结论（不必再建议）\n- 已加复合索引/)
  assert.match(full, /## 问题\n1\. 拆分为独立索引库能否将 P99 降到 150ms 内/)
  assert.match(full, /1\. 核心结论：先给出裁决（不要铺垫，允许直接结论“走不通”）。/)
  assert.match(full, /2\. 关键理由与权衡：给出机制级依据，并承认取舍（不要泛泛原则，不给出完美答案）。/)
  assert.match(full, /3\. 潜在风险与盲点：强制自查，把“不确定”和我没想到的坑明确写出来。/)
  assert.match(full, /4\. 备选方案或验证步骤：必须给出可执行出口，结论不能止步于结论。/)
  assert.match(full, /退一步的最小目标/)

  // Omitting context and tried should remove both Markdown headings cleanly without triple blank lines
  const onlyQuestion = formatConsultPrompt(DEFAULTS.askStyle, {
    role: '   ',
    defaultRole: '分布式存储方向资深工程师',
    context: '',
    tried: '',
    question: '1. 单机 SQLite 能否撑住 500 并发长连接？',
  })
  assert.match(onlyQuestion, /角色：你是分布式存储方向资深工程师/)
  assert.ok(!onlyQuestion.includes('{context}'))
  assert.ok(!onlyQuestion.includes('{tried}'))
  assert.ok(!onlyQuestion.includes('## 背景'))
  assert.ok(!onlyQuestion.includes('## 已确认的结论'))
  assert.ok(!onlyQuestion.includes('\n\n\n'))
  assert.match(onlyQuestion, /## 问题\n1\. 单机 SQLite/)

  // Inline placeholder inside a shared heading only drops the inline line, keeping the heading
  const inlineSection = formatConsultPrompt('## 咨询\n背景：{context}\n问题：{question}', {
    context: '',
    question: 'Pick A or B?',
  })
  assert.match(inlineSection, /^## 咨询\n问题：Pick A or B\?$/)

  const defaultFallbackRole = formatConsultPrompt(DEFAULTS.askStyle, {
    question: 'Should we batch writes?',
  })
  assert.match(defaultFallbackRole, new RegExp(`角色：你是${DEFAULTS.defaultRole}`))
})

test('formatConsultPrompt handles custom templates missing {role}/{tried}, no-placeholder templates, and empty templates', () => {
  const missingRoleAndTried = formatConsultPrompt('Context: {context}\nQ: {question}', {
    role: '安全审计顾问',
    context: 'OAuth callback state length = 16',
    tried: '- 已排查 CSRF referrer 校验',
    question: 'Is entropy sufficient?',
  })
  assert.match(missingRoleAndTried, /^角色：你是安全审计顾问。\nContext: OAuth callback state length = 16/)
  assert.match(missingRoleAndTried, /【已确认的结论（不必再建议）】\n- 已排查 CSRF referrer 校验/)
  assert.match(missingRoleAndTried, /Q: Is entropy sufficient\?/)

  const noPlaceholderNoRole = formatConsultPrompt('Keep answer under 100 words.', {
    context: 'Node 22 service',
    question: 'Use worker threads?',
  })
  assert.match(noPlaceholderNoRole, /^Keep answer under 100 words\./)
  assert.match(noPlaceholderNoRole, /【背景】\nNode 22 service/)
  assert.match(noPlaceholderNoRole, /【问题】\nUse worker threads\?/)

  const noPlaceholderWithRole = formatConsultPrompt('Keep answer under 100 words.', {
    role: 'Node.js 运行时工程师',
    context: 'CPU bound JSON parsing',
    tried: '- 已开 gzip 流式压缩',
    question: 'Offload to worker_threads?',
  })
  assert.match(noPlaceholderWithRole, /^角色：你是Node\.js 运行时工程师。\n\nKeep answer under 100 words\./)
  assert.match(noPlaceholderWithRole, /【已确认的结论（不必再建议）】\n- 已开 gzip 流式压缩/)

  const emptyTemplate = formatConsultPrompt('', {
    role: '前端架构师',
    context: 'Bundle size 420KB gzipped',
    tried: '- 已启用 tree-shaking',
    question: 'Split vendor chunks?',
  })
  assert.match(emptyTemplate, /^角色：你是前端架构师/)
  assert.match(emptyTemplate, /【背景】\nBundle size 420KB gzipped/)
  assert.match(emptyTemplate, /【已确认的结论（不必再建议）】\n- 已启用 tree-shaking/)
  assert.match(emptyTemplate, /【问题】\nSplit vendor chunks\?/)
})

test('buildSystemPromptSection includes judgment-first principle, 6 anti-refusal rules, defaultRole, and placeholders', () => {
  const defaultCfg = readConfigSnapshot({})
  const defaultText = buildSystemPromptSection(defaultCfg)
  assert.match(defaultText, /问判断，不问操作/)
  assert.match(defaultText, /防拒答 6 条硬规则/)
  assert.match(defaultText, /1\. 要判断，不要步骤/)
  assert.match(defaultText, /2\. 列出已试过且失败的路径/)
  assert.match(defaultText, /3\. 约束写得越具体越好/)
  assert.match(defaultText, /4\. 主动给退路/)
  assert.match(defaultText, /5\. 拆成独立小问题/)
  assert.match(defaultText, /6\. 去掉“对抗谁”的叙事/)
  assert.match(defaultText, /\{role\}.*\{context\}.*\{tried\}.*\{question\}/)
  assert.match(defaultText, new RegExp(`defaultRole=${DEFAULTS.defaultRole}`))

  const cfg = readConfigSnapshot({
    whenToAsk: { get: () => 'Ask before deleting prod data.' },
    defaultRole: { get: () => '数据安全专家' },
    askStyle: { get: () => 'Bullet points only.' },
    defaultModel: { get: () => 'e6fa609c3fa255c0' },
  })
  const text = buildSystemPromptSection(cfg)
  assert.match(text, /Ask before deleting prod data\./)
  assert.match(text, /Bullet points only\./)
  assert.match(text, /defaultRole=数据安全专家/)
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
