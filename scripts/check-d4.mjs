import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = process.cwd();
const CACHE_DIR = path.join(ROOT, 'node_modules', '.cache', 'check-d4');
fs.mkdirSync(CACHE_DIR, { recursive: true });

const rel = (p) => path.relative(CACHE_DIR, path.join(ROOT, p)).replace(/\\/g, '/');
const entryPath = path.join(CACHE_DIR, 'entry.ts');
const outPath = path.join(CACHE_DIR, 'bundle.mjs');

fs.writeFileSync(
  entryPath,
  [
    `export { EXAM_SLIDES } from '${rel('src/data/histoData.ts')}';`,
    `export { getSlideDiagnosticIds } from '${rel('src/data/curriculumConfig.ts')}';`,
  ].join('\n'),
  'utf8',
);

await esbuild.build({
  entryPoints: [entryPath],
  outfile: outPath,
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  logLevel: 'silent',
});

const { EXAM_SLIDES, getSlideDiagnosticIds } = await import(`${pathToFileURL(outPath).href}?t=${Date.now()}`);

function resolvePublicFile(imgStr) {
  const clean = imgStr.split('?')[0].split('#')[0].replace(/^\.\//, '').replace(/^\/+/, '');
  const p = path.join(ROOT, 'public', clean);
  return fs.existsSync(p);
}

function hasPolygonRecursive(val) {
  if (!val || typeof val !== 'object') return false;
  if (Array.isArray(val)) return val.some(hasPolygonRecursive);
  if (Array.isArray(val.polygon) && val.polygon.length > 0) return true;
  return Object.values(val).some(hasPolygonRecursive);
}

async function checkUrl(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(5000),
        headers: { 'User-Agent': 'histo-tma-audit/1.0 (educational)' },
      });
      await res.body?.cancel().catch(() => {});
      return { ok: res.status >= 200 && res.status < 400, status: res.status, networkErr: false };
    } catch (err) {
      if (attempt === 1) {
        return {
          ok: false,
          status: err?.name === 'TimeoutError' ? 'TIMEOUT' : `ERR:${String(err?.message || err).slice(0, 40)}`,
          networkErr: true,
        };
      }
    }
  }
}

// 1. Collect all remote URLs
const remoteRefs = [];
const uniqueUrls = new Set();
for (const s of EXAM_SLIDES) {
  if (typeof s.imageUrl === 'string' && /^https?:\/\//i.test(s.imageUrl.trim())) {
    const u = s.imageUrl.trim();
    remoteRefs.push({ slideId: s.id, field: 'imageUrl', url: u });
    uniqueUrls.add(u);
  }
  if (Array.isArray(s.imageUrls)) {
    s.imageUrls.forEach((u, idx) => {
      if (typeof u === 'string' && /^https?:\/\//i.test(u.trim())) {
        const clean = u.trim();
        remoteRefs.push({ slideId: s.id, field: `imageUrls[${idx}]`, url: clean });
        uniqueUrls.add(clean);
      }
    });
  }
}

const urlResults = new Map();
for (const u of uniqueUrls) {
  urlResults.set(u, await checkUrl(u));
}

console.log('=== 1. REMOTE URL CHECK ===');
console.log(`Total remote refs: ${remoteRefs.length} (${uniqueUrls.size} unique URLs)`);
console.log('| Slide | Field | Status | URL |');
console.log('|---|---|---|---|');
for (const ref of remoteRefs) {
  const r = urlResults.get(ref.url);
  const shortUrl = ref.url.length > 72 ? ref.url.slice(0, 69) + '...' : ref.url;
  console.log(`| ${ref.slideId} | ${ref.field} | ${r.ok ? `OK(${r.status})` : `DEAD(${r.status})`} | ${shortUrl} |`);
}

const allNetworkErr = uniqueUrls.size > 0 && [...urlResults.values()].every((r) => r.networkErr);
const deadUrlSet = new Set([...urlResults.entries()].filter(([, r]) => !r.ok).map(([u]) => u));
let cleanedCount = 0;

if (allNetworkErr) {
  console.log('\nWARNING: All remote URLs failed with network errors (offline). No edits applied to histoData.ts.');
} else if (deadUrlSet.size > 0) {
  const histoPath = path.join(ROOT, 'src', 'data', 'histoData.ts');
  let histoText = fs.readFileSync(histoPath, 'utf8');
  for (const deadUrl of deadUrlSet) {
    const esc = deadUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(`imageUrl:\\s*(['"])${esc}\\1`, 'g');
    const matches = histoText.match(rx);
    if (matches) {
      cleanedCount += matches.length;
      histoText = histoText.replace(rx, "imageUrl: ''");
    }
  }
  if (cleanedCount > 0) {
    fs.writeFileSync(histoPath, histoText, 'utf8');
  }
  const manualArrayDead = remoteRefs.filter((r) => r.field.startsWith('imageUrls[') && deadUrlSet.has(r.url));
  console.log(`\nCleaned dead imageUrl entries in histoData.ts: ${cleanedCount}`);
  if (manualArrayDead.length > 0) {
    console.log('Needs manual decision (imageUrls[]):', manualArrayDead.map((r) => `${r.slideId}:${r.field}`).join(', '));
  }
} else {
  console.log('\nAll remote URLs returned HTTP 2xx/3xx. No cleanup needed.');
}

// 2. Local slides without polygon & slides without layers
console.log('\n=== 2. LAYERS & POLYGON AUDIT ===');
const localNoPolygon = [];
const noLayersSlides = [];
for (const s of EXAM_SLIDES) {
  const imgs = [s.imageUrl, ...(Array.isArray(s.imageUrls) ? s.imageUrls : [])].filter(
    (x) => typeof x === 'string' && x.trim() && !/^https?:\/\//i.test(x.trim()),
  );
  const isLocalReady = imgs.some((u) => resolvePublicFile(u.trim()));
  const hasLayers = Array.isArray(s.layers) && s.layers.length > 0;
  if (!hasLayers) noLayersSlides.push(`${s.id} (#${s.examNumber} ${s.title})`);
  if (isLocalReady && hasLayers && !hasPolygonRecursive(s.layers)) {
    localNoPolygon.push(`${s.id} (#${s.examNumber} ${s.title})`);
  }
}
console.log(`Local-ready slides with layers but NO polygon (${localNoPolygon.length}): ${localNoPolygon.join('; ') || 'none'}`);
console.log(`Slides with NO/empty layers (${noLayersSlides.length}): ${noLayersSlides.join('; ') || 'none'}`);

// 3. Diagnostic 4 table
console.log('\n=== 3. DIAGNOSTIC 4 SLIDES ===');
const isInD4Range = (id) => {
  const m = String(id).match(/^slide_(\d+)$/);
  if (!m) return false;
  const n = Number(m[1]);
  return n >= 45 && n <= 70 && n !== 68;
};

const d4Slides = EXAM_SLIDES.filter((s) => getSlideDiagnosticIds(s).includes(4) || isInD4Range(s.id));
const statusCounts = { localReady: 0, remoteOk: 0, remoteDead: 0, empty: 0 };

console.log('| id | examNumber | title | stain | diagnosticIds | imageStatus |');
console.log('|---|---:|---|---|---|---|');
for (const s of d4Slides) {
  const diagIds = getSlideDiagnosticIds(s);
  const imgs = [s.imageUrl, ...(Array.isArray(s.imageUrls) ? s.imageUrls : [])]
    .filter((x) => typeof x === 'string' && x.trim())
    .map((x) => x.trim());

  let imageStatus = 'empty';
  if (imgs.some((u) => !/^https?:\/\//i.test(u) && resolvePublicFile(u))) {
    imageStatus = 'localReady';
  } else {
    const remotes = imgs.filter((u) => /^https?:\/\//i.test(u));
    if (remotes.length > 0) {
      const anyDeadAndNotCleaned = remotes.some((u) => {
        const res = urlResults.get(u);
        return res && !res.ok;
      });
      const anyOk = remotes.some((u) => {
        const res = urlResults.get(u);
        return res && res.ok;
      });
      if (anyOk) imageStatus = 'remoteOk';
      else if (anyDeadAndNotCleaned) imageStatus = allNetworkErr ? 'remoteDead' : 'empty';
    }
  }
  statusCounts[imageStatus]++;
  console.log(`| ${s.id} | ${s.examNumber} | ${s.title} | ${s.stain} | [${diagIds.join(',')}] | ${imageStatus} |`);
}
console.log(`\nD4 total=${d4Slides.length}: localReady=${statusCounts.localReady}, remoteOk=${statusCounts.remoteOk}, remoteDead=${statusCounts.remoteDead}, empty=${statusCounts.empty}`);
