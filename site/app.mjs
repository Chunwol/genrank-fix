import { ADDRESS, NAME, PHONE, STATUS, X, Y, judge, nameKey, namesIn, near, placeOf, roadAfter, rowsIn, showPhone, toTM } from './match.mjs';
import { LABEL, ORDER, dayText, esc, mapSvg, nearRow, report, resultRow, stamped, summary } from './view.mjs';

const $ = (id) => document.getElementById(id);
const root = document.documentElement.dataset.root;
const shards = new Map();
let index = null;
let me = null;
let turn = 0;
const LAST = 'gagijeone.region';
let copyText = null;
// 답을 넣은 뒤 사람이 직접 고른 지역은 글에 나온 도시 이름으로 바꾸지 않는다.
let picked = false;

async function json(path) {
  const res = await fetch(`${root}${path}`, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
const getIndex = async () => { index ??= await json('data/index.json'); return index; };
/** 시도 하나의 기록만 받는다. 실패한 요청은 남겨 두지 않아 다시 시도할 수 있다. */
async function getRows(sido) {
  if (!shards.has(sido)) shards.set(sido, json(`data/${(await getIndex()).files[sido]}`).catch((e) => { shards.delete(sido); throw e; }));
  return shards.get(sido);
}

function say(text, retry = null) {
  $('status').textContent = text;
  if (!retry) return;
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: '다시 시도' });
  button.addEventListener('click', retry);
  $('status').append(' ', button);
}
const why = (e) => (!navigator.onLine ? '인터넷 연결이 끊겨 있습니다.' : e.name === 'TimeoutError' ? '20초 안에 응답이 오지 않았습니다.' : '인허가 기록을 불러오지 못했습니다.');

/** 불러오는 동안, 오래 걸릴 때, 실패했을 때를 모두 화면에 알린다. */
async function withStatus(work, retry) {
  const mine = ++turn;
  $('results').setAttribute('aria-busy', 'true');
  say('인허가 기록을 불러오는 중입니다.');
  const slow = setTimeout(() => mine === turn && say('평소보다 오래 걸리고 있습니다. 급하면 가까운 병원에 먼저 전화하세요.'), 4000);
  try { const out = await work(); if (mine === turn) out(); } catch (e) { if (mine === turn) say(`${why(e)} 아래는 이전 결과입니다.`, retry); } finally { clearTimeout(slow); if (mine === turn) $('results').removeAttribute('aria-busy'); }
}

const chosen = () => { const [sido, sigungu = ''] = $('region').value.split('|'); return { sido, sigungu, label: sigungu || sido }; };
/** 글에 다른 시군구 이름이 나오면 그 지역으로 바꾼다. */
function regionFrom(text) {
  const now = chosen();
  const bare = (s) => s.split(' ').at(-1).replace(/(특별자치시|특별자치도|특별시|광역시|시|군|구)$/, '');
  if (text.includes(now.sigungu || now.sido) || (bare(now.label).length > 1 && text.includes(bare(now.label)))) return;
  const hit = index.areas.filter((a) => a.sigungu && (text.includes(a.sigungu) || (bare(a.sigungu).length > 1 && new RegExp(`${bare(a.sigungu)}(에서|에는|에 | 동물|시|구|군)`).test(text)))).sort((a, b) => b.sigungu.length - a.sigungu.length)[0];
  if (hit) $('region').value = `${hit.sido}|${hit.sigungu}`;
}

const areaNow = (region) => index.areas.find((a) => a.sido === region.sido && a.sigungu === region.sigungu);
const byState = (a, b) => ORDER.indexOf(a.j.state) - ORDER.indexOf(b.j.state);
const live = (local) => local.filter((r) => r[STATUS] === 0);

function paint({ region, rows, judged, title, sum, text = '' }) {
  const area = areaNow(region);
  const local = rowsIn(rows, region);
  const km = (j) => (me && j.row?.[X] && ['open', 'similar', 'renamed', 'far'].includes(j.state) ? Math.hypot(j.row[X] - me[0], j.row[Y] - me[1]) / 1000 : null);
  $('results-title').textContent = title;
  $('results-sum').textContent = sum;
  $('rows').innerHTML = (judged.length ? judged : live(local).slice(0, 8).map((row) => ({ name: row[NAME], j: { state: 'open', row } })))
    .map(({ name, j }) => { const hit = area?.named?.[nameKey(name)]; return resultRow(name, j, { region: region.label, root, week: index.week, km: km(j), ai: hit ? { count: hit[0], total: index.asked, slug: hit[1] } : null }); }).join('');
  $('from').innerHTML = `${area?.named ? `AI 답변: <a href="${area.url}">GenRank.com "${esc(area.ask)}"</a>, ${dayText(index.week)} 주 측정.` : 'GenRank.com이 매주 묻는 지역이 아니어서 AI 언급 횟수가 없습니다. 측정하는 지역은 <a href="https://www.genrank.com/ko-kr/c/services-pets-vets">GenRank.com 동물병원 카테고리</a>에서 볼 수 있습니다.'} 영업 상태: 행정안전부 인허가 기록, ${esc(index.updated)}까지.${text ? ' 붙여 넣은 글은 기기 밖으로 보내지 않았습니다.' : ''}`;
  $('map').innerHTML = mapSvg(local, judged, region.label, { me, question: area?.url, week: index.week });
  $('answer-check').hidden = !(text && judged.length);
  if (text) $('stamped').innerHTML = stamped(text, judged, region);
  if ($('sample')) $('sample').hidden = true;
  copyText = report(judged, region.label, index.updated);
  say('');
  readySaves();
}

async function check() {
  const text = $('answer').value.replace(/\*\*|^#{1,6} /gm, '').trim();
  if (!text) { say('AI가 준 답이나 병원 이름을 넣어 주세요. 지역만 골라도 결과가 나옵니다.'); $('answer').focus(); return; }
  await withStatus(async () => {
    await getIndex();
    if (!picked) regionFrom(text);
    const region = chosen();
    const rows = await getRows(region.sido);
    const found = namesIn(text, rows, region);
    const local = rowsIn(rows, region);
    // "세인트필립"처럼 이름 일부만 짧게 적었을 때는 그 말이 든 병원을 이 지역에서 먼저 찾는다.
    const part = nameKey(text);
    const brief = !found.length && text.length <= 25 && !text.includes('\n') && part.length > 1;
    const holds = (list) => [...new Set(list.filter((r) => nameKey(r[NAME]).includes(part)).map((r) => r[NAME]))].slice(0, 6);
    const names = !brief ? found : [holds(local), holds(rows), [text]].find((l) => l.length);
    const judged = names.map((name) => ({ name, j: judge(name, rows, region, roadAfter(text, name, names, region)) })).sort(byState);
    return () => {
      paint({ region, rows, judged, text, title: names.length ? `${region.label}, 병원 이름 ${names.length}개를 확인했습니다` : '병원 이름을 찾지 못했습니다',
        sum: names.length ? summary(judged) : `글에 "○○동물병원"처럼 이름이 들어 있는지 보세요. 아래는 ${region.label}에서 영업 중인 병원입니다.` });
      $('results-title').focus();
      drawNear(rows);
    };
  }, check);
}

/** 답이 없어도 지역만 고르면 그 지역에서 AI가 답한 병원을 바로 보여 준다. */
async function showRegion() {
  try { localStorage.setItem(LAST, $('region').value); } catch { /* 저장이 막힌 브라우저에서는 매번 고른다 */ }
  await withStatus(async () => {
    await getIndex();
    const region = chosen();
    const rows = await getRows(region.sido);
    const named = Object.values(areaNow(region)?.named ?? {});
    const judged = named.map(([, , name, roads = []]) => ({ name, j: judge(name, rows, region, roads) })).sort(byState);
    const open = live(rowsIn(rows, region)).length;
    return () => paint({ region, rows, judged, title: judged.length ? `${region.label}, AI가 답한 병원 ${judged.length}곳` : `${region.label}, 영업 중인 동물병원 ${open}곳`,
      sum: judged.length ? `${summary(judged)}${areaNow(region).diff.some(Boolean) ? ` 지난주보다 새로 나온 이름 ${areaNow(region).diff[0]}개, 빠진 이름 ${areaNow(region).diff[1]}개.` : ''}` : 'AI가 준 답을 붙여 넣으면 이 기록과 맞춰 봅니다. 아래는 그중 일부입니다.' });
  }, showRegion);
}

function drawNear(rows) {
  if (!me) return;
  const list = near(rows, me, 5);
  $('near').hidden = false;
  $('near-rows').innerHTML = list.map((n) => nearRow(n)).join('');
  readySaves();
}

function locate() {
  if (!navigator.geolocation) { say('이 브라우저는 위치를 알려 주지 않습니다. 지역을 직접 고르세요.'); return; }
  say('위치를 확인하는 중입니다.');
  navigator.geolocation.getCurrentPosition((pos) => {
    me = toTM(pos.coords.latitude, pos.coords.longitude);
    withStatus(async () => {
      const { areas } = await getIndex();
      const [closest] = areas.filter((a) => a.at).map((a) => ({ a, d: Math.hypot(a.at[0] - me[0], a.at[1] - me[1]) })).sort((x, y) => x.d - y.d);
      if (closest.d > 80000) return () => say('가까운 지역을 찾지 못했습니다. 지역을 직접 고르세요.');
      // 시군구의 가운데가 아니라 가장 가까운 병원의 주소로 지역을 정한다.
      const rows = await getRows(closest.a.sido);
      const place = placeOf(near(rows, me, 1)[0].row[ADDRESS]);
      return () => {
        const value = `${place.sido}|${place.sigungu}`;
        if ([...$('region').options].some((o) => o.value === value)) $('region').value = value;
        picked = true;
        say(`${place.sigungu || place.sido}로 골랐습니다. 위치는 이 기기에서만 씁니다.`);
        drawNear(rows);
        $('near').scrollIntoView({ block: 'nearest' });
      };
    }, locate);
  }, (e) => say(e.code === 1 ? '위치 권한이 꺼져 있습니다. 지역을 직접 고르면 됩니다.' : '위치를 알아내지 못했습니다. 지역을 직접 고르세요.'), { timeout: 10000, maximumAge: 600000 });
}

// 저장한 병원. 다시 올 때마다 새 인허가 기록으로 상태를 확인한다.
const KEY = 'gagijeone.saved';
const load = () => { try { const list = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(list) ? list.filter((r) => Array.isArray(r) && typeof r[NAME] === 'string' && typeof r[ADDRESS] === 'string') : []; } catch { return []; } };
const store = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; } };
const sameRow = (a, b) => a[NAME] === b[NAME] && a[ADDRESS] === b[ADDRESS];

function readySaves() {
  const list = load();
  for (const button of document.querySelectorAll('[data-save]')) {
    const on = list.some((r) => sameRow(r, JSON.parse(button.dataset.save)));
    button.hidden = false;
    button.textContent = on ? '저장됨' : '저장';
    button.setAttribute('aria-pressed', on);
  }
}
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-save],[data-card]');
  if (!button) return;
  const row = JSON.parse(button.dataset.save ?? button.dataset.card);
  if (button.dataset.card) return card(row);
  const list = load();
  const rest = list.filter((r) => !sameRow(r, row));
  if (!store(rest.length < list.length ? rest : [...rest, row])) { button.textContent = '저장하지 못했습니다'; return; }
  readySaves();
  drawSaved();
});

/** 휴대폰 연락처로 옮길 수 있는 파일. 밤에 이 사이트를 열지 않아도 전화할 수 있다. */
function card(row) {
  const clean = (s) => s.replace(/([\\,;])/g, '\\$1');
  const text = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${clean(row[NAME])}`, `N:${clean(row[NAME])};;;;`, ...(row[PHONE] ? [`TEL;TYPE=WORK:${row[PHONE]}`] : []), `ADR;TYPE=WORK:;;${clean(row[ADDRESS])};;;;`, 'NOTE:야간 진료 여부는 전화로 확인', 'END:VCARD', ''].join('\r\n');
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/vcard' })), download: `${row[NAME]}.vcf` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** 달력 앱에 넣는 매달 알림. 저장한 병원이 아직 영업 중인지 보러 오게 한다. */
function remind() {
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const first = new Date(); first.setMonth(first.getMonth() + 1, 1);
  const day = `${first.getFullYear()}${String(first.getMonth() + 1).padStart(2, '0')}01`;
  const text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//gagijeone//ko', 'BEGIN:VEVENT', `UID:${stamp}@gagijeone`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day}`, 'RRULE:FREQ=MONTHLY', 'SUMMARY:우리 동물병원이 아직 영업 중인지 확인', `URL:${location.origin}${location.pathname}#saved`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/calendar' })), download: '동물병원 확인.ics' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function drawSaved() {
  const list = load();
  const box = $('saved');
  if (!box) return;
  $('saved-rows').hidden = !list.length;
  $('saved-empty').hidden = Boolean(list.length);
  if (!list.length) return;
  const line = (row, text, state) => `<li class="row ${state}"><p class="stamp"><b>${LABEL[state] ?? '확인 중'}</b></p><div><h3>${esc(row[NAME])}</h3><p>${esc(text)}</p><p class="do">${row[PHONE] ? `<a class="call" href="tel:${esc(row[PHONE])}">전화 ${esc(showPhone(row[PHONE]))}</a>` : ''}<button type="button" data-card="${esc(JSON.stringify(row))}">연락처 파일 받기</button><button type="button" data-save="${esc(JSON.stringify(row))}">저장됨</button></p></div></li>`;
  $('saved-rows').innerHTML = list.map((r) => line(r, '최신 인허가 기록을 확인하는 중입니다.', 'plain')).join('');
  try {
    const { updated } = await getIndex();
    const now = await Promise.all(list.map(async (r) => (await getRows(placeOf(r[ADDRESS]).sido)).find((x) => sameRow(x, r)) ?? null));
    $('saved-rows').innerHTML = list.map((r, i) => (now[i]?.[STATUS] === 0 ? line(r, `${updated} 기록에서도 영업 중입니다.`, 'open')
      : now[i] ? line(r, `저장한 뒤 상태가 바뀌었습니다. ${updated} 기록에는 영업 중이 아닙니다.`, 'closed') : line(r, '이름이나 주소가 바뀌어 기록에서 찾지 못했습니다. 전화로 확인하세요.', 'unknown'))).join('');
  } catch (e) { $('saved-rows').innerHTML = list.map((r) => line(r, `${why(e)} 저장해 둔 전화번호는 그대로 쓸 수 있습니다.`, 'plain')).join('') + '<li class="row plain"><div><button type="button" id="saved-again">다시 시도</button></div></li>'; $('saved-again').addEventListener('click', drawSaved); }
  readySaves();
}

/** 측정이 끝났을 날짜가 지났는데 화면이 옛날 것이면 알린다. */
const late = $('late');
if (late && Date.now() - Date.parse(late.dataset.week) > 9 * 864e5) late.hidden = false;

if ($('check')) {
  $('check').addEventListener('submit', (event) => { event.preventDefault(); check(); });
  $('answer').addEventListener('input', () => { picked = false; });
  $('region').addEventListener('change', () => { picked = true; if ($('answer').value.trim()) check(); else showRegion(); });
  $('locate').addEventListener('click', locate);
  // 다시 온 사람에게는 지난번에 고른 지역의 이번 주 결과를 먼저 보여 준다.
  let last = null;
  try { last = localStorage.getItem(LAST); } catch { /* 저장이 막힌 브라우저 */ }
  if (last && [...$('region').options].some((o) => o.value === last)) { $('region').value = last; picked = true; showRegion(); }
  copyText = $('copy').dataset.text;
  $('copy').hidden = false;
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(copyText); $('copy').textContent = '복사했습니다'; } catch { $('copy').textContent = '복사하지 못했습니다'; }
    setTimeout(() => { $('copy').textContent = '확인한 결과 복사'; }, 2000);
  });
  $('remind').hidden = false;
  $('remind').addEventListener('click', remind);
}
readySaves();
drawSaved();
const share = $('share');
if (share) {
  share.hidden = false;
  share.addEventListener('click', async () => {
    const data = { title: document.title, url: location.href };
    try { if (navigator.share) await navigator.share(data); else { await navigator.clipboard.writeText(data.url); share.textContent = '주소를 복사했습니다'; } } catch (e) { if (e.name !== 'AbortError') share.textContent = '복사하지 못했습니다'; }
  });
}
