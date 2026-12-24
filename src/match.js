// AI 답에 나온 동물병원 이름을 인허가 기록과 맞춘다. 빌드(Node)와 화면(브라우저)이 같은 파일을 쓴다.
// 기록 한 줄: [이름, 상태, 인허가일, 폐업일, 주소, 전화, X, Y]  상태: 0 영업, 1 폐업, 2 휴업, 3 취소
export const NAME = 0, STATUS = 1, LICENSED = 2, CLOSED = 3, ADDRESS = 4, PHONE = 5, X = 6, Y = 7;

const SUFFIX = /(동물메디컬센터|동물메디컬|동물의료센터|동물의료원|동물종합병원|종합동물병원|동물병원|메디컬센터|의료센터)$/;
const CITY = /(특별자치시|특별자치도|특별시|광역시|시|군|구)$/;

export const squash = (text) => text.normalize('NFKC').replace(/[^0-9A-Za-z가-힣]/g, '').toLowerCase();
// "강원대학교 수의과대학 부속 동물병원"과 "강원대 동물병원"을 같은 이름으로 본다.
const written = (name) => squash(name.normalize('NFKC').replace(/\([^)]*\)/g, '').replace(/24\s*시간?|24h/gi, ''));
export const nameKey = (name) => written(name)
  .replace(/대학교/, '대').replace(/(수의과대학|수의대|동물병원)?(부속|부설)(?=동물)/, '').replace(/수의과대학(?=동물)/, '');
const stem = (key) => key.replace(SUFFIX, '');
/** "춘천 현대동물병원"과 "현대동물병원"처럼 지역 이름만 붙은 차이를 없앤다. */
function keys(name, region) {
  const key = nameKey(name);
  const places = [region.sido, ...region.sigungu.split(' ')].flatMap((p) => [p, p.replace(CITY, '')]).filter((p) => p.length > 1);
  const cut = places.filter((p) => key.startsWith(p) && key.length - p.length >= 5).map((p) => key.slice(p.length));
  return [key, ...cut].filter((k) => k.length >= 4 && (stem(k) === k || stem(k).length >= 2 || k === key));
}

export function placeOf(address) {
  const [sido = '', a = '', b = ''] = address.split(/\s+/);
  if (sido.startsWith('세종')) return { sido, sigungu: '' };
  return { sido, sigungu: /시$/.test(a) && /구$/.test(b) ? `${a} ${b}` : a };
}
/** 도로명과 건물 번호까지만 남긴다. 같은 건물인지 볼 때 쓴다. */
export const building = (address) => address.match(/^.*?[가-힣0-9]+(?:로|길)\s?\d+(?:-\d+)?/)?.[0].replace(/\s/g, '') ?? '';
export const roadsIn = (text) => [...new Set([...text.matchAll(/[가-힣]+[가-힣0-9]*(?:로|길)\s?\d+(?:-\d+)?(?:번길\s?\d+(?:-\d+)?)?(?![\d가-힣])/g)].map((m) => m[0].replace(/\s/g, '')))];

// 2026년에 광주와 전남이 합쳐져 인허가 기록의 주소는 모두 "전남광주통합특별시"로 시작한다.
const MERGED = '전남광주통합특별시';
const GWANGJU = ['동구', '서구', '남구', '북구', '광산구'];
/** GenRank.com의 지역을 인허가 주소의 시도와 시군구로 바꾼다. */
export function areaOf({ name, level, parent }) {
  if (name === '광주광역시') return { sido: MERGED, sigungu: '', gu: GWANGJU, label: '광주' };
  if (level === 'sido') return { sido: name, sigungu: '', label: name };
  return { sido: parent === '전라남도' ? MERGED : parent, sigungu: name, label: name };
}

const isOpen = (row) => row[STATUS] === 0;
const inside = (row, region) => {
  const place = placeOf(row[ADDRESS]);
  if (region.gu) return region.gu.includes(place.sigungu);
  return !region.sigungu || place.sigungu === region.sigungu || place.sigungu.startsWith(`${region.sigungu} `);
};
export const rowsIn = (rows, region) => rows.filter((row) => inside(row, region));

/** "예담동물병원 (대전 유성구·서울 은평구)"처럼 이름 옆에 적힌 지역이 이 주소와 맞는지. */
const hinted = (name, row) => [...name.matchAll(/\(([^)]*)\)/g)].flatMap((m) => m[1].split(/[·,/]/))
  .some((place) => { const words = place.trim().split(/\s+/).slice(0, 2).filter((w) => w.length > 1); return words.length > 0 && words.every((w) => row[ADDRESS].includes(w)); });

/**
 * state: open 영업 중, similar 이름이 조금 다른 곳이 영업 중, renamed 옛 이름은 폐업이고 비슷한 이름이 영업 중,
 *        far 물어본 지역에는 없고 같은 시도의 다른 곳에서 영업 중, closed 폐업, paused 휴업·취소, many 같은 이름이 여러 곳, unknown 기록에서 못 찾음
 * 폐업은 이름이 똑같고 영업 중인 다른 후보가 없을 때만 붙인다.
 */
export function judge(name, rows, region, roads = []) {
  const want = keys(name, region);
  if (!want.length) return { state: 'unknown' };
  const same = (row) => keys(row[NAME], region).some((k) => want.includes(k));
  const branch = (row) => keys(row[NAME], region).some((k) => want.some((w) => stem(w).length >= 2 && k.startsWith(w)));
  const local = rowsIn(rows, region);
  const live = local.filter(isOpen);
  const told = (row) => { const at = building(row[ADDRESS]); return Boolean(at) && roads.some((road) => at.endsWith(road)); };
  // 지역 없이 물은 질문에서는 같은 이름이 여러 곳일 수 있다. 주소나 이름 옆 괄호의 지역으로 가려지지 않으면 한 곳으로 단정하지 않는다.
  const twins = region.sido ? [] : [...new Map(live.filter(same).map((r) => [building(r[ADDRESS]) || r[ADDRESS], r])).values()];
  const [only, second] = twins.length > 1 ? [twins.filter(told), twins.filter((r) => hinted(name, r))].find((l) => l.length === 1) ?? twins : [];
  if (second) return { state: 'many', count: twins.length };
  const open = only ?? live.find(same) ?? live.find(branch);
  // 지역 없이 물었고 주소로 가려지지 않으면, 같은 이름으로 문 닫은 곳이 있다는 것도 알린다.
  const lost = open && !region.sido && !only && !told(open) && !hinted(name, open) ? local.filter((r) => r[STATUS] === 1 && same(r) && building(r[ADDRESS]) !== building(open[ADDRESS])).length : 0;
  if (open) return lost ? { state: 'open', row: open, lost } : { state: 'open', row: open };

  const gone = local.filter((r) => !isOpen(r) && same(r)).sort((a, b) => b[CLOSED].localeCompare(a[CLOSED]));
  const old = gone.find(told) ?? gone[0] ?? null;
  const elsewhere = rows.find((r) => isOpen(r) && same(r));
  if (elsewhere && !(old && told(old))) return { state: 'far', row: elsewhere, old };

  const roots = want.map(stem).filter((k) => k.length >= 2);
  const alike = live.find((r) => keys(r[NAME], region).some((k) => roots.includes(stem(k)))) ?? live.find((r) => want.some((w) => stem(w).length >= 2 && nameKey(r[NAME]).includes(w)));
  if (old) {
    if (alike) return { state: 'renamed', row: alike, old };
    if (old[STATUS] !== 1) return { state: 'paused', row: old };
    const at = building(old[ADDRESS]);
    const next = (at && live.find((r) => building(r[ADDRESS]) === at)) || null;
    // 그 자리에 새 병원이 없거나 그 병원의 전화번호가 없으면 가장 가까운 영업 중 병원을 대신 알려 준다. 전화번호가 있는 곳을 먼저 고른다.
    const [close = null] = next?.[PHONE] || !old[X] ? [] : near(live.filter((r) => r[PHONE]), [old[X], old[Y]], 1);
    return { state: 'closed', row: old, next, close, address: told(old) };
  }
  const there = alike ?? live.find(told) ?? live.find((r) => { const k = nameKey(r[NAME]); return stem(k).length >= 2 && stem(k) !== k && want.some((w) => w.startsWith(k)); });
  return there ? { state: 'similar', row: there } : { state: 'unknown' };
}

/** 붙여 넣은 글에서 병원 이름을 찾는다. 기록에 있는 이름을 먼저 찾고, 남은 글에서 병원처럼 끝나는 말을 더한다. */
export function namesIn(text, rows, region) {
  let left = text.normalize('NFKC').replace(/https?:\/\/\S+|\]\([^)]*\)/g, ' ').replace(/[*_#`]/g, '');
  const found = [];
  const local = new Set(rowsIn(rows, region));
  const known = [...new Map([...rows].sort((a, b) => local.has(a) - local.has(b)).map((r) => [written(r[NAME]), r[NAME]])).entries()]
    .filter(([key]) => key.length >= 5).sort((a, b) => b[0].length - a[0].length);
  const flat = squash(left);
  const cut = (pattern, label) => {
    const at = left.search(pattern);
    if (at < 0) return;
    found.push({ name: label, at });
    left = left.replace(new RegExp(pattern.source, 'gi'), (m) => '\u0001'.repeat(m.length));
  };
  for (const [key, name] of known) {
    if (!flat.includes(key)) continue;
    cut(whereIs(key, region), name.replace(/\([^)]*\)/g, '').trim());
  }
  const generic = /^(24시간?|24|지역|근처|가까운|주변|일반|대학|부속|종합|추천|야간|응급|다른|여러|해당|전국|대형|2차|시내|동네|이|그|각|및|의|와|과|곳의|있는|하는|에서|에서는|전문|고양이|강아지|특수)$/;
  const rest = /([가-힣A-Za-z0-9&]+)\s?(동물메디컬센터|동물의료센터|동물의료원|동물병원|고양이병원|고양이메디컬센터)/g;
  for (const m of [...left.matchAll(rest)]) {
    const place = region.sigungu.replace(CITY, '');
    if (generic.test(m[1]) || m[1] === place || /(시|도|구|군|동|에서|에는|은|는|을|를|이나|거나)$/.test(m[1])) continue;
    found.push({ name: m[0], at: m.index });
  }
  return [...new Map(found.sort((a, b) => a.at - b.at).map((f) => [nameKey(f.name), f.name])).values()];
}
/**
 * 글에서 그 이름이 적힌 자리를 찾는 정규식. 띄어쓰기와 가운뎃점은 달라도 된다.
 * 다만 "목포 동물병원"은 보통 목포에 있는 동물병원이라는 말이므로, 지역 이름과 똑같은 병원은 붙여 쓴 것만 찾는다.
 */
export function whereIs(name, region = null) {
  const key = squash(name.replace(/\([^)]*\)/g, ''));
  const plain = region && [region.sido, ...region.sigungu.split(' ')].some((p) => p && `${p.replace(CITY, '')}동물병원` === key);
  return new RegExp([...key].join(plain ? '' : '[\\s·&.\\-*]*'), 'i');
}

/** 위경도(WGS84)를 인허가 기록의 좌표(EPSG:5174)로 바꾼다. 가까운 병원을 고르는 데 쓰며 오차는 수십 미터다. */
export function toTM(lat, lon) {
  const rad = Math.PI / 180;
  const cart = (a, f, la, lo) => { const e2 = f * (2 - f); const n = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2); return [n * Math.cos(la) * Math.cos(lo), n * Math.cos(la) * Math.sin(lo), n * (1 - e2) * Math.sin(la)]; };
  const [x, y, z] = cart(6378137, 1 / 298.257223563, lat * rad, lon * rad);
  const sec = rad / 3600; const [rx, ry, rz] = [1.16 * sec, -2.31 * sec, -1.63 * sec]; const k = 1 - 6.43e-6;
  const [dx, dy, dz] = [x + 115.8, y - 474.99, z - 674.11];
  const [bx, by, bz] = [k * (dx + rz * dy - ry * dz), k * (-rz * dx + dy + rx * dz), k * (ry * dx - rx * dy + dz)];
  const a = 6377397.155; const f = 1 / 299.1528128; const e2 = f * (2 - f); const ep = e2 / (1 - e2);
  const p = Math.hypot(bx, by); let la = Math.atan2(bz, p * (1 - e2));
  for (let i = 0; i < 5; i += 1) la = Math.atan2(bz + e2 * (a / Math.sqrt(1 - e2 * Math.sin(la) ** 2)) * Math.sin(la), p);
  const arc = (v) => a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * v - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * v) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * v) - (35 * e2 ** 3 / 3072) * Math.sin(6 * v));
  const n = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2); const t = Math.tan(la) ** 2; const c = ep * Math.cos(la) ** 2;
  const A = (Math.atan2(by, bx) - 127.0028902777778 * rad) * Math.cos(la);
  return [200000 + n * (A + (1 - t + c) * A ** 3 / 6 + (5 - 18 * t + t ** 2 + 72 * c - 58 * ep) * A ** 5 / 120),
    500000 + arc(la) - arc(38 * rad) + n * Math.tan(la) * (A ** 2 / 2 + (5 - t + 9 * c + 4 * c ** 2) * A ** 4 / 24)];
}
/** 축협, 가축, 야생동물 진료소는 개나 고양이를 데려갈 곳으로 권하지 않는다. */
export const forPets = (row) => !/축협|축산|가축|낙농|농협|농업협동|양돈|양계|한우(?!리)|야생|수산|수생|산업동물|대동물\s?병원$/.test(row[NAME].replace(/(현|교|첨성|영|다)대동물|경북대동물|신대동물/, ''));
/** 지도 서비스나 예약 화면처럼 병원이 아닌 이름은 세지 않는다. */
export const NOT_CLINIC = /^(네이버|카카오|당근|구글|펫맵|강아지맵|내새꾸|농식품부|농림축산식품부|서울 용산$)/;
export const near = (rows, [x, y], count) => rows.filter((r) => isOpen(r) && r[X] && forPets(r)).map((row) => ({ row, km: Math.hypot(row[X] - x, row[Y] - y) / 1000 })).sort((a, b) => a.km - b.km).slice(0, count);

export const showPhone = (phone) => (phone.startsWith('02') ? phone.replace(/^(02)(\d{3,4})(\d{4})$/, '$1-$2-$3') : phone.replace(/^(\d{3,4}?)(\d{3,4})(\d{4})$/, '$1-$2-$3'));
export const showDate = (date) => (date ? date.split('-').map(Number).join('. ') : '');
export const sayDate = (date) => { const [y, m, d] = date.split('-').map(Number); return `${y}년 ${m}월 ${d}일`; };
export const findLink = (name, region) => `https://map.naver.com/p/search/${encodeURIComponent(region === '전국' || name.includes(region.replace(CITY, '')) ? name : `${region} ${name}`)}`;
export const mapLink = (name, address) => `https://map.naver.com/p/search/${encodeURIComponent(`${placeOf(address).sigungu} ${name}`.trim())}`;

/** 그 이름 바로 뒤부터 다음 병원 이름 앞까지. 다른 병원의 주소나 전화번호를 가져오지 않게 한다. */
function partOf(text, name, others, region, most) {
  const hit = text.match(whereIs(name, region));
  if (!hit) return null;
  const from = hit.index + hit[0].length;
  const ends = others.filter((o) => nameKey(o) !== nameKey(name)).map((o) => text.slice(from).search(whereIs(o, region))).filter((i) => i >= 0);
  return text.slice(from, from + Math.min(most, ...ends));
}
/** 이름 뒤 200자 안에 적힌 도로명 주소. */
export const roadAfter = (text, name, others = [], region = null) => roadsIn(partOf(text, name, others, region, 200) ?? '').slice(0, 1);
/** 이름 뒤 400자 안에 전화번호가 적혀 있는지. 글에 이름이 없으면 null. */
export function phoneAfter(text, name, others = []) {
  const part = partOf(text, name, others, null, 400);
  return part === null ? null : /(?<!\d)0\d{1,3}[-.) ]{0,2}\d{3,4}[-. ]\d{4}(?!\d)/.test(part);
}
