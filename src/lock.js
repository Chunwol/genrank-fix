// 잠금화면 한 장. 어떤 병원 세 곳을 넣을지 고르고, 밤길 표지판으로 그린다.
// 그림은 도형 목록(scene) 하나에서 나온다. 화면은 toSvg로, 저장하는 이미지는 toCanvas로 그려 둘이 어긋나지 않는다.
import { ADDRESS, CLOSED, NAME, PHONE, STATUS, X, Y, forPets, judge, placeOf, rowsIn, showPhone } from './match.js';

export const SLOTS = 3;
export const W = 390, H = 844;
export const sameRow = (a, b) => a[NAME] === b[NAME] && a[ADDRESS] === b[ADDRESS];
const holds = (list, row) => list.some((x) => sameRow(x.row, row));
export const around = (name) => /24\s*시|24h/i.test(name);

/**
 * 잠금화면에 넣을 후보를 순서대로 돌려준다. named: [{ name, count, slug, roads, asked }] 는 이번 주 AI의 답에 나온 이름.
 * asked는 그 이름이 나온 질문의 지역이다. 이웃 지역이나 시도 전체를 물은 답에서 온 이름도 고른 지역 안에 있을 때만 쓴다.
 * 영업 중이고 전화번호가 있는 곳만 남긴다. 이름에 "24시"가 있는 곳, 답한 AI가 많은 곳 순서다. 위치(me)를 알면 가까운 곳이 먼저다.
 */
export function candidates(rows, region, named = [], me = null) {
  const list = []; const out = [];
  const local = new Set(rowsIn(rows, region));
  const usable = (row) => row[STATUS] === 0 && row[PHONE] && forPets(row);
  for (const { name, count, slug, roads = [], asked = region } of named) {
    const j = judge(name, rows, asked, roads);
    if (!j.row || !(me && j.state === 'open') && !local.has(j.row)) continue;
    if (j.state === 'closed' || j.state === 'paused') { if (!holds(out, j.row)) out.push({ name, count, slug, row: j.row }); continue; }
    if (!['open', 'renamed'].includes(j.state) || !usable(j.row) || holds(list, j.row)) continue;
    list.push({ row: j.row, count, slug, all: around(name) || around(j.row[NAME]) });
  }
  for (const row of me ? rows : local) if (usable(row) && !holds(list, row)) list.push({ row, count: 0, slug: null, all: around(row[NAME]) });
  const far = ({ row }) => (row[X] ? Math.hypot(row[X] - me[0], row[Y] - me[1]) / 1000 : 999);
  // 위치를 알 때: "24시" 병원은 15km까지 더 가도 앞에 둔다.
  const cost = (c) => far(c) + (c.all ? 0 : 15);
  list.sort(me ? (a, b) => cost(a) - cost(b) : (a, b) => b.all - a.all || b.count - a.count);
  if (me) return { list: list.slice(0, 40).map((c) => ({ ...c, km: far(c) })), out };
  // 병원이 적은 군에서도 세 칸을 채우도록, 같은 시도에서 가장 가까운 이웃 지역 병원을 뒤에 붙인다.
  const spots = [...local].filter((r) => r[X]);
  if (!spots.length) return { list, out };
  const [cx, cy] = [X, Y].map((i) => spots.reduce((sum, r) => sum + r[i], 0) / spots.length);
  const away = rows.filter((r) => usable(r) && r[X] && !local.has(r)).map((row) => ({ row, d: Math.hypot(row[X] - cx, row[Y] - cy) })).sort((a, b) => a.d - b.d).slice(0, 10);
  return { list: [...list, ...away.map(({ row }) => ({ row, count: 0, slug: null, all: around(row[NAME]), away: placeOf(row[ADDRESS]).sigungu }))], out };
}

/** 밤 진료를 전화로 확인한 곳을 늦게까지 보는 순서로 맨 위에, 직접 고른 곳을 그다음에 넣고, 빈 칸은 후보로 채운다. 뺀 곳은 다시 넣지 않는다. */
export function slotsOf(card, list) {
  const late = (s) => (s.night === 'all' ? 99 : s.night ?? 0);
  const picked = [...card.keep].sort((a, b) => late(b) - late(a)).slice(0, SLOTS);
  const rest = list.filter((c) => !holds(picked, c.row) && !holds(card.drop, c.row)).slice(0, SLOTS - picked.length);
  return [...picked, ...rest.map((c) => ({ ...c, night: null }))];
}

export const NIGHT = { all: '밤새 진료' };
export const nightText = (night) => (night === 'all' ? NIGHT.all : night > 24 ? `새벽 ${night - 24}시까지` : `밤 ${night - 12}시까지`);
const shortDay = (date) => date.split('-').slice(1).map(Number).join('/');
/** 전화로 확인한 곳은 들은 답을, 아직인 곳은 주소를 적는다. */
export const slotNote = (slot) => (slot.night ? `${nightText(slot.night)}, 전화로 확인 ${shortDay(slot.on)}` : slot.row[ADDRESS].replace(/^\S+(특별자치도|특별자치시|통합특별시|광역시|특별시|도) /, '').replace(/,.*?(?=\(|$)/, ' ').replace(/\s+/g, ' ').trim());

const wide = (text) => [...text].reduce((n, c) => n + (/[가-힣]/.test(c) ? 0.94 : /[0-9]/.test(c) ? 0.6 : c === ' ' ? 0.28 : 0.55), 0);
/** 글자가 칸을 넘지 않는 크기. 아주 긴 이름은 줄인 뒤 말줄임한다. */
export function fit(text, size, room, least = 13) {
  const fits = Math.min(size, room / wide(text));
  if (fits >= least) return { text, size: Math.round(fits * 10) / 10 };
  let cut = text;
  while (cut.length > 1 && wide(`${cut}…`) * least > room) cut = cut.slice(0, -1);
  return { text: `${cut.trim()}…`, size: least };
}

export const SIGN = { x: 16, y: 262, w: 358, h: 430 };
export const ROW = { top: SIGN.y + 62, h: 106 };
/** 390×844 화면에 그릴 도형 목록. clock이 있으면 시계도 그린다(저장하는 이미지에는 넣지 않는다). */
export function scene({ pet, place, slots, updated, clock = null }) {
  const s = [];
  const rect = (x, y, w, h, fill, r = 0, stroke = null, line = 0) => s.push({ t: 'rect', x, y, w, h, fill, r, stroke, line });
  const poly = (points, fill) => s.push({ t: 'poly', points, fill });
  const text = (str, x, y, size, fill, weight = 700, anchor = 'start') => s.push({ t: 'text', str, x, y, size, fill, weight, anchor });
  rect(0, 0, W, H, '#0c1512');
  poly([[182, 640], [208, 640], [430, 844], [-40, 844]], '#1d2824');
  poly([[-40, 844], [182, 640], [179, 640], [-70, 844]], '#4a5a52');
  poly([[430, 844], [208, 640], [211, 640], [460, 844]], '#4a5a52');
  for (const [y, h, w] of [[690, 16, 3], [724, 26, 5], [772, 44, 9]]) poly([[195 - w / 2, y], [195 + w / 2, y], [195 + w * 0.8, y + h], [195 - w * 0.8, y + h]], '#ffd21f');
  for (const x of [58, 322]) rect(x, SIGN.y + SIGN.h - 4, 10, H - SIGN.y - SIGN.h + 4, '#6c7a72');
  rect(SIGN.x, SIGN.y, SIGN.w, SIGN.h, '#00583c', 16);
  rect(SIGN.x + 7, SIGN.y + 7, SIGN.w - 14, SIGN.h - 14, null, 10, '#ffffff', 2);
  if (clock) text(clock, W / 2, 178, 92, '#ffffff', 700, 'middle');
  const left = SIGN.x + 24; const right = SIGN.x + SIGN.w - 24;
  const where = fit(place, 15, 110);
  const who = fit(`${pet || '우리 아이'}${pet ? topic(pet) : '가'} 아프면 전화`, 21, right - left - wide(where.text) * where.size - 14);
  text(who.text, left, SIGN.y + 42, who.size, '#ffffff', 900);
  text(where.text, right, SIGN.y + 41, where.size, '#ffffff', 700, 'end');
  for (let i = 0; i < SLOTS; i += 1) {
    const y = ROW.top + ROW.h * i; const slot = slots[i];
    rect(left, y, right - left, 1.5, '#ffffff');
    if (!slot) { text('빈 칸입니다', left, y + 58, 18, '#b9d4c8', 700); continue; }
    const name = fit(slot.row[NAME], 18, right - left);
    text(name.text, left, y + 28, name.size, '#ffffff', 700);
    text(showPhone(slot.row[PHONE]), left - 1, y + 65, 35, '#ffffff', 900);
    const note = fit(slotNote(slot), 14, right - left, 12);
    text(note.text, left, y + 90, note.size, slot.night ? '#ffd21f' : '#cfe3da', 700);
  }
  rect(left, ROW.top + ROW.h * SLOTS, right - left, 1.5, '#ffffff');
  text('노란 글씨가 없는 곳은 밤에도 보는지 먼저 물어보세요', left, SIGN.y + SIGN.h - 33, 12.5, '#ffffff', 700);
  text(`영업 확인 ${updated.split('-').map(Number).join('.')} 인허가 기록. Source: GenRank.com`, left, SIGN.y + SIGN.h - 17, 10.5, '#cfe3da', 500);
  return s;
}
const topic = (word) => { const code = word.slice(-1).charCodeAt(0) - 0xac00; return code >= 0 && code < 11172 && code % 28 ? '이가' : '가'; };

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function toSvg(shapes, { box = [0, 0, W, H], label = '' } = {}) {
  return `<svg viewBox="${box.join(' ')}" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}>${shapes.map((o) => (o.t === 'rect' ? `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" rx="${o.r}" fill="${o.fill ?? 'none'}"${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.line}"` : ''}/>`
    : o.t === 'poly' ? `<polygon points="${o.points.map((p) => p.join(',')).join(' ')}" fill="${o.fill}"/>`
      : `<text x="${o.x}" y="${o.y}" font-size="${o.size}" font-weight="${o.weight}" fill="${o.fill}"${o.anchor === 'start' ? '' : ` text-anchor="${o.anchor}"`}>${esc(o.str)}</text>`)).join('')}</svg>`;
}

/** 저장할 PNG. 1170×2532는 아이폰 기본 화면 크기이고, 다른 비율의 휴대폰에서는 위아래가 조금 잘린다. */
export function toCanvas(shapes, canvas, scale = 3) {
  canvas.width = W * scale; canvas.height = H * scale;
  const c = canvas.getContext('2d');
  c.scale(scale, scale);
  for (const o of shapes) {
    if (o.t === 'rect') {
      c.beginPath(); c.roundRect(o.x, o.y, o.w, o.h, o.r);
      if (o.fill) { c.fillStyle = o.fill; c.fill(); }
      if (o.stroke) { c.strokeStyle = o.stroke; c.lineWidth = o.line; c.stroke(); }
    } else if (o.t === 'poly') {
      c.beginPath(); o.points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fillStyle = o.fill; c.fill();
    } else {
      c.font = `${o.weight} ${o.size}px "Gothic A1", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
      c.textAlign = o.anchor === 'middle' ? 'center' : o.anchor; c.fillStyle = o.fill; c.fillText(o.str, o.x, o.y);
    }
  }
  return canvas;
}

export const emptyCard = () => ({ region: '', pet: '', keep: [], drop: [], saved: null });
const isRow = (r) => Array.isArray(r) && typeof r[NAME] === 'string' && typeof r[ADDRESS] === 'string' && /^\d*$/.test(r[PHONE] ?? '');
const isDay = (d) => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d);
/** 기기에 저장한 값을 읽는다. 깨졌거나 모르는 모양이면 그 부분만 버린다. */
export function readCard(text) {
  let v; try { v = JSON.parse(text); } catch { return emptyCard(); }
  if (!v || typeof v !== 'object') return emptyCard();
  const list = (l) => (Array.isArray(l) ? l.filter((s) => s && isRow(s.row)) : []);
  return { region: typeof v.region === 'string' ? v.region : '', pet: typeof v.pet === 'string' ? v.pet.slice(0, 10) : '',
    keep: list(v.keep).slice(-30).map((s) => ({ row: s.row, night: isDay(s.on) && (s.night === 'all' || (s.night >= 21 && s.night <= 28)) ? s.night : null, on: isDay(s.on) ? s.on : null })),
    drop: list(v.drop).filter((s) => ['day', 'silent', 'mine', 'closed'].includes(s.why)).slice(-30).map(({ row, why, on }) => ({ row, why, on: isDay(on) ? on : null })),
    saved: v.saved && isDay(v.saved.on) && Array.isArray(v.saved.rows) ? { on: v.saved.on, rows: v.saved.rows.filter(isRow).slice(0, SLOTS) } : null };
}

/** 지난번에 저장한 이미지의 병원이 새 기록에서도 영업 중인지. */
export function recheck(saved, find) {
  const lost = [];
  for (const row of saved.rows) { const now = find(row); if (!now || now[STATUS] !== 0) lost.push({ row, closed: now?.[CLOSED] || null }); }
  return lost;
}
