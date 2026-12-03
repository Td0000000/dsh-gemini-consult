/**
 * Ego browser (ego-lite) adapter for Gemini Web.
 * Spawns `ego-browser nodejs` using short-lived ESM scripts in a private temp directory,
 * never touching user-owned tabs or bypassing human verification gates.
 */

import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BROWSER_DOM_SOURCE, isDeepThinkingSelection, matchThinkingOption } from '../gemini-dom.js'

const RESULT_PREFIX = '__DSH_GC_RESULT__'
const TASK_SPACE_NAME = 'DSH Gemini Consult'
const GEMINI_HOME_URL = 'https://gemini.google.com/app'

export class BrowserAdapterError extends Error {
  constructor(code, message, extra = {}) {
    super(message)
    this.name = 'BrowserAdapterError'
    this.code = code
    Object.assign(this, extra)
  }
}

function buildSharedPrelude() {
  return /* js */ `
${BROWSER_DOM_SOURCE}

${matchThinkingOption.toString()}

${isDeepThinkingSelection.toString()}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const randBetween = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

async function acquireGeminiSpace(preferredSpaceId) {
  const spaces = await listTaskSpaces();
  let entry = undefined;
  if (typeof preferredSpaceId === 'number') {
    entry = spaces.find(s => s.id === preferredSpaceId);
  }
  if (!entry) {
    entry = spaces.find(s => s.name === ${JSON.stringify(TASK_SPACE_NAME)});
  }

  let task;
  if (!entry) {
    task = await taskSpace(${JSON.stringify(TASK_SPACE_NAME)});
  } else if (entry.ownership === 'user') {
    task = await claimTaskSpace(entry.id);
  } else if (entry.ownership === 'agentDelegatedToUser') {
    task = await takeOverTaskSpace(entry.id);
  } else {
    task = await taskSpace(entry.id);
  }

  let page = (await task.pages())[0];
  if (!page) {
    const tabs = await task.tabs();
    if (tabs.length > 0) {
      page = await task.adopt(tabs[0].page);
    } else {
      page = await task.newPage();
    }
  }
  return { task, page };
}

async function ensureOnGemini(task, page, targetUrl) {
  const currentUrl = await page.url();
  const dest = targetUrl || ${JSON.stringify(GEMINI_HOME_URL)};
  if (targetUrl) {
    if (currentUrl !== targetUrl) {
      await page.goto(targetUrl, { timeout: 30000 });
    }
  } else if (!currentUrl.startsWith('https://gemini.google.com/app')) {
    await page.goto(dest, { timeout: 30000 });
  }

  const deadline = Date.now() + 25000;
  let state = null;
  while (Date.now() < deadline) {
    try {
      state = await evalInPage(page, inPage.inspectState);
    } catch {
      state = null;
    }
    if (state?.block) {
      await task.handOff();
      return { ok: false, block: state.block, state, spaceId: task.spaceId };
    }
    if (state?.hasTextbox) {
      return { ok: true, state };
    }
    await sleep(500);
  }
  return {
    ok: false,
    block: { code: 'page_not_ready', message: 'Gemini composer did not become ready within 25s.' },
    state,
    spaceId: task.spaceId,
  };
}

async function waitMenuClosed(page, maxMs = 1500) {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    if (await evalInPage(page, inPage.isModeMenuClosed)) return true;
    await sleep(100);
  }
  return false;
}

async function openModeMenu(page) {
  if (await evalInPage(page, inPage.isModeMenuReady)) return;

  // If a closing popover is still detaching, wait briefly before clicking the button.
  await waitMenuClosed(page, 600);
  if (await evalInPage(page, inPage.isModeMenuReady)) return;

  await page.click(SELECTORS.modeMenuButton, { label: 'Open model picker' });
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (await evalInPage(page, inPage.isModeMenuReady)) {
      await sleep(150);
      return;
    }
    await sleep(100);
  }
  throw new Error('Mode picker menu did not become ready within 8s.');
}

async function openThinkingSubmenu(page) {
  const triggerExists = await page.evaluate((sel) => !!document.querySelector(sel), SELECTORS.thinkingTrigger);
  if (!triggerExists) return false;
  if (await evalInPage(page, inPage.isThinkingSubmenuVisible)) return true;

  await page.hover(SELECTORS.thinkingTrigger, { label: 'Open thinking menu' });
  let deadline = Date.now() + 800;
  while (Date.now() < deadline) {
    if (await evalInPage(page, inPage.isThinkingSubmenuVisible)) {
      await sleep(100);
      return true;
    }
    await sleep(100);
  }

  await page.click(SELECTORS.thinkingTrigger, { label: 'Expand thinking menu' });
  deadline = Date.now() + 1200;
  while (Date.now() < deadline) {
    if (await evalInPage(page, inPage.isThinkingSubmenuVisible)) {
      await sleep(100);
      return true;
    }
    await sleep(100);
  }
  return true;
}

async function closeOverlays(page) {
  for (let i = 0; i < 2; i++) {
    if (await evalInPage(page, inPage.isModeMenuClosed)) break;
    await page.keyboard.press('Escape');
    await waitMenuClosed(page, 1200);
  }
}

function emitResult(payload) {
  console.log(${JSON.stringify(RESULT_PREFIX)} + JSON.stringify(payload));
}
`
}

export class EgoBrowserAdapter {
  constructor(options = {}) {
    this.id = 'ego'
    this.label = 'Ego Browser (ego-lite)'
    this.command = options.command || 'ego-browser'
    this.scriptRoot = options.scriptRoot || join(tmpdir(), 'dsh-gemini-consult-scripts')
  }

  /**
   * Detect whether `ego-browser` is available on PATH.
   * @returns {Promise<{ id: string, label: string, available: boolean, detail: string }>}
   */
  async detect() {
    return new Promise((resolve) => {
      const child = spawn(this.command, ['--version'], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let out = ''
      let err = ''
      const timer = setTimeout(() => {
        child.kill()
        resolve({ id: this.id, label: this.label, available: false, detail: 'Detection timed out after 5s' })
      }, 5000)

      child.stdout.on('data', (d) => { out += d.toString('utf8') })
      child.stderr.on('data', (d) => { err += d.toString('utf8') })
      child.on('error', (e) => {
        clearTimeout(timer)
        resolve({ id: this.id, label: this.label, available: false, detail: e.message })
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        if (code === 0) {
          resolve({
            id: this.id,
            label: this.label,
            available: true,
            detail: (out || err).trim() || 'ego-browser ready',
          })
        } else {
          resolve({
            id: this.id,
            label: this.label,
            available: false,
            detail: (err || out).trim() || `Exited with code ${code}`,
          })
        }
      })
    })
  }

  async runEgoScript(scriptBody, { signal, timeoutMs = 120_000 } = {}) {
    if (signal?.aborted) {
      throw new BrowserAdapterError('aborted', 'Browser operation was aborted before starting.')
    }
    await mkdir(this.scriptRoot, { recursive: true })
    const scriptPath = join(this.scriptRoot, `ego-run-${randomUUID()}.mjs`)
    const fullSource = `${buildSharedPrelude()}\n${scriptBody}\n`
    await writeFile(scriptPath, fullSource, 'utf8')

    const importUrl = pathToFileURL(scriptPath).href
    try {
      return await new Promise((resolve, reject) => {
        const child = spawn(this.command, ['nodejs', '-e', `await import(${JSON.stringify(importUrl)})`], {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        let stdout = ''
        let stderr = ''
        let settled = false

        const finish = (err, value) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          signal?.removeEventListener('abort', onAbort)
          if (err) reject(err)
          else resolve(value)
        }

        const onAbort = () => {
          try { child.kill() } catch {}
          finish(new BrowserAdapterError('aborted', 'Browser operation was aborted.'))
        }
        signal?.addEventListener('abort', onAbort, { once: true })

        const timer = setTimeout(() => {
          try { child.kill() } catch {}
          finish(new BrowserAdapterError('adapter_timeout', `ego-browser subprocess exceeded ${Math.round(timeoutMs / 1000)}s limit.`))
        }, timeoutMs + 30_000)

        child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8') })
        child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8') })

        child.on('error', (err) => {
          finish(new BrowserAdapterError('adapter_spawn_failed', `Failed to start ${this.command}: ${err.message}`))
        })

        child.on('close', (code) => {
          const combined = `${stdout}\n${stderr}`
          const lines = combined.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
          const resultLine = [...lines].reverse().find(l => l.includes(RESULT_PREFIX))
          if (resultLine) {
            try {
              const jsonPart = resultLine.slice(resultLine.indexOf(RESULT_PREFIX) + RESULT_PREFIX.length)
              const parsed = JSON.parse(jsonPart)
              finish(null, parsed)
              return
            } catch (parseErr) {
              finish(new BrowserAdapterError('adapter_protocol_error', `Invalid JSON result from Ego script: ${parseErr.message}`))
              return
            }
          }
          const detail = (stderr || stdout).trim().slice(-1200)
          finish(new BrowserAdapterError(
            'adapter_failed',
            `ego-browser exited (${code ?? 'null'}) without result: ${detail || 'no output'}`,
          ))
        })
      })
    } finally {
      await rm(scriptPath, { force: true }).catch(() => {})
    }
  }

  /**
   * Read live available models & thinking levels from Gemini Web UI.
   * @param {{ spaceId?: number | null, previewModelId?: string, signal?: AbortSignal }} [opts]
   */
  async listOptions(opts = {}) {
    const input = {
      spaceId: opts.spaceId ?? null,
      previewModelId: opts.previewModelId || '',
    }
    const script = /* js */ `
const INPUT = ${JSON.stringify(input)};
const { task, page } = await acquireGeminiSpace(INPUT.spaceId);
const ready = await ensureOnGemini(task, page);
if (!ready.ok) {
  emitResult({ ok: false, spaceId: task.spaceId, ...ready.block });
} else {
  await openModeMenu(page);
  let menuData = await evalInPage(page, inPage.readModeMenu);
  if (menuData?.hasThinkingMenu) {
    await openThinkingSubmenu(page);
    menuData = await evalInPage(page, inPage.readModeMenu);
  }

  const prevSelected = menuData?.models?.find(m => m.selected);
  if (INPUT.previewModelId && prevSelected && INPUT.previewModelId !== prevSelected.id) {
    const mark = await evalInPage(page, inPage.markTargetModel, INPUT.previewModelId);
    if (mark?.found && !mark.locked && !mark.selected) {
      await page.click('[data-dsh-gc-target="model"]', { label: 'Preview Gemini model' });
      await sleep(500);
      await openModeMenu(page);
      if (await page.evaluate((sel) => !!document.querySelector(sel), SELECTORS.thinkingTrigger)) {
        await openThinkingSubmenu(page);
      }
      menuData = await evalInPage(page, inPage.readModeMenu);
      // Restore previously active model so inspection leaves state untouched.
      const restore = await evalInPage(page, inPage.markTargetModel, prevSelected.id);
      if (restore?.found && !restore.locked && !restore.selected) {
        await page.click('[data-dsh-gc-target="model"]', { label: 'Restore Gemini model' });
        await sleep(300);
      }
    }
  }

  await closeOverlays(page);
  const currentUrl = await page.url();
  await task.finish({ keep: [page.label] });
  const currentModelObj = menuData?.models?.find(m => m.selected);
  const currentThinkingObj = menuData?.thinkingLevels?.find(t => t.selected);
  emitResult({
    ok: true,
    browser: 'ego',
    spaceId: task.spaceId,
    currentUrl,
    currentModel: currentModelObj ? currentModelObj.shortName : (menuData?.pickerText || ''),
    currentThinking: currentThinkingObj ? currentThinkingObj.label : '',
    hasThinkingMenu: !!menuData?.hasThinkingMenu,
    models: (menuData?.models || []).map(m => ({
      id: m.id,
      shortName: m.shortName,
      subtitle: m.subtitle,
      label: m.label,
      selected: m.selected,
      locked: m.locked,
    })),
    thinkingLevels: (menuData?.thinkingLevels || []).map(t => ({
      id: t.id,
      label: t.label,
      shortLabel: t.shortLabel,
      selected: t.selected,
    })),
    fetchedAt: Date.now(),
  });
}
`
    return this.runEgoScript(script, { signal: opts.signal, timeoutMs: 60_000 })
  }

  /**
   * Read the current Gemini conversation URL from the dedicated TaskSpace without modifying it.
   * @param {{ spaceId?: number | null, signal?: AbortSignal }} [opts]
   */
  async getCurrentConversation(opts = {}) {
    const input = { spaceId: opts.spaceId ?? null }
    const script = /* js */ `
const INPUT = ${JSON.stringify(input)};
const spaces = await listTaskSpaces();
const entry = (typeof INPUT.spaceId === 'number' && spaces.find(s => s.id === INPUT.spaceId))
  || spaces.find(s => s.name === ${JSON.stringify(TASK_SPACE_NAME)});

if (!entry) {
  emitResult({ ok: true, spaceId: null, url: '', title: '', isConversation: false });
} else {
  const { task, page } = await acquireGeminiSpace(entry.id);
  const url = await page.url();
  const title = await page.title();
  const isConversation = /^https:\\/\\/gemini\\.google\\.com\\/app\\/[a-zA-Z0-9_-]+/.test(url);
  await task.finish({ keep: [page.label] });
  emitResult({ ok: true, spaceId: task.spaceId, url, title, isConversation });
}
`
    return this.runEgoScript(script, { signal: opts.signal, timeoutMs: 30_000 })
  }

  /**
   * Send a question (and optional attachments) to Gemini Web via real Ego browser interactions.
   */
  async ask(opts) {
    const input = {
      spaceId: opts.spaceId ?? null,
      prompt: opts.prompt,
      attachments: opts.attachments || [],
      targetUrl: opts.targetUrl || '',
      forceNewChat: !!opts.forceNewChat,
      modelId: opts.modelId || '',
      thinkingLabel: opts.thinkingLabel || '',
      timeoutSec: opts.timeoutSec ?? 300,
    }

    const script = /* js */ `
const INPUT = ${JSON.stringify(input)};
async function run() {
  const startedAt = Date.now();
  const { task, page } = await acquireGeminiSpace(INPUT.spaceId);

  const destUrl = INPUT.forceNewChat
    ? ${JSON.stringify(GEMINI_HOME_URL)}
    : (INPUT.targetUrl || '');

  const ready = await ensureOnGemini(task, page, destUrl);
  if (!ready.ok) {
    emitResult({ ok: false, spaceId: task.spaceId, ...ready.block });
    return;
  }

  // If forceNewChat and already on a specific /app/<id> URL despite goto, navigate home.
  if (INPUT.forceNewChat && /^https:\\/\\/gemini\\.google\\.com\\/app\\/[a-zA-Z0-9_-]+/.test(ready.state.url)) {
    await page.goto(${JSON.stringify(GEMINI_HOME_URL)}, { timeout: 30000 });
    await sleep(600);
  }

  const preState = await evalInPage(page, inPage.inspectState);
  if (preState?.block) {
    await task.handOff();
    emitResult({ ok: false, spaceId: task.spaceId, ...preState.block });
    return;
  }
  if (preState?.isGenerating) {
    await task.finish({ keep: [page.label] });
    emitResult({
      ok: false,
      spaceId: task.spaceId,
      code: 'page_busy',
      message: 'Gemini web tab is already generating a response. Try again after it finishes.',
    });
    return;
  }

  const warnings = [];

  async function selectThinkingOnce() {
    await openModeMenu(page);
    const hasThinking = await openThinkingSubmenu(page);
    if (!hasThinking) {
      return { supported: false, found: false };
    }
    const tMark = await evalInPage(page, inPage.markTargetThinking, INPUT.thinkingLabel);
    if (!tMark?.found) {
      return { supported: true, found: false, available: tMark?.available || [] };
    }
    if (!tMark.selected) {
      await page.click('[data-dsh-gc-target="thinking"]', { label: 'Select thinking level' });
      await waitMenuClosed(page, 1500);
      await sleep(randBetween(350, 650));
    }
    return { supported: true, found: true, matchedText: tMark.text };
  }

  async function readEffectiveMode() {
    await openModeMenu(page);
    const hasTrigger = await page.evaluate((sel) => !!document.querySelector(sel), SELECTORS.thinkingTrigger);
    if (hasTrigger) {
      await openThinkingSubmenu(page);
    }
    const menuData = await evalInPage(page, inPage.readModeMenu);
    await closeOverlays(page);
    return menuData;
  }

  // 1. Model & Thinking selection (only when configured or explicitly requested)
  if (INPUT.modelId || INPUT.thinkingLabel) {
    if (INPUT.modelId) {
      await openModeMenu(page);
      const mark = await evalInPage(page, inPage.markTargetModel, INPUT.modelId);
      if (!mark?.found) {
        await closeOverlays(page);
        await task.finish({ keep: [page.label] });
        emitResult({
          ok: false,
          spaceId: task.spaceId,
          code: 'model_unavailable',
          message: 'Requested Gemini model "' + INPUT.modelId + '" was not found in the web mode picker.',
        });
        return;
      }
      if (mark.locked) {
        await closeOverlays(page);
        await task.finish({ keep: [page.label] });
        emitResult({
          ok: false,
          spaceId: task.spaceId,
          code: 'model_unavailable',
          message: 'Requested Gemini model "' + INPUT.modelId + '" is locked/upsell on this account.',
        });
        return;
      }
      if (!mark.selected) {
        await page.click('[data-dsh-gc-target="model"]', { label: 'Select Gemini model' });
        await waitMenuClosed(page, 1500);
        await sleep(randBetween(400, 700));
      }
    }

    if (INPUT.thinkingLabel) {
      const selRes = await selectThinkingOnce();
      if (!selRes.supported) {
        warnings.push('Selected model does not expose a thinking-level submenu; keeping model default.');
      } else if (!selRes.found) {
        warnings.push(
          'Thinking level "' + INPUT.thinkingLabel + '" not found on selected model'
          + (selRes.available?.length ? ' (available: ' + selRes.available.join(', ') + ')' : '')
          + '; keeping default.',
        );
      }
    }
    await closeOverlays(page);
  }

  // Read effective model / thinking after selection, and verify thinking stuck if requested
  let activeMenu = await readEffectiveMode();
  if (INPUT.thinkingLabel && activeMenu?.hasThinkingMenu) {
    const expectedThinking = matchThinkingOption(activeMenu.thinkingLevels || [], INPUT.thinkingLabel);
    const currentThinking = (activeMenu.thinkingLevels || []).find(t => t.selected);
    if (expectedThinking && currentThinking && currentThinking.id !== expectedThinking.id) {
      // One clean retry if submenu selection did not stick
      await selectThinkingOnce();
      await closeOverlays(page);
      activeMenu = await readEffectiveMode();
      const verifiedThinking = (activeMenu?.thinkingLevels || []).find(t => t.selected);
      if (!verifiedThinking || verifiedThinking.id !== expectedThinking.id) {
        warnings.push(
          'Requested thinking level "' + INPUT.thinkingLabel + '" did not stick; web currently shows "'
          + (verifiedThinking?.label || 'unknown') + '".',
        );
      }
    }
  }

  const activeModelObj = activeMenu?.models?.find(m => m.selected);
  const activeThinkingObj = activeMenu?.thinkingLevels?.find(t => t.selected);
  const actualModel = activeModelObj ? activeModelObj.shortName : (activeMenu?.pickerText || '');
  const actualThinking = activeThinkingObj ? activeThinkingObj.label : '';

  // 2. Upload attachments if any
  if (INPUT.attachments.length > 0) {
    const hasPlus = await evalInPage(page, inPage.markPlusButton);
    if (!hasPlus) {
      await task.finish({ keep: [page.label] });
      emitResult({
        ok: false,
        spaceId: task.spaceId,
        code: 'upload_failed',
        message: 'Could not locate the upload (+) button in Gemini composer.',
      });
      return;
    }
    await page.click('[data-dsh-gc-target="plus"]', { label: 'Open upload menu' });
    await sleep(450);

    let uploaded = false;
    const hasUploadItem = await evalInPage(page, inPage.markUploadFilesItem);
    if (hasUploadItem) {
      const chooserPromise = page.waitForFileChooser({ timeout: 6000 }).catch(() => null);
      try {
        await page.click('[data-dsh-gc-target="upload-files"]', { label: 'Upload local files' });
      } catch {
        // Fall through to chooser check / hidden input fallback
      }
      const chooser = await chooserPromise;
      if (chooser) {
        await chooser.setFiles(INPUT.attachments);
        uploaded = true;
      }
    }

    if (!uploaded) {
      await page.keyboard.press('Escape');
      await sleep(200);
      const allMedia = INPUT.attachments.every(f => /\\.(png|jpe?g|gif|webp|bmp|mp4|mov|webm)$/i.test(f));
      const fileInputSel = allMedia
        ? 'uploader input[type="file"][accept*="image/"]'
        : 'uploader input[type="file"][accept*=".txt"]';
      await page.setInputFiles(fileInputSel, INPUT.attachments);
    }

    const uploadDeadline = Date.now() + 30000;
    let idleWithoutFullChipsSince = 0;
    let lastAttachmentCount = 0;
    await sleep(600);
    while (Date.now() < uploadDeadline) {
      const st = await evalInPage(page, inPage.inspectState);
      lastAttachmentCount = st?.attachmentCount ?? 0;
      if (!st?.uploading) {
        if (lastAttachmentCount >= INPUT.attachments.length) break;
        if (!idleWithoutFullChipsSince) idleWithoutFullChipsSince = Date.now();
        const idleElapsed = Date.now() - idleWithoutFullChipsSince;
        if (lastAttachmentCount > 0 && idleElapsed >= 2500) break;
        if (lastAttachmentCount === 0 && idleElapsed >= 5000) break;
      } else {
        idleWithoutFullChipsSince = 0;
      }
      await sleep(400);
    }
    if (lastAttachmentCount === 0) {
      warnings.push('Uploaded attachment preview chip was not detected in composer before sending.');
    }
    await sleep(randBetween(400, 750));
  }

  // 3. Snapshot response count before sending
  const beforeState = await evalInPage(page, inPage.inspectState);
  const initialCount = beforeState?.responseCount ?? 0;

  // 4. Focus textbox and insert prompt
  await page.click(SELECTORS.textbox, { label: 'Focus Gemini prompt box' });
  await sleep(randBetween(300, 600));
  await page.keyboard.insertText(INPUT.prompt);

  // Humanized pre-send pause (1.2s - 2.4s)
  await sleep(randBetween(1200, 2400));

  // 5. Click Send button (or Enter fallback)
  const hasSend = await evalInPage(page, inPage.markSendButton);
  if (hasSend) {
    await page.click('[data-dsh-gc-target="send"]', { label: 'Send Gemini prompt' });
  } else {
    await page.keyboard.press('Enter');
  }
  const afterPrepareAt = Date.now();

  // 6. Dual-signal completion polling loop (outside page.evaluate!)
  const isDeepThinking = isDeepThinkingSelection(activeMenu?.thinkingLevels || []);
  const stableMs = isDeepThinking ? 4500 : 3200;
  const deadline = Date.now() + INPUT.timeoutSec * 1000;
  const startAppearDeadline = Date.now() + 25000;

  let lastText = '';
  let lastChangedAt = afterPrepareAt;
  let seenNewResponse = false;
  let finalState = null;
  let partial = false;
  let blockFailure = null;

  while (Date.now() < deadline) {
    await sleep(650);
    const st = await evalInPage(page, inPage.inspectState);
    if (st?.block) {
      await task.handOff();
      blockFailure = st.block;
      break;
    }

    if (st.responseCount > initialCount || st.isGenerating) {
      seenNewResponse = true;
    }

    if (!seenNewResponse && Date.now() > startAppearDeadline) {
      break;
    }

    if (seenNewResponse && st.responseCount > initialCount) {
      const text = st.answer || '';
      if (text !== lastText) {
        lastText = text;
        lastChangedAt = Date.now();
      }
      if (!st.isGenerating && text.length > 0 && (Date.now() - lastChangedAt >= stableMs)) {
        finalState = st;
        break;
      }
    }
    finalState = st;
  }
  const afterSettleAt = Date.now();

  if (blockFailure) {
    emitResult({ ok: false, spaceId: task.spaceId, ...blockFailure });
    return;
  }
  if (!seenNewResponse || !lastText) {
    await task.finish({ keep: [page.label] });
    emitResult({
      ok: false,
      spaceId: task.spaceId,
      code: 'no_response',
      message: 'Gemini did not produce a readable response before timeout.',
    });
    return;
  }

  if (!finalState || finalState.isGenerating || (Date.now() >= deadline && Date.now() - lastChangedAt < stableMs)) {
    partial = true;
  }

  let conversationUrl = await page.url();
  for (let i = 0; i < 6; i++) {
    if (/^https:\\/\\/gemini\\.google\\.com\\/app\\/[a-zA-Z0-9_-]+/.test(conversationUrl)) break;
    await sleep(500);
    conversationUrl = await page.url();
  }
  await sleep(randBetween(1000, 1600));
  await task.finish({ keep: [page.label] });
  const finishedAt = Date.now();

  emitResult({
    ok: true,
    spaceId: task.spaceId,
    answer: lastText,
    partial,
    hasThoughts: !!finalState?.hasThoughts,
    actualModel,
    actualThinking,
    conversationUrl,
    warnings,
    durationMs: finishedAt - startedAt,
    timings: {
      prepareMs: Math.max(0, afterPrepareAt - startedAt),
      generateMs: Math.max(0, lastChangedAt - afterPrepareAt),
      settleMs: Math.max(0, afterSettleAt - lastChangedAt),
      postReadMs: Math.max(0, finishedAt - afterSettleAt),
    },
  });
}
await run();
`
    return this.runEgoScript(script, {
      signal: opts.signal,
      timeoutMs: (opts.timeoutSec ?? 300) * 1000 + 45_000,
    })
  }
}
