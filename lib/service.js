/**
 * Host business service shared by the `consult_gemini` agent tool and the Settings UI RPC routes.
 */

import { readConfigSnapshot } from './config-defaults.js'
import { ConsultValidationError, formatConsultPrompt, truncateAnswer, validateAttachments } from './prompt.js'
import { ConsultQueue, ConsultQueueError } from './queue.js'
import { BrowserAdapterRegistry } from './adapters/registry.js'
import { ConsultStore } from './store.js'

const CACHE_TTL_MS = 30 * 60 * 1000
const COOLDOWN_TRIGGER_CODES = new Set(['not_logged_in', 'captcha_or_challenge', 'quota_or_limit'])
const GEMINI_CONV_URL_RE = /^https:\/\/gemini\.google\.com\/app\/[a-zA-Z0-9_-]+/

export class GeminiConsultService {
  /**
   * @param {{
   *   store?: ConsultStore,
   *   adapterRegistry?: BrowserAdapterRegistry,
   *   getConfig: () => Record<string, any>,
   * }} options
   */
  constructor(options) {
    this.store = options.store ?? new ConsultStore()
    this.adapterRegistry = options.adapterRegistry ?? new BrowserAdapterRegistry()
    this.rawGetConfig = options.getConfig
    this.getConfig = () => readConfigSnapshot(this.rawGetConfig())
    this.queue = new ConsultQueue({
      store: this.store,
      getConfig: this.getConfig,
    })
  }

  getActiveAdapter(cfg = this.getConfig()) {
    const adapter = this.adapterRegistry.get(cfg.browser)
    if (!adapter) {
      throw new ConsultValidationError(
        'browser_not_found',
        `Configured browser adapter "${cfg.browser}" is not registered.`,
      )
    }
    return adapter
  }

  async getStatus() {
    const cfg = this.getConfig()
    const [adapters, webOptions, queueStatus, taskSpace] = await Promise.all([
      this.adapterRegistry.detectAll(),
      this.store.getWebOptions(),
      this.queue.getStatus(),
      this.store.getTaskSpace(),
    ])
    return {
      ok: true,
      config: cfg,
      adapters,
      webOptions,
      queue: queueStatus,
      taskSpace,
    }
  }

  async clearCooldown() {
    await this.queue.clearCooldown()
    return {
      ok: true,
      queue: await this.queue.getStatus(),
    }
  }

  async listOptions({ refresh = false, previewModelId = '', signal } = {}) {
    const cfg = this.getConfig()
    const cached = await this.store.getWebOptions()
    if (
      !refresh &&
      !previewModelId &&
      cached &&
      cached.browser === cfg.browser &&
      typeof cached.fetchedAt === 'number' &&
      Date.now() - cached.fetchedAt < CACHE_TTL_MS
    ) {
      return {
        ok: true,
        cached: true,
        lockedConversation: cfg.lockedConversation,
        conversationMode: cfg.conversationMode,
        ...cached,
      }
    }

    const adapter = this.getActiveAdapter(cfg)
    const space = await this.store.getTaskSpace()
    const res = await this.queue.enqueue(
      () => adapter.listOptions({ spaceId: space.id, previewModelId, signal }),
      { countsQuota: false, signal },
    )

    if (typeof res?.spaceId === 'number') {
      await this.store.setTaskSpaceId(res.spaceId)
    }

    if (!res?.ok) {
      if (COOLDOWN_TRIGGER_CODES.has(res?.code)) {
        await this.queue.triggerCooldown(cfg.cooldownMinutes, res.message || res.code)
      }
      return {
        ok: false,
        code: res?.code || 'list_options_failed',
        message: res?.message || 'Failed to read model options from Gemini web.',
        cachedWebOptions: cached,
      }
    }

    if (!Array.isArray(res.models) || res.models.length === 0) {
      return {
        ok: false,
        code: 'empty_options',
        message: 'Mode menu returned no models (page menu may not have opened cleanly). Try refreshing again.',
        cachedWebOptions: cached,
      }
    }

    const saved = {
      browser: cfg.browser,
      fetchedAt: res.fetchedAt || Date.now(),
      currentUrl: res.currentUrl || '',
      currentModel: res.currentModel || '',
      currentThinking: res.currentThinking || '',
      hasThinkingMenu: !!res.hasThinkingMenu,
      models: res.models || [],
      thinkingLevels: res.thinkingLevels || [],
    }
    await this.store.setWebOptions(saved)

    return {
      ok: true,
      cached: false,
      lockedConversation: cfg.lockedConversation,
      conversationMode: cfg.conversationMode,
      ...saved,
    }
  }

  async getCurrentConversation({ signal } = {}) {
    const cfg = this.getConfig()
    const adapter = this.getActiveAdapter(cfg)
    const space = await this.store.getTaskSpace()
    const res = await this.queue.enqueue(
      () => adapter.getCurrentConversation({ spaceId: space.id, signal }),
      { countsQuota: false, signal },
    )
    if (typeof res?.spaceId === 'number') {
      await this.store.setTaskSpaceId(res.spaceId)
    }
    return res
  }

  async resolveConversationTarget(cfg, conversationOverride, sessionId) {
    const req = (conversationOverride || 'default').trim()
    if (req === 'new') {
      return { forceNewChat: true, targetUrl: '', modeUsed: 'new' }
    }
    if (GEMINI_CONV_URL_RE.test(req)) {
      return { forceNewChat: false, targetUrl: req, modeUsed: 'explicit_url' }
    }
    if (req === 'continue') {
      const mapped = await this.store.getSessionConversation(sessionId)
      if (mapped) return { forceNewChat: false, targetUrl: mapped, modeUsed: 'session_continue' }
      if (cfg.lockedConversation && GEMINI_CONV_URL_RE.test(cfg.lockedConversation)) {
        return { forceNewChat: false, targetUrl: cfg.lockedConversation, modeUsed: 'locked_fallback' }
      }
      return { forceNewChat: false, targetUrl: '', modeUsed: 'current_tab' }
    }
    if (req !== 'default') {
      throw new ConsultValidationError(
        'invalid_conversation',
        `Invalid conversation parameter "${req}". Expected "default", "new", "continue", or a https://gemini.google.com/app/<id> URL.`,
      )
    }

    if (cfg.conversationMode === 'new') {
      return { forceNewChat: true, targetUrl: '', modeUsed: 'new' }
    }
    if (cfg.conversationMode === 'locked') {
      if (!cfg.lockedConversation || !GEMINI_CONV_URL_RE.test(cfg.lockedConversation)) {
        throw new ConsultValidationError(
          'locked_conversation_missing',
          'conversationMode is set to "locked", but lockedConversation is empty or not a valid Gemini /app/<id> URL.',
        )
      }
      return { forceNewChat: false, targetUrl: cfg.lockedConversation, modeUsed: 'locked' }
    }

    // Default: 'session' — each DSH session maps to its own Gemini conversation.
    if (sessionId) {
      const mapped = await this.store.getSessionConversation(sessionId)
      if (mapped) {
        return { forceNewChat: false, targetUrl: mapped, modeUsed: 'session' }
      }
      return { forceNewChat: true, targetUrl: '', modeUsed: 'session_new' }
    }
    return { forceNewChat: true, targetUrl: '', modeUsed: 'new' }
  }

  async ask({
    role,
    question,
    context,
    tried,
    conversation,
    model,
    thinking,
    attachments,
    sessionId,
    signal,
  }) {
    const cleanQuestion = String(question ?? '').trim()
    if (!cleanQuestion) {
      throw new ConsultValidationError('invalid_question', 'question must be a non-empty string.')
    }

    const verifiedAttachments = await validateAttachments(attachments)
    const cfg = this.getConfig()
    const adapter = this.getActiveAdapter(cfg)
    const routing = await this.resolveConversationTarget(cfg, conversation, sessionId)

    const requestedModel = (typeof model === 'string' && model.trim()) ? model.trim() : cfg.defaultModel
    const requestedThinking = (typeof thinking === 'string' && thinking.trim()) ? thinking.trim() : cfg.defaultThinking

    // Validate against cached web options if present so hallucinated model IDs fail early.
    const cached = await this.store.getWebOptions()
    let resolvedModelId = requestedModel
    if (requestedModel && cached?.models?.length) {
      const needle = requestedModel.toLowerCase()
      const hit = cached.models.find(m =>
        m.id.toLowerCase() === needle ||
        m.shortName.toLowerCase() === needle ||
        m.label.toLowerCase() === needle,
      )
      if (!hit) {
        throw new ConsultValidationError(
          'unknown_model',
          `Model "${requestedModel}" is not in the cached Gemini web list. Call action="list_options" with refresh=true first.`,
        )
      }
      if (hit.locked) {
        throw new ConsultValidationError(
          'model_unavailable',
          `Model "${hit.label}" is locked/upsell on the current Gemini account.`,
        )
      }
      resolvedModelId = hit.id
    }

    const formattedPrompt = formatConsultPrompt(cfg.askStyle, {
      role,
      defaultRole: cfg.defaultRole,
      question: cleanQuestion,
      context,
      tried,
    })

    const space = await this.store.getTaskSpace()
    const res = await this.queue.enqueue(
      async ({ queueWaitMs }) => {
        const out = await adapter.ask({
          spaceId: space.id,
          prompt: formattedPrompt,
          attachments: verifiedAttachments,
          targetUrl: routing.targetUrl,
          forceNewChat: routing.forceNewChat,
          modelId: resolvedModelId,
          thinkingLabel: requestedThinking,
          timeoutSec: cfg.timeoutSec,
          signal,
        })
        return { ...out, queueWaitMs }
      },
      { countsQuota: true, signal },
    )

    if (typeof res?.spaceId === 'number') {
      await this.store.setTaskSpaceId(res.spaceId)
    }

    if (!res?.ok) {
      if (COOLDOWN_TRIGGER_CODES.has(res?.code)) {
        await this.queue.triggerCooldown(cfg.cooldownMinutes, res.message || res.code)
      }
      return {
        ok: false,
        code: res?.code || 'ask_failed',
        message: res?.message || 'Gemini consultation failed.',
        queueWaitMs: res?.queueWaitMs ?? 0,
      }
    }

    // Persist session -> conversation mapping in 'session' mode
    if (
      sessionId &&
      res.conversationUrl &&
      GEMINI_CONV_URL_RE.test(res.conversationUrl) &&
      (routing.modeUsed === 'session' || routing.modeUsed === 'session_new' || routing.modeUsed === 'session_continue')
    ) {
      await this.store.setSessionConversation(sessionId, res.conversationUrl)
    }

    const truncated = truncateAnswer(res.answer, cfg.maxAnswerChars)
    return {
      ok: true,
      answer: truncated.text,
      truncated: truncated.truncated,
      originalChars: truncated.originalChars,
      partial: !!res.partial,
      hasThoughts: !!res.hasThoughts,
      actualModel: res.actualModel || '',
      actualThinking: res.actualThinking || '',
      conversationUrl: res.conversationUrl || '',
      modeUsed: routing.modeUsed,
      warnings: res.warnings || [],
      attachmentsCount: verifiedAttachments.length,
      durationMs: res.durationMs ?? 0,
      queueWaitMs: res.queueWaitMs ?? 0,
      ...(res.timings ? { timings: res.timings } : {}),
    }
  }
}

export { ConsultValidationError, ConsultQueueError }
