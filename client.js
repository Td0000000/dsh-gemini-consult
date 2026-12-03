window.__ModuleLoader__.load({
  id: '@local/dsh-gemini-consult',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useMemo, useRef, useState } = React;

    const NS = 'geminiConsult';
    const ENTRY_ID = 'gemini-consult';
    const PKG_NAME = '@local/dsh-gemini-consult';

    const zh = {
      navTitle: 'Gemini 顾问',
      pageTitle: 'Gemini 网页顾问',
      pageDesc: '将你在浏览器中登录的网页版 Gemini 作为外部参谋，供 DSH 在关键决策或卡住时提问参考。严格串行与限流保护。',
      statusTitle: '运行状态与限流配额',
      browserLabel: '浏览器通道',
      busyRunning: '执行中（串行锁定）',
      busyIdle: '空闲就绪',
      quotaHour: '本小时已用',
      quotaDay: '今日已用',
      nextAllowed: '下次可发送倒计时',
      cooldownWarning: '当前处于安全冷却期',
      clearCooldown: '解除冷却',
      refreshStatus: '刷新状态',
      modelSectionTitle: '模型与思考等级（从 Gemini 网页实时读取）',
      refreshWeb: '从网页刷新模型列表',
      refreshingWeb: '正在读取 Gemini 网页…',
      lastSynced: '最近读取',
      neverSynced: '尚未读取（将跟随网页当前选中的模式）',
      followWeb: '跟随网页当前选择',
      defaultModel: '默认模型',
      defaultThinking: '默认思考等级',
      lockedSuffix: '（当前账号未解锁）',
      convSectionTitle: '对话模式',
      conversationMode: '对话策略',
      modeSession: '按 DSH 会话映射（每个 DSH 会话对应独立 Gemini 对话）',
      modeNew: '每次提问新建 Gemini 对话',
      modeLocked: '锁定到指定 Gemini 对话',
      lockedUrl: '锁定的对话 URL',
      lockedUrlPlaceholder: 'https://gemini.google.com/app/xxxxxxxx',
      useCurrentTab: '使用当前网页对话',
      fetchingCurrentTab: '读取中…',
      promptSectionTitle: '提问方式与触发时机',
      defaultRole: '默认顾问身份（填充 {role} 占位符，AI 调用时可按问题动态覆盖）',
      defaultRolePlaceholder: '例如：外部资深技术顾问',
      askStyle: '提问方式（支持 {role}、{context}、{tried}、{question} 占位符与固定四节输出约束）',
      whenToAsk: '何时调用与提问规范（注入到 DSH 系统提示：问判断不问操作 / 防拒 6 条硬规则 / 触发时机）',
      limitsSectionTitle: '防封号限流与超时设置',
      minIntervalSec: '最小提问间隔（秒）',
      jitterSec: '随机抖动范围 ±（秒）',
      maxPerHour: '每小时最大提问次数',
      maxPerDay: '每天最大提问次数',
      cooldownMinutes: '遇异常/人机验证冷却（分钟）',
      timeoutSec: '单次等待超时（秒）',
      maxAnswerChars: '返回给 DSH 的最大字符数',
      save: '保存设置',
      saving: '保存中…',
      discard: '放弃修改',
      savedOk: '设置已保存并立即生效（热更新）。',
      saveFailed: '保存被 Host 拒绝，请检查参数范围或是否有更高优先级的配置文件覆盖。',
      readOnlyHint: '当前配置为只读状态，无法保存。',
      dirtyHint: '有未保存的更改',
      loadingHint: '正在加载配置…',
      unavailable: '暂未检测到可用适配器',
    };

    const en = {
      navTitle: 'Gemini Consult',
      pageTitle: 'Gemini Web Advisor',
      pageDesc: 'Consult your logged-in Gemini web session via Ego browser as an external advisor. Strictly serial with rate-limit protection.',
      statusTitle: 'Runtime Status & Quota',
      browserLabel: 'Browser Adapter',
      busyRunning: 'Busy (serial lock active)',
      busyIdle: 'Idle & Ready',
      quotaHour: 'Used (1h)',
      quotaDay: 'Used (24h)',
      nextAllowed: 'Next slot in',
      cooldownWarning: 'Safety cooldown active',
      clearCooldown: 'Clear cooldown',
      refreshStatus: 'Refresh status',
      modelSectionTitle: 'Model & Thinking (Read from Gemini Web)',
      refreshWeb: 'Refresh options from Gemini web',
      refreshingWeb: 'Reading Gemini web UI…',
      lastSynced: 'Last synced',
      neverSynced: 'Not synced yet (follows current Gemini web selection)',
      followWeb: 'Follow current Gemini web selection',
      defaultModel: 'Default model',
      defaultThinking: 'Default thinking level',
      lockedSuffix: ' (unavailable on account)',
      convSectionTitle: 'Conversation Strategy',
      conversationMode: 'Conversation mode',
      modeSession: 'Per DSH session (one Gemini conversation per DSH session)',
      modeNew: 'Start a new Gemini conversation each time',
      modeLocked: 'Lock to a specific Gemini conversation',
      lockedUrl: 'Locked conversation URL',
      lockedUrlPlaceholder: 'https://gemini.google.com/app/xxxxxxxx',
      useCurrentTab: 'Use current Gemini tab',
      fetchingCurrentTab: 'Reading…',
      promptSectionTitle: 'Consultation Style & Trigger Guidance',
      defaultRole: 'Default advisor role (fills {role}; AI can override per question)',
      defaultRolePlaceholder: 'e.g. Senior Independent Technical Advisor',
      askStyle: 'Ask style (supports {role}, {context}, {tried}, and {question} placeholders & 4-section judgment structure)',
      whenToAsk: 'When to consult & rules (system prompt: ask judgment not execution / 6 anti-refusal rules / triggers)',
      limitsSectionTitle: 'Anti-Ban Rate Limits & Timeouts',
      minIntervalSec: 'Minimum interval (sec)',
      jitterSec: 'Random jitter ± (sec)',
      maxPerHour: 'Max requests per hour',
      maxPerDay: 'Max requests per day',
      cooldownMinutes: 'Safety cooldown (minutes)',
      timeoutSec: 'Response timeout (sec)',
      maxAnswerChars: 'Max answer characters',
      save: 'Save changes',
      saving: 'Saving…',
      discard: 'Discard',
      savedOk: 'Settings saved and applied live.',
      saveFailed: 'Save was rejected by Host (check numeric bounds or higher-priority patch overrides).',
      readOnlyHint: 'Configuration is currently read-only.',
      dirtyHint: 'Unsaved changes',
      loadingHint: 'Loading configuration…',
      unavailable: 'unavailable',
    };

    const CSS_TEXT = `
      .dsh-gc-wrap { display: flex; flex-direction: column; gap: 16px; max-width: 760px; color: var(--dsw-alias-label-primary); font-size: 13px; }
      .dsh-gc-head { display: flex; flex-direction: column; gap: 4px; }
      .dsh-gc-title { margin: 0; font-size: 18px; font-weight: 600; color: var(--dsw-alias-label-primary); }
      .dsh-gc-desc { margin: 0; font-size: 13px; color: var(--dsw-alias-label-tertiary); line-height: 1.5; }
      .dsh-gc-card { display: flex; flex-direction: column; gap: 12px; padding: 14px 16px; border-radius: 10px; background: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-2)); border: 1px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2)); }
      .dsh-gc-card-title { margin: 0; font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary); display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
      .dsh-gc-row { display: flex; flex-direction: column; gap: 6px; }
      .dsh-gc-row-inline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .dsh-gc-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
      .dsh-gc-label { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
      .dsh-gc-hint { font-size: 12px; color: var(--dsw-alias-label-tertiary); }
      .dsh-gc-input, .dsh-gc-select, .dsh-gc-textarea {
        width: 100%; box-sizing: border-box; padding: 7px 10px; border-radius: 7px;
        background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
        border: 1px solid var(--dsw-alias-border-l2); font: inherit; font-size: 13px;
      }
      .dsh-gc-textarea { min-height: 156px; resize: vertical; line-height: 1.5; }
      .dsh-gc-input:focus, .dsh-gc-select:focus, .dsh-gc-textarea:focus {
        outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px;
      }
      .dsh-gc-btn {
        padding: 6px 12px; border-radius: 7px; border: 1px solid var(--dsw-alias-border-l2);
        background: var(--dsw-alias-button-elevated-fill, var(--dsw-alias-bg-layer-3));
        color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer;
      }
      .dsh-gc-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
      .dsh-gc-btn:disabled { opacity: 0.55; cursor: not-allowed; }
      .dsh-gc-btn-primary {
        background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-on-color);
        border-color: transparent;
      }
      .dsh-gc-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
      .dsh-gc-stats { display: flex; flex-wrap: wrap; gap: 10px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .dsh-gc-pill { padding: 3px 8px; border-radius: 999px; background: var(--dsw-alias-bg-layer-3); border: 1px solid var(--dsw-alias-border-l2); }
      .dsh-gc-banner { padding: 8px 12px; border-radius: 7px; font-size: 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .dsh-gc-banner-warn { background: var(--dsw-alias-state-warn-secondary); color: var(--dsw-alias-state-warn-label, var(--dsw-alias-label-primary)); border: 1px solid var(--dsw-alias-state-warn-primary); }
      .dsh-gc-banner-ok { background: var(--dsw-alias-state-success-secondary); color: var(--dsw-alias-state-success-primary); border: 1px solid var(--dsw-alias-state-success-primary); }
      .dsh-gc-banner-err { background: var(--dsw-alias-state-error-secondary); color: var(--dsw-alias-state-error-primary); border: 1px solid var(--dsw-alias-state-error-primary); }
      .dsh-gc-footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding-top: 4px; }
    `;

    const FIELDS = [
      'browser', 'defaultModel', 'defaultThinking', 'conversationMode',
      'lockedConversation', 'defaultRole', 'askStyle', 'whenToAsk',
      'minIntervalSec', 'jitterSec', 'maxPerHour', 'maxPerDay',
      'cooldownMinutes', 'timeoutSec', 'maxAnswerChars',
    ];
    const NUM_FIELDS = new Set([
      'minIntervalSec', 'jitterSec', 'maxPerHour', 'maxPerDay',
      'cooldownMinutes', 'timeoutSec', 'maxAnswerChars',
    ]);

    function NavIcon(props) {
      const size = props?.size || 16;
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('path', {
          d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z',
          stroke: 'currentColor', strokeWidth: 1.8, strokeLinejoin: 'round',
        }),
        h('circle', { cx: 18.5, cy: 17.5, r: 2, fill: 'currentColor' }),
      );
    }

    function useConfigFormSnapshot(form) {
      const [snap, setSnap] = useState(() => form.getSnapshot());
      useEffect(() => {
        setSnap(form.getSnapshot());
        return form.subscribe(() => setSnap(form.getSnapshot()));
      }, [form]);
      return snap;
    }

    async function apiJson(url, options) {
      const res = await fetch(url, options);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.message || ('HTTP ' + res.status));
      }
      return data;
    }

    function pickDraft(val) {
      const v = val && typeof val === 'object' ? val : {};
      return {
        browser: typeof v.browser === 'string' ? v.browser : 'ego',
        defaultModel: typeof v.defaultModel === 'string' ? v.defaultModel : '',
        defaultThinking: typeof v.defaultThinking === 'string' ? v.defaultThinking : '',
        conversationMode: typeof v.conversationMode === 'string' ? v.conversationMode : 'session',
        lockedConversation: typeof v.lockedConversation === 'string' ? v.lockedConversation : '',
        defaultRole: typeof v.defaultRole === 'string' ? v.defaultRole : '',
        askStyle: typeof v.askStyle === 'string' ? v.askStyle : '',
        whenToAsk: typeof v.whenToAsk === 'string' ? v.whenToAsk : '',
        minIntervalSec: v.minIntervalSec ?? 30,
        jitterSec: v.jitterSec ?? 15,
        maxPerHour: v.maxPerHour ?? 20,
        maxPerDay: v.maxPerDay ?? 100,
        cooldownMinutes: v.cooldownMinutes ?? 30,
        timeoutSec: v.timeoutSec ?? 300,
        maxAnswerChars: v.maxAnswerChars ?? 12000,
      };
    }

    function makeSettingsComponent(form, t) {
      return function GeminiConsultSettings() {
        const snap = useConfigFormSnapshot(form);
        const baseDraft = useMemo(() => pickDraft(snap.value), [snap.value]);
        const [draft, setDraft] = useState(baseDraft);
        const initializedRef = useRef(snap.status === 'ready');
        const prevBaseRef = useRef(baseDraft);
        const [status, setStatus] = useState(null);
        const [busyAction, setBusyAction] = useState('');
        const [notice, setNotice] = useState(null);
        const [saving, setSaving] = useState(false);

        const dirty = useMemo(() => {
          if (snap.status !== 'ready') return false;
          return FIELDS.some(k => String(draft[k] ?? '') !== String(baseDraft[k] ?? ''));
        }, [snap.status, draft, baseDraft]);

        // Sync initial load and external Host updates when user has no unsaved edits.
        useEffect(() => {
          if (snap.status !== 'ready') return;
          if (!initializedRef.current) {
            initializedRef.current = true;
            prevBaseRef.current = baseDraft;
            setDraft(baseDraft);
            return;
          }
          const wasClean = FIELDS.every(k => String(draft[k] ?? '') === String(prevBaseRef.current[k] ?? ''));
          prevBaseRef.current = baseDraft;
          if (wasClean) {
            setDraft(baseDraft);
          }
        }, [snap.status, baseDraft]);

        async function loadStatus() {
          try {
            const data = await apiJson('api/gemini-consult/status');
            setStatus(data);
          } catch (err) {
            setNotice({ kind: 'err', text: String(err.message || err) });
          }
        }

        useEffect(() => {
          void loadStatus();
        }, []);

        function updateField(key, value) {
          setDraft(prev => ({ ...prev, [key]: value }));
          if (notice?.kind === 'ok') setNotice(null);
        }

        async function handleRefreshWeb(previewModelId) {
          setBusyAction('refresh');
          setNotice(null);
          try {
            const res = await apiJson('api/gemini-consult/refresh-options', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(previewModelId ? { previewModelId } : {}),
            });
            if (!res.ok) {
              setNotice({ kind: 'err', text: res.message || res.code || 'Refresh failed' });
            } else {
              setStatus(prev => ({ ...(prev || {}), webOptions: res }));
            }
          } catch (err) {
            setNotice({ kind: 'err', text: String(err.message || err) });
          } finally {
            setBusyAction('');
            void loadStatus();
          }
        }

        async function handleUseCurrentTab() {
          setBusyAction('currentTab');
          setNotice(null);
          try {
            const res = await apiJson('api/gemini-consult/current-conversation', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: '{}',
            });
            if (!res.ok) {
              setNotice({ kind: 'err', text: res.message || 'Failed to inspect Ego tab' });
            } else if (!res.isConversation || !res.url) {
              setNotice({ kind: 'warn', text: 'Current Ego Gemini tab is not inside a specific /app/<id> conversation yet.' });
            } else {
              updateField('lockedConversation', res.url);
              updateField('conversationMode', 'locked');
            }
          } catch (err) {
            setNotice({ kind: 'err', text: String(err.message || err) });
          } finally {
            setBusyAction('');
          }
        }

        async function handleClearCooldown() {
          setBusyAction('cooldown');
          try {
            await apiJson('api/gemini-consult/clear-cooldown', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: '{}',
            });
            await loadStatus();
          } catch (err) {
            setNotice({ kind: 'err', text: String(err.message || err) });
          } finally {
            setBusyAction('');
          }
        }

        async function handleSave() {
          if (!snap.writable || saving) return;
          const ops = [];
          for (const key of FIELDS) {
            let nextVal = draft[key];
            if (NUM_FIELDS.has(key)) {
              const num = Number(nextVal);
              if (!Number.isFinite(num)) {
                setNotice({ kind: 'err', text: `Invalid number for ${key}` });
                return;
              }
              nextVal = Math.round(num);
            }
            if (String(nextVal ?? '') !== String(baseDraft[key] ?? '')) {
              ops.push({ op: 'set', path: [key], value: nextVal });
            }
          }
          if (ops.length === 0) return;

          setSaving(true);
          setNotice(null);
          try {
            const accepted = await form.mutate(ops, snap.revision);
            if (accepted) {
              setNotice({ kind: 'ok', text: t('savedOk') });
              void loadStatus();
            } else {
              setNotice({ kind: 'err', text: t('saveFailed') });
            }
          } catch (err) {
            setNotice({ kind: 'err', text: String(err.message || err) });
          } finally {
            setSaving(false);
          }
        }

        const adapters = status?.adapters?.length
          ? status.adapters
          : [{ id: 'ego', label: 'Ego Browser (ego-lite)', available: true, detail: '' }];
        const webOptions = status?.webOptions || null;
        const models = webOptions?.models || [];
        const thinkingLevels = webOptions?.thinkingLevels || [];
        const q = status?.queue || null;
        const isLoading = snap.status === 'loading';
        const disabled = isLoading || !snap.writable || saving;

        const hasSavedModel = !!draft.defaultModel && !models.some(m => m.id === draft.defaultModel || m.shortName === draft.defaultModel);
        const hasSavedThinking = !!draft.defaultThinking && !thinkingLevels.some(x => x.id === draft.defaultThinking || x.label === draft.defaultThinking);

        return h('div', { className: 'dsh-gc-wrap' },
          h('style', null, CSS_TEXT),

          h('div', { className: 'dsh-gc-head' },
            h('h2', { className: 'dsh-gc-title' }, t('pageTitle')),
            h('p', { className: 'dsh-gc-desc' }, t('pageDesc')),
          ),

          isLoading && h('div', { className: 'dsh-gc-hint', role: 'status' }, t('loadingHint')),

          notice && h('div', {
            className: 'dsh-gc-banner ' + (notice.kind === 'ok' ? 'dsh-gc-banner-ok' : notice.kind === 'warn' ? 'dsh-gc-banner-warn' : 'dsh-gc-banner-err'),
            role: 'status',
          }, h('span', null, notice.text)),

          // 1. Runtime status & quota card
          h('div', { className: 'dsh-gc-card' },
            h('div', { className: 'dsh-gc-card-title' },
              h('span', null, t('statusTitle')),
              h('button', {
                type: 'button', className: 'dsh-gc-btn', disabled: !!busyAction,
                onClick: () => { void loadStatus(); },
              }, t('refreshStatus')),
            ),
            q && h('div', { className: 'dsh-gc-stats' },
              h('span', { className: 'dsh-gc-pill' }, q.busy ? t('busyRunning') : t('busyIdle')),
              h('span', { className: 'dsh-gc-pill' }, `${t('quotaHour')}: ${q.usedLastHour}/${q.maxPerHour}`),
              h('span', { className: 'dsh-gc-pill' }, `${t('quotaDay')}: ${q.usedLastDay}/${q.maxPerDay}`),
              q.nextAllowedInSec > 0 && h('span', { className: 'dsh-gc-pill' }, `${t('nextAllowed')}: ${q.nextAllowedInSec}s`),
            ),
            q?.cooldownActive && h('div', { className: 'dsh-gc-banner dsh-gc-banner-warn' },
              h('span', null, `${t('cooldownWarning')} (${Math.ceil(q.cooldownRemainingSec / 60)}m): ${q.cooldownReason || ''}`),
              h('button', {
                type: 'button', className: 'dsh-gc-btn', disabled: !!busyAction,
                onClick: () => { void handleClearCooldown(); },
              }, t('clearCooldown')),
            ),
            h('div', { className: 'dsh-gc-row' },
              h('label', { className: 'dsh-gc-label', htmlFor: 'dsh-gc-browser' }, t('browserLabel')),
              h('select', {
                id: 'dsh-gc-browser', className: 'dsh-gc-select', disabled,
                value: draft.browser,
                onChange: e => updateField('browser', e.target.value),
              },
                adapters.map(a => h('option', { key: a.id, value: a.id, disabled: !a.available },
                  `${a.label}${a.available ? (a.detail ? ` — ${a.detail}` : '') : ` (${t('unavailable')}: ${a.detail})`}`,
                )),
              ),
            ),
          ),

          // 2. Model & Thinking (live from Gemini Web)
          h('div', { className: 'dsh-gc-card' },
            h('div', { className: 'dsh-gc-card-title' },
              h('span', null, t('modelSectionTitle')),
              h('button', {
                type: 'button', className: 'dsh-gc-btn', disabled: !!busyAction,
                onClick: () => { void handleRefreshWeb(draft.defaultModel); },
              }, busyAction === 'refresh' ? t('refreshingWeb') : t('refreshWeb')),
            ),
            h('div', { className: 'dsh-gc-hint' },
              webOptions?.fetchedAt
                ? `${t('lastSynced')}: ${new Date(webOptions.fetchedAt).toLocaleString()} (${webOptions.currentModel || '-'}${webOptions.currentThinking ? ` / ${webOptions.currentThinking}` : ''})`
                : t('neverSynced'),
            ),
            h('div', { className: 'dsh-gc-grid' },
              h('div', { className: 'dsh-gc-row' },
                h('label', { className: 'dsh-gc-label', htmlFor: 'dsh-gc-model' }, t('defaultModel')),
                h('select', {
                  id: 'dsh-gc-model', className: 'dsh-gc-select', disabled,
                  value: draft.defaultModel,
                  onChange: e => updateField('defaultModel', e.target.value),
                },
                  h('option', { value: '' }, t('followWeb')),
                  hasSavedModel && h('option', { value: draft.defaultModel }, draft.defaultModel),
                  models.map(m => h('option', { key: m.id, value: m.id, disabled: !!m.locked },
                    `${m.label}${m.locked ? t('lockedSuffix') : ''}`,
                  )),
                ),
              ),
              h('div', { className: 'dsh-gc-row' },
                h('label', { className: 'dsh-gc-label', htmlFor: 'dsh-gc-thinking' }, t('defaultThinking')),
                h('select', {
                  id: 'dsh-gc-thinking', className: 'dsh-gc-select', disabled,
                  value: draft.defaultThinking,
                  onChange: e => updateField('defaultThinking', e.target.value),
                },
                  h('option', { value: '' }, t('followWeb')),
                  hasSavedThinking && h('option', { value: draft.defaultThinking }, draft.defaultThinking),
                  thinkingLevels.map(lv => h('option', { key: lv.id, value: lv.id }, lv.label)),
                ),
              ),
            ),
          ),

          // 3. Conversation mode
          h('div', { className: 'dsh-gc-card' },
            h('h3', { className: 'dsh-gc-card-title' }, t('convSectionTitle')),
            h('div', { className: 'dsh-gc-row' },
              h('label', { className: 'dsh-gc-label', htmlFor: 'dsh-gc-conv-mode' }, t('conversationMode')),
              h('select', {
                id: 'dsh-gc-conv-mode', className: 'dsh-gc-select', disabled,
                value: draft.conversationMode,
                onChange: e => updateField('conversationMode', e.target.value),
              },
                h('option', { value: 'session' }, t('modeSession')),
                h('option', { value: 'new' }, t('modeNew')),
                h('option', { value: 'locked' }, t('modeLocked')),
              ),
            ),
            h('div', { className: 'dsh-gc-row' },
              h('label', { className: 'dsh-gc-label', htmlFor: 'dsh-gc-locked-url' }, t('lockedUrl')),
              h('div', { className: 'dsh-gc-row-inline' },
                h('input', {
                  id: 'dsh-gc-locked-url', type: 'text', className: 'dsh-gc-input', style: { flex: 1 },
                  disabled,
                  placeholder: t('lockedUrlPlaceholder'),
                  value: draft.lockedConversation,
                  onChange: e => updateField('lockedConversation', e.target.value),
                }),
                h('button', {
                  type: 'button', className: 'dsh-gc-btn', disabled: disabled || !!busyAction,
                  onClick: () => { void handleUseCurrentTab(); },
                }, busyAction === 'currentTab' ? t('fetchingCurrentTab') : t('useCurrentTab')),
              ),
            ),
          ),

          // 4. Ask style & When to ask
          h('div', { className: 'dsh-gc-card' },
            h('h3', { className: 'dsh-gc-card-title' }, t('promptSectionTitle')),
            h('div', { className: 'dsh-gc-row' },
              h('label', { className: 'dsh-gc-label', htmlFor: 'dsh-gc-default-role' }, t('defaultRole')),
              h('input', {
                id: 'dsh-gc-default-role', type: 'text', className: 'dsh-gc-input', disabled,
                placeholder: t('defaultRolePlaceholder'),
                value: draft.defaultRole,
                onChange: e => updateField('defaultRole', e.target.value),
              }),
            ),
            h('div', { className: 'dsh-gc-row' },
              h('label', { className: 'dsh-gc-label', htmlFor: 'dsh-gc-ask-style' }, t('askStyle')),
              h('textarea', {
                id: 'dsh-gc-ask-style', className: 'dsh-gc-textarea', disabled,
                value: draft.askStyle,
                onChange: e => updateField('askStyle', e.target.value),
              }),
            ),
            h('div', { className: 'dsh-gc-row' },
              h('label', { className: 'dsh-gc-label', htmlFor: 'dsh-gc-when-to-ask' }, t('whenToAsk')),
              h('textarea', {
                id: 'dsh-gc-when-to-ask', className: 'dsh-gc-textarea', disabled,
                value: draft.whenToAsk,
                onChange: e => updateField('whenToAsk', e.target.value),
              }),
            ),
          ),

          // 5. Rate limits & timeouts
          h('div', { className: 'dsh-gc-card' },
            h('h3', { className: 'dsh-gc-card-title' }, t('limitsSectionTitle')),
            h('div', { className: 'dsh-gc-grid' },
              [
                ['minIntervalSec', 5, 3600],
                ['jitterSec', 0, 300],
                ['maxPerHour', 1, 200],
                ['maxPerDay', 1, 1000],
                ['cooldownMinutes', 1, 240],
                ['timeoutSec', 30, 900],
                ['maxAnswerChars', 500, 100000],
              ].map(([key, min, max]) =>
                h('div', { key, className: 'dsh-gc-row' },
                  h('label', { className: 'dsh-gc-label', htmlFor: `dsh-gc-${key}` }, t(key)),
                  h('input', {
                    id: `dsh-gc-${key}`, type: 'number', min, max, className: 'dsh-gc-input', disabled,
                    value: draft[key],
                    onChange: e => updateField(key, e.target.value),
                  }),
                ),
              ),
            ),
          ),

          // 6. Save / Discard footer
          h('div', { className: 'dsh-gc-footer' },
            !snap.writable && h('span', { className: 'dsh-gc-hint', style: { marginRight: 'auto' } }, t('readOnlyHint')),
            snap.writable && dirty && h('span', { className: 'dsh-gc-hint', style: { marginRight: 'auto' } }, t('dirtyHint')),
            h('button', {
              type: 'button', className: 'dsh-gc-btn',
              disabled: !dirty || saving,
              onClick: () => { setDraft(baseDraft); setNotice(null); },
            }, t('discard')),
            h('button', {
              type: 'button', className: 'dsh-gc-btn dsh-gc-btn-primary',
              disabled: !dirty || disabled,
              onClick: () => { void handleSave(); },
            }, saving ? t('saving') : t('save')),
          ),
        );
      };
    }

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        const t = ctx.locale.bind(NS);
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'gemini-consult: client locale');

        const form = ctx.configForms.get(ENTRY_ID);
        const SettingsPage = makeSettingsComponent(form, t);

        ctx.effect(() => ctx.configForms.whileServed([ENTRY_ID], () => {
          const disposers = [
            ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
              name: 'plugins.bundle.config',
              key: PKG_NAME,
            }, SettingsPage)),
            ctx.slots.inject('settings.section', () => ctx.slots.register({
              name: 'settings.section',
              id: ENTRY_ID,
              order: 45,
              label: () => t('navTitle'),
              locale: NS,
            }, SettingsPage)),
            ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
              name: 'settings.section.icon',
              id: ENTRY_ID,
            }, NavIcon)),
          ];
          return () => {
            for (const d of disposers) d();
          };
        }), 'gemini-consult: settings slots');
      },
    };
  },
});
