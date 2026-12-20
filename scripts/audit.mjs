import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = process.cwd();
const REPORT_PATH = path.join(ROOT, 'AUDIT_REPORT.md');

function runCmd(cmd) {
  const res = spawnSync(cmd, { cwd: ROOT, shell: true, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  const combined = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
  const lines = combined.split(/\r?\n/).filter(Boolean);
  return {
    ok: res.status === 0,
    status: res.status,
    lines,
  };
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function collectStrings(val, out = []) {
  if (typeof val === 'string') out.push(val);
  else if (Array.isArray(val)) for (const item of val) collectStrings(item, out);
  else if (val && typeof val === 'object') for (const v of Object.values(val)) collectStrings(v, out);
  return out;
}

function hasPolygonRecursive(val) {
  if (!val || typeof val !== 'object') return false;
  if (Array.isArray(val)) return val.some(hasPolygonRecursive);
  if (Array.isArray(val.polygon) && val.polygon.length > 0) return true;
  return Object.values(val).some(hasPolygonRecursive);
}

function resolvePublicFile(imgStr) {
  const clean = imgStr.split('?')[0].split('#')[0].replace(/^\.\//, '').replace(/^\/+/, '');
  const p = path.join(ROOT, 'public', clean);
  return fs.existsSync(p) ? clean : null;
}

async function loadDataBundle() {
  const cacheDir = path.join(ROOT, 'node_modules', '.cache', 'audit');
  fs.mkdirSync(cacheDir, { recursive: true });
  const entryPath = path.join(cacheDir, 'entry.ts');
  const outPath = path.join(cacheDir, 'data.mjs');
  const rel = (p) => path.relative(cacheDir, path.join(ROOT, p)).replace(/\\/g, '/');

  const entrySrc = [
    `export { EXAM_SLIDES, MODULES, THEORY_BLOCKS } from '${rel('src/data/histoData.ts')}';`,
    `export { SITUATIONAL_TASKS } from '${rel('src/data/situationalTasks.ts')}';`,
    `export { ELECTRONOGRAMS as RAW_ELECTRONOGRAMS } from '${rel('src/data/electronogramsData.ts')}';`,
    `export { ELECTRONOGRAMS, EXAM_TICKETS } from '${rel('src/data/examContent.ts')}';`,
    `export { EXAM_QUESTIONS } from '${rel('src/data/examQuestionsData.ts')}';`,
    `export { SDO_TESTS } from '${rel('src/data/sdoTests.ts')}';`,
    `export { GLOSSARY_TERMS } from '${rel('src/data/glossaryData.tsx')}';`,
    `export { THEORY_SECTIONS, ALL_THEORY_TOPICS } from '${rel('src/data/theory/index.ts')}';`,
    `export { SECTION_HISTOTECHNIQUE } from '${rel('src/data/theory/01_histotechnique.ts')}';`,
    `export { SECTION_CYTOLOGY } from '${rel('src/data/theory/02_cytology.ts')}';`,
    `export { SECTION_EMBRYOLOGY } from '${rel('src/data/theory/03_embryology.ts')}';`,
    `export { SECTION_GENERAL_HISTO } from '${rel('src/data/theory/04_general_histo.ts')}';`,
    `export { SECTION_SPECIAL_HISTO } from '${rel('src/data/theory/05_special_histo.ts')}';`,
  ].join('\n');
  fs.writeFileSync(entryPath, entrySrc, 'utf8');

  await esbuild.build({
    entryPoints: [entryPath],
    outfile: outPath,
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    jsx: 'automatic',
    logLevel: 'silent',
  });

  return import(`${pathToFileURL(outPath).href}?t=${Date.now()}`);
}

const lines = [];
const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
lines.push(`# AUDIT REPORT (${now})`);
lines.push('');

// 1. TSC & BUILD
const tsc = runCmd('npx tsc --noEmit');
const build = runCmd('npm run build');
const distAssetPaths = walkFiles(path.join(ROOT, 'dist', 'assets')).sort();
const distFiles = distAssetPaths.map((f) => `${path.basename(f)} (${(fs.statSync(f).size / 1024).toFixed(1)} KB)`);
const mainIndexFile = distAssetPaths.find((f) => /^index-.*\.js$/i.test(path.basename(f)));
const mainIndexSize = mainIndexFile ? `${path.basename(mainIndexFile)} = ${(fs.statSync(mainIndexFile).size / 1024).toFixed(1)} KB` : 'not found';

lines.push('## 1. TypeScript & Build');
lines.push(`- **tsc --noEmit:** ${tsc.ok ? 'PASS' : `FAIL (exit ${tsc.status})`}`);
if (!tsc.ok) lines.push(...tsc.lines.slice(0, 6).map((l) => `  - \`${l}\``));
lines.push(`- **vite build:** ${build.ok ? 'PASS' : `FAIL (exit ${build.status})`}`);
if (!build.ok) lines.push(...build.lines.slice(0, 6).map((l) => `  - \`${l}\``));
lines.push(`- **Main entry:** ${mainIndexSize} | **dist/assets (${distFiles.length}):** ${distFiles.join(', ') || 'none'}`);
lines.push('');

// 2. DATA AUDIT
let data = null;
let dataLoadError = null;
try {
  data = await loadDataBundle();
} catch (err) {
  dataLoadError = err instanceof Error ? err.message : String(err);
}

lines.push('## 2. Content & Data Integrity');
if (dataLoadError) {
  lines.push(`- **Data bundle error:** \`${dataLoadError}\``);
} else {
  // Slides
  const slides = data.EXAM_SLIDES || [];
  const idCounts = new Map();
  const numCounts = new Map();
  const readyIds = [];
  const brokenSlides = [];
  const remoteSlides = [];
  const emptySlides = [];
  const referencedPublic = new Set();
  let withLayers = 0;
  let withPolygon = 0;

  for (const s of slides) {
    idCounts.set(s.id, (idCounts.get(s.id) || 0) + 1);
    numCounts.set(s.examNumber, (numCounts.get(s.examNumber) || 0) + 1);
    if (Array.isArray(s.layers) && s.layers.length > 0) withLayers++;
    if (hasPolygonRecursive(s.layers)) withPolygon++;

    const rawImgs = [];
    if (typeof s.imageUrl === 'string' && s.imageUrl.trim()) rawImgs.push(s.imageUrl.trim());
    if (Array.isArray(s.imageUrls)) {
      for (const u of s.imageUrls) if (typeof u === 'string' && u.trim()) rawImgs.push(u.trim());
    }

    if (rawImgs.length === 0) {
      emptySlides.push(s.id);
      continue;
    }

    let hasLocalOk = false;
    let hasLocalBroken = false;
    let hasRemote = false;
    for (const u of rawImgs) {
      if (/^https?:\/\//i.test(u)) {
        hasRemote = true;
      } else {
        const resolved = resolvePublicFile(u);
        if (resolved) {
          hasLocalOk = true;
          referencedPublic.add(resolved.replace(/\\/g, '/'));
        } else {
          hasLocalBroken = true;
        }
      }
    }
    if (hasLocalBroken) brokenSlides.push(s.id);
    if (hasLocalOk) readyIds.push(s.id);
    else if (hasRemote) remoteSlides.push(s.id);
    else if (!hasLocalBroken) emptySlides.push(s.id);
  }

  const dupIds = [...idCounts.entries()].filter(([, c]) => c > 1).map(([k, c]) => `${k}(x${c})`);
  const dupNums = [...numCounts.entries()].filter(([, c]) => c > 1).map(([k, c]) => `#${k}(x${c})`);

  const srcTexts = walkFiles(path.join(ROOT, 'src'))
    .filter((f) => /\.(ts|tsx)$/.test(f))
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n');

  const publicSlidesDir = path.join(ROOT, 'public', 'slides');
  const publicFiles = walkFiles(publicSlidesDir).map((f) =>
    path.relative(path.join(ROOT, 'public'), f).replace(/\\/g, '/'),
  );
  const orphanFiles = publicFiles.filter(
    (rel) => !referencedPublic.has(rel) && !srcTexts.includes(path.basename(rel)),
  );

  lines.push(
    `- **EXAM_SLIDES (${slides.length}):** dupId=${dupIds.length ? dupIds.join(',') : '0'}, dupExamNum=${dupNums.length ? dupNums.join(',') : '0'} | localReady=${readyIds.length}, broken=${brokenSlides.length}, remote=${remoteSlides.length}, empty=${emptySlides.length} | layers=${withLayers}, polygon=${withPolygon}`,
  );
  lines.push(`  - **Ready slide IDs (${readyIds.length}):** ${readyIds.join(', ') || 'none'}`);
  if (brokenSlides.length) lines.push(`  - **Broken slide IDs:** ${brokenSlides.join(', ')}`);
  lines.push(`  - **public/slides files:** ${publicFiles.length} total, orphans=${orphanFiles.length}${orphanFiles.length ? ` (${orphanFiles.slice(0, 8).join(', ')})` : ''}`);

  // Situational tasks
  const tasks = data.SITUATIONAL_TASKS || [];
  const emptyTasks = tasks.filter(
    (t) => !t.condition?.trim() || !Array.isArray(t.questions) || t.questions.length === 0 || !t.referenceAnswer?.trim(),
  );
  const appText = fs.readFileSync(path.join(ROOT, 'src', 'App.tsx'), 'utf8');
  const tasksModalText = fs.readFileSync(path.join(ROOT, 'src', 'components', 'SituationalTasksModal.tsx'), 'utf8');
  const tasksWired =
    appText.includes('SITUATIONAL_TASKS') &&
    appText.includes('SituationalTasksModal') &&
    tasksModalText.includes('tasks');
  lines.push(`- **SITUATIONAL_TASKS:** ${tasks.length} items, incomplete=${emptyTasks.length}, wiredInUI=${tasksWired ? 'YES' : 'NO'}`);

  // Electronograms
  const ems = data.RAW_ELECTRONOGRAMS || [];
  const emWithImg = ems.filter((e) => typeof e.imageUrl === 'string' && e.imageUrl.trim().length > 0);
  const emBroken = emWithImg.filter((e) => !/^https?:\/\//i.test(e.imageUrl) && !resolvePublicFile(e.imageUrl));
  const emWithCallouts = ems.filter((e) => Array.isArray(e.callouts) && e.callouts.length > 0);
  const emWithMarkup = ems.filter(
    (e) =>
      (Array.isArray(e.markers) && e.markers.length > 0) ||
      (Array.isArray(e.callouts) && e.callouts.length > 0) ||
      (Array.isArray(e.layers) && e.layers.length > 0) ||
      (Array.isArray(e.pins) && e.pins.length > 0),
  );
  lines.push(`- **ELECTRONOGRAMS:** ${ems.length} items, withImage=${emWithImg.length}, brokenEm=${emBroken.length}, withCallouts=${emWithCallouts.length}, withMarkup=${emWithMarkup.length}`);
  if (emBroken.length) lines.push(`  - **Broken EM IDs:** ${emBroken.map((e) => e.id).join(', ')}`);

  // Exam tickets & SDO
  const tickets = data.EXAM_QUESTIONS || [];
  const emptyTickets = tickets.filter(
    (q) => !q.question?.trim() || !q.summaryAnswer?.trim() || !Array.isArray(q.plan) || q.plan.length === 0,
  );
  const sdo = data.SDO_TESTS || [];
  lines.push(
    `- **EXAM_QUESTIONS / EXAM_TICKETS:** ${tickets.length} / ${(data.EXAM_TICKETS || []).length}, incomplete=${emptyTickets.length} | **SDO_TESTS:** ${sdo.length}`,
  );

  // Glossary
  const glossary = data.GLOSSARY_TERMS || [];
  const glossarySrc = fs.readFileSync(path.join(ROOT, 'src', 'data', 'glossaryData.tsx'), 'utf8').split(/\r?\n/);
  const compLine = glossarySrc.findIndex((l) => l.includes('export const RichGlossaryText')) + 1;
  const regexLines = glossarySrc
    .map((l, idx) => (l.includes('new RegExp') ? idx + 1 : -1))
    .filter((n) => n > 0);
  const hoisted = regexLines.length > 0 && (compLine === 0 || regexLines.every((n) => n < compLine));
  lines.push(`- **GLOSSARY_TERMS:** ${glossary.length} terms | RegExp hoisted=${hoisted ? 'YES' : 'NO'} (new RegExp lines: ${regexLines.join(',') || 'none'}, component line: ${compLine})`);

  // Theory sections (full files vs meta.generated.ts)
  const fullSections = [
    data.SECTION_HISTOTECHNIQUE,
    data.SECTION_CYTOLOGY,
    data.SECTION_EMBRYOLOGY,
    data.SECTION_GENERAL_HISTO,
    data.SECTION_SPECIAL_HISTO,
  ].filter(Boolean);
  const metaSections = data.THEORY_SECTIONS || [];
  const normSec = (s) => ({
    id: s.id,
    title: s.title,
    topics: (s.topics || []).map((t) => ({
      id: t.id,
      title: t.title,
      sectionId: t.sectionId,
      diagnosticIds: t.diagnosticIds,
      isExam: t.isExam,
      relatedSlideIds: t.relatedSlideIds,
    })),
  });
  const metaInSync = JSON.stringify(fullSections.map(normSec)) === JSON.stringify(metaSections.map(normSec));

  lines.push('');
  lines.push('## 3. Theory Coverage (`src/data/theory/*`)');
  lines.push(`- **Theory meta in sync:** ${metaInSync ? 'YES' : 'NO (run node scripts/gen-theory-meta.mjs)'}`);
  lines.push('| File / Topic | Blocks | Chars | QA |');
  lines.push('|---|---:|---:|---|');
  for (const sec of fullSections) {
    const topics = sec.topics || [];
    let secBlocks = 0;
    let secChars = 0;
    let secQa = 0;
    const topicRows = [];
    for (const t of topics) {
      const b = t.blocks || [];
      const tChars = collectStrings(b).reduce((acc, s) => acc + s.length, 0);
      const hasQa = b.some((blk) => blk.type === 'qa' && Array.isArray(blk.items) && blk.items.length > 0);
      secBlocks += b.length;
      secChars += tChars;
      if (hasQa) secQa++;
      topicRows.push(`| ↳ \`${t.id}\` | ${b.length} | ${tChars} | ${hasQa ? 'YES' : 'NO'} |`);
    }
    lines.push(`| **${sec.id}** (${topics.length} topics) | **${secBlocks}** | **${secChars}** | **${secQa}/${topics.length}** |`);
    lines.push(...topicRows);
  }
}

// 4. CODE HYGIENE
lines.push('');
lines.push('## 4. Code Hygiene & `/unslop`');

const compDir = path.join(ROOT, 'src', 'components');
const compFiles = fs.readdirSync(compDir).filter((f) => /\.(ts|tsx)$/.test(f)).sort();
const compSummary = compFiles.map((f) => {
  const lc = fs.readFileSync(path.join(compDir, f), 'utf8').split(/\r?\n/).length;
  return `${f}(${lc})`;
});
lines.push(`- **src/components (${compFiles.length}):** ${compSummary.join(', ')}`);

const allSrcFiles = walkFiles(path.join(ROOT, 'src')).filter((f) => /\.(ts|tsx)$/.test(f));
const fileContents = allSrcFiles.map((f) => ({
  file: f,
  rel: path.relative(ROOT, f).replace(/\\/g, '/'),
  text: fs.readFileSync(f, 'utf8'),
}));
const unusedSrc = fileContents
  .filter(({ file, rel }) => {
    if (['src/main.tsx', 'src/vite-env.d.ts'].includes(rel)) return false;
    const base = path.basename(file).replace(/\.(ts|tsx)$/, '');
    const parent = path.basename(path.dirname(file));
    const rx =
      base === 'index'
        ? new RegExp(`from\\s+['"][^'"]*/${parent}(?:/index(?:\\.[tj]sx?)?)?['"]|import\\(['"][^'"]*/${parent}(?:/index)?['"]\\)`)
        : new RegExp(`from\\s+['"][^'"]*/${base}(?:\\.[tj]sx?)?['"]|import\\(['"][^'"]*/${base}`);
    return !fileContents.some((other) => other.file !== file && rx.test(other.text));
  })
  .map((x) => x.rel);
lines.push(`- **Unused src files:** ${unusedSrc.length ? unusedSrc.join(', ') : '0'}`);

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const toolingSkip = new Set(['typescript', 'vite', '@vitejs/plugin-react', 'autoprefixer', 'postcss', 'tailwindcss', 'gh-pages']);
const allSearchableText = [
  ...fileContents.map((x) => x.text),
  ...walkFiles(path.join(ROOT, 'scripts')).map((f) => fs.readFileSync(f, 'utf8')),
  fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8'),
  fs.readFileSync(path.join(ROOT, 'tailwind.config.js'), 'utf8'),
].join('\n');
const allDeps = [...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.devDependencies || {})];
const unusedDeps = allDeps.filter((d) => !toolingSkip.has(d) && !d.startsWith('@types/') && !allSearchableText.includes(d));
lines.push(`- **Potentially unused deps:** ${unusedDeps.length ? unusedDeps.join(', ') : '0'}`);

const unslopTargets = [
  path.join(ROOT, 'src', 'App.tsx'),
  ...compFiles.map((f) => path.join(compDir, f)),
];
const patterns = ['font-bold', 'font-extrabold', 'animate-pulse', 'transition-all', 'bg-gradient', 'radial-gradient'];
const patternCounts = Object.fromEntries(patterns.map((p) => [p, 0]));
const perFileUnslop = [];
for (const f of unslopTargets) {
  const txt = fs.readFileSync(f, 'utf8');
  const hits = [];
  for (const p of patterns) {
    const m = txt.match(new RegExp(p, 'g'));
    if (m && m.length > 0) {
      patternCounts[p] += m.length;
      hits.push(`${p}:${m.length}`);
    }
  }
  if (hits.length) perFileUnslop.push(`${path.basename(f)}[${hits.join(',')}]`);
}
lines.push(`- **/unslop totals:** ${patterns.map((p) => `${p}=${patternCounts[p]}`).join(', ')}`);
if (perFileUnslop.length) lines.push(`- **/unslop files:** ${perFileUnslop.join(' | ')}`);
lines.push('');

let finalLines = lines;
if (finalLines.length > 130) {
  finalLines = [...finalLines.slice(0, 128), '…truncated for report size cap', ''];
}
fs.writeFileSync(REPORT_PATH, finalLines.join('\n'), 'utf8');
console.log(`AUDIT_REPORT.md written (${finalLines.length} lines). tsc=${tsc.ok ? 'PASS' : 'FAIL'}, build=${build.ok ? 'PASS' : 'FAIL'}`);
