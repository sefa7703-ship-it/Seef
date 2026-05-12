const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const QUEUE_DIR = path.join(__dirname, 'queue');
const NOTEBOOKLM_URL = 'https://notebooklm.google.com';

async function findAddNoteButton(page) {
  const candidates = [
    'button[aria-label*="note" i]',
    'button[aria-label*="Add" i]',
    '[data-action="create-note"]',
    'button:has-text("Add note")',
    'button:has-text("New note")',
    'button:has-text("+")',
    '.add-note-btn',
    '[jsname][aria-label*="note" i]',
  ];
  for (const sel of candidates) {
    try {
      const el = page.locator(sel).first();
      if (await el.isVisible({ timeout: 800 })) return el;
    } catch (_) {}
  }
  return null;
}

async function addNoteToPage(page, content) {
  const btn = await findAddNoteButton(page);
  if (!btn) {
    console.error('[bridge] Could not find "Add note" button. Make sure you are inside a notebook.');
    return false;
  }

  await btn.click();
  await page.waitForTimeout(600);

  // NotebookLM note editor — try contenteditable first, then textarea
  let editor = null;
  for (const sel of ['div[contenteditable="true"]', 'textarea']) {
    const el = page.locator(sel).last();
    if (await el.isVisible({ timeout: 1000 }).catch(() => false)) {
      editor = el;
      break;
    }
  }

  if (!editor) {
    console.error('[bridge] Could not find note editor after clicking Add button.');
    return false;
  }

  await editor.fill(content);
  await page.waitForTimeout(300);

  // Save via Ctrl+Enter; fall back to clicking a Save button if present
  await page.keyboard.press('Control+Enter');
  await page.waitForTimeout(400);

  const saveBtn = page.locator('button:has-text("Save"), button[aria-label*="save" i]').first();
  if (await saveBtn.isVisible({ timeout: 600 }).catch(() => false)) {
    await saveBtn.click();
    await page.waitForTimeout(300);
  }

  return true;
}

async function processQueue(page) {
  if (!fs.existsSync(QUEUE_DIR)) return;
  const files = fs.readdirSync(QUEUE_DIR)
    .filter(f => f.endsWith('.txt'))
    .sort();

  for (const file of files) {
    const filePath = path.join(QUEUE_DIR, file);
    let content;
    try {
      content = fs.readFileSync(filePath, 'utf-8').trim();
    } catch (_) {
      continue; // file already consumed
    }
    if (!content) { fs.unlinkSync(filePath); continue; }

    console.log(`[bridge] Adding note: "${content.slice(0, 60)}${content.length > 60 ? '...' : ''}"`);
    const ok = await addNoteToPage(page, content);
    if (ok) {
      fs.unlinkSync(filePath);
      console.log('[bridge] Note added successfully.');
    } else {
      console.error('[bridge] Failed to add note — leaving in queue for retry.');
    }
  }
}

async function main() {
  const browser = await chromium.launch({ headless: false, args: ['--start-maximized'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  console.log('[bridge] Opening NotebookLM...');
  await page.goto(NOTEBOOKLM_URL, { waitUntil: 'domcontentloaded' });

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await new Promise(resolve => {
    rl.question('\n[bridge] Log in to Google, open a notebook, then press ENTER: ', resolve);
  });
  rl.close();

  fs.mkdirSync(QUEUE_DIR, { recursive: true });

  // Drain any notes queued before the bridge started
  await processQueue(page);

  let processing = false;
  fs.watch(QUEUE_DIR, async (eventType, filename) => {
    if (!filename || !filename.endsWith('.txt')) return;
    if (processing) return;
    processing = true;
    await new Promise(r => setTimeout(r, 150)); // let write finish
    await processQueue(page);
    processing = false;
  });

  console.log('\n[bridge] Ready. Notes written to ./queue/*.txt will appear in your notebook.\n');

  await new Promise(() => {}); // keep alive until Ctrl-C
}

process.on('SIGINT', () => { console.log('\n[bridge] Shutting down.'); process.exit(0); });

main().catch(err => { console.error('[bridge] Fatal:', err.message); process.exit(1); });
