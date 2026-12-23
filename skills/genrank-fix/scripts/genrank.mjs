#!/usr/bin/env node
// 사용법: node genrank.mjs report <브랜드> | --domain example.com | --id <id> [--language ko|en|ja] [--json]
//         node genrank.mjs category <검색어> [--language ko|en|ja] [--json]
// 키는 환경 변수 GENRANK_API_KEY나 connect.mjs가 저장한 파일에서 읽는다.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { summarizeGenRank } from './core.mjs';
import { isMain } from './main.mjs';

const OFFICIAL = 'https://www.genrank.com/api/v2';
const DAY = 24 * 60 * 60 * 1000;

function baseUrl() {
  const override = process.env.GENRANK_API_BASE;
  if (!override) return OFFICIAL;
  // 키가 다른 서버로 새지 않도록 테스트용 로컬 주소만 받는다.
  if (!['127.0.0.1', 'localhost'].includes(new URL(override).hostname)) throw new Error('GENRANK_API_BASE는 로컬 테스트 주소만 쓸 수 있습니다.');
  return override;
}

export const keyFile = () => process.env.GENRANK_KEY_FILE ?? path.join(os.homedir(), '.config', 'genrank-fix', 'key');

export async function loadKey() {
  if (process.env.GENRANK_API_KEY) return { key: process.env.GENRANK_API_KEY.trim(), from: '환경 변수' };
  const key = await readFile(keyFile(), 'utf8').then((t) => t.trim(), () => '');
  return key ? { key, from: keyFile() } : null;
}

export class GenRankError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

export async function call(route, params, { optional = false, fresh = false } = {}) {
  const url = `${baseUrl()}${route}?${new URLSearchParams(params)}`;
  const dir = process.env.GENRANK_CACHE_DIR ?? path.join(os.homedir(), '.cache', 'genrank-fix');
  const file = path.join(dir, `${createHash('sha256').update(url).digest('hex')}.json`);
  if (!fresh) try {
    const saved = JSON.parse(await readFile(file, 'utf8'));
    if (Date.now() - saved.at < DAY) return saved.body;
  } catch { /* 저장된 응답이 없으면 새로 읽는다 */ }

  const key = (await loadKey())?.key;
  if (!key) throw new GenRankError(`GenRank.com 키가 연결되지 않았습니다. 터미널에서 실행하세요: node "${path.join(import.meta.dirname, 'connect.mjs')}"`, 'NO_KEY');
  for (let attempt = 0; ; attempt += 1) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(30000) });
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      await mkdir(dir, { recursive: true });
      await writeFile(file, JSON.stringify({ at: Date.now(), body }));
      return body;
    }
    const wait = Number(res.headers.get('retry-after')) || 60;
    // 하루·한 달 한도는 기다려도 풀리지 않으므로 분당 한도와 일시 장애만 한 번 다시 시도한다.
    if (attempt === 0 && wait <= 60 && (body.code === 'RATE_LIMITED' || res.status === 503)) {
      console.error(`${wait}초 기다린 뒤 다시 요청합니다 (${body.code ?? res.status}).`);
      await new Promise((done) => setTimeout(done, wait * 1000));
      continue;
    }
    if (optional && (res.status === 404 || res.status === 503)) return null;
    throw new GenRankError(body.error ?? `HTTP ${res.status}`, body.code ?? String(res.status));
  }
}

export async function findEntity({ brand, domain, language }) {
  const { entities } = await call('/entities/search', { ...(domain ? { domain } : { q: brand }), language, limit: '5' });
  const sure = entities.filter((e) => ['exact', 'website', 'domain'].includes(e.match?.kind));
  return { entity: sure.length === 1 ? sure[0] : null, candidates: entities };
}

export const notFound = (candidates) => (candidates.length
  ? `정확히 하나로 정할 수 없습니다. 맞는 것을 골라 --id로 다시 실행하세요.\n${candidates.map((e) => `- ${e.name} (${e.website ?? '사이트 정보 없음'}) --id ${e.id}`).join('\n')}`
  : 'GenRank.com 지수에서 찾지 못했습니다. 측정한 질문의 답에 나오지 않은 브랜드일 수 있습니다. category 명령으로 업종의 질문과 출처를 볼 수 있습니다.');

export async function report(id, language) {
  const overview = await call(`/entities/${encodeURIComponent(id)}/overview`, { language });
  // 가장 자주 언급된 카테고리를 본다. 순위만 보면 한 번 언급된 좁은 카테고리가 앞설 수 있다.
  const main = [...(overview.categories ?? [])].sort((a, b) => b.mentions_4w - a.mentions_4w || b.level - a.level)[0];
  const models = await call('/models', { language }, { optional: true });
  const questions = main ? await call(`/categories/${encodeURIComponent(main.key)}/questions`, { language, limit: '30' }, { optional: true }) : null;
  const citations = main ? await call(`/categories/${encodeURIComponent(main.key)}/citations`, { language, limit: '20', urls: '2' }, { optional: true }) : null;
  return { language, category: main?.key ?? null, ...summarizeGenRank({ overview, models, questions, citations }) };
}

export function printReport(r) {
  const out = [`# ${r.entity.name}: AI 답변에서 보이는 모습`, `출처: GenRank.com (${r.language} 지수, ${r.generatedAt ?? '시각 없음'})`];
  if (r.partial.length) out.push(`주의: 이번에 읽지 못한 부분이 있습니다: ${r.partial.join(', ')}`);
  out.push('', '## 카테고리 순위', ...r.ranks.map((c) => `- ${c.name}: ${c.total}개 중 ${c.rank}위 (언급 ${c.mentions}회, 질문 ${c.questions}개)`));
  out.push('', '## 질문별 AI 언급 (언급/측정, 최근 구간)');
  for (const q of r.questions) out.push(`- ${q.text}`, `  ${q.models.map((m) => `${m.name} ${m.mentions}/${m.trials}`).join(', ')}`);
  out.push('', '## 같은 카테고리의 다른 질문 (위 상위 질문 밖. 언급이 없다는 뜻은 아님)', ...r.otherQuestions.slice(0, 15).map((q) => `- ${q.text}`));
  out.push('', '## 함께 언급되는 이름', ...r.peers.map((p) => `- ${p.name}: 답변 ${p.answers}개`));
  out.push('', '## 이 브랜드가 나온 답변의 출처', ...r.citedWithBrand.map((s) => `- ${s.domain}${s.own ? ' (내 사이트)' : ''}: 답변 ${s.answers}개`));
  out.push('', '## 카테고리에서 인용되지만 위 목록에 없는 출처');
  for (const d of r.citedElsewhere) out.push(`- ${d.domain}: 답변 ${d.responses}개`, ...d.urls.map((u) => `  ${u.title ?? ''} ${u.url}`));
  out.push('', '## GenRankBot이 읽은 내 사이트');
  const reading = r.site?.reading;
  if (!reading) out.push('- 기록 없음');
  else {
    const closed = Object.entries(reading.crawlers ?? {}).filter(([, s]) => s !== 'open').map(([bot, s]) => `${bot}(${s})`);
    out.push(`- ${r.site.host}, ${reading.read_at}에 읽음`, `- 내 사이트를 인용한 답변: ${r.site.cited_answers ?? '집계 없음'}`,
      `- 막힌 크롤러: ${closed.join(', ') || '없음'}`, `- 사이트맵: ${{ true: '있음', false: '없음' }[reading.sitemap] ?? '모름'}`);
  }
  console.log(out.join('\n'));
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { language: { type: 'string', default: 'ko' }, domain: { type: 'string' }, id: { type: 'string' }, json: { type: 'boolean' } },
  });
  const [command, ...rest] = positionals;
  const query = rest.join(' ').trim();
  const { language } = values;
  if (!['ko', 'en', 'ja'].includes(language)) throw new Error('--language는 ko, en, ja 중 하나입니다.');

  if (command === 'report' && (query || values.domain || values.id)) {
    let { id } = values;
    if (!id) {
      const { entity, candidates } = await findEntity({ brand: query, domain: values.domain, language });
      if (!entity) {
        console.error(notFound(candidates));
        process.exitCode = 2;
        return;
      }
      id = entity.id;
    }
    const r = await report(id, language);
    if (values.json) console.log(JSON.stringify(r, null, 2)); else printReport(r);
  } else if (command === 'category' && query) {
    const { categories } = await call('/categories', { language, q: query, limit: '5' });
    if (!categories.length) { console.error('맞는 카테고리가 없습니다. 더 넓은 말로 찾아보세요.'); process.exitCode = 2; return; }
    const [first] = categories;
    const questions = await call(`/categories/${encodeURIComponent(first.key)}/questions`, { language, limit: '15' });
    const citations = await call(`/categories/${encodeURIComponent(first.key)}/citations`, { language, limit: '10', urls: '2' }, { optional: true });
    const result = { source: 'GenRank.com', language, category: first, others: categories.slice(1).map((c) => ({ key: c.key, name: c.name_ko })),
      questions: questions.questions.map((q) => q.text), citations: citations?.domains ?? [] };
    if (values.json) { console.log(JSON.stringify(result, null, 2)); return; }
    console.log([`# ${first.name_ko} (${first.key})`, `출처: GenRank.com (${language} 지수)`,
      `상위: ${(first.leaders ?? []).map((l) => l.name).join(', ')}`, `다른 후보: ${result.others.map((c) => c.name).join(', ') || '없음'}`,
      '', '## 측정하는 질문', ...result.questions.map((q) => `- ${q}`),
      '', '## 인용된 출처', ...result.citations.map((d) => `- ${d.domain}: 답변 ${d.responses}개`)].join('\n'));
  } else {
    console.error('사용법: genrank.mjs report <브랜드> [--domain 주소 | --id id] [--language ko|en|ja] [--json]\n       genrank.mjs category <검색어>');
    process.exitCode = 1;
  }
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(`GenRank.com 조회 실패: ${error.message}`);
    process.exitCode = 1;
  });
}
