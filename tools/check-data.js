// 밖에서 받은 값이 파일 경로와 HTML에 들어가기 전에 모양을 확인한다. 하나라도 다르면 저장하거나 만들지 않는다.
const SLUG = /^[\p{L}\p{N}][\p{L}\p{N}-]*$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const need = (ok, what) => { if (!ok) throw new Error(`받은 자료의 모양이 다릅니다: ${what}`); };

export function checkAnswers(data) {
  need(DATE.test(data.week) && DATE.test(data.previous), '측정 주');
  need(/^[a-z0-9-]+$/.test(data.category.key), '카테고리');
  need(data.models.every((m) => typeof m.name === 'string' && !/[<>"]/.test(m.name)), 'AI 이름');
  need(Array.isArray(data.phones) && data.phones.length === data.models.length && data.phones.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isInteger) && p[1] <= p[0]), '전화번호 수');
  const names = (list, where) => {
    for (const n of list) {
      need(SLUG.test(n.slug), `${where} 이름 주소 ${n.slug}`);
      need(typeof n.name === 'string' && Number.isInteger(n.mentions) && n.ai.every((i) => Number.isInteger(i) && data.models[i]), `${where} ${n.slug}`);
    }
  };
  for (const r of data.regions) { need(SLUG.test(r.slug) && /^[a-z0-9-]+$/.test(r.question.slug) && Number.isInteger(r.asked), `지역 ${r.slug}`); names(r.names, r.slug); for (const [slug, name] of r.dropped ?? []) need(SLUG.test(slug) && typeof name === 'string', `${r.slug} 지난주 ${slug}`); }
  for (const q of data.questions) { need(/^[a-z0-9-]+$/.test(q.slug) && Number.isInteger(q.asked), `질문 ${q.slug}`); names(q.names, q.slug); }
}
export function checkRegister(data) {
  need(DATE.test(data.updated) && /^https:\/\/www\.data\.go\.kr\//.test(data.url), '인허가 기록');
  for (const r of data.rows) need(r.length === 8 && typeof r[0] === 'string' && [0, 1, 2, 3].includes(r[1]) && (!r[3] || DATE.test(r[3])) && typeof r[4] === 'string' && /^\d*$/.test(r[5]) && Number.isFinite(r[6]) && Number.isFinite(r[7]), `인허가 ${r[0]}`);
}
