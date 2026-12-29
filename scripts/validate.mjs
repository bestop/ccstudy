#!/usr/bin/env node
/* 辰辰学习天地 · 题库与站点校验
   用法：node scripts/validate.mjs
   检查 data/review-data.js 的结构与题目完整性、index.html 的关键引用、
   manifest/sw.js 的一致性。有错误时退出码为 1。 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

/* ---------- 题库数据 ---------- */
const dataText = readFileSync(join(root, 'data/review-data.js'), 'utf8');
const jsonText = dataText
  .replace(/^\/\*[\s\S]*?\*\/\s*/, '')
  .replace(/^var REVIEW_DATA = /, '')
  .replace(/;\s*$/, '');
let DATA;
try {
  DATA = JSON.parse(jsonText);
} catch (e) {
  console.error('✗ data/review-data.js 不是合法 JSON 数据：' + e.message);
  process.exit(1);
}

for (const term of ['t1', 't2']) {
  const d = DATA[term];
  if (!d) { err(`${term} 缺失`); continue; }
  for (const k of ['mathUnits', 'math', 'chineseUnits', 'chinese', 'poems', 'words', 'quizzes', 'sentences', 'enUnits']) {
    if (!(k in d)) err(`${term}.${k} 缺失`);
  }

  // 单元清单与题目单元号对齐
  const mathUnitCount = (d.mathUnits || []).length;
  const cnUnitCount = (d.chineseUnits || []).length;
  for (const [i, u] of (d.mathUnits || []).entries()) {
    if (!u.name || !Array.isArray(u.points) || !u.points.length) err(`${term} 数学单元${i + 1} 缺 name/points`);
  }
  for (const [i, u] of (d.chineseUnits || []).entries()) {
    if (!u.name || !Array.isArray(u.points) || !u.points.length) err(`${term} 语文单元${i + 1} 缺 name/points`);
  }

  // 题目完整性 + 去重
  for (const subj of ['math', 'chinese']) {
    const seen = new Map();
    const maxU = subj === 'math' ? mathUnitCount : cnUnitCount;
    (d[subj] || []).forEach((q, i) => {
      const at = `${term}.${subj}[${i}]`;
      if (!q.stem) err(`${at} 缺 stem`);
      const hasKeys = Array.isArray(q.keys) && q.keys.length && q.keys.every((k) => k !== '');
      if ((q.ans === undefined || q.ans === '') && !hasKeys) err(`${at} 缺 ans/keys：${q.stem}`);
      if (!q.exp) err(`${at} 缺 exp 解析：${q.stem}`);
      if (![1, 2, 3].includes(q.lv)) err(`${at} lv 应为 1/2/3，实际 ${q.lv}：${q.stem}`);
      if (q.u !== undefined && (q.u < 0 || q.u > maxU)) err(`${at} 单元号 ${q.u} 超出 0~${maxU}：${q.stem}`);
      if (q.opts) {
        if (q.opts.length < 2) err(`${at} 选项少于 2 个：${q.stem}`);
        if (new Set(q.opts).size !== q.opts.length) err(`${at} 选项有重复：${q.stem} ${JSON.stringify(q.opts)}`);
        const ans = String(q.ans).trim();
        if (/^[A-D]$/.test(ans)) {
          const idx = ans.charCodeAt(0) - 65;
          if (idx >= q.opts.length) err(`${at} 答案字母 ${ans} 超出选项数：${q.stem}`);
          else if (q.right && String(q.opts[idx]).trim() !== String(q.right).trim())
            err(`${at} 答案字母与 right 不一致：${ans}=${q.opts[idx]}，right=${q.right}：${q.stem}`);
        }
      }
      if ((q.k === 'judge' || q.kind === 'judge') && !['T', 'F'].includes(String(q.ans)))
        err(`${at} 判断题 ans 应为 T/F，实际 ${q.ans}：${q.stem}`);
      const key = q.stem + '|' + q.ans;
      if (seen.has(key)) err(`${at} 与 [${seen.get(key)}] 完全重复：${q.stem}`);
      seen.set(key, i);
    });
  }

  // 英语小测
  for (const [unit, qs] of Object.entries(d.quizzes || {})) {
    const seen = new Set();
    qs.forEach((q, i) => {
      const at = `${term}.quizzes.${unit}[${i}]`;
      const hasKeys = Array.isArray(q.keys) && q.keys.length && q.keys.every((k) => k !== '');
      if (!q.stem || ((q.ans === undefined || q.ans === '') && !hasKeys)) err(`${at} 缺 stem/ans/keys`);
      if (!q.exp) warn(`${at} 缺 exp 解析：${q.stem}`);
      const key = q.stem + '|' + q.ans;
      if (seen.has(key)) err(`${at} 完全重复：${q.stem}`);
      seen.add(key);
    });
  }

  // 单词 / 句型 / 古诗
  for (const [unit, ws] of Object.entries(d.words || {})) {
    ws.forEach((w, i) => {
      if (!w.f || !w.b) err(`${term}.words.${unit}[${i}] 缺 f/b`);
      if (!w.e) warn(`${term}.words.${unit}[${i}] 缺例句：${w.f}`);
      if (!w.p && !/[\s/.]/.test(w.f)) warn(`${term}.words.${unit}[${i}] 单词缺音标：${w.f}`);
    });
  }
  for (const [unit, ss] of Object.entries(d.sentences || {})) {
    if (!ss.length) warn(`${term}.sentences.${unit} 为空`);
  }
  (d.poems || []).forEach((p, i) => {
    if (!p.t || !p.a || !Array.isArray(p.lines) || !p.lines.length)
      err(`${term}.poems[${i}] 缺 t/a/lines`);
  });
}

/* ---------- 站点引用一致性 ---------- */
const html = readFileSync(join(root, 'index.html'), 'utf8');
const dataTag = html.indexOf('src="data/review-data.js"');
const engineTag = html.indexOf('期末复习深度合并引擎');
if (dataTag < 0) err('index.html 未引用 data/review-data.js');
else if (engineTag >= 0 && dataTag > engineTag) err('data/review-data.js 必须在期末复习引擎之前加载');
if (!html.includes('rel="manifest"')) err('index.html 未引用 manifest.json');
if (!html.includes("serviceWorker.register('sw.js')")) err('index.html 未注册 sw.js');
if (html.includes('var REVIEW_DATA = {')) err('题库数据不应再内联在 index.html（应放在 data/review-data.js）');

const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
for (const icon of manifest.icons || []) {
  if (!existsSync(join(root, icon.src))) err(`manifest 图标不存在：${icon.src}`);
}
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
for (const m of sw.matchAll(/'\.\/([^']+)'/g)) {
  if (m[1] && !existsSync(join(root, m[1]))) err(`sw.js 缓存清单文件不存在：${m[1]}`);
}
if (!sw.includes('data/review-data.js')) err('sw.js 缓存清单缺 data/review-data.js（离线会打不开题库）');

/* ---------- 报告 ---------- */
const count = (t, k) => (DATA[t]?.[k]?.length ?? 0);
console.log(`题库：上册 数学${count('t1', 'math')} 语文${count('t1', 'chinese')}；下册 数学${count('t2', 'math')} 语文${count('t2', 'chinese')}`);
for (const w of warnings) console.log('⚠ ' + w);
if (errors.length) {
  for (const e of errors) console.error('✗ ' + e);
  console.error(`\n校验失败：${errors.length} 个错误，${warnings.length} 个警告`);
  process.exit(1);
}
console.log(`✓ 校验通过（${warnings.length} 个警告）`);
