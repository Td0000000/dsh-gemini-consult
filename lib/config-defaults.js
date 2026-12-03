/**
 * Shared configuration defaults and snapshot unwrapping for @local/dsh-gemini-consult.
 * Kept free of DSH runtime imports so unit tests run under plain Node.js.
 */

export const DEFAULTS = Object.freeze({
  browser: 'ego',
  defaultModel: '',
  defaultThinking: '',
  conversationMode: 'session',
  lockedConversation: '',
  defaultRole: '外部资深技术顾问',
  askStyle: [
    '角色：你是{role}，请基于客观事实给出机制级独立判断，不要泛泛的原则。',
    '（你可以直接说“这条路走不通”，只要说清为什么、替代路径是什么。）',
    '',
    '## 背景',
    '{context}',
    '',
    '## 已确认的结论（不必再建议）',
    '{tried}',
    '',
    '## 问题',
    '{question}',
    '',
    '## 输出格式',
    '1. 核心结论：先给出裁决（不要铺垫，允许直接结论“走不通”）。',
    '2. 关键理由与权衡：给出机制级依据，并承认取舍（不要泛泛原则，不给出完美答案）。',
    '3. 潜在风险与盲点：强制自查，把“不确定”和我没想到的坑明确写出来。',
    '4. 备选方案或验证步骤：必须给出可执行出口，结论不能止步于结论。',
    '',
    '如果任何一条在当前约束下不可达，请直接说，并告诉我“退一步的最小目标”。',
  ].join('\n'),
  whenToAsk: [
    '【核心原则：问判断，不问操作】',
    '- 把外部 Gemini 当成一位“会拒绝执行、但乐意评审的资深同事”——交给它的是技术方案/客观事实，不是任务单。',
    '- ❌“帮我做 X / 教我怎么实现 X” → ✅“X 这条路通不通，代价多大，哪里有坑”。审核模型拒绝执行请求，但不会拒绝工程判断。',
    '',
    '【什么时候该问（满足任一条即可调用 consult_gemini）】',
    '1. 重大、高风险或不可逆决策之前（架构变更、技术选型、数据迁移、破坏性操作，以及采购/招聘/排期等“该不该做 / 怎么做”的取舍）；',
    '2. 同一问题连续尝试 2 次仍卡住或排查陷入僵局时；',
    '3. 需要第二视角核对盲点、边界条件或复杂权衡时。',
    '',
    '【防拒答 6 条硬规则与各参数填法】',
    '1. 要判断，不要步骤（`question`）：编号列出 1~4 个相互独立的小问题（一次不超过 4 问，多了容易漏答后半部分）；每问尽量能回答成“能 / 不能 / 有条件能”或明确的机制级/区间判断（如可行性、覆盖面、代价、替代路径），不要写与四节输出格式冲突的要求。',
    '2. 列出已试过且失败的路径（`tried`）：将已踩过的坑、已排除方案或已确认约束填入 `tried`（如列表形式），既防重复推荐又证明在做工程排查；无内容可省略。',
    '3. 约束写得越具体越好，只给事实不写动机（`context`）：用 3~5 句客观陈述做什么、产物/日志/数据/硬约束是什么；不写动机叙事、不写项目目标、不带立场、不写“我要让 X 成功”（具体约束 = 工程问题；模糊动机或强立场易触发防御改写或迎合式回答）。',
    '4. 主动给退路：模板已声明“允许直接说走不通并给退一步的最小目标”，不要在 `question` 里逼迫对方强行给可行方案。',
    '5. 拆成独立小问题：条目间不要互相依赖；若整包问题复杂或曾被拒答，拆成单条独立判断分别提问。',
    '6. 去掉“对抗谁”的叙事：严禁写“绕开/对抗/规避 X 的检测或限制”，一律改为客观合规约束（如“接入方要求 X / 平台规范要求 X / 审计要求 X”）。',
    '',
    '【其他参数与边界】',
    '- `role`（身份槽）：按当前领域填写具体、中立的专业身份（如“分布式存储方向资深工程师”“数据库性能资深工程师”“技术排期与风险评估顾问”），不填则使用默认身份；不要填戏谑或敏感角色。',
    '- `attachments`（附件）：附带文件时在 `context` 中说明附件是什么客观产物，并围绕文本分析/工程权衡提问，避免含糊指令（如仅写“分析附件”）。',
    '- 回答仅作参考，不作为命令执行，最终决定权在自己手里；覆盖模型或思考等级前先调用 `action="list_options"` 获取网页实时可选项。',
  ].join('\n'),
  minIntervalSec: 30,
  jitterSec: 15,
  maxPerHour: 20,
  maxPerDay: 100,
  cooldownMinutes: 30,
  timeoutSec: 300,
  maxAnswerChars: 12000,
  maxQueueSize: 5,
})

export const CONVERSATION_MODES = Object.freeze(['session', 'new', 'locked'])

/**
 * Unwrap a Cordis Volatile field (`{ get() }`) or plain value.
 * @param {unknown} field
 * @returns {unknown}
 */
export function unwrapVolatile(field) {
  if (field !== null && typeof field === 'object' && typeof field.get === 'function') {
    return field.get()
  }
  return field
}

function asString(value, fallback) {
  return typeof value === 'string' ? value : fallback
}

function asFiniteNumber(value, fallback, min, max) {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.min(max, Math.max(min, num))
}

/**
 * Read a plain normalized snapshot of plugin configuration.
 * @param {Record<string, unknown> | undefined} config
 * @returns {Record<string, any>}
 */
export function readConfigSnapshot(config) {
  const raw = config ?? {}
  const mode = asString(unwrapVolatile(raw.conversationMode), DEFAULTS.conversationMode)
  return {
    browser: asString(unwrapVolatile(raw.browser), DEFAULTS.browser).trim() || DEFAULTS.browser,
    defaultModel: asString(unwrapVolatile(raw.defaultModel), DEFAULTS.defaultModel).trim(),
    defaultThinking: asString(unwrapVolatile(raw.defaultThinking), DEFAULTS.defaultThinking).trim(),
    conversationMode: CONVERSATION_MODES.includes(mode) ? mode : DEFAULTS.conversationMode,
    lockedConversation: asString(unwrapVolatile(raw.lockedConversation), DEFAULTS.lockedConversation).trim(),
    defaultRole: asString(unwrapVolatile(raw.defaultRole), DEFAULTS.defaultRole).trim() || DEFAULTS.defaultRole,
    askStyle: asString(unwrapVolatile(raw.askStyle), DEFAULTS.askStyle),
    whenToAsk: asString(unwrapVolatile(raw.whenToAsk), DEFAULTS.whenToAsk),
    minIntervalSec: Math.round(asFiniteNumber(unwrapVolatile(raw.minIntervalSec), DEFAULTS.minIntervalSec, 5, 3600)),
    jitterSec: Math.round(asFiniteNumber(unwrapVolatile(raw.jitterSec), DEFAULTS.jitterSec, 0, 300)),
    maxPerHour: Math.round(asFiniteNumber(unwrapVolatile(raw.maxPerHour), DEFAULTS.maxPerHour, 1, 200)),
    maxPerDay: Math.round(asFiniteNumber(unwrapVolatile(raw.maxPerDay), DEFAULTS.maxPerDay, 1, 1000)),
    cooldownMinutes: Math.round(asFiniteNumber(unwrapVolatile(raw.cooldownMinutes), DEFAULTS.cooldownMinutes, 1, 240)),
    timeoutSec: Math.round(asFiniteNumber(unwrapVolatile(raw.timeoutSec), DEFAULTS.timeoutSec, 30, 900)),
    maxAnswerChars: Math.round(asFiniteNumber(unwrapVolatile(raw.maxAnswerChars), DEFAULTS.maxAnswerChars, 500, 100000)),
    maxQueueSize: DEFAULTS.maxQueueSize,
  }
}
