/**
 * Centralized Gemini Web (2026) DOM selectors and self-contained page evaluation helpers.
 * All selectors live here so any future Gemini web UI changes only require editing this file.
 *
 * IMPORTANT: Functions in `BROWSER_DOM_SOURCE` run inside `page.evaluate()` and receive `{ S, arg }`
 * where `S` is `SELECTORS` passed as JSON data — zero outer-scope closures and zero `eval()`.
 */

export const SELECTORS = Object.freeze({
  inputArea: 'input-area-v2',
  textbox: 'rich-textarea [contenteditable="true"], [role="textbox"][contenteditable="true"]',
  modeMenuButton: 'button[data-test-id="bard-mode-menu-button"]',
  modeMenuPopover: '[data-test-id="bard-mode-desktop-gem-menu"]',
  modelOption: 'gem-menu-item[role="menuitemradio"][data-mode-id], gem-menu-item[role="menuitemradio"][data-test-id^="bard-mode-option-"]',
  thinkingTrigger: 'gem-menu-item[value="thinking_level"]',
  thinkingOption: 'gem-menu-item[role="menuitemradio"]:not([data-mode-id])',
  localUploaderButton: 'button[data-test-id="local-images-files-uploader-button"]',
  hiddenFileInput: 'input[type="file"].hidden-file-input, input[type="file"]',
  attachmentPreview: 'uploader-file-preview, [data-test-id*="file-preview"], [data-test-id="uploaded-file"], .file-preview-container, button[aria-label*="移除"], button[aria-label*="Remove file"]',
  modelResponse: 'model-response',
  responseContainerFallback: '.response-container',
  answerMarkdown: 'message-content .markdown, .model-response-text .markdown',
  thoughtsContainer: 'model-thoughts, thinking-overlay, .thoughts-container, [data-test-id*="thought"]',
  newChatLink: 'a[href="/app"]',
})

/**
 * Pure tiered thinking-level matcher used by Node verification & unit tests.
 * Mirrors the exact browser-side `inPage.markTargetThinking` rules:
 *   Pass 1: exact full text or exact first token (`"高"` -> `"高 超级详尽"`, never `"低 快速、高效"`)
 *   Pass 2: word-boundary prefix (`full.startsWith(needle + ' ')`)
 *   Pass 3: prefix match for queries of length >= 2
 *   Pass 4: substring match ONLY for queries of length >= 3
 *
 * @template {{ label?: string, shortLabel?: string, id?: string }} T
 * @param {readonly T[]} items
 * @param {string} target
 * @returns {T | null}
 */
export function matchThinkingOption(items, target) {
  const needle = String(target || '').replace(/\s+/g, ' ').trim().toLowerCase()
  if (!needle || !Array.isArray(items) || items.length === 0) return null

  const normalized = items.map((item) => {
    const full = String(item?.label || item?.id || '').replace(/\s+/g, ' ').trim().toLowerCase()
    const first = String(item?.shortLabel || item?.id || full.split(' ')[0] || '').trim().toLowerCase()
    return { item, full, first }
  })

  const p1 = normalized.find(x => x.full === needle || x.first === needle)
  if (p1) return p1.item

  const p2 = normalized.find(x => x.full.startsWith(needle + ' '))
  if (p2) return p2.item

  if (needle.length >= 2) {
    const p3 = normalized.find(x => x.full.startsWith(needle))
    if (p3) return p3.item
  }

  if (needle.length >= 3) {
    const p4 = normalized.find(x => x.full.includes(needle))
    if (p4) return p4.item
  }

  return null
}

/**
 * Pure tiered model matcher used by Node verification & unit tests.
 * @template {{ id?: string, tid?: string, shortName?: string, subtitle?: string, label?: string }} T
 * @param {readonly T[]} items
 * @param {string} target
 * @returns {T | null}
 */
export function matchModelOption(items, target) {
  const needle = String(target || '').replace(/\s+/g, ' ').trim().toLowerCase()
  if (!needle || !Array.isArray(items) || items.length === 0) return null

  const normalized = items.map((item) => {
    const id = String(item?.id || '').trim().toLowerCase()
    const tid = String(item?.tid || '').trim().toLowerCase()
    const shortName = String(item?.shortName || '').replace(/\s+/g, ' ').trim().toLowerCase()
    const subtitle = String(item?.subtitle || '').replace(/\s+/g, ' ').trim().toLowerCase()
    const label = String(item?.label || '').replace(/\s+/g, ' ').trim().toLowerCase()
    return { item, id, tid, shortName, subtitle, label }
  })

  const p1 = normalized.find(x => x.id === needle || (x.tid && x.tid === needle))
  if (p1) return p1.item

  const p2 = normalized.find(x => x.shortName === needle || x.subtitle === needle || x.label === needle)
  if (p2) return p2.item

  if (needle.length >= 2) {
    const p3 = normalized.find(x => x.shortName.startsWith(needle) || x.label.startsWith(needle))
    if (p3) return p3.item
  }

  if (needle.length >= 3) {
    const p4 = normalized.find(x => x.label.includes(needle) || x.shortName.includes(needle))
    if (p4) return p4.item
  }

  return null
}

/**
 * Determine whether the selected thinking level is a deep/high thinking tier
 * based on the live web thinking menu ordering (or exact first-token match),
 * avoiding substring traps like matching "高" inside "低 快速、高效".
 *
 * @param {readonly { id?: string, shortLabel?: string, label?: string, selected?: boolean }[]} thinkingLevels
 * @returns {boolean}
 */
export function isDeepThinkingSelection(thinkingLevels) {
  if (!Array.isArray(thinkingLevels) || thinkingLevels.length === 0) return false
  const idx = thinkingLevels.findIndex(t => !!t?.selected)
  if (idx < 0) return false
  if (thinkingLevels.length >= 2 && idx === thinkingLevels.length - 1) return true
  const sel = thinkingLevels[idx]
  const tok = String(sel?.shortLabel || sel?.id || String(sel?.label || '').trim().split(/\s+/)[0] || '').trim()
  return /^(高|high|extended|max|deep)$/i.test(tok)
}

/**
 * Browser-side helper snippet embedded into generated Ego `.mjs` scripts.
 * Each method takes `({ S, arg })` so it is 100% pure & CSP-safe inside `page.evaluate()`.
 */
export const BROWSER_DOM_SOURCE = /* js */ `
export const SELECTORS = ${JSON.stringify(SELECTORS, null, 2)};

export const evalInPage = (page, fn, arg = null) => page.evaluate(fn, { S: SELECTORS, arg });

export const inPage = {
  inspectState: ({ S }) => {
    const url = location.href;
    const bodyText = (document.body?.innerText || '').slice(0, 6000);
    const hasTextbox = !!document.querySelector(S.textbox);

    // 1. Login wall detection
    if (
      url.includes('accounts.google.com') ||
      (!hasTextbox && /\\b(Sign in|Log in)\\b|登录.*Google|立即登录/i.test(bodyText))
    ) {
      return {
        block: { code: 'not_logged_in', message: 'Gemini web session is not logged in. Please sign in inside Ego browser.' },
      };
    }

    // 2. CAPTCHA / unusual traffic detection
    if (
      url.includes('/sorry/') ||
      document.querySelector('iframe[src*="recaptcha"], iframe[src*="turnstile"], #captcha-form') ||
      /unusual traffic|verify you are human|verify you're human|异常流量|人机验证|我不是机器人/i.test(bodyText)
    ) {
      return {
        block: { code: 'captcha_or_challenge', message: 'Google human verification or unusual traffic check detected. Resolve it manually in Ego.' },
      };
    }

    // 3. Quota / limit notice detection
    const latestResp = [...document.querySelectorAll(S.modelResponse)].at(-1);
    const latestText = (latestResp?.innerText || '').slice(0, 1200);
    const alertText = [...document.querySelectorAll('[role="alert"], .error-banner, snack-bar-container')]
      .map(el => el.innerText || '')
      .join(' ');
    if (
      /reached your limit|usage limit|try again later|too many requests|已达到.*上限|请求过于频繁|稍后再试/i.test(alertText + '\\n' + latestText)
    ) {
      return {
        block: { code: 'quota_or_limit', message: 'Gemini web rate limit or quota message detected on the page.' },
      };
    }

    // 4. Active generation detection
    const area = document.querySelector(S.inputArea) || document;
    const stopBtn = [...area.querySelectorAll('button')].find(btn => {
      if (btn.offsetParent === null || btn.disabled) return false;
      const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
      const tid = (btn.getAttribute('data-test-id') || '').toLowerCase();
      const cls = String(btn.className || '').toLowerCase();
      const icon = (btn.querySelector('mat-icon')?.textContent || '').trim().toLowerCase();
      return (
        cls.includes('stop') ||
        tid.includes('stop') ||
        aria.includes('stop') ||
        aria.includes('停止') ||
        icon === 'stop' ||
        icon === 'stop_circle' ||
        icon === 'square'
      );
    });

    const responses = document.querySelectorAll(S.modelResponse);
    const fallbackResponses = responses.length > 0 ? responses : document.querySelectorAll(S.responseContainerFallback);
    const lastResp = fallbackResponses.length > 0 ? fallbackResponses[fallbackResponses.length - 1] : null;
    const streaming = !!(
      stopBtn ||
      lastResp?.querySelector('[aria-busy="true"], .response-streaming, bard-avatar[data-is-loading="true"], .loading-content-spinner')
    );

    // Extract clean answer markdown without model-thoughts UI chrome
    let answer = '';
    let hasThoughts = false;
    if (lastResp) {
      hasThoughts = !!lastResp.querySelector(S.thoughtsContainer);
      const md = lastResp.querySelector(S.answerMarkdown);
      if (md) {
        const clone = md.cloneNode(true);
        for (const t of clone.querySelectorAll(S.thoughtsContainer)) t.remove();
        answer = (clone.innerText || clone.textContent || '').trim();
      } else {
        const clone = lastResp.cloneNode(true);
        for (const t of clone.querySelectorAll(S.thoughtsContainer)) t.remove();
        answer = (clone.innerText || '').trim();
      }
    }

    const modeBtn = document.querySelector(S.modeMenuButton);
    const modeAria = (modeBtn?.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
    const modeText = (modeBtn?.innerText || '').replace(/\\s+/g, ' ').trim();

    const sendBtn = [...area.querySelectorAll('button')].find(btn => {
      if (btn.offsetParent === null || btn.disabled) return false;
      const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
      const tid = (btn.getAttribute('data-test-id') || '').toLowerCase();
      const cls = String(btn.className || '').toLowerCase();
      const icon = (btn.querySelector('mat-icon')?.textContent || '').trim().toLowerCase();
      if (cls.includes('stop') || tid.includes('stop') || aria.includes('stop') || aria.includes('停止')) return false;
      return (
        cls.includes('send-button') ||
        tid.includes('send') ||
        aria.includes('send') ||
        aria.includes('发送') ||
        aria.includes('envoyer') ||
        icon === 'send' ||
        icon === 'arrow_upward'
      );
    });

    const uploading = !!area.querySelector('mat-progress-bar, mat-progress-spinner, [role="progressbar"]');
    const previewEls = [...area.querySelectorAll(S.attachmentPreview)].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });

    return {
      block: null,
      url,
      title: document.title || '',
      hasTextbox,
      isGenerating: streaming,
      responseCount: fallbackResponses.length,
      answer,
      hasThoughts,
      modeAria,
      modeText,
      canSend: !!sendBtn,
      uploading,
      attachmentCount: previewEls.length,
    };
  },

  isModeMenuReady: ({ S }) => {
    const popover = document.querySelector(S.modeMenuPopover);
    if (!popover) return false;
    const rect = popover.getBoundingClientRect();
    if (rect.width <= 20 || rect.height <= 20) return false;
    if (getComputedStyle(popover).opacity === '0') return false;
    const opts = [...popover.querySelectorAll(S.modelOption)];
    return opts.some(el => {
      const r = el.getBoundingClientRect();
      return r.width > 20 && r.height > 20;
    });
  },

  isModeMenuClosed: ({ S }) => {
    const popover = document.querySelector(S.modeMenuPopover);
    if (!popover) return true;
    const r = popover.getBoundingClientRect();
    return r.width === 0 && r.height === 0;
  },

  isThinkingSubmenuVisible: ({ S }) => {
    const menu = document.querySelector(S.modeMenuPopover);
    const trigger = menu?.querySelector(S.thinkingTrigger);
    const controlsId = trigger?.getAttribute('aria-controls');
    const panel = controlsId ? document.getElementById(controlsId) : null;
    let items = panel ? [...panel.querySelectorAll('gem-menu-item[role="menuitemradio"]')] : [];
    if (items.length === 0 && menu) items = [...menu.querySelectorAll(S.thinkingOption)];
    if (items.length === 0) {
      const overlay = document.querySelector('.cdk-overlay-container');
      if (overlay) items = [...overlay.querySelectorAll(S.thinkingOption)];
    }
    return items.some(el => {
      const r = el.getBoundingClientRect();
      return r.width >= 20 && r.height >= 16;
    });
  },

  readModeMenu: ({ S }) => {
    const menu = document.querySelector(S.modeMenuPopover);
    if (!menu) return null;
    const modelItems = [...menu.querySelectorAll(S.modelOption)].map((el, idx) => {
      const id = el.getAttribute('data-mode-id') || el.getAttribute('data-test-id') || ('model_' + idx);
      const raw = (el.innerText || '').trim();
      const lines = raw.split(/\\n+/).map(s => s.trim()).filter(Boolean);
      const locked = id.startsWith('upsell_') || el.getAttribute('aria-disabled') === 'true';
      const selected = el.getAttribute('aria-checked') === 'true' || el.classList.contains('selected');
      const label = lines.length >= 2 ? (lines[0] + ' — ' + lines[1]) : (lines[0] || id);
      const shortName = lines.length >= 2 ? (/^[0-9]/.test(lines[1]) ? lines[1] : lines[0]) : (lines[0] || id);
      return {
        id,
        shortName,
        subtitle: lines.length >= 2 ? (shortName === lines[1] ? lines[0] : lines[1]) : '',
        label,
        selected,
        locked,
        tid: el.getAttribute('data-test-id') || '',
      };
    });

    const thinkingTrigger = menu.querySelector(S.thinkingTrigger);
    const controlsId = thinkingTrigger?.getAttribute('aria-controls');
    const controlledPanel = controlsId ? document.getElementById(controlsId) : null;
    let rawThinkingEls = controlledPanel
      ? [...controlledPanel.querySelectorAll('gem-menu-item[role="menuitemradio"]')]
      : [];
    if (rawThinkingEls.length === 0) {
      rawThinkingEls = [...menu.querySelectorAll(S.thinkingOption)];
    }
    if (rawThinkingEls.length === 0) {
      const overlay = document.querySelector('.cdk-overlay-container');
      if (overlay) rawThinkingEls = [...overlay.querySelectorAll(S.thinkingOption)];
    }

    const thinkingItems = rawThinkingEls.map((el, idx) => {
      const raw = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
      const parts = raw.split(/\\s+/);
      const selected = el.getAttribute('aria-checked') === 'true' || el.classList.contains('selected');
      const rect = el.getBoundingClientRect();
      return {
        id: parts[0] || raw || ('level_' + idx),
        label: raw,
        shortLabel: parts[0] || raw,
        selected,
        visible: rect.width > 0 && rect.height > 0,
      };
    });

    const modeBtn = document.querySelector(S.modeMenuButton);
    return {
      pickerAria: (modeBtn?.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim(),
      pickerText: (modeBtn?.innerText || '').replace(/\\s+/g, ' ').trim(),
      models: modelItems,
      hasThinkingMenu: !!thinkingTrigger,
      thinkingLevels: thinkingItems,
    };
  },

  markTargetModel: ({ S, arg }) => {
    const needle = String(arg || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const menu = document.querySelector(S.modeMenuPopover);
    if (!menu) return { found: false, reason: 'menu_not_open' };
    const items = [...menu.querySelectorAll(S.modelOption)];
    for (const el of items) el.removeAttribute('data-dsh-gc-target');
    if (!needle) return { found: false, reason: 'empty_target' };

    const parsed = items.map(el => {
      const id = (el.getAttribute('data-mode-id') || '').toLowerCase();
      const tid = (el.getAttribute('data-test-id') || '').toLowerCase();
      const full = (el.innerText || '').replace(/\\s+/g, ' ').trim().toLowerCase();
      const lines = (el.innerText || '').trim().split(/\\n+/).map(s => s.trim().toLowerCase()).filter(Boolean);
      return { el, id, tid, full, lines };
    });

    const matchObj =
      parsed.find(x => x.id === needle || (x.tid && x.tid === needle)) ||
      parsed.find(x => x.full === needle || x.lines.some(l => l === needle)) ||
      (needle.length >= 2 ? parsed.find(x => x.full.startsWith(needle) || x.lines.some(l => l.startsWith(needle))) : null) ||
      (needle.length >= 3 ? parsed.find(x => x.full.includes(needle)) : null);

    if (!matchObj) return { found: false, reason: 'not_found' };
    const match = matchObj.el;
    const id = match.getAttribute('data-mode-id') || '';
    const locked = id.startsWith('upsell_') || match.getAttribute('aria-disabled') === 'true';
    const selected = match.getAttribute('aria-checked') === 'true' || match.classList.contains('selected');
    if (locked) return { found: true, locked: true, selected, text: (match.innerText || '').replace(/\\s+/g, ' ').trim() };
    match.setAttribute('data-dsh-gc-target', 'model');
    return { found: true, locked: false, selected, id, text: (match.innerText || '').replace(/\\s+/g, ' ').trim() };
  },

  markTargetThinking: ({ S, arg }) => {
    const needle = String(arg || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    for (const el of document.querySelectorAll('[data-dsh-gc-target="thinking"]')) {
      el.removeAttribute('data-dsh-gc-target');
    }

    const menu = document.querySelector(S.modeMenuPopover);
    const trigger = menu?.querySelector(S.thinkingTrigger);
    const controlsId = trigger?.getAttribute('aria-controls');
    const controlledPanel = controlsId ? document.getElementById(controlsId) : null;
    let items = controlledPanel
      ? [...controlledPanel.querySelectorAll('gem-menu-item[role="menuitemradio"]')]
      : [];
    if (items.length === 0 && menu) {
      items = [...menu.querySelectorAll(S.thinkingOption)];
    }
    if (items.length === 0) {
      const overlay = document.querySelector('.cdk-overlay-container');
      if (overlay) items = [...overlay.querySelectorAll(S.thinkingOption)];
    }

    const parsed = items.map(el => {
      const normalizedText = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
      const full = normalizedText.toLowerCase();
      const first = full.split(' ')[0] || '';
      return { el, normalizedText, full, first };
    });
    const available = parsed.map(x => x.normalizedText);
    if (!needle) return { found: false, available };

    // Strictly tiered matching: never let substring "高" inside "高效" beat exact "高".
    const matchObj =
      parsed.find(x => x.full === needle || x.first === needle) ||
      parsed.find(x => x.full.startsWith(needle + ' ')) ||
      (needle.length >= 2 ? parsed.find(x => x.full.startsWith(needle)) : null) ||
      (needle.length >= 3 ? parsed.find(x => x.full.includes(needle)) : null);

    if (!matchObj) return { found: false, available };
    const rect = matchObj.el.getBoundingClientRect();
    const selected = matchObj.el.getAttribute('aria-checked') === 'true' || matchObj.el.classList.contains('selected');
    matchObj.el.setAttribute('data-dsh-gc-target', 'thinking');
    return {
      found: true,
      visible: rect.width >= 20 && rect.height >= 16,
      selected,
      id: matchObj.first,
      text: matchObj.normalizedText,
      available,
    };
  },

  markPlusButton: ({ S }) => {
    const area = document.querySelector(S.inputArea) || document;
    for (const el of area.querySelectorAll('[data-dsh-gc-target="plus"]')) el.removeAttribute('data-dsh-gc-target');
    const btn = [...area.querySelectorAll('button')].find(b => {
      if (b.offsetParent === null || b.disabled) return false;
      if (b.getAttribute('data-test-id') === 'bard-mode-menu-button') return false;
      const icon = (b.querySelector('mat-icon')?.textContent || b.querySelector('mat-icon')?.getAttribute('fonticon') || '').trim().toLowerCase();
      const aria = (b.getAttribute('aria-label') || '').toLowerCase();
      return (
        icon === 'plus' ||
        icon === 'add_2' ||
        icon === 'add' ||
        (b.getAttribute('aria-haspopup') === 'menu' && (aria.includes('上传') || aria.includes('upload') || aria.includes('add') || aria.includes('tools')))
      );
    });
    if (!btn) return false;
    btn.setAttribute('data-dsh-gc-target', 'plus');
    return true;
  },

  markUploadFilesItem: ({ S }) => {
    for (const el of document.querySelectorAll('[data-dsh-gc-target="upload-files"]')) el.removeAttribute('data-dsh-gc-target');
    const overlay = document.querySelector('.cdk-overlay-container') || document;
    // Prefer visible menu rows (>= 40x20) in the CDK overlay over hidden/narrow 16x36 inner buttons.
    const items = [...overlay.querySelectorAll('gem-menu-item, [role="menuitem"]')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width >= 40 && r.height >= 20;
    });
    const hit = items.find(el => {
      const icon = (el.querySelector('mat-icon')?.textContent || el.querySelector('mat-icon')?.getAttribute('fonticon') || '').trim().toLowerCase();
      const label = ((el.getAttribute('aria-label') || '') + ' ' + (el.innerText || '')).toLowerCase();
      return (
        icon === 'upload_file' ||
        icon === 'attach_file' ||
        icon === 'drive_folder_upload' ||
        /上传文件|upload\\s*file/i.test(label)
      );
    }) || items[0];
    if (hit) {
      hit.setAttribute('data-dsh-gc-target', 'upload-files');
      return true;
    }
    const legacyBtn = document.querySelector(S.localUploaderButton);
    if (legacyBtn) {
      const r = legacyBtn.getBoundingClientRect();
      if (r.width >= 40 && r.height >= 20) {
        legacyBtn.setAttribute('data-dsh-gc-target', 'upload-files');
        return true;
      }
    }
    return false;
  },

  markSendButton: ({ S }) => {
    const area = document.querySelector(S.inputArea) || document;
    for (const el of area.querySelectorAll('[data-dsh-gc-target="send"]')) el.removeAttribute('data-dsh-gc-target');
    const btn = [...area.querySelectorAll('button')].find(b => {
      if (b.offsetParent === null || b.disabled) return false;
      const aria = (b.getAttribute('aria-label') || '').toLowerCase();
      const tid = (b.getAttribute('data-test-id') || '').toLowerCase();
      const cls = String(b.className || '').toLowerCase();
      const icon = (b.querySelector('mat-icon')?.textContent || '').trim().toLowerCase();
      if (cls.includes('stop') || tid.includes('stop') || aria.includes('stop') || aria.includes('停止')) return false;
      return (
        cls.includes('send-button') ||
        tid.includes('send') ||
        aria.includes('send') ||
        aria.includes('发送') ||
        aria.includes('envoyer') ||
        icon === 'send' ||
        icon === 'arrow_upward'
      );
    });
    if (!btn) return false;
    btn.setAttribute('data-dsh-gc-target', 'send');
    return true;
  },
};
`;
