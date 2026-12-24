import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fix, inspect } from '../demo/fixes.js';
import { auditSite } from '../skills/genrank-fix/scripts/core.mjs';

const facts = { brand: '예시 "A&B" 빵집', about: '빵을 굽는 곳', url: 'https://bakery.example/path' };
const solve = (state) => {
  for (let i = 0; i < 40; i += 1) {
    const f = inspect(state).findings.find((x) => x.severity !== 'info' && fix(state, x).state);
    if (!f) return state;
    state = fix(state, f).state;
  }
  throw new Error('끝나지 않음');
};
const left = (s) => inspect(s).findings.filter((f) => f.severity !== 'info').map((f) => f.id);

test('이름을 적은 그룹을 열 때 비공개 경로를 옮기고 학습 차단은 지킨다', () => {
  const s = solve({ ...facts, html: '', sitemap: '', robots: 'User-agent: *\nDisallow: /admin\n\nUser-agent: PerplexityBot\nDisallow: /\n\nUser-agent: GPTBot\nDisallow: /\n' });
  assert.match(s.robots, /PerplexityBot\nDisallow: \/admin/);
  assert.equal(inspect(s).crawlers.GPTBot.state, 'closed');
});
test('전체 차단을 풀어도 학습용 크롤러는 막힌 채로 둔다', () => {
  const r = inspect(solve({ ...facts, html: '', sitemap: '', robots: 'User-agent: *\nDisallow: /' }));
  assert.equal(r.crawlers.Yeti.state, 'open');
  assert.equal(r.crawlers.ClaudeBot.state, 'closed');
});
test('조각 HTML도 특수 문자가 있는 이름으로 모두 고친다', () => {
  assert.deepEqual(left(solve({ ...facts, robots: '', sitemap: '', html: '<p>안녕하세요</p>' })), []);
});
test('사실이 비어 있으면 지어내지 않고 이유를 알린다', () => {
  const state = { brand: '', about: '', url: '', robots: '', sitemap: '', html: '<html><body>x</body></html>' };
  assert.match(fix(state, inspect(state).findings.find((f) => f.id === 'title')).reason, /적어 주세요/);
});
test('체험 페이지 자신도 점검을 통과한다', async () => {
  const html = await readFile(new URL('../demo/index.html', import.meta.url), 'utf8');
  const r = auditSite({ robots: { found: false }, sitemap: null, pages: [{ path: 'index.html', html, isHome: true }], brand: 'genrank-fix' });
  assert.deepEqual(r.findings, []);
});
test('이미 있던 줄과 같은 줄이 생겨도 바뀐 코드로 보여 준다', () => {
  const state = { ...facts, html: '', sitemap: '', robots: 'User-agent: *\nDisallow: /admin\n\nUser-agent: Yeti\nDisallow: /' };
  assert.deepEqual(fix(state, inspect(state).findings.find((f) => f.id === 'blocked-yeti')).changed, ['Disallow: /admin']);
});
