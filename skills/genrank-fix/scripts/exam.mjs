#!/usr/bin/env node
// AI가 실제로 받는 질문으로 사이트 시험을 만들고 채점한다.
// 만들기: node exam.mjs new <폴더 | 주소> (--brand 이름 | --id id | --category 업종) [--region 지역] [--count 5] [--page /경로 ...]
// 새 문제 받기: node exam.mjs update <폴더 | 주소>      이미 적은 답은 그대로 둔다
// 채점: node exam.mjs grade <폴더 | 주소> [--json]      키도 AI도 필요 없다
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { collect, explain, plain } from './audit.mjs';
import { candidateSentences, gradeExam, mainCategory } from './core.mjs';
import { call, findEntity } from './genrank.mjs';
import { isMain } from './main.mjs';

const MARK = { right: 'O', lost: 'X', hidden: 'X', short: 'X', blank: '빈칸', skip: '해당 없음' };

/** 질문 하나에 지금 AI가 가장 많이 답하는 이름. 횟수는 GenRank.com의 값을 더한 것이다. */
function namedNow(result) {
  const live = new Set(result.models.map((m) => m.model_id));
  const names = new Map(result.entities.map((e) => [e.id, e.name]));
  const sum = new Map();
  for (const c of result.cells_4w?.cells ?? []) {
    if (!live.has(c.model_id) || !names.has(c.entity_id)) continue;
    const t = sum.get(c.entity_id) ?? { name: names.get(c.entity_id), mentions: 0, trials: 0 };
    t.mentions += c.mentions; t.trials += c.trials;
    sum.set(c.entity_id, t);
  }
  return [...sum.values()].sort((a, b) => b.mentions - a.mentions).slice(0, 3);
}

export async function fetchQuestions({ brand, id, category, region, count = 5, language = 'ko' }) {
  let key = category;
  let title = null;
  let first = [];
  if (!category) {
    const entity = id ? { id } : (await findEntity({ brand, language })).entity;
    const overview = entity ? await call(`/entities/${encodeURIComponent(entity.id)}/overview`, { language }) : null;
    const main = overview ? mainCategory(overview.categories ?? []) : null;
    if (!main) throw new Error('GenRank.com 지수에 없는 브랜드입니다. --category "베이커리"처럼 업종으로 만드세요. 작은 가게는 대부분 여기에 해당합니다.');
    key = main.key;
    title = main.name_ko;
    first = overview.questions.map((q) => q.slug);
  } else {
    const { categories } = await call('/categories', { language, q: category, limit: '5' });
    if (!categories.length) throw new Error(`"${category}"에 맞는 업종이 없습니다. 더 넓은 말로 찾아보세요.`);
    key = categories[0].key;
    title = categories[0].name_ko;
  }
  const scope = region ? { region_id: region } : {};
  const list = await call(`/categories/${encodeURIComponent(key)}/questions`, { language, limit: '50', ...scope });
  const order = (q) => { const at = first.indexOf(q.slug); return at < 0 ? first.length : at; };
  const picked = list.questions.filter((q) => q.status === 'active').sort((a, b) => order(a) - order(b)).slice(0, count);
  if (!picked.length) throw new Error('이 업종과 지역에는 측정한 질문이 없습니다.');
  const questions = [];
  let week = null;
  for (const q of picked) {
    const result = await call(`/questions/${encodeURIComponent(q.slug)}/results`, { language, ...scope }, { optional: true });
    week ??= result?.week_start ?? null;
    questions.push({ slug: q.slug, text: q.text, named: result ? namedNow(result) : [], answer: null });
  }
  return { source: 'GenRank.com', week, language, category: { key, name: title }, ...(region ? { region } : {}), questions };
}

export function toMarkdown(result) {
  const cell = (t) => plain(t).replace(/[\\`*_{}[\]()#!|~]/g, '\\$&').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return [`## AI 질문 시험: ${result.right} / ${result.total}`, '',
    ...(result.passed ? ['사이트에 적어 둔 답이 모두 읽힙니다.'] : result.problems.map((p) => `- ${cell(p)}`)), '',
    '| 문제 | 채점 | 답 |', '|---|---|---|',
    ...result.questions.map((q) => `| ${q.no}. ${cell(q.text)} | ${MARK[q.state]} | ${cell(q.quote ?? q.reason ?? '')} |`), '',
    '| 읽는 크롤러 | 점수 |', '|---|---|', ...result.students.map((s) => `| ${s.label} | ${s.right} / ${s.total}${s.excused ? ' (차단 허용)' : ''} |`), '',
    '질문 출처: GenRank.com', ''].join('\n');
}

function print(result) {
  console.log(`점수 ${result.right} / ${result.total}\n`);
  for (const q of result.questions) {
    console.log(`${q.no}. ${plain(q.text)}\n   ${MARK[q.state]}${q.quote ? `  "${plain(q.quote)}"` : ''}${q.reason ? `  ${plain(q.reason)}` : ''}`);
  }
  console.log(`\n크롤러별 점수: ${result.students.map((s) => `${s.label} ${s.right}/${s.total}`).join(', ')}`);
  const blank = result.questions.filter((q) => q.state === 'blank').length;
  if (blank) console.log(`빈칸 ${blank}개: 사이트에 아직 답이 없는 질문입니다.`);
  console.log(result.passed ? '\n통과: 적어 둔 답이 모두 읽힙니다.' : `\n실패\n${result.problems.map((p) => `- ${plain(p)}`).join('\n')}`);
  console.log('\n질문 출처: GenRank.com');
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      brand: { type: 'string' }, id: { type: 'string' }, category: { type: 'string' }, region: { type: 'string' }, count: { type: 'string', default: '5' },
      language: { type: 'string', default: 'ko' }, page: { type: 'string', multiple: true, default: [] }, exam: { type: 'string', default: 'genrank.exam.json' }, json: { type: 'boolean' },
    },
  });
  const [command, target = '.'] = positionals;
  const old = await readFile(values.exam, 'utf8').then(JSON.parse, (e) => { if (e.code === 'ENOENT') return null; throw e; });

  if (command === 'grade') {
    if (!old) throw new Error(`${values.exam}이 없습니다. 먼저 exam.mjs new로 문제를 만드세요.`);
    const result = gradeExam(old, await collect(target, values.page.length ? values.page : old.pages ?? []));
    if (values.json) console.log(JSON.stringify(result, null, 2)); else print(result);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, toMarkdown(result));
    if (!result.passed) process.exitCode = 1;
    return;
  }
  if (command !== 'new' && command !== 'update') throw new Error('new, update, grade 중 하나를 적으세요.');
  if (command === 'new' && old) throw new Error(`${values.exam}이 이미 있습니다. 새 문제를 받으려면 update를 쓰세요.`);
  if (command === 'update' && !old) throw new Error(`${values.exam}이 없습니다. new로 먼저 만드세요.`);
  const count = Number(values.count);
  if (!Number.isInteger(count) || count < 1 || count > 10) throw new Error('--count는 1에서 10 사이입니다.');
  const from = old?.from ?? { brand: values.brand, id: values.id, category: values.category, region: values.region };
  if (!from.brand && !from.id && !from.category) throw new Error('--brand나 --category를 적으세요.');

  const site = await collect(target, values.page.length ? values.page : old?.pages ?? []);
  const fresh = await fetchQuestions({ ...from, count, language: old?.language ?? values.language });
  const kept = new Map((old?.questions ?? []).map((q) => [q.slug, q]));
  const added = fresh.questions.filter((q) => !kept.has(q.slug));
  const now = new Map(fresh.questions.map((q) => [q.slug, q]));
  const questions = old ? [...old.questions.map((q) => ({ ...q, named: now.get(q.slug)?.named ?? q.named })), ...added] : fresh.questions;
  const pages = values.page.length ? values.page : old?.pages ?? [];
  await writeFile(values.exam, `${JSON.stringify({ version: 1, ...fresh, from, pages, absent: old?.absent ?? [], questions }, null, 2)}\n`);
  console.log(`${values.exam}: ${old ? `새 문제 ${added.length}개` : `문제 ${questions.length}개`} (${fresh.category.name}, 출처: GenRank.com)\n`);
  for (const q of questions.filter((x) => !x.answer)) {
    const hints = candidateSentences(q.text, site.pages.map((p) => p.html));
    console.log(`- ${q.text}\n  지금 AI가 답하는 이름: ${q.named.map((n) => `${n.name} ${n.mentions}/${n.trials}`).join(', ') || '없음'}\n  답 후보: ${hints.map((h) => `"${h}"`).join(' ') || '없음'}`);
  }
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(`시험 오류: ${plain(explain(error))}`);
    process.exitCode = 2;
  });
}
