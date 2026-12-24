// 행정안전부 동물병원 인허가 파일(CSV)을 data/register.json으로 줄인다.
// 받는 곳: https://www.data.go.kr/data/15155679/standard.do 의 URL → "전국 파일 다운로드"
// 사용법: node tools/register.mjs 동물_동물병원.csv
import { readFile, writeFile } from 'node:fs/promises';

export function parseCsv(text) {
  const rows = [[]]; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i += 1; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell); else rows.pop();
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

export function compact(records) {
  const status = (s) => (s.startsWith('영업') ? 0 : s === '폐업' ? 1 : s === '휴업' ? 2 : 3);
  const phone = (p) => { const d = p.replace(/\D/g, ''); return d.length === 8 && !d.startsWith('1') ? `02${d}` : d; };
  const rows = records.map((r) => [r['사업장명'], status(r['영업상태명']), r['인허가일자'], r['폐업일자'] || r['인허가취소일자'], (r['도로명주소'] || r['지번주소']).replace(/\s+/g, ' '),
    phone(r['전화번호']), Math.round(Number(r['좌표정보(X)'])) || 0, Math.round(Number(r['좌표정보(Y)'])) || 0]);
  return { source: '행정안전부 동물병원 인허가 정보', url: 'https://www.data.go.kr/data/15155679/standard.do', updated: records.map((r) => r['데이터갱신시점']).sort().at(-1).slice(0, 10), rows };
}

if (process.argv[2]) {
  const records = parseCsv(new TextDecoder('euc-kr').decode(await readFile(process.argv[2])));
  // 형식이 바뀌었거나 일부만 받은 파일로 멀쩡한 기록을 덮지 않는다.
  if (records.length < 9000 || !('영업상태명' in records[0])) throw new Error(`인허가 파일이 아니거나 일부만 받았습니다 (${records.length}건).`);
  const out = compact(records);
  await writeFile(new URL('../data/register.json', import.meta.url), `{"source":${JSON.stringify(out.source)},"url":${JSON.stringify(out.url)},"updated":"${out.updated}","rows":[\n${out.rows.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`);
  console.log(`${out.rows.length}건, ${out.updated}까지`);
}
