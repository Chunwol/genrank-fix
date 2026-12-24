import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { areaOf, building, forPets, judge, nameKey, namesIn, roadAfter, roadsIn, showPhone, toTM } from '../src/match.js';
import { checkAnswers } from '../tools/check-data.js';
import { esc, mapSvg, goTo, resultRow, stamped, summary } from '../src/view.js';

const row = (name, status, address, closed = '', x = 1, y = 1) => [name, status, '2020-01-01', closed, address, '0331234567', x, y];
const area = { sido: '강원특별자치도', sigungu: '춘천시' };
const at = (road, city = '춘천시') => `강원특별자치도 ${city} ${road}`;

test('폐업한 병원과 같은 건물의 새 병원을 함께 알려 준다', () => {
  const rows = [row('리본동물의료센터', 1, at('남춘천새길 4, 2층 (퇴계동)'), '2026-05-31'), row('다온동물의료센터', 0, at('남춘천새길 4 (퇴계동)'))];
  const j = judge('리본동물의료센터', rows, area, ['남춘천새길4']);
  assert.equal(j.state, 'closed');
  assert.equal(j.next[0], '다온동물의료센터');
  assert.equal(j.address, true);
});
test('영업 중인 같은 이름이 있으면 폐업으로 세지 않는다', () => {
  const rows = [row('우리동물병원', 1, at('가로 1'), '2020-01-01'), row('24시 우리 동물병원', 0, at('나로 2'))];
  assert.equal(judge('춘천 우리동물병원', rows, area).state, 'open');
});
test('같은 시도의 다른 도시에만 있으면 다른 지역이다', () => {
  assert.equal(judge('호박동물병원', [row('호박동물병원', 0, at('바다로 1', '속초시'))], area).state, 'far');
});
test('답에 적힌 주소가 폐업한 곳이면 다른 도시의 같은 이름으로 넘기지 않는다', () => {
  const rows = [row('호박동물병원', 0, at('바다로 1', '속초시')), row('호박동물병원', 1, at('산로 3'), '2025-01-01')];
  assert.equal(judge('호박동물병원', rows, area, ['산로3']).state, 'closed');
  assert.equal(judge('호박동물병원', rows, area).state, 'far');
});
test('병원 종류만 바뀐 이름은 이름 바뀜, 앞말이 다르면 이름 확인으로 둔다', () => {
  const rows = [row('공원옆동물병원', 1, at('가로 1'), '2023-03-24'), row('공원옆동물의료센터', 0, at('가로 1')), row('두산메디펫동물병원', 0, at('나로 1')), row('다원동물병원', 0, at('다로 1'))];
  assert.equal(judge('공원옆동물병원', rows, area).state, 'renamed');
  assert.equal(judge('메디펫동물병원', rows, area).state, 'similar');
  assert.equal(judge('강원대동물병원응급의료센터', [row('강원대학교 부속 동물병원', 0, at('강원대학길 1'))], area).state, 'similar');
  assert.equal(judge('원동물병원', rows, area).state, 'unknown');
  assert.equal(judge('춘천종합동물병원', rows, area).state, 'unknown');
});
test('붙여 넣은 글에서 이름만 골라낸다', () => {
  const rows = [row('강원대학교 부속 동물병원', 0, at('강원대학길 1')), row('다온동물의료센터', 0, at('남춘천새길 4'))];
  const text = '춘천에서 가까운 동물병원은\n- **강원대학교 부속동물병원** — 강원대학길 1\n- 다온 동물의료센터\n- 없는이름동물병원입니다. 24시 동물병원에 전화하세요. https://a.kr/다른동물병원';
  assert.deepEqual(namesIn(text, rows, area), ['강원대학교 부속 동물병원', '다온동물의료센터', '없는이름동물병원']);
  assert.deepEqual(namesIn('', rows, area), []);
});
test('주소, 전화, 좌표', () => {
  assert.deepEqual(roadsIn('춘천시 남춘천새길 4, 033-261-7582'), ['남춘천새길4']);
  assert.equal(building(at('남춘천새길 4, 2층 (퇴계동)')), '강원특별자치도춘천시남춘천새길4');
  assert.equal(showPhone('0236728441'), '02-3672-8441');
  assert.equal(showPhone('0332617582'), '033-261-7582');
  assert.equal(nameKey('24시 UN동물의료센터 (부산)'), 'un동물의료센터');
  assert.deepEqual(areaOf({ name: '목포시', level: 'sigungu', parent: '전라남도' }).sido, '전남광주통합특별시');
  // 창경궁로 261의 병원 좌표(199947, 453594)와 50m 안
  const [x, y] = toTM(37.5846, 127.0002);
  assert.ok(Math.hypot(x - 199947, y - 453594) < 50, `${x} ${y}`);
});
test('밖에서 온 글자는 태그가 되지 않는다', () => {
  const html = resultRow('<img src=x onerror=alert(1)>동물병원', { state: 'unknown' }, { region: '춘천시', root: './', week: '2026-12-20' });
  assert.doesNotMatch(html, /<img/);
  assert.equal(esc('"&<'), '&#34;&#38;&#60;');
  assert.equal(mapSvg([], [], ''), '');
  assert.equal(summary([]), '');
});

const dist = new URL('../dist/', import.meta.url);
const built = existsSync(dist) ? {} : { skip: '먼저 npm run build' };
const read = (file) => readFile(new URL(file, dist), 'utf8');
test('첫 HTML에 결과, 측정 주, GenRank.com 링크가 들어 있다', built, async () => {
  const { week } = JSON.parse(await readFile(new URL('../data/answers.json', import.meta.url), 'utf8'));
  const [, m, d] = week.split('-').map(Number);
  for (const file of ['index.html', 'r/chuncheon/index.html', 'found/index.html', 'c/services-pets-vets/index.html', 'q/pets-vets-best-24h-emergency/index.html']) {
    const html = await read(file);
    assert.match(html, new RegExp(`${m}월 ${d}일 주`), file);
    assert.match(html, /https:\/\/www\.genrank\.com\/ko-kr\/(q|c|e)\//, file);
  }
  assert.match(await read('r/chuncheon/index.html'), /class="row (closed|open)/);
  assert.match(await read('index.html'), /<text[^>]*>0\d+-\d+-\d{4}<\/text>/, '첫 HTML에 표지판과 전화번호');
  // 공유 그림은 지역과 질문마다 다르고, og.js가 만들 목록에 모두 들어 있다.
  const made = new Set(JSON.parse(await read('og/list.json')).map((o) => o.name));
  for (const [file, name] of [['index.html', 'home'], ['r/chuncheon/index.html', 'chuncheon'], ['r/iksan/index.html', 'iksan'], ['found/index.html', 'found'], ['q/pets-vets-best-24h-emergency/index.html', 'pets-vets-best-24h-emergency']]) {
    assert.ok((await read(file)).includes(`og/${name}.png">`), file); assert.ok(made.has(name), name);
  }
});
test('모든 페이지의 제목이 다르고 안쪽 링크가 살아 있다', built, async () => {
  const pages = (await readdir(dist, { recursive: true })).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('index.html') && !/^(demo|skills)\//.test(f));
  const titles = new Set(); const wrong = [];
  await Promise.all(pages.map(async (file) => {
    const html = await read(file.split('/').map(encodeURIComponent).join('/'));
    titles.add(html.match(/<title>(.*?)<\/title>/)[1]);
    if (!/og:image" content="https:/.test(html) || !/name="description" content="[^"]{30,}/.test(html)) wrong.push(`${file} 설명`);
    const base = new URL(file.split('/').map(encodeURIComponent).join('/'), dist);
    for (const [, href] of html.matchAll(/(?:href|src)="((?!https?:|tel:|#|data:)[^"]*)"/g)) {
      const url = new URL(href.replaceAll('&#38;', '&'), base); url.hash = '';
      if (!existsSync(url.pathname.endsWith('/') ? new URL('index.html', url) : url)) wrong.push(`${file} ${href}`);
    }
  }));
  assert.deepEqual(wrong, []);
  assert.equal(titles.size, pages.length);
});
test('폐업한 자리에 새 병원이 없으면 가장 가까운 영업 중 병원을 알려 준다', () => {
  const rows = [row('가나동물병원', 1, at('가로 1'), '2024-01-01', 1000, 1000), row('먼동물병원', 0, at('나로 1'), '', 9000, 9000), row('옆동물병원', 0, at('다로 1'), '', 1300, 1400)];
  const j = judge('가나동물병원', rows, area);
  assert.equal(j.close.row[0], '옆동물병원');
  assert.match(resultRow('가나동물병원', j, { region: '춘천시', root: './', week: '2026-12-20' }), /가장 가까운 영업 중 병원\(500m\)/);
});
test('붙여 넣은 답에 결과를 찍고 태그는 글자로 남긴다', () => {
  const html = stamped('<b>가나 동물병원</b>에 가세요', [{ name: '가나동물병원', j: { state: 'closed', row: row('가나동물병원', 1, '', '2024-01-01') } }]);
  assert.match(html, /^&#60;b&#62;<mark class="closed">가나 동물병원<b>2024\. 1\. 1 폐업<\/b><\/mark>/);
});
test('밖에서 온 이상한 주소나 날짜는 만들기 전에 멈춘다', () => {
  const good = { week: '2026-12-20', previous: '2026-12-13', category: { key: 'a-b' }, models: [{ name: 'A' }], phones: [[2, 1]], regions: [{ slug: 'busan', asked: 6, question: { slug: 'x--busan' }, names: [{ slug: '가나-busan', name: '가나', mentions: 1, ai: [0] }] }], questions: [] };
  assert.doesNotThrow(() => checkAnswers(good));
  for (const slug of ['../x', 'a/b', '"><script>', '..']) assert.throws(() => checkAnswers({ ...good, regions: [{ ...good.regions[0], slug }] }));
  assert.throws(() => checkAnswers({ ...good, regions: [{ ...good.regions[0], names: [{ slug: '../../a', name: 'a', mentions: 1, ai: [0] }] }] }));
  assert.throws(() => checkAnswers({ ...good, week: '<b>' }));
  assert.throws(() => checkAnswers({ ...good, models: [{ name: '<img src=x>' }] }));
  for (const phones of [undefined, [], [['<b>', 1]], [[1, 2]]]) assert.throws(() => checkAnswers({ ...good, phones }));
});
test('다음 병원의 주소를 앞 병원의 주소로 읽지 않는다', () => {
  const text = '1. 가나동물병원: 친절해요\n2. 다라동물병원 - 나로 3 근처';
  assert.deepEqual(roadAfter(text, '가나동물병원', ['가나동물병원', '다라동물병원']), []);
  assert.deepEqual(roadAfter(text, '다라동물병원', ['가나동물병원', '다라동물병원']), ['나로3']);
});

test('지역 없이 물은 이름이 여러 곳이면 한 곳으로 단정하지 않는다', () => {
  const row = (name, address) => [name, 0, '2010-01-01', '', address, '', 0, 0];
  const twins = [row('한빛동물병원', '서울특별시 강남구 테헤란로 1'), row('한빛동물병원', '경기도 수원시 팔달구 정조로 2')];
  const nation = { sido: '', sigungu: '' };
  assert.deepEqual(judge('한빛동물병원', twins, nation), { state: 'many', count: 2 });
  assert.equal(judge('한빛동물병원 (수원)', twins, nation).row, twins[1]);
  assert.equal(judge('한빛동물병원', twins, nation, ['테헤란로1']).row, twins[0]);
  assert.deepEqual(judge('한빛동물병원', twins.slice(1), nation), { state: 'open', row: twins[1] });
  const lost = [...twins[0]]; lost[1] = 1; lost[3] = '2026-01-01';
  assert.equal(judge('한빛동물병원', [lost, twins[1]], nation).lost, 1);
  assert.equal(judge('한빛동물병원', [lost, twins[1]], nation, ['정조로2']).lost, undefined);
});

test('대신 갈 병원으로 가축 병원이나 전화번호 없는 곳만 알려 주지 않는다', () => {
  const at = (name, status, address, phone, x) => [name, status, '2010-01-01', status ? '2026-05-01' : '', address, phone, x, 1];
  const rows = [at('봄동물병원', 1, '강원특별자치도 춘천시 가로 1', '', 1), at('새봄의료센터', 0, '강원특별자치도 춘천시 가로 1', '', 1),
    at('춘천축협동물병원', 0, '강원특별자치도 춘천시 가로 2', '0331', 2), at('서울', 0, '강원특별자치도 춘천시 나로 9', '0332222222', 900)];
  const j = judge('봄동물병원', rows, area);
  assert.equal(j.state, 'closed');
  assert.equal(j.next[0], '새봄의료센터');
  assert.equal(goTo(j)[0], '서울');
  const html = resultRow('봄동물병원', j, { region: '춘천시', root: './', week: '2026-12-20' });
  assert.match(html, /가장 가까운 영업 중 병원\(900m\)/);
  assert.match(html, /&#39;서울&#39; 병원에 전화/);
  assert.equal(['다대동물병원', '현대동물병원', '한우리동물병원', '서울대학교 대동물병원'].filter((n) => forPets([n])).length, 3);
});
