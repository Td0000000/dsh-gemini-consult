/**
 * Host entry for @local/dsh-gemini-consult.
 * Exposes `consult_gemini` tool, live system-prompt consultation guidance,
 * volatile plugin Config projected to DSH Settings, and owner-authenticated HTTP RPC routes.
 */

import z from '@deepseek-ai/schemastery'
import { DEFAULTS, readConfigSnapshot } from './lib/config-defaults.js'
import { buildSystemPromptSection } from './lib/prompt.js'
import { GeminiConsultService } from './lib/service.js'

export const name = 'gemini-consult'
export const inject = ['tools', 'systemPrompt']

export const Config = z.object({
  browser: z.string().default(DEFAULTS.browser).volatile(),
  defaultModel: z.string().default(DEFAULTS.defaultModel).volatile(),
  defaultThinking: z.string().default(DEFAULTS.defaultThinking).volatile(),
  conversationMode: z.union([
    z.const('session'),
    z.const('new'),
    z.const('locked'),
  ]).default(DEFAULTS.conversationMode).volatile(),
  lockedConversation: z.string().default(DEFAULTS.lockedConversation).volatile(),
  defaultRole: z.string().default(DEFAULTS.defaultRole).volatile(),
  askStyle: z.string().default(DEFAULTS.askStyle).volatile(),
  whenToAsk: z.string().default(DEFAULTS.whenToAsk).volatile(),
  minIntervalSec: z.number().min(5).max(3600).default(DEFAULTS.minIntervalSec).volatile(),
  jitterSec: z.number().min(0).max(300).default(DEFAULTS.jitterSec).volatile(),
  maxPerHour: z.number().min(1).max(200).default(DEFAULTS.maxPerHour).volatile(),
  maxPerDay: z.number().min(1).max(1000).default(DEFAULTS.maxPerDay).volatile(),
  cooldownMinutes: z.number().min(1).max(240).default(DEFAULTS.cooldownMinutes).volatile(),
  timeoutSec: z.number().min(30).max(900).default(DEFAULTS.timeoutSec).volatile(),
  maxAnswerChars: z.number().min(500).max(100000).default(DEFAULTS.maxAnswerChars).volatile(),
})

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

async function readOptionalJson(request) {
  try {
    const text = await request.text()
    if (!text.trim()) return {}
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function renderToolResultText(value) {
  if (!value || typeof value !== 'object') return String(value ?? '')
  if (value.ok === false) {
    const parts = [`[Gemini Consult Error: ${value.code || 'error'}] ${value.message || 'Unknown error'}`]
    if (typeof value.retryAfterSec === 'number') parts.push(`Retry after: ${value.retryAfterSec}s`)
    return parts.join('\n')
  }

  if (value.action === 'list_options') {
    const lines = [
      `Browser: ${value.browser || 'ego'} (${value.cached ? 'cached' : 'live'})`,
      `Active model: ${value.currentModel || '(unknown)'}${value.currentThinking ? ` | Thinking: ${value.currentThinking}` : ''}`,
      `Current tab URL: ${value.currentUrl || '(none)'}`,
      `Locked conversation: ${value.lockedConversation || '(none)'}`,
      'Models:',
      ...(value.models || []).map(m => `- ${m.id}: ${m.label}${m.selected ? ' [active]' : ''}${m.locked ? ' [locked]' : ''}`),
      'Thinking levels:',
      ...(value.thinkingLevels?.length
        ? value.thinkingLevels.map(t => `- ${t.id}: ${t.label}${t.selected ? ' [active]' : ''}`)
        : ['- (none exposed on current model)']),
    ]
    return lines.join('\n')
  }

  const t = value.timings
  const timingSummary = t && typeof t === 'object'
    ? `durationMs=${value.durationMs ?? 0} (prep=${t.prepareMs ?? 0}ms, gen=${t.generateMs ?? 0}ms, settle=${t.settleMs ?? 0}ms, post=${t.postReadMs ?? 0}ms, queue=${value.queueWaitMs ?? 0}ms)`
    : `durationMs=${value.durationMs ?? 0}`

  const header = [
    `[Gemini Advisor] model=${value.actualModel || 'unknown'}${value.actualThinking ? ` (${value.actualThinking})` : ''}`,
    `mode=${value.modeUsed || 'default'}`,
    value.partial ? 'PARTIAL=true' : null,
    value.truncated ? `TRUNCATED=true (${value.originalChars} chars)` : null,
    value.conversationUrl ? `url=${value.conversationUrl}` : null,
    timingSummary,
  ].filter(Boolean).join(' | ')

  const warnings = Array.isArray(value.warnings) && value.warnings.length > 0
    ? `\nWarnings: ${value.warnings.join('; ')}`
    : ''

  return `${header}${warnings}\n\n${value.answer || ''}`
}

const TOOL_PARAMETERS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: {
      type: 'string',
      enum: ['ask', 'list_options'],
      default: 'ask',
      description: 'Operation: "ask" sends a consultation question; "list_options" returns available Gemini web models, thinking levels, and current conversation status.',
    },
    role: {
      type: 'string',
      description: 'Optional neutral, domain-specific specialist persona for the {role} slot (e.g. "分布式存储方向资深工程师", "数据库性能资深工程师", "技术排期与风险评估顾问"). Omit to use defaultRole.',
    },
    question: {
      type: 'string',
      description: 'Required when action="ask". 1-4 independent numbered engineering judgment questions (answerable as "能 / 不能 / 有条件能" or mechanism-level trade-offs; ask for judgment, NOT implementation steps). Do not paste the template manually.',
    },
    context: {
      type: 'string',
      description: 'Optional objective constraints & facts only (3-5 sentences: what is being evaluated, artifacts, logs, metrics, hard constraints) for the {context} slot. No motivation narrative, project goals, stance, or adversarial "bypass X" phrasing.',
    },
    tried: {
      type: 'string',
      description: 'Optional list of already-attempted failed paths or confirmed conclusions for the {tried} slot ("do not re-suggest"), preventing repeat advice and grounding the engineering review.',
    },
    attachments: {
      type: 'array',
      items: { type: 'string' },
      description: 'Optional absolute file paths (up to 5 files) to upload with the question.',
    },
    conversation: {
      type: 'string',
      description: 'Conversation routing: "default" (follow settings), "new", "continue", or an explicit https://gemini.google.com/app/<id> URL.',
    },
    model: {
      type: 'string',
      description: 'Optional model id or label returned by action="list_options". Omit to use configured default.',
    },
    thinking: {
      type: 'string',
      description: 'Optional thinking level returned by action="list_options". Omit to use configured default.',
    },
    refresh: {
      type: 'boolean',
      default: false,
      description: 'For action="list_options": force a fresh read from the live Gemini web UI.',
    },
  },
}

const TOOL_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    action: { type: 'string' },
    code: { type: 'string' },
    message: { type: 'string' },
    retryAfterSec: { type: 'number' },
    answer: { type: 'string' },
    truncated: { type: 'boolean' },
    originalChars: { type: 'number' },
    partial: { type: 'boolean' },
    hasThoughts: { type: 'boolean' },
    actualModel: { type: 'string' },
    actualThinking: { type: 'string' },
    conversationUrl: { type: 'string' },
    modeUsed: { type: 'string' },
    attachmentsCount: { type: 'number' },
    durationMs: { type: 'number' },
    queueWaitMs: { type: 'number' },
    timings: {
      type: 'object',
      properties: {
        prepareMs: { type: 'number' },
        generateMs: { type: 'number' },
        settleMs: { type: 'number' },
        postReadMs: { type: 'number' },
      },
    },
    warnings: { type: 'array', items: { type: 'string' } },
    browser: { type: 'string' },
    cached: { type: 'boolean' },
    fetchedAt: { type: 'number' },
    currentUrl: { type: 'string' },
    currentModel: { type: 'string' },
    currentThinking: { type: 'string' },
    lockedConversation: { type: 'string' },
    conversationMode: { type: 'string' },
    hasThinkingMenu: { type: 'boolean' },
    models: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          shortName: { type: 'string' },
          subtitle: { type: 'string' },
          label: { type: 'string' },
          selected: { type: 'boolean' },
          locked: { type: 'boolean' },
        },
      },
    },
    thinkingLevels: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          shortLabel: { type: 'string' },
          selected: { type: 'boolean' },
        },
      },
    },
  },
}

/**
 * Activate @local/dsh-gemini-consult Host plugin.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {Record<string, unknown>} config
 */
export function apply(ctx, config) {
  const service = new GeminiConsultService({
    getConfig: () => config,
  })

  // Custom Settings UI owns this namespace's presentation.
  ctx.inject(['settings'], (child) => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber), 'gemini-consult: settings policy')
  })

  // Register authenticated HTTP Fetch routes for the Settings UI (works on Web and Desktop).
  ctx.inject(['connection'], (connCtx) => {
    const routes = [
      {
        path: '/api/gemini-consult/status',
        methods: ['GET'],
        requestBody: 'buffered',
        fetch: async () => {
          try {
            return jsonResponse(await service.getStatus())
          } catch (err) {
            return jsonResponse({ ok: false, code: err?.code || 'status_failed', message: err?.message || String(err) }, 500)
          }
        },
      },
      {
        path: '/api/gemini-consult/refresh-options',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          try {
            const body = await readOptionalJson(request)
            const previewModelId = typeof body.previewModelId === 'string' ? body.previewModelId : ''
            return jsonResponse(await service.listOptions({
              refresh: true,
              previewModelId,
              signal: request.signal,
            }))
          } catch (err) {
            return jsonResponse({ ok: false, code: err?.code || 'refresh_failed', message: err?.message || String(err) })
          }
        },
      },
      {
        path: '/api/gemini-consult/current-conversation',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          try {
            return jsonResponse(await service.getCurrentConversation({ signal: request.signal }))
          } catch (err) {
            return jsonResponse({ ok: false, code: err?.code || 'current_conv_failed', message: err?.message || String(err) })
          }
        },
      },
      {
        path: '/api/gemini-consult/clear-cooldown',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async () => {
          try {
            return jsonResponse(await service.clearCooldown())
          } catch (err) {
            return jsonResponse({ ok: false, code: err?.code || 'clear_cooldown_failed', message: err?.message || String(err) })
          }
        },
      },
    ]

    for (const route of routes) {
      connCtx.effect(() => connCtx.connection.fetch.register(route), `gemini-consult: ${route.path}`)
    }
  })

  // Inject dynamic consultation guidance (whenToAsk + askStyle) into system prompt.
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'gemini-consult:guidance',
    order: 650,
    interpolate: false,
    text: () => buildSystemPromptSection(readConfigSnapshot(config)),
  }), 'gemini-consult: system-prompt section')

  // Register the model-facing advisory tool.
  ctx.effect(() => ctx.tools.register({
    name: 'consult_gemini',
    description: 'Consult the external Gemini web advisor via the user\'s browser as a senior colleague reviewing a technical proposal: ask for mechanism-level engineering judgment ("ask judgment, not execution") with fixed 4-slot output.',
    parameters: TOOL_PARAMETERS_SCHEMA,
    output: {
      schema: TOOL_OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: renderToolResultText(value) }],
    },
    async execute(args, exec) {
      const input = (args && typeof args === 'object') ? args : {}
      const action = input.action || 'ask'
      try {
        if (action === 'list_options') {
          const out = await service.listOptions({
            refresh: !!input.refresh,
            signal: exec?.signal,
          })
          return { action: 'list_options', ...out }
        }
        if (action !== 'ask') {
          return {
            ok: false,
            action: String(action),
            code: 'invalid_action',
            message: `Unknown action "${String(action)}". Use "ask" or "list_options".`,
          }
        }
        const out = await service.ask({
          role: input.role,
          question: input.question,
          context: input.context,
          tried: input.tried,
          conversation: input.conversation,
          model: input.model,
          thinking: input.thinking,
          attachments: input.attachments,
          sessionId: exec?.agent?.id ? String(exec.agent.id) : undefined,
          signal: exec?.signal,
        })
        return { action: 'ask', ...out }
      } catch (err) {
        return {
          ok: false,
          action,
          code: err?.code || 'consult_error',
          message: err?.message || String(err),
          ...(typeof err?.retryAfterSec === 'number' ? { retryAfterSec: err.retryAfterSec } : {}),
        }
      }
    },
  }), 'gemini-consult: consult_gemini tool')
}
