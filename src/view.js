// 빌드한 HTML과 브라우저가 똑같이 그리는 조각들. 모두 문자열을 돌려주고, 밖에서 온 글자는 esc를 거친다.
import { ADDRESS, CLOSED, LICENSED, NAME, PHONE, STATUS, X, Y, findLink, forPets, mapLink, placeOf, sayDate, showDate, showPhone, whereIs } from './match.js';

export const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const GENRANK = 'https://www.genrank.com/ko-kr';
export const questionUrl = (slug) => `${GENRANK}/q/${encodeURIComponent(slug)}`;
export const entityUrl = (slug) => `${GENRANK}/e/${encodeURIComponent(slug)}`;
export const dayText = (date) => { const [, m, d] = date.split('-').map(Number); return `${m}월 ${d}일`; };

export const LABEL = { open: '영업 중', similar: '이름 확인', renamed: '이름 바뀜', far: '다른 지역', closed: '폐업', paused: '영업 안 함', many: '같은 이름 여럿', unknown: '기록 없음' };
/** 정렬 순서. 헛걸음할 수 있는 곳을 먼저 보여 준다. */
export const ORDER = ['closed', 'paused', 'renamed', 'far', 'unknown', 'many', 'similar', 'open'];

const has = (word, yes, no) => { const code = word.replace(/\([^)]*\)/g, '').trim().slice(-1).charCodeAt(0) - 0xac00; return code >= 0 && code < 11172 && code % 28 ? yes : no; };
export const eun = (word) => `${word}${has(word, '은', '는')}`;
export const iga = (word) => `${word}${has(word, '이', '가')}`;

const shortPlace = (address) => { const p = placeOf(address); return p.sigungu || p.sido; };

export function explain(name, j, regionLabel) {
  const { row } = j;
  if (j.state === 'open') return `${sayDate(row[LICENSED])}에 인허가를 받아 영업 중입니다.${j.lost ? ` 같은 이름으로 폐업한 곳도 ${j.lost}곳 있으니 답에 적힌 주소와 같은지 보세요.` : ''}`;
  if (j.state === 'closed') return `${sayDate(row[CLOSED])}에 폐업했습니다.${j.next ? ` 지금 그 건물에는 ${iga(j.next[NAME])} 있습니다.` : ''}`;
  if (j.state === 'paused') return `인허가 기록에 ${row[STATUS] === 2 ? '휴업' : '인허가 취소·말소'} 상태로 올라 있습니다.`;
  if (j.state === 'renamed') return `이 이름은 ${sayDate(j.old[CLOSED])}에 폐업 처리됐고, 지금은 이름이 비슷한 ${iga(row[NAME])} 영업 중입니다.`;
  if (j.state === 'far') return `${regionLabel} 기록에는 영업 중인 곳이 없습니다. 같은 이름이 ${shortPlace(row[ADDRESS])}에서 영업 중입니다.`;
  if (j.state === 'similar') return `똑같은 이름은 없고, ${iga(row[NAME])} 영업 중입니다. 같은 곳인지 전화로 확인하세요.`;
  if (j.state === 'many') return `같은 이름의 동물병원 ${j.count}곳이 영업 중이라 어느 곳을 말한 것인지 알 수 없습니다. 답에 적힌 주소를 먼저 확인하세요.`;
  return '인허가 기록에서 같은 이름을 찾지 못했습니다. 이름이 다르게 적혔을 수 있으니 지도에서 먼저 확인하세요.';
}

/** 바로 갈 수 있는 병원의 전화·지도·잠금화면에 넣기 단추. */
export function actions(row, other = false) {
  const phone = row[PHONE];
  return `<p class="do">${phone ? `<a class="call" href="tel:${esc(phone)}" aria-label="${esc(called(row[NAME]))}에 전화 ${esc(showPhone(phone))}">${other ? `${esc(called(row[NAME]))}에 전화` : `<span>전화</span> ${esc(showPhone(phone))}`}</a>` : ''}<a href="${esc(mapLink(row[NAME], row[ADDRESS]))}" aria-label="${esc(called(row[NAME]))} 지도에서 보기">지도</a>${phone ? `<button type="button" data-keep="${esc(JSON.stringify(row))}" hidden>잠금화면에 넣기</button>` : ''}</p>`;
}

export const goTo = (j) => (j.state === 'closed' || j.state === 'paused' ? (j.next?.[PHONE] ? j.next : j.close?.row ?? j.next) : j.row) ?? null;
// '서울'처럼 이름만 적힌 병원은 지역으로 읽히지 않게 따옴표로 묶는다.
const called = (name) => (/병원|의료|메디|메딕|센터|클리닉|진료/.test(name) ? name : `'${name}' 병원`);
/** 폐업한 곳 대신 갈 병원. 같은 건물이 아니면 얼마나 떨어져 있는지 먼저 적는다. */
export const instead = (j) => { const row = goTo(j); return row ? `${row === j.close?.row ? `<p class="next">가장 가까운 영업 중 병원(${kmText(j.close.km)}): <b>${esc(row[NAME])}</b></p>` : ''}${actions(row, true)}` : ''; };
const kmText = (km) => (km < 1 ? `${Math.max(Math.round(km * 10) * 100, 100)}m` : `${km < 10 ? km.toFixed(1) : Math.round(km)}km`);

/** 확인 결과 한 줄. ai: { count, total, slug } 는 이번 주 GenRank.com 측정에 나온 이름일 때만 있다. */
export function resultRow(name, j, { region, root, week, ai = null, tag = 'h3', km = null }) {
  const target = goTo(j);
  const gone = j.state === 'closed' || j.state === 'paused';
  const title = ai ? `<a href="${root}h/${encodeURIComponent(ai.slug)}/">${esc(name)}</a>` : esc(name);
  const address = gone ? j.row[ADDRESS] : target?.[ADDRESS];
  return `<li class="row ${j.state}">
<p class="stamp"><b>${LABEL[j.state]}</b>${j.state === 'closed' ? `<span>${showDate(j.row[CLOSED])}</span>` : ''}</p>
<div><${tag}>${gone ? `<s>${title}</s>` : title}</${tag}>
<p>${esc(explain(name, j, region))}</p>
${address ? `<p class="where">${esc(region === '전국' ? address : address.replace(/^\S+(특별자치도|통합특별시|광역시|특별시|도) /, ''))}${km === null ? '' : ` <b>${kmText(km)}</b>`}</p>` : ''}
${ai ? `<p class="ai"><a href="${esc(entityUrl(ai.slug))}">AI ${ai.total}곳 중 ${ai.count}곳이 답함</a>, GenRank.com ${dayText(week)} 주</p>` : ''}
${target ? (gone ? instead(j) : actions(target)) : j.state === 'unknown' || j.state === 'many' || gone ? `<p class="do"><a href="${esc(findLink(name, region))}">지도에서 찾기</a></p>` : ''}
</div></li>`;
}

export const nearRow = ({ row, km }, tag = 'h3') => `<li class="row plain"><div><${tag}>${esc(row[NAME])}</${tag}><p class="where">${esc(row[ADDRESS])} <b>${kmText(km)}</b></p>${actions(row)}</div></li>`;

export function summary(judged) {
  const n = (...states) => judged.filter(({ j }) => states.includes(j.state)).length;
  const parts = [[n('closed', 'paused'), '곳은 문을 닫았고'], [n('renamed'), '곳은 이름이 바뀌었고'], [n('far'), '곳은 다른 지역에 있고'], [n('unknown', 'many', 'similar'), '곳은 확인이 필요하고'], [n('open'), '곳은 영업 중입니다']].filter(([c]) => c);
  if (!parts.length) return '';
  const end = { '곳은 문을 닫았고': '곳은 문을 닫았습니다', '곳은 이름이 바뀌었고': '곳은 이름이 바뀌었습니다', '곳은 다른 지역에 있고': '곳은 다른 지역에 있습니다', '곳은 확인이 필요하고': '곳은 확인이 필요합니다' };
  return `${parts.map(([c, t], i) => `${c}${i === parts.length - 1 ? end[t] ?? t : t}`).join(', ')}.`;
}

/** 인허가 좌표로 그린 동네 지도. 바탕 지도 없이 주소의 동 이름을 병원들의 가운데에 적는다. */
export function mapSvg(rows, judged, label, { me = null, question = null, week = null } = {}) {
  const open = rows.filter((r) => r[STATUS] === 0 && r[X] && forPets(r));
  if (open.length < 3) return '';
  const sorted = (i) => open.map((r) => r[i]).sort((a, b) => a - b);
  const pick = (list, q) => list[Math.round((list.length - 1) * q)];
  const W = 360; const H = 300; const pad = 26;
  const marks = judged.filter(({ j }) => ['open', 'similar', 'renamed', 'closed'].includes(j.state) && j.row[X]);
  const [xs, ys] = [sorted(X), sorted(Y)];
  // 멀리 떨어진 읍면 한두 곳 때문에 시내가 뭉치지 않도록 바깥 7%는 그림에서 뺀다.
  const edge = open.length > 25 ? 0.07 : 0;
  let [x0, x1, y0, y1] = [pick(xs, edge), pick(xs, 1 - edge), pick(ys, edge), pick(ys, 1 - edge)];
  const scale = Math.min((W - 2 * pad) / Math.max(x1 - x0, 400), (H - 2 * pad) / Math.max(y1 - y0, 400));
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const at = (x, y) => [W / 2 + (x - cx) * scale, H / 2 - (y - cy) * scale].map((v) => Math.round(v * 10) / 10);
  const seen = ([x, y]) => x > 6 && x < W - 6 && y > 6 && y < H - 6;
  const named = new Set(marks.filter(({ j }) => j.state !== 'closed').map(({ j }) => j.row));
  const dongs = new Map();
  for (const r of open) { const dong = r[ADDRESS].match(/\(([가-힣0-9]+?[동가리])[,) ]/)?.[1]; if (dong) (dongs.get(dong) ?? dongs.set(dong, []).get(dong)).push(at(r[X], r[Y])); }
  const shut = marks.filter(({ j }) => j.state === 'closed' || named.size < 4).map(({ j }) => at(j.row[X], j.row[Y]));
  const placed = [];
  const words = [...dongs].filter(([, p]) => p.length > 1 || open.length < 40).sort((a, b) => b[1].length - a[1].length).map(([dong, p]) => [dong, p.reduce((s, v) => s + v[0], 0) / p.length, p.reduce((s, v) => s + v[1], 0) / p.length - 9])
    .filter(([dong, x, y]) => { const w = dong.length * 6; if (x < w || x > W - w || y < 14 || y > H - 24 || shut.some(([a, b]) => Math.abs(a - x) < 60 && Math.abs(b + 8 - y) < 26) || placed.some(([a, b, c]) => Math.abs(a - x) < c + w && Math.abs(b - y) < 15)) return false; placed.push([x, y, w]); return placed.length <= 14; });
  const bar = [0.2, 0.5, 1, 2, 5, 10].findLast((km) => km * 1000 * scale <= 90) ?? 0.2;
  const dot = (r, cls, radius) => { const p = at(r[X], r[Y]); return seen(p) ? `<circle class="${cls}" cx="${p[0]}" cy="${p[1]}" r="${radius}"><title>${esc(r[NAME])}</title></circle>` : ''; };
  const here = me && at(...me);
  return `<figure class="map"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)} 동물병원 위치. 지도에 표시한 영업 중 병원 ${open.length}곳">
${open.filter((r) => !named.has(r)).map((r) => dot(r, 'other', 2.6)).join('')}
${[...named].map((r) => dot(r, 'named', 5)).join('')}
<g class="dong">${words.map(([dong, x, y]) => `<text x="${x.toFixed(0)}" y="${y.toFixed(0)}">${esc(dong)}</text>`).join('')}</g>
${named.size < 4 ? [...named].map((r) => { const p = at(r[X], r[Y]); return seen(p) && !marks.some(({ j }) => j.state === 'closed' && Math.hypot(at(j.row[X], j.row[Y])[0] - p[0], at(j.row[X], j.row[Y])[1] - p[1]) < 14) ? `<text class="name" x="${p[0]}" y="${p[1] - 10}">${esc(r[NAME])}</text>` : ''; }).join('') : ''}
${marks.filter(({ j }) => j.state === 'closed').map(({ name, j }) => { const [x, y] = at(j.row[X], j.row[Y]); return seen([x, y]) ? `<g class="gone" transform="translate(${x} ${y})"><title>${esc(name)}, 폐업</title><path d="M-6-6 6 6M6-6-6 6"/><text y="19">${esc(name)}</text></g>` : ''; }).join('')}
${here && seen(here) ? `<g class="me" transform="translate(${here[0]} ${here[1]})"><circle r="7"/><text y="-11">내 위치</text></g>` : ''}
<path class="bar" d="M14 ${H - 12}h${(bar * 1000 * scale).toFixed(1)}"/><text class="bar-text" x="14" y="${H - 17}">${bar < 1 ? `${bar * 1000}m` : `${bar}km`}</text>
</svg><figcaption><span class="k named">${question ? `<a href="${esc(question)}">AI가 답한 곳</a>(${dayText(week)} 주)` : '확인한 곳'}</span><span class="k other">그 밖에 영업 중인 곳</span><span class="k gone">폐업한 곳</span>${rows.filter((r) => r[STATUS] === 0 && forPets(r)).length > open.length ? `<span>좌표가 기록에 없는 ${rows.filter((r) => r[STATUS] === 0 && forPets(r)).length - open.length}곳은 뺐습니다</span>` : ''}</figcaption></figure>`;
}

/** 붙여 넣은 답을 그대로 보여 주되 병원 이름마다 확인한 결과를 찍는다. */
export function stamped(text, judged, region = null) {
  const spots = judged.flatMap(({ name, j }) => { const out = []; const re = new RegExp(whereIs(name, region).source, 'gi'); for (const m of text.matchAll(re)) out.push({ at: m.index, end: m.index + m[0].length, j }); return out; })
    .sort((a, b) => a.at - b.at || b.end - a.end).filter((s, i, all) => !all.slice(0, i).some((p) => p.end > s.at));
  let last = 0; let html = '';
  for (const { at, end, j } of spots) {
    const note = j.state === 'closed' ? `${showDate(j.row[CLOSED])} 폐업` : LABEL[j.state];
    html += `${esc(text.slice(last, at))}<mark class="${j.state}">${esc(text.slice(at, end))}<b>${note}</b></mark>`;
    last = end;
  }
  return (html + esc(text.slice(last))).replace(/\n{2,}/g, '\n\n');
}
/** 가족에게 보내거나 AI에게 다시 물을 때 붙일 글. */
export const report = (judged, region, updated) => [`${region} 동물병원, 인허가 기록(${updated})으로 확인`, ...judged.map(({ name, j }) => { const t = goTo(j); const gone = j.state === 'closed' || j.state === 'paused'; return `- ${name}: ${explain(name, j, region)}${gone && t && t !== j.next ? ` 가까운 영업 중 병원은 ${t[NAME]}입니다.` : ''}${t?.[PHONE] ? ` (${t[NAME]} ${showPhone(t[PHONE])})` : ''}`; }), '밤에 문을 여는지는 전화로 확인하세요.'].join('\n');

const DROPPED = { day: '낮에만 진료', silent: '전화를 받지 않음', mine: '직접 뺐음', closed: '새 기록에서 영업 중이 아님' };
/** 잠금화면에 넣은 까닭, 뺀 까닭 한 줄. */
export function whyRow({ name, row, state, count = 0, slug = null, why = '', on = null, km = null, all = false, away = '' }, { root, asked }) {
  const said = slug ? `<a href="${esc(entityUrl(slug))}">AI ${asked}곳 중 ${count}곳이 답함</a>` : 'AI의 답에는 없던 곳';
  const title = slug ? `<a href="${root}h/${encodeURIComponent(slug)}/">${esc(name)}</a>` : esc(name);
  if (state === 'closed') return `<li class="out"><b><s>${title}</s></b><span class="tag">${row[CLOSED] ? `${showDate(row[CLOSED])} 폐업` : '영업 안 함'}</span><span>${said}</span></li>`;
  if (state === 'dropped') return `<li class="out"><b><s>${title}</s></b><span>${DROPPED[why]}${on ? `, ${dayText(on)} 확인` : ''}</span><button type="button" data-back="${esc(JSON.stringify(row))}">되돌리기</button></li>`;
  return `<li><b>${title}</b><span>${sayDate(row[LICENSED])} 인허가, 영업 중${all ? ', 이름에 24시' : ''}${away ? `, 가까운 ${esc(away)}에 있음` : ''}${km === null ? '' : `, ${kmText(km)}`}</span><span>${said}, <a href="${esc(mapLink(row[NAME], row[ADDRESS]))}">지도</a></span></li>`;
}
