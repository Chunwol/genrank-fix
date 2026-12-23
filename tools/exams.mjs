// 체험 페이지의 문제를 GenRank.com API로 새로 받는다. 지수는 매주 일요일에 바뀐다.
// 사용법: node tools/exams.mjs   (키 연결 필요, 업종마다 API를 6번쯤 부른다)
import { writeFile } from 'node:fs/promises';
import { fetchQuestions } from '../skills/genrank-fix/scripts/exam.mjs';

const TRADES = ['펜션', '베이커리', '치과', '동물병원', '영어 학원', '미술학원', '헬스장', '인테리어', '꽃집', '부동산 중개', ['이혼 변호사', '이혼']];
const exams = [];
for (const trade of TRADES) {
  const [label, category = label] = [trade].flat();
  exams.push({ label, ...await fetchQuestions({ category, count: 4 }) });
  console.log(label, exams.at(-1).category.name, exams.at(-1).questions.map((q) => q.text).join(' | '));
}
await writeFile(new URL('../demo/exams.json', import.meta.url), `${JSON.stringify(exams, null, 1)}\n`);
