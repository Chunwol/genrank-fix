import { ADDRESS, NAME, PHONE, STATUS, judge, nameKey, namesIn, near, placeOf, roadAfter, rowsIn, showDate, showPhone, toTM } from './match.js';
import { ORDER, dayText, esc, eun, iga, report, resultRow, stamped, summary, whyRow } from './view.js';
import { GIVE_UP_AFTER, SAY, SLOW_AFTER, why } from './messages.js';
import { SLOTS, candidates, emptyCard, readCard, recheck, sameRow, scene, slotsOf, toCanvas, toSvg } from './lock.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement.dataset.root;
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
const shards = new Map();
let index = null;
let me = null;
let turn = 0;
let copyText = null;
// 답을 넣은 뒤 사람이 직접 고른 지역은 글에 나온 도시 이름으로 바꾸지 않는다.
let picked = false;

// ---- 기기에 저장하는 것: 지역, 반려동물 이름, 고른 병원과 뺀 병원, 지난번에 저장한 이미지의 병원
const KEY = 'gagijeone.card';
let card = emptyCard();
try { card = readCard(localStorage.getItem(KEY)); } catch { /* 저장이 막힌 브라우저에서는 매번 새로 고른다 */ }
const keepCard = () => { try { localStorage.setItem(KEY, JSON.stringify(card)); return true; } catch { return false; } };

async function json(path) {
  const res = await fetch(`${root}${path}`, { signal: AbortSignal.timeout(GIVE_UP_AFTER) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
const getIndex = async () => { index ??= await json('data/index.json'); fillRegions(); return index; };
/** 시도 하나의 기록만 받는다. 실패한 요청은 남겨 두지 않아 다시 시도할 수 있다. */
async function getRows(sido) {
  if (!shards.has(sido)) shards.set(sido, json(`data/${(await getIndex()).files[sido]}`).catch((e) => { shards.delete(sido); throw e; }));
  return shards.get(sido);
}

function say(text, retry = null) {
  $('status').textContent = text;
  if (!retry) return;
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: SAY.retry });
  button.addEventListener('click', retry);
  $('status').append(' ', button);
}

/** 불러오는 동안, 오래 걸릴 때, 실패했을 때를 모두 화면에 알린다. 실패하면 이전 결과를 남기고 다시 시도 단추를 붙인다. */
async function withStatus(work, retry) {
  const mine = ++turn;
  $('maker').setAttribute('aria-busy', 'true');
  say(SAY.loading);
  const slow = setTimeout(() => mine === turn && say(SAY.slow), SLOW_AFTER);
  try { const out = await work(); if (mine === turn) out(); } catch (e) { if (mine === turn) say(`${why(e, navigator.onLine)} ${SAY.previous}`, retry); } finally { clearTimeout(slow); if (mine === turn) $('maker').removeAttribute('aria-busy'); }
}

/** 전국 시군구 목록은 첫 HTML에 넣지 않고 여기서 채운다. */
function fillRegions() {
  const select = $('region');
  if (!select || select.options.length > 1) return;
  const now = select.value;
  const groups = Map.groupBy ? Map.groupBy(index.areas, (a) => a.sido) : index.areas.reduce((m, a) => m.set(a.sido, [...(m.get(a.sido) ?? []), a]), new Map());
  select.innerHTML = [...groups].map(([sido, list]) => `<optgroup label="${esc(sido)}">${list.map((a) => `<option value="${esc(`${a.sido}|${a.sigungu}`)}">${esc(a.sigungu || `${a.sido} 전체`)}</option>`).join('')}</optgroup>`).join('');
  select.value = now;
}
const hasRegion = (value) => index.areas.some((a) => `${a.sido}|${a.sigungu}` === value);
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
const namedIn = (area) => Object.values(area?.named ?? {}).map(([count, slug, name, roads]) => ({ count, slug, name, roads, asked: area }));
/** 고른 지역을 물은 답이 먼저, 그다음은 같은 시도를 통째로 물은 답. 내 위치로 찾을 때는 같은 시도의 다른 지역 답도 쓴다. */
const namedFor = (region) => [areaNow(region), ...index.areas.filter((a) => a.named && a.sido === region.sido && (me || !a.sigungu))].flatMap(namedIn);

// ---- 잠금화면
let slots = [];
let shapes = [];
/** 다른 시도에서 고른 병원은 그 시도를 볼 때만 보인다. */
const here = (region) => ({ keep: card.keep.filter((s) => placeOf(s.row[ADDRESS]).sido === region.sido), drop: card.drop });

/** 고른 지역의 세 칸을 채우고, 화면의 표지판과 넣은 까닭을 다시 그린다. */
async function draw() {
  await withStatus(async () => {
    await getIndex();
    const region = chosen();
    const area = areaNow(region);
    const whole = index.areas.find((a) => a.sido === region.sido && !a.sigungu);
    const rows = await getRows(region.sido);
    const found = candidates(rows, region, namedFor(region), me);
    // 골라 둔 병원이 새 기록에서 영업 중이 아니면 빼고 다음 병원을 넣는다.
    const stale = here(region).keep.filter((k) => rows.find((r) => sameRow(r, k.row))?.[STATUS] !== 0);
    return () => {
      if (stale.length) { card.keep = card.keep.filter((k) => !stale.includes(k)); card.drop.push(...stale.map(({ row }) => ({ row, why: 'closed', on: today() }))); keepCard(); }
      slots = slotsOf(here(region), found.list).map((s) => ({ ...found.list.find((c) => sameRow(c.row, s.row)), ...s }));
      const view = { pet: card.pet, place: region.label, slots, updated: index.updated };
      shapes = scene(view);
      $('sign').innerHTML = toSvg(scene({ ...view, clock: '2:47' }), { box: $('sign').dataset.box.split(' ').map(Number) });
      const gone = found.out.slice(0, 3);
      showGhost(gone[0]);
      document.querySelectorAll('.slot').forEach((b, i) => { b.hidden = !slots[i]; if (slots[i]) b.setAttribute('aria-label', `${slots[i].row[NAME]}에 전화하고 밤 진료 적기`); });
      const mine = card.drop.filter((d) => placeOf(d.row[ADDRESS]).sido === region.sido);
      $('why').innerHTML = [...gone.map((g) => whyRow({ ...g, state: 'closed' }, { root, asked: index.asked })), ...slots.map((s) => whyRow({ ...s, name: s.row[NAME], state: 'open' }, { root, asked: index.asked })),
        ...mine.map((d) => whyRow({ row: d.row, name: d.row[NAME], state: 'dropped', why: d.why, on: d.on }, { root, asked: index.asked }))].join('');
      $('basis').innerHTML = area?.named ? `AI의 답: <a href="${area.url}">GenRank.com "${esc(area.ask)}"</a>, ${dayText(index.week)} 주. <a href="${root}${esc(area.page)}">AI가 답한 ${esc(region.label)} 병원 ${Object.keys(area.named).length}곳 모두 보기</a>`
        : `${esc(eun(region.label))} <a href="https://www.genrank.com/ko-kr/c/services-pets-vets">GenRank.com이 매주 묻는 지역</a>이 아니어서 ${whole?.named ? `<a href="${whole.url}">"${esc(whole.ask)}"</a>의 답(${dayText(index.week)} 주)과 ` : ''}인허가 기록으로 골랐습니다.`;
      say(slots.length < SLOTS ? SAY.noMore : '');
      markKept();
      checkSaved();
    };
  }, draw);
}

/** AI의 답에 있던 폐업 병원이 첫 칸에서 떨어져 나가는 장면. 글로는 "넣은 까닭"에 같은 내용이 있다. */
let fell = null;
function showGhost(out) {
  const ghost = $('ghost');
  // 같은 병원은 한 번만 떨어진다. 첫 화면의 예시는 HTML에 이미 들어 있다.
  fell ??= $('ghost-name').textContent;
  if (out?.name === fell) return;
  fell = out?.name ?? '';
  ghost.hidden = true;
  if (!out) return;
  $('ghost-name').textContent = out.name;
  $('ghost-day').textContent = out.row[3] ? `${showDate(out.row[3])} 폐업` : '영업 안 함';
  void ghost.offsetWidth;
  ghost.hidden = false;
}

/** 지난번에 저장한 이미지의 병원 세 곳이 새 기록에서도 영업 중인지 맨 먼저 알린다. */
async function checkSaved() {
  const box = $('again');
  if (!card.saved) return;
  const sets = await Promise.all([...new Set(card.saved.rows.map((r) => placeOf(r[ADDRESS]).sido))].map((s) => getRows(s).catch(() => null)));
  if (sets.includes(null)) return;
  const all = sets.flat();
  const lost = recheck(card.saved, (row) => all.find((r) => sameRow(r, row)));
  const when = dayText(card.saved.on);
  box.hidden = false;
  box.className = lost.length ? 'again bad' : 'again';
  box.textContent = lost.length ? `${when}에 저장한 잠금화면의 ${lost[0].closed ? `${iga(lost.map((l) => l.row[NAME]).join(', '))} ${showDate(lost[0].closed)}에 폐업했습니다.` : `${eun(lost.map((l) => l.row[NAME]).join(', '))} 새 기록에 없습니다.`} 다른 곳으로 바꿨으니 이미지를 새로 저장하세요.`
    : `${when}에 저장한 잠금화면의 병원 ${card.saved.rows.length}곳은 ${showDate(index.updated)} 기록에서도 모두 영업 중입니다.`;
}

// ---- 전화하고 들은 답 적기
let calling = null;
function openCall(slot) {
  calling = slot;
  $('call-name').textContent = slot.row[NAME];
  $('call-where').textContent = slot.row[ADDRESS];
  $('call-tel').href = `tel:${slot.row[PHONE]}`;
  $('call-tel').textContent = `전화 ${showPhone(slot.row[PHONE])}`;
  $('call').showModal();
}
function answer(kind) {
  const { row } = calling;
  $('call').close();
  card.keep = card.keep.filter((k) => !sameRow(k.row, row));
  card.drop = card.drop.filter((k) => !sameRow(k.row, row));
  if (kind === 'all' || kind === 'until') {
    card.keep.push({ row, night: kind === 'all' ? 'all' : Number($('until').value), on: today() });
  } else card.drop.push({ row, why: kind, on: today() });
  if (!keepCard()) say(SAY.noStorage);
  draw();
}

// ---- 이미지로 저장하기, 보내기, 연락처
async function picture() {
  await Promise.all([500, 700, 900].map((w) => document.fonts.load(`${w} 20px "Gothic A1"`, '가나다 0123')));
  const canvas = toCanvas(shapes, document.createElement('canvas'));
  const blob = await new Promise((done) => { canvas.toBlob(done, 'image/png'); });
  if (!blob) throw new Error('png');
  return new File([blob], '가기전에-잠금화면.png', { type: 'image/png' });
}
function give(file, name) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}
/** 저장한 세 곳은 다음에 열었을 때 다시 확인하도록 고정한다. */
function remember() {
  card.saved = { on: today(), rows: slots.map((s) => s.row) };
  card.keep = [...card.keep.filter((k) => !slots.some((s) => sameRow(s.row, k.row))), ...slots.map(({ row, night, on }) => ({ row, night: night ?? null, on: on ?? null }))];
  return keepCard();
}
async function saveImage(send) {
  try {
    const file = await picture();
    // 휴대폰에서는 공유 창의 "이미지 저장"이 사진첩에 바로 넣어 준다. 컴퓨터에서는 파일로 받는다.
    const touch = matchMedia('(pointer: coarse)').matches;
    if ((send || touch) && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else give(file, file.name);
    say(remember() ? SAY.imageSaved : SAY.noStorage);
  } catch (e) { if (e.name !== 'AbortError') say(SAY.noImage); }
}
/** 세 병원을 한 번에 넣는 연락처 파일. */
function contacts() {
  const clean = (s) => s.replace(/([\\,;])/g, '\\$1');
  const text = slots.map(({ row }) => ['BEGIN:VCARD', 'VERSION:3.0', `FN:${clean(row[NAME])}`, `N:${clean(row[NAME])};;;;`, `TEL;TYPE=WORK:${row[PHONE]}`, `ADR;TYPE=WORK:;;${clean(row[ADDRESS])};;;;`, 'END:VCARD', ''].join('\r\n')).join('');
  give(new Blob([text], { type: 'text/vcard' }), '동물병원 세 곳.vcf');
}
/** 달력 앱에 넣는 매달 알림. 저장한 병원이 아직 영업 중인지 보러 오게 한다. */
function remind() {
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const first = new Date(); first.setMonth(first.getMonth() + 1, 1);
  const day = `${first.getFullYear()}${String(first.getMonth() + 1).padStart(2, '0')}01`;
  const text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//gagijeone//ko', 'BEGIN:VEVENT', `UID:${stamp}@gagijeone`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day}`, 'RRULE:FREQ=MONTHLY', 'SUMMARY:잠금화면의 동물병원 세 곳이 아직 영업 중인지 확인', `URL:${location.origin}${location.pathname}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  give(new Blob([text], { type: 'text/calendar' }), '동물병원 확인.ics');
}

// ---- 받은 답 확인하기
function paint({ region, rows, judged, title, sum, text }) {
  const area = areaNow(region);
  $('results').hidden = false;
  $('results-title').textContent = title;
  $('results-sum').textContent = sum;
  const list = judged.length ? judged : candidates(rows, region).list.slice(0, 5).map(({ row }) => ({ name: row[NAME], j: { state: 'open', row } }));
  $('rows').innerHTML = list.map(({ name, j }) => { const hit = area?.named?.[nameKey(name)]; return resultRow(name, j, { region: region.label, root, week: index.week, ai: hit ? { count: hit[0], total: index.asked, slug: hit[1] } : null }); }).join('');
  $('stamped').hidden = !judged.length;
  $('stamped').innerHTML = judged.length ? stamped(text, judged, region) : '';
  $('sample').hidden = true;
  $('copy').hidden = !judged.length;
  copyText = report(judged, region.label, index.updated);
}

async function check() {
  const text = $('answer').value.replace(/\*\*|^#{1,6} /gm, '').trim();
  if (!text) { $('answer-status').textContent = SAY.emptyAnswer; $('answer').focus(); return; }
  $('answer-status').textContent = SAY.loading;
  const slow = setTimeout(() => { $('answer-status').textContent = SAY.slow; }, SLOW_AFTER);
  try {
    await getIndex();
    const before = $('region').value;
    if (!picked) regionFrom(text);
    const region = chosen();
    const whole = index.areas.find((a) => a.sido === region.sido && !a.sigungu);
    const rows = await getRows(region.sido);
    const found = namesIn(text, rows, region);
    // "세인트필립"처럼 이름 일부만 짧게 적었을 때는 그 말이 든 병원을 이 지역에서 먼저 찾는다.
    const part = nameKey(text);
    const brief = !found.length && text.length <= 25 && !text.includes('\n') && part.length > 1;
    const holds = (list) => [...new Set(list.filter((r) => nameKey(r[NAME]).includes(part)).map((r) => r[NAME]))].slice(0, 6);
    const names = !brief ? found : [holds(rowsIn(rows, region)), holds(rows), [text]].find((l) => l.length);
    const judged = names.map((name) => ({ name, j: judge(name, rows, region, roadAfter(text, name, names, region)) })).sort(byState);
    paint({ region, rows, judged, text, title: names.length ? `${region.label}, 병원 이름 ${names.length}개를 확인했습니다` : SAY.noNames,
      sum: names.length ? summary(judged) : `${SAY.noNamesHelp} 아래는 ${region.label}에서 영업 중인 병원입니다.` });
    $('answer-status').textContent = '';
    if ($('region').value !== before) { card.region = $('region').value; keepCard(); draw(); }
    markKept();
    $('results-title').focus();
  } catch (e) {
    $('answer-status').textContent = `${why(e, navigator.onLine)} `;
    const again = Object.assign(document.createElement('button'), { type: 'button', textContent: SAY.retry });
    again.addEventListener('click', check);
    $('answer-status').append(again);
  } finally { clearTimeout(slow); }
}

function locate() {
  if (!navigator.geolocation) { say(SAY.noLocation); return; }
  say(SAY.locating);
  navigator.geolocation.getCurrentPosition((pos) => {
    const at = toTM(pos.coords.latitude, pos.coords.longitude);
    withStatus(async () => {
      const { areas } = await getIndex();
      const [closest] = areas.filter((a) => a.at).map((a) => ({ a, d: Math.hypot(a.at[0] - at[0], a.at[1] - at[1]) })).sort((x, y) => x.d - y.d);
      if (closest.d > 80000) return () => say(SAY.farAway);
      // 시군구의 가운데가 아니라 가장 가까운 병원의 주소로 지역을 정한다.
      const rows = await getRows(closest.a.sido);
      const place = placeOf(near(rows, at, 1)[0].row[ADDRESS]);
      return () => {
        const value = `${place.sido}|${place.sigungu}`;
        if (hasRegion(value)) $('region').value = value;
        me = at; picked = true; card.region = $('region').value; keepCard();
        draw();
      };
    }, locate);
  }, (e) => say(e.code === 1 ? SAY.denied : SAY.lostLocation), { timeout: 10000, maximumAge: 600000 });
}

// ---- 다른 화면의 "잠금화면에 넣기"
function markKept() {
  for (const button of document.querySelectorAll('[data-keep]')) {
    const on = card.keep.some((k) => sameRow(k.row, JSON.parse(button.dataset.keep)));
    button.hidden = false;
    button.textContent = on ? '잠금화면에 있음' : '잠금화면에 넣기';
    button.setAttribute('aria-pressed', on);
  }
}
document.addEventListener('click', (event) => {
  const back = event.target.closest('[data-back]');
  if (back) { const row = JSON.parse(back.dataset.back); card.drop = card.drop.filter((d) => !sameRow(d.row, row)); keepCard(); draw(); return; }
  const button = event.target.closest('[data-keep]');
  if (!button) return;
  const row = JSON.parse(button.dataset.keep);
  const { sido, sigungu } = placeOf(row[ADDRESS]);
  const rest = card.keep.filter((k) => !sameRow(k.row, row));
  if (rest.length === card.keep.length) {
    if (rest.filter((k) => placeOf(k.row[ADDRESS]).sido === sido).length >= SLOTS) { button.textContent = SAY.full; return; }
    rest.push({ row, night: null, on: null });
    card.drop = card.drop.filter((d) => !sameRow(d.row, row));
    if (!card.region.startsWith(`${sido}|`)) card.region = `${sido}|${sigungu}`;
  }
  card.keep = rest;
  if (!keepCard()) { button.textContent = SAY.noStorage; return; }
  markKept();
  if ($('maker')) { if (index && hasRegion(card.region)) $('region').value = card.region; draw(); }
});

/** 측정이 끝났을 날짜가 지났는데 화면이 옛날 것이면 알린다. */
const late = $('late');
if (late && Date.now() - Date.parse(late.dataset.week) > 9 * 864e5) late.hidden = false;

if ($('maker')) {
  $('region').addEventListener('change', () => { picked = true; me = null; card.region = $('region').value; keepCard(); draw(); });
  $('locate').addEventListener('click', locate);
  $('pet').value = card.pet;
  $('pet').addEventListener('input', () => { card.pet = $('pet').value.trim().slice(0, 10); keepCard(); if (index) draw(); });
  $('maker').addEventListener('submit', (event) => event.preventDefault());
  document.querySelectorAll('.slot').forEach((b, i) => b.addEventListener('click', () => slots[i] && openCall(slots[i])));
  document.querySelectorAll('[data-answer]').forEach((b) => b.addEventListener('click', () => answer(b.dataset.answer)));
  $('call-close').addEventListener('click', () => $('call').close());
  // 바깥을 눌러도 닫힌다.
  $('call').addEventListener('click', (event) => { if (event.target === $('call')) $('call').close(); });
  $('save').addEventListener('click', () => saveImage(false));
  $('send').hidden = !navigator.canShare?.({ files: [new File([''], 'a.png', { type: 'image/png' })] });
  $('send').addEventListener('click', () => saveImage(true));
  $('contacts').addEventListener('click', contacts);
  $('remind').addEventListener('click', remind);
  $('check').addEventListener('submit', (event) => { event.preventDefault(); check(); });
  $('answer').addEventListener('input', () => { picked = false; });
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(copyText); $('copy').textContent = '복사했습니다'; } catch { $('copy').textContent = '복사하지 못했습니다'; }
    setTimeout(() => { $('copy').textContent = '확인한 결과 복사'; }, 2000);
  });
  // 지역 화면에서 넘어왔으면 그 지역, 다시 왔으면 지난번 지역부터 보여 준다.
  const start = new URLSearchParams(location.search).get('r') ?? card.region;
  const first = async () => {
    await withStatus(async () => { await getIndex(); return () => { if (start && hasRegion(start)) { $('region').value = start; picked = true; card.region = start; } }; }, first);
    if (index) draw();
  };
  first();
}
markKept();
const share = $('share');
if (share) {
  share.hidden = false;
  share.addEventListener('click', async () => {
    const data = { title: document.title, url: location.href };
    try { if (navigator.share) await navigator.share(data); else { await navigator.clipboard.writeText(data.url); share.textContent = '주소를 복사했습니다'; } } catch (e) { if (e.name !== 'AbortError') share.textContent = '복사하지 못했습니다'; }
  });
}
