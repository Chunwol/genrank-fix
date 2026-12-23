#!/usr/bin/env node
// 체험 페이지에 실을 실제 데이터를 받는다. 사용법: npm run snapshot -- "브랜드1" "브랜드2"
// API는 브라우저에서 부를 수 없고 키도 공개하면 안 되므로, 결과만 파일로 저장한다.
import { writeFile } from 'node:fs/promises';
import { findEntity, report } from '../skills/genrank-fix/scripts/genrank.mjs';

const brands = process.argv.slice(2);
if (!brands.length || brands.length > 10) {
  console.error('브랜드를 1개에서 10개까지 적으세요. 지수를 통째로 옮겨 싣는 것은 이용 조건에 어긋납니다.');
  process.exit(1);
}
const reports = [];
for (const brand of brands) {
  const { entity, candidates } = await findEntity({ brand, language: 'ko' });
  if (!entity) throw new Error(`${brand}: 하나로 정할 수 없습니다. 후보: ${candidates.map((c) => c.name).join(', ') || '없음'}`);
  reports.push(await report(entity.id, 'ko'));
  console.log(`받음: ${entity.name}`);
}
await writeFile(new URL('../demo/snapshot.json', import.meta.url), `${JSON.stringify({ sample: false, reports }, null, 2)}\n`);
