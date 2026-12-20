import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const ROOT = process.cwd();
const REPORT_PATH = path.join(ROOT, 'AUDIT_REPORT.md');
const SCREENSHOT_DIR = path.join(ROOT, 'audit_screenshots');

function appendReport(sectionLines) {
  const existing = fs.existsSync(REPORT_PATH) ? fs.readFileSync(REPORT_PATH, 'utf8') : '';
  const withoutOldSmoke = existing.replace(/\r?\n## 5\. Smoke[\s\S]*$/m, '').trimEnd();
  const merged = `${withoutOldSmoke}\n\n${sectionLines.join('\n')}\n`.split(/\r?\n/);
  const capped = merged.length > 150 ? [...merged.slice(0, 149), '…truncated'] : merged;
  fs.writeFileSync(REPORT_PATH, capped.join('\n'), 'utf8');
}

function parseRgb(str) {
  const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/i);
  if (!m) return null;
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
}

function relLum({ r, g, b }) {
  const ch = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

function contrastRatio(c1, c2) {
  const l1 = relLum(c1);
  const l2 = relLum(c2);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Preview server timeout at ${url}`);
}

function killTree(proc) {
  if (!proc || !proc.pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      proc.kill('SIGKILL');
    }
  } catch {
    // ignore
  }
}

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  appendReport(['## 5. Smoke (Playwright)', '- **Status:** SKIPPED: Playwright not installed']);
  console.log('Smoke SKIPPED: Playwright not installed');
  process.exit(0);
}

let browser;
let browserLabel = '';
const launchCandidates = [
  { label: 'msedge', opts: { headless: true, channel: 'msedge' } },
  { label: 'chrome', opts: { headless: true, channel: 'chrome' } },
  { label: 'bundled', opts: { headless: true } },
];
let lastLaunchErr = null;
for (const candidate of launchCandidates) {
  try {
    browser = await chromium.launch(candidate.opts);
    browserLabel = candidate.label;
    break;
  } catch (err) {
    lastLaunchErr = err;
  }
}
if (!browser) {
  const msg = lastLaunchErr instanceof Error ? lastLaunchErr.message.split(/\r?\n/)[0] : String(lastLaunchErr);
  appendReport([
    '## 5. Smoke (Playwright)',
    `- **Status:** SKIPPED: Playwright browsers not installed (${msg.slice(0, 100)})`,
  ]);
  console.log('Smoke SKIPPED: Playwright browsers not installed');
  process.exit(0);
}

if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
  spawnSync('npm run build', { cwd: ROOT, shell: true, stdio: 'inherit' });
}

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const previewProc = spawn(`npx vite preview --port ${PORT} --strictPort --host 127.0.0.1`, {
  cwd: ROOT,
  shell: true,
  stdio: 'ignore',
});

const pageErrors = [];
const consoleErrors = [];
const notFoundUrls = [];
const brokenImgs = [];
const results = [];

async function recordFail(page, name, note) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  try {
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, `fail_${name}.png`) });
  } catch {
    // ignore screenshot failure
  }
  const cleanNote = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 90);
  results.push({ name, status: 'FAIL', note: cleanNote });
}

async function readThemeMetrics(page) {
  return page.evaluate(() => {
    const root = document.querySelector('.min-h-screen') || document.body;
    const s = getComputedStyle(root);
    return {
      fg: s.color,
      bg: s.backgroundColor,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
}

try {
  await waitForServer(BASE_URL);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('response', (res) => {
    if (res.status() === 404) notFoundUrls.push(res.url());
  });

  const checkBrokenImgs = async () => {
    const bad = await page.evaluate(() =>
      [...document.querySelectorAll('img')]
        .filter((img) => img.complete && img.naturalWidth === 0)
        .map((img) => img.getAttribute('src') || 'unknown'),
    );
    for (const s of bad) if (!brokenImgs.includes(s)) brokenImgs.push(s);
    return bad;
  };

  // Case 1: goalhub (onboarding appears on fresh localStorage -> Diag 1 -> Exam)
  try {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.getByText('Выбор цели обучения').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: /Диагностика 1/ }).click();
    await page.locator('nav button[aria-label="Главная"]').waitFor({ state: 'visible' });
    await page.locator('button', { hasText: /Диагностика 1/ }).first().click();
    await page.getByText('Выбор цели обучения').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: /Экзамен по гистологии/ }).click();
    await page.locator('nav button[aria-label="Главная"]').waitFor({ state: 'visible' });
    results.push({ name: 'goalhub', status: 'PASS', note: 'Onboarding -> Diag 1 -> Exam OK' });
  } catch (e) {
    await recordFail(page, 'goalhub', e.message);
  }

  // Case 2: home_themes (dark -> light -> mono contrast & overflow)
  try {
    const darkCheck = await readThemeMetrics(page);
    await page.locator('nav button[aria-label="Профиль"]').click();
    await page.getByRole('button', { name: /Оформление/ }).click();
    await page.getByTestId('theme-btn-light').click();
    await page.waitForTimeout(250);
    const lightCheck = await readThemeMetrics(page);
    await page.getByTestId('accent-btn-mono').click();
    await page.waitForTimeout(250);
    const monoCheck = await readThemeMetrics(page);

    const calc = (m) => {
      const fg = parseRgb(m.fg);
      const bg = parseRgb(m.bg);
      return fg && bg ? contrastRatio(fg, bg) : 0;
    };
    const rDark = calc(darkCheck);
    const rLight = calc(lightCheck);
    const rMono = calc(monoCheck);

    await page.getByRole('button', { name: 'Закрыть', exact: true }).first().click().catch(() => {});
    await page.locator('nav button[aria-label="Главная"]').click();

    const anyOverflow = darkCheck.overflow || lightCheck.overflow || monoCheck.overflow;
    if (anyOverflow || rDark < 4.5 || rLight < 4.5 || rMono < 4.5) {
      await recordFail(
        page,
        'home_themes',
        `overflow=${anyOverflow}, contrast d=${rDark.toFixed(1)} l=${rLight.toFixed(1)} m=${rMono.toFixed(1)}`,
      );
    } else {
      results.push({
        name: 'home_themes',
        status: 'PASS',
        note: `contrast d=${rDark.toFixed(1)} l=${rLight.toFixed(1)} m=${rMono.toFixed(1)}, no overflow`,
      });
    }
  } catch (e) {
    await recordFail(page, 'home_themes', e.message);
  }

  // Case 3: dock_tabs_search
  try {
    const tabs = await page.locator('nav button[aria-label]').all();
    const visited = [];
    for (const tab of tabs) {
      const label = await tab.getAttribute('aria-label');
      await tab.click();
      await page.waitForTimeout(150);
      visited.push(label);
    }
    await page.locator('nav button[aria-label="Главная"]').click();
    await page.getByRole('button', { name: 'Поиск', exact: true }).click();
    await page.getByText('Поиск по базе').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Закрыть', exact: true }).first().click();
    results.push({ name: 'dock_tabs_search', status: 'PASS', note: `${visited.length} tabs + search` });
  } catch (e) {
    await recordFail(page, 'dock_tabs_search', e.message);
  }

  // Case 4: theory_brief (with lazy chunk load)
  try {
    await page.locator('nav button[aria-label="Главная"]').click();
    await page.locator('button', { hasText: 'Гистологическая техника' }).first().click();
    await page.locator('button', { hasText: 'Введение, история' }).first().click();
    await page.getByRole('button', { name: 'Подробно', exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(200);
    const fullLen = await page.evaluate(() => document.body.innerText.length);
    await page.getByRole('button', { name: 'Кратко', exact: true }).click();
    await page.waitForTimeout(200);
    const briefLen = await page.evaluate(() => document.body.innerText.length);
    await page.getByRole('button', { name: 'Назад к разделу', exact: true }).click();
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    if (briefLen > 0 && briefLen < fullLen) {
      results.push({ name: 'theory_brief', status: 'PASS', note: `${fullLen} -> ${briefLen} chars` });
    } else {
      await recordFail(page, 'theory_brief', `full=${fullLen}, brief=${briefLen}`);
    }
  } catch (e) {
    await recordFail(page, 'theory_brief', e.message);
    await page.getByRole('button', { name: 'Назад к разделу', exact: true }).click().catch(() => {});
    await page.getByRole('button', { name: 'Назад', exact: true }).click().catch(() => {});
  }

  // Case 5: tasks_55
  try {
    if (!(await page.locator('nav button[aria-label="Главная"]').isVisible().catch(() => false))) {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    }
    await page.locator('nav button[aria-label="Главная"]').click();
    await page.locator('button', { hasText: '55 задач' }).first().click();
    const modal = page.getByTestId('situational-tasks-modal');
    await modal.waitFor({ state: 'visible' });
    const isEmpty = await modal.getByText('Банк из 55 задач готов к загрузке').isVisible().catch(() => false);
    const itemsCount = await modal.locator('button').count();
    await page.getByRole('button', { name: 'Закрыть задачи', exact: true }).click();
    if (isEmpty || itemsCount < 10) {
      await recordFail(page, 'tasks_55', `empty=${isEmpty}, buttons=${itemsCount}`);
    } else {
      results.push({ name: 'tasks_55', status: 'PASS', note: `rendered (${itemsCount} buttons)` });
    }
  } catch (e) {
    await recordFail(page, 'tasks_55', e.message);
    await page.getByRole('button', { name: 'Закрыть задачи', exact: true }).click().catch(() => {});
  }

  // Case 6: microscope_real (slide_59 Почка - localReady)
  try {
    if (!(await page.getByRole('button', { name: 'Поиск', exact: true }).isVisible().catch(() => false))) {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    }
    await page.getByRole('button', { name: 'Поиск', exact: true }).click();
    await page.locator('input[placeholder*="Препарат"]').fill('Почка');
    await page.locator('button', { hasText: '№59 ·' }).first().click();
    await page.getByRole('button', { name: 'Закрыть микроскоп', exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(500);
    const imgOk = await page.evaluate(() =>
      [...document.querySelectorAll('img')].some((i) => i.complete && i.naturalWidth > 0),
    );
    const hasToggle = await page.getByRole('button', { name: 'Переключить разметку', exact: true }).isVisible().catch(() => false);
    const pinsCount = await page.locator('button[aria-label*="."]').count();
    await checkBrokenImgs();
    await page.getByRole('button', { name: 'Закрыть микроскоп', exact: true }).click();
    if (!imgOk) {
      await recordFail(page, 'microscope_real', 'no loaded img (naturalWidth>0)');
    } else {
      results.push({ name: 'microscope_real', status: 'PASS', note: `imgOK, toggle=${hasToggle}, pins=${pinsCount}` });
    }
  } catch (e) {
    await recordFail(page, 'microscope_real', e.message);
    await page.getByRole('button', { name: 'Закрыть микроскоп', exact: true }).click().catch(() => {});
  }

  // Case 7: microscope_empty (slide_24 Роговица - empty)
  try {
    if (!(await page.getByRole('button', { name: 'Поиск', exact: true }).isVisible().catch(() => false))) {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    }
    await page.getByRole('button', { name: 'Поиск', exact: true }).click();
    await page.locator('input[placeholder*="Препарат"]').fill('Роговица');
    await page.locator('button', { hasText: '№24 ·' }).first().click();
    await page.getByRole('button', { name: 'Закрыть микроскоп', exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    const hasEmptyState = await page.getByText('Микрофотография готовится').isVisible().catch(() => false);
    await page.getByRole('button', { name: 'Закрыть микроскоп', exact: true }).click();
    if (!hasEmptyState) {
      await recordFail(page, 'microscope_empty', 'empty-state placeholder not visible');
    } else {
      results.push({ name: 'microscope_empty', status: 'PASS', note: 'clean empty-state without errors' });
    }
  } catch (e) {
    await recordFail(page, 'microscope_empty', e.message);
    await page.getByRole('button', { name: 'Закрыть микроскоп', exact: true }).click().catch(() => {});
  }

  await checkBrokenImgs();
  const out = [
    `## 5. Smoke (Playwright, browser=${browserLabel}, 390x844)`,
    '| Case | Status | Note |',
    '|---|---|---|',
    ...results.map((r) => `| ${r.name} | ${r.status} | ${r.note} |`),
    `- **Runtime errors:** pageerror=${pageErrors.length}, console.error=${consoleErrors.length}, 404=${notFoundUrls.length}, brokenImg=${brokenImgs.length}`,
  ];
  appendReport(out);
  console.log('Smoke finished:', results.map((r) => `${r.name}=${r.status}`).join(', '));
  console.log(`Errors: pageerror=${pageErrors.length}, console=${consoleErrors.length}, 404=${notFoundUrls.length}, brokenImg=${brokenImgs.length}`);
} finally {
  await browser.close().catch(() => {});
  killTree(previewProc);
}
