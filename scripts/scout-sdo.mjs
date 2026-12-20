import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const fileArg = process.argv.slice(2).find((a) => !a.startsWith('-'));
const mdPath = fileArg
  ? path.resolve(ROOT, fileArg)
  : path.join(ROOT, 'raw_cafedra', 'extracted', '07_lech_trenirovochnye_testy_ekzamen.md');

const rawLines = fs.readFileSync(mdPath, 'utf8').split(/\r?\n/);

const cleanedLines = [];
let started = false;
for (const raw of rawLines) {
  const t = raw.trim();
  if (/^<!--\s*Page\s+\d+\s*-->$/i.test(t)) continue;
  if (/^-{3,}$/.test(t)) continue; // markdown page divider
  if (/^\d+$/.test(t)) continue; // standalone page number
  if (!started) {
    if (/^\d+\.\s*/.test(t)) started = true;
    else continue;
  }
  cleanedLines.push(raw);
}

const OPTION_RX = /^\s*[─\-–]\s*(:)?\s*(.+)$/;
const MATCH_LR_RX = /^\s*[LR]\d+\s*[:.]\s*(.+)$/i;
const QUESTION_RX = /^\s*(\d+)\.\s*(.*)$/;
const FIGURE_RX = /на\s+рисунк|на\s+электронограмм|на\s+микрофотограф|на\s+схем|стрелк|цифр|указанн\w+\s+структур/i;

const questions = [];
let cur = null;
let mode = null; // 'q' | 'opt' | 'lr'

for (const raw of cleanedLines) {
  const line = raw.trim();
  if (!line) continue;

  const optM = raw.match(OPTION_RX);
  if (optM && cur) {
    const isWrong = Boolean(optM[1]);
    cur.options.push({ text: optM[2].trim(), correct: !isWrong });
    mode = 'opt';
    continue;
  }

  if (MATCH_LR_RX.test(raw) && cur) {
    cur.lrLines.push(line);
    mode = 'lr';
    continue;
  }

  const qM = raw.match(QUESTION_RX);
  if (qM) {
    const num = Number(qM[1]);
    const plausible = !cur || (num > cur.number && num <= cur.number + 5);
    if (!plausible) {
      if (mode === 'opt' && cur.options.length > 0) cur.options[cur.options.length - 1].text += ' ' + line;
      else if (mode === 'lr' && cur.lrLines.length > 0) cur.lrLines[cur.lrLines.length - 1] += ' ' + line;
      else cur.text += ' ' + line;
      continue;
    }
    if (cur) questions.push(cur);
    cur = { number: num, text: qM[2].trim(), options: [], lrLines: [] };
    mode = 'q';
    continue;
  }

  if (!cur) continue;
  if (mode === 'q') cur.text += ' ' + line;
  else if (mode === 'opt' && cur.options.length > 0) {
    cur.options[cur.options.length - 1].text += ' ' + line;
  } else if (mode === 'lr' && cur.lrLines.length > 0) {
    cur.lrLines[cur.lrLines.length - 1] += ' ' + line;
  }
}
if (cur) questions.push(cur);

const numCounts = new Map();
let maxNum = 0;
for (const q of questions) {
  numCounts.set(q.number, (numCounts.get(q.number) || 0) + 1);
  if (q.number > maxNum) maxNum = q.number;
}
const dupNums = [...numCounts.entries()].filter(([, c]) => c > 1).map(([n]) => n);
const gaps = [];
for (let n = 1; n <= maxNum; n++) if (!numCounts.has(n)) gaps.push(n);

let typeOptions = 0;
let typeInput = 0;
let typeMatch = 0;
let typeNoOptions = 0;
let figureDep = 0;
let pureTextWithOptions = 0;
let pureTextInput = 0;
let pureTextMatch = 0;
let keyDeterminableSingle = 0;
let keyDeterminableMultiple = 0;
let brokenAllColon = 0;
let brokenAllNoColon = 0;
let brokenOther = 0;
const sampleAllColon = [];

for (const q of questions) {
  const isFig = FIGURE_RX.test(q.text);
  if (isFig) figureDep++;

  if (q.lrLines.length > 0 && q.options.length === 0) {
    typeMatch++;
    if (!isFig) pureTextMatch++;
  } else if (q.options.length > 0 && (/###/.test(q.text) || q.options.some((o) => /#\$#/.test(o.text)))) {
    typeInput++;
    if (!isFig) pureTextInput++;
  } else if (q.options.length > 0) {
    typeOptions++;
    if (!isFig) {
      pureTextWithOptions++;
      const corr = q.options.filter((o) => o.correct).length;
      const wrong = q.options.filter((o) => !o.correct).length;
      if (corr >= 1 && wrong >= 1) {
        if (corr === 1) keyDeterminableSingle++;
        else keyDeterminableMultiple++;
      } else if (q.options.length >= 2) {
        if (corr === 0) {
          brokenAllColon++;
          if (sampleAllColon.length < 2) sampleAllColon.push(q);
        } else if (wrong === 0) brokenAllNoColon++;
        else brokenOther++;
      } else {
        brokenOther++;
      }
    }
  } else {
    typeNoOptions++;
  }
}

console.log(`=== SDO SCOUT: ${path.relative(ROOT, mdPath)} ===`);
console.log(`Total parsed questions: ${questions.length} (maxNum=${maxNum}, dupNums=${dupNums.length}, gaps=${gaps.length}${gaps.length ? ` [${gaps.slice(0, 10).join(',')}${gaps.length > 10 ? '...' : ''}]` : ''})`);
console.log(`Types: options=${typeOptions}, input(###)=${typeInput}, match(L/R)=${typeMatch}, noOptions=${typeNoOptions}`);
console.log(`Figure-dependent questions: ${figureDep}`);
console.log(`Pure-text with options: ${pureTextWithOptions}`);
console.log(`  - Key determinable: ${keyDeterminableSingle + keyDeterminableMultiple} (single=${keyDeterminableSingle}, multiple=${keyDeterminableMultiple})`);
console.log(`  - Broken keys (>=2 opts, uniform marker): ${brokenAllColon + brokenAllNoColon + brokenOther} (allColon=${brokenAllColon}, allNoColon=${brokenAllNoColon}, other=${brokenOther})`);
console.log(`Pure-text match (L/R): ${pureTextMatch} | Pure-text input (###): ${pureTextInput}`);
if (process.argv.includes('--debug') && sampleAllColon.length) {
  console.log('\n=== DEBUG: SAMPLE PURE-TEXT ALL-COLON ===');
  for (const q of sampleAllColon) {
    console.log(`#${q.number}: ${q.text.slice(0, 100)}`);
    console.log('  opts:', q.options.map((o) => `[-] ${o.text.slice(0, 45)}`).join(' | '));
  }
}

console.log('\n=== 3 SAMPLE PARSED QUESTIONS ===');
const samples = [
  questions[0],
  questions.find((q) => q.options.filter((o) => o.correct).length > 1) || questions[Math.floor(questions.length / 2)],
  questions.find((q) => q.lrLines.length > 0) || questions[questions.length - 1],
].filter(Boolean);
for (const s of samples) {
  const qt = s.text.length > 100 ? s.text.slice(0, 97) + '...' : s.text;
  console.log(`#${s.number}: ${qt}`);
  if (s.options.length) {
    console.log('  opts:', s.options.map((o) => `${o.correct ? '[+]' : '[-]'} ${o.text.slice(0, 45)}`).join(' | '));
  }
  if (s.lrLines.length) {
    console.log('  L/R:', s.lrLines.slice(0, 4).map((l) => l.slice(0, 40)).join(' | '));
  }
}
