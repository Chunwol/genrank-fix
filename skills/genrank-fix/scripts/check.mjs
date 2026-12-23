#!/usr/bin/env node
// 한 번에 확인: 사이트 점검 + GenRank.com의 AI 답변 + 둘을 이은 할 일
// 사용법: node check.mjs <폴더 | 주소> --brand 이름 [--domain 주소 | --id id] [--language ko|en|ja]
//         [--page /경로 ...] [--save 파일] [--compare 파일] [--json]
import { parseArgs } from 'node:util';
import { auditTarget, explain, printAudit } from './audit.mjs';
import { matchQuestions, surfacesWithCrawlers } from './core.mjs';
import { findEntity, loadKey, notFound, printReport, report } from './genrank.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    brand: { type: 'string' }, domain: { type: 'string' }, id: { type: 'string' }, language: { type: 'string', default: 'ko' },
    page: { type: 'string', multiple: true, default: [] }, save: { type: 'string' }, compare: { type: 'string' }, json: { type: 'boolean' },
  },
});

async function readGenRank() {
  if (!(await loadKey())) return { note: `키가 연결되지 않아 순위는 조회하지 않았습니다. 터미널에서 실행하세요: node "${import.meta.dirname}/connect.mjs"` };
  try {
    let { id } = values;
    if (!id) {
      const { entity, candidates } = await findEntity({ brand: values.brand, domain: values.domain, language: values.language });
      if (!entity) return { note: notFound(candidates) };
      id = entity.id;
    }
    return { report: await report(id, values.language) };
  } catch (error) {
    return { note: `GenRank.com 조회 실패: ${explain(error)}` };
  }
}

try {
  if (!values.brand && !values.domain && !values.id) throw new Error('--brand에 브랜드 이름을 적으세요.');
  if (!['ko', 'en', 'ja'].includes(values.language)) throw new Error('--language는 ko, en, ja 중 하나입니다.');
  const { site, result, diff } = await auditTarget(positionals[0] ?? '.', { ...values, pages: values.page });
  // 순위 조회가 안 돼도 사이트 점검 결과는 보여 준다.
  const { report: genrank, note } = await readGenRank();
  const htmls = site.pages.map((p) => p.html);
  const link = genrank ? {
    surfaces: surfacesWithCrawlers(genrank, result.crawlers),
    questions: matchQuestions([...genrank.questions, ...genrank.otherQuestions.slice(0, 15)], htmls),
  } : null;
  if (values.json) console.log(JSON.stringify({ audit: result, diff, genrank: genrank ?? null, note: note ?? null, link }, null, 2));
  else {
    console.log('===== 1. 사이트 점검 =====');
    printAudit(result, diff);
    console.log('\n===== 2. AI 답변 =====');
    if (!genrank) console.log(note);
    else {
      printReport(genrank);
      console.log('\n===== 3. AI 답변과 내 사이트 잇기 =====');
      console.log('AI별 언급(상위 질문 합계)과 검색 크롤러 접근. 나란히 놓은 것이며 원인이라는 뜻은 아닙니다.');
      for (const s of link.surfaces) console.log(`- ${s.name}: ${s.mentions}/${s.trials}${s.bot ? `, ${s.bot} ${s.access === 'closed' ? '막힘 (먼저 고칠 곳)' : '열림'}` : ''}`);
      console.log('\n질문에는 있지만 점검한 페이지에 없는 말 (낱말 비교라 같은 뜻의 다른 표현은 놓칩니다)');
      for (const q of link.questions) console.log(`- ${q.text}\n  ${q.missing.length ? `없는 말: ${q.missing.join(', ')}` : '모두 있음'}`);
    }
  }
} catch (error) {
  console.error(`확인 실패: ${explain(error)}`);
  process.exitCode = 1;
}
