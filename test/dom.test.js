import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isDeepThinkingSelection,
  matchModelOption,
  matchThinkingOption,
} from '../lib/gemini-dom.js'

const ZH_THINKING = [
  { id: '低', label: '低 快速、高效', shortLabel: '低', selected: true },
  { id: '中', label: '中 深度适中', shortLabel: '中', selected: false },
  { id: '高', label: '高 超级详尽', shortLabel: '高', selected: false },
]

const EN_THINKING = [
  { id: 'Low', label: 'Low Fast', shortLabel: 'Low', selected: true },
  { id: 'Medium', label: 'Medium Balanced', shortLabel: 'Medium', selected: false },
  { id: 'High', label: 'High Deep', shortLabel: 'High', selected: false },
]

test('matchThinkingOption matches "高" to "高 超级详尽", never "低 快速、高效"', () => {
  assert.equal(matchThinkingOption(ZH_THINKING, '高')?.id, '高')
  assert.equal(matchThinkingOption(ZH_THINKING, '低')?.id, '低')
  assert.equal(matchThinkingOption(ZH_THINKING, '中')?.id, '中')
  assert.equal(matchThinkingOption(ZH_THINKING, '高 超级详尽')?.id, '高')
  assert.equal(matchThinkingOption(ZH_THINKING, '超级详尽')?.id, '高')
  assert.equal(matchThinkingOption(ZH_THINKING, 'unknown'), null)
})

test('matchThinkingOption works cleanly on English options', () => {
  assert.equal(matchThinkingOption(EN_THINKING, 'High')?.id, 'High')
  assert.equal(matchThinkingOption(EN_THINKING, 'medium')?.id, 'Medium')
  assert.equal(matchThinkingOption(EN_THINKING, 'Low Fast')?.id, 'Low')
})

test('isDeepThinkingSelection does not false-positive on "低 快速、高效"', () => {
  assert.equal(isDeepThinkingSelection(ZH_THINKING), false)

  const midSelected = ZH_THINKING.map(x => ({ ...x, selected: x.id === '中' }))
  assert.equal(isDeepThinkingSelection(midSelected), false)

  const highSelected = ZH_THINKING.map(x => ({ ...x, selected: x.id === '高' }))
  assert.equal(isDeepThinkingSelection(highSelected), true)

  const jpThinking = [
    { id: '低', label: '低 高速', shortLabel: '低', selected: false },
    { id: '中', label: '中 標準', shortLabel: '中', selected: false },
    { id: '高', label: '高 詳細', shortLabel: '高', selected: true },
  ]
  assert.equal(isDeepThinkingSelection(jpThinking), true)
})

test('matchModelOption matches by id, shortName, and preserves locked status', () => {
  const models = [
    { id: '8c46e95b1a07cecc', shortName: '自动', subtitle: '根据需求调整回答', label: '自动 — 根据需求调整回答', locked: false },
    { id: '56fdd199312815e2', shortName: '4 Hydrogen', subtitle: '日常帮助', label: '日常帮助 — 4 Hydrogen', locked: false },
    { id: 'e6fa609c3fa255c0', shortName: '4 Neon', subtitle: '更深入的分析', label: '更深入的分析 — 4 Neon', locked: false },
    { id: 'upsell_MODE_CATEGORY_ULTRA', shortName: '4 Carbon', subtitle: '代码和复杂工作', label: '代码和复杂工作 — 4 Carbon', locked: true },
  ]
  assert.equal(matchModelOption(models, 'e6fa609c3fa255c0')?.shortName, '4 Neon')
  assert.equal(matchModelOption(models, '4 Neon')?.id, 'e6fa609c3fa255c0')
  assert.equal(matchModelOption(models, '4 Carbon')?.locked, true)
  assert.equal(matchModelOption(models, 'nonexistent'), null)
})
