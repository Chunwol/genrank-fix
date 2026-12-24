// GenRank.com 주간 측정이 끝났으면 지역별 동물병원 답변을 받아 data/answers.json에 저장한다.
// 사용법: GENRANK_API_KEY=... node tools/weekly.js [--force]
// 같은 주를 이미 저장했으면 /runs 한 번만 부르고 끝낸다. 새 주를 받을 때는 약 80번을 쓴다(하루 100번인 무료 키로도 된다).
import { readFile, writeFile } from 'node:fs/promises';
import { call } from '../skills/genrank-fix/scripts/genrank.mjs';
import { ADDRESS, NOT_CLINIC, areaOf, judge, phoneAfter, roadAfter, whereIs } from '../src/match.js';
import { checkAnswers } from './check-data.js';

const KEY = 'services-pets-vets';
const language = 'ko';
const FILE = new URL('../data/answers.json', import.meta.url);
const saved = await readFile(FILE, 'utf8').then(JSON.parse, () => null);
const weekBefore = (week) => new Date(Date.parse(week) - 7 * 864e5).toISOString().slice(0, 10);

const { runs } = await call('/runs', { language, scope: 'regional' }, { fresh: true });
const done = runs.filter((r) => r.status === 'completed').map((r) => r.week_start).sort().at(-1);
if (!done) throw new Error('끝난 측정이 없습니다.');
if (saved?.week === done && !process.argv.includes('--force')) {
  console.log(`${done} 주는 이미 저장했습니다.`);
  process.exit();
}

const { regions } = await call('/regions', { language });
const byId = new Map(regions.map((r) => [r.id, r]));
const measured = regions.filter((r) => r.leaves.some((l) => l.key === KEY && l.published));
const slugOf = (r) => `${KEY}--${r.slug}`;
const results = [];
for (let i = 0; i < measured.length; i += 40) results.push(...(await call('/questions/results', { slugs: measured.slice(i, i + 40).map(slugOf).join(','), language })).results);
const national = (await call(`/categories/${KEY}/questions`, { language, limit: '30' })).questions.map((q) => q.slug).filter((s) => !s.includes('--')).slice(0, 12);
const nation = (await call('/questions/results', { slugs: national.join(','), language })).results.filter((q) => q.week_start === done);
const register = JSON.parse(await readFile(new URL('../data/register.json', import.meta.url), 'utf8'));
const { categories } = await call('/categories', { language, q: '동물병원', limit: '5' });

const models = [];
const modelIndex = (m) => { let i = models.findIndex((x) => x.id === m.model_id); if (i < 0) i = models.push({ id: m.model_id, name: m.name, provider: m.provider }) - 1; return i; };
const nameOf = (id) => models.findIndex((m) => m.id === id);
const plain = (text) => text.replace(/\(?\[[^\]]*\]\(https?:[^)]*\)\)?|\[[\d, ]+\]/g, '').replace(/[*_#`>|]+/g, ' ').replace(/\s+/g, ' ').trim();
/** AI가 그 이름을 적은 줄에서 앞뒤 100자쯤만 남긴다. */
function quoteOf(text, name) {
  const hit = text.match(whereIs(name));
  if (!hit) return null;
  const start = text.lastIndexOf('\n', hit.index) + 1;
  const line = text.slice(start, text.indexOf('\n', hit.index) < 0 ? undefined : text.indexOf('\n', hit.index));
  const clean = plain(line).replace(/^[-\s]*(\d+[.)]\s)?/, '');
  if (clean.length <= 130) return clean;
  const at = Math.max(0, clean.search(whereIs(name)) - 20);
  return `${at ? '…' : ''}${clean.slice(at, at + 120).trim()}…`;
}
/** 질문 하나의 답에서 이름별로 답한 AI, 4주 언급 횟수, 적힌 주소를 모은다. 답변 원문은 저장하지 않는다. */
function namesOf(now, area) {
  now.models.forEach(modelIndex);
  const names = new Map();
  for (const r of now.responses) for (const e of r.entities) {
    const entry = names.get(e.id) ?? { slug: e.slug, name: e.name, ai: [], roads: [] };
    if (!entry.ai.includes(nameOf(r.model_id))) entry.ai.push(nameOf(r.model_id));
    names.set(e.id, entry);
  }
  const rows = register.rows.filter((row) => row[ADDRESS].startsWith(area.sido));
  for (const [id, entry] of names) {
    entry.mentions = now.cells_4w.cells.filter((c) => c.entity_id === id).reduce((sum, c) => sum + c.mentions, 0);
    // 이름 뒤 200자 안에 나온 도로명 주소. 폐업한 곳의 주소를 그대로 적었는지 볼 때 쓴다.
    for (const r of now.responses) {
      for (const road of roadAfter(r.response_text, entry.name, r.entities.map((e) => e.name))) if (!entry.roads.includes(road)) entry.roads.push(road);
    }
    // 영업 중이 아닌 곳만 AI가 쓴 문장을 근거로 짧게 남긴다.
    if (['closed', 'paused', 'renamed'].includes(judge(entry.name, rows, area, entry.roads).state)) {
      entry.quotes = now.responses.filter((r) => entry.ai.includes(nameOf(r.model_id))).map((r) => [nameOf(r.model_id), quoteOf(r.response_text, entry.name)]).filter(([, q]) => q);
    }
  }
  return names;
}
const out = [];
// AI마다 병원을 몇 번 말했고 그때 전화번호도 적었는지. [말한 횟수, 전화번호까지 적은 횟수]
const phones = [];
let sample = null;
for (const region of measured) {
  const now = results.find((r) => r.question.slug === slugOf(region));
  if (!now || now.week_start !== done) { console.error(`${region.name_ko}: ${done} 주 결과가 없어 뺐습니다.`); continue; }
  // 지난주 이름은 저장해 둔 파일에서 읽고, 없을 때만 API로 받는다.
  const old = saved?.week === weekBefore(done) ? saved.regions.find((r) => r.slug === region.slug)?.names : null;
  const previous = old ? null : await call(`/questions/${slugOf(region)}/results`, { language, week: weekBefore(done) }, { optional: true });
  const names = namesOf(now, areaOf({ name: region.name_ko, level: region.level, parent: byId.get(region.parent_id)?.name_ko }));
  for (const r of now.responses) {
    const said = r.entities.map((e) => e.name).filter((n) => !NOT_CLINIC.test(n));
    const tally = (phones[nameOf(r.model_id)] ??= [0, 0]);
    for (const name of said) { const has = phoneAfter(r.response_text, name, said); if (has !== null) { tally[0] += 1; tally[1] += has; } }
  }
  const before = old ?? (previous?.week_start === weekBefore(done) ? previous.responses.flatMap((r) => r.entities) : null);
  const beforeIds = new Set(before?.map((e) => e.slug));
  for (const entry of names.values()) if (before && !beforeIds.has(entry.slug)) entry.fresh = true;
  const parent = byId.get(region.parent_id);
  out.push({ slug: region.slug, name: region.name_ko, level: region.level, parent: parent?.name_ko ?? null, question: { slug: now.question.slug, text: now.question.text },
    asked: now.responses.length, trials: Math.max(...now.cells_4w.cells.map((c) => c.trials), 0), names: [...names.values()],
    dropped: before ? [...new Map(before.filter((e) => ![...names.values()].some((n) => n.slug === e.slug)).map((e) => [e.slug, e.name]))] : null });
  if (region.slug === 'chuncheon') {
    // 첫 화면 예시로 쓸 답 하나만 원문을 남긴다.
    const answer = now.responses.find((r) => r.model_id.startsWith('openai/')) ?? now.responses[0];
    sample = { region: region.slug, model: nameOf(answer.model_id), text: answer.response_text.replace(/\s*\(\[[^\]]*\]\([^)]*\)\)/g, '').trim() };
  }
}
if (out.length < measured.length * 0.9) throw new Error(`지역 ${measured.length}곳 중 ${out.length}곳만 받았습니다. 저장하지 않습니다.`);
const category = categories.find((c) => c.key === KEY);
const data = { source: 'GenRank.com', week: done, previous: weekBefore(done), saved: new Date().toISOString(), category: { key: KEY, name: category?.name_ko ?? '동물병원' }, models, phones: models.map((_, i) => phones[i] ?? [0, 0]), sample,
  questions: nation.map((q) => ({ slug: q.question.slug, text: q.question.text, asked: q.responses.length, names: [...namesOf(q, { sido: '', sigungu: '' }).values()] })) };
checkAnswers({ ...data, regions: out });
await writeFile(FILE, `${JSON.stringify(data, null, 1).slice(0, -2)},\n "regions": [\n${out.map((r) => JSON.stringify(r)).join(',\n')}\n ]\n}\n`);
console.log(`${done} 주, 지역 ${out.length}곳, 이름 ${out.reduce((s, r) => s + r.names.length, 0)}개`);
