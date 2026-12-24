import test from 'node:test';
import assert from 'node:assert/strict';
import { candidates, emptyCard, fit, nightText, readCard, recheck, scene, slotNote, slotsOf, toSvg } from '../src/lock.js';
import { SAY, why } from '../src/messages.js';

const area = { sido: '강원특별자치도', sigungu: '춘천시' };
const row = (name, { status = 0, phone = '0331112222', x = 1000, y = 1000, road = '가로 1', city = '춘천시' } = {}) => [name, status, '2020-01-01', status ? '2026-05-31' : '', `강원특별자치도 ${city} ${road}`, phone, x, y];
const said = (name, count) => ({ name, count, slug: `${name}-chuncheon` });
const names = (list) => list.map((c) => c.row[0]);
const rows = [row('리본동물의료센터', { status: 1 }), row('다온동물의료센터', { road: '나로 1' }), row('품속동물병원', { road: '다로 1' }), row('봄24시동물병원', { road: '라로 1', x: 9000 }), row('번호없는동물병원', { phone: '', road: '마로 1' }), row('춘천축협동물병원', { road: '바로 1' }), row('바다동물병원', { city: '속초시' })];

test('폐업한 곳, 전화번호 없는 곳, 가축 병원은 잠금화면에 넣지 않는다', () => {
  const { list, out } = candidates(rows, area, [said('리본동물의료센터', 2), said('품속동물병원', 5), said('다온동물의료센터', 4), said('번호없는동물병원', 6), said('춘천축협동물병원', 6)]);
  assert.deepEqual(names(list), ['봄24시동물병원', '품속동물병원', '다온동물의료센터', '바다동물병원']);
  assert.equal(list.at(-1).away, '속초시');
  assert.deepEqual(out.map((o) => o.name), ['리본동물의료센터']);
});
test('다른 지역을 물은 답의 이름은 고른 지역 안에 있을 때만 넣는다', () => {
  const whole = { sido: '강원특별자치도', sigungu: '' };
  const named = ['바다동물병원', '품속동물병원'].map((n) => ({ ...said(n, 3), asked: whole }));
  const { list } = candidates(rows, area, named);
  assert.equal(list.find((c) => c.row[0] === '품속동물병원').count, 3);
  assert.equal(list.find((c) => c.row[0] === '바다동물병원').count, 0);
});
test('위치를 알면 가까운 곳이 먼저이고, 24시 병원은 15km까지 앞선다', () => {
  assert.deepEqual(names(candidates(rows, area, [], [1000, 1000]).list).slice(0, 1), ['봄24시동물병원']);
  const away = [...rows]; away[3] = row('봄24시동물병원', { x: 60000 });
  assert.equal(names(candidates(away, area, [], [1000, 1000]).list).at(-1), '봄24시동물병원');
});
test('밤 진료를 확인한 곳이 맨 위로 가고, 뺀 곳은 다음 병원으로 바뀐다', () => {
  const { list } = candidates(rows, area);
  const card = { ...emptyCard(), keep: [{ row: rows[2], night: 23, on: '2026-12-24' }], drop: [{ row: rows[3], why: 'day', on: '2026-12-24' }] };
  assert.deepEqual(names(slotsOf(card, list)), ['품속동물병원', '다온동물의료센터', '바다동물병원']);
  card.keep.push({ row: rows[1], night: 'all', on: '2026-12-24' });
  assert.deepEqual(names(slotsOf(card, list)), ['다온동물의료센터', '품속동물병원', '바다동물병원']);
  assert.deepEqual([nightText('all'), nightText(23), nightText(24), nightText(26)], ['밤새 진료', '밤 11시까지', '밤 12시까지', '새벽 2시까지']);
});
test('표지판에 번호를 적고, 밖에서 온 글자는 태그가 되지 않는다', () => {
  const svg = toSvg(scene({ pet: '<b>뽀식', place: '춘천시', slots: [{ row: rows[1], night: 'all', on: '2026-12-24' }], updated: '2026-12-23' }));
  assert.match(svg, /033-111-2222/);
  assert.match(svg, /밤새 진료, 전화로 확인 12\/24/);
  assert.equal(slotNote({ row: row('가', { road: '남춘천새길 4, 2층 (퇴계동)' }) }), '춘천시 남춘천새길 4 (퇴계동)');
  assert.match(svg, /Source: GenRank\.com/);
  assert.match(svg, /뽀식이가 아프면/);
  assert.equal((svg.match(/빈 칸입니다/g) ?? []).length, 2);
  assert.doesNotMatch(svg, /<b>/);
  const long = fit('아주아주아주아주아주아주아주아주긴이름의동물메디컬센터강남본점', 18, 200);
  assert.ok(long.size === 13 && long.text.endsWith('…'));
});
test('저장한 값이 깨졌으면 그 부분만 버린다', () => {
  assert.deepEqual(readCard(null), emptyCard());
  assert.deepEqual(readCard('{bad'), emptyCard());
  const card = readCard(JSON.stringify({ region: 3, pet: '콩이', keep: [{ row: rows[1], night: 'x', on: '2026-12-24' }, { row: 'no' }], drop: [{ row: rows[2], why: 'hack' }], saved: { on: 'x', rows: [] } }));
  assert.equal(card.pet, '콩이'); assert.equal(card.region, ''); assert.equal(card.keep.length, 1); assert.equal(card.keep[0].night, null); assert.deepEqual(card.drop, []); assert.equal(card.saved, null);
  assert.equal(readCard(JSON.stringify({ keep: [{ row: ['a', 0, '', '', 'b', '"><script>'] }] })).keep.length, 0);
});
test('저장한 이미지의 병원이 폐업하면 알아챈다', () => {
  const lost = recheck({ on: '2026-05-01', rows: [rows[1], rows[0]] }, (r) => rows.find((x) => x[0] === r[0]));
  assert.deepEqual(lost, [{ row: rows[0], closed: '2026-05-31' }]);
});
test('실패한 까닭을 나눠 알린다', () => {
  assert.equal(why(new Error('HTTP 500')), SAY.failed);
  assert.equal(why({ name: 'TimeoutError' }), SAY.timeout);
  assert.equal(why(new Error(), false), SAY.offline);
});
