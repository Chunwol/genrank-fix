import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scripts = fileURLToPath(new URL('../skills/genrank-fix/scripts/', import.meta.url));
const run = (script, args, env = {}) => new Promise((done) => {
  const merged = { ...process.env, GENRANK_API_KEY: '', GENRANK_KEY_FILE: path.join(os.tmpdir(), 'genrank-fix-no-key'), ...env };
  execFile(process.execPath, [path.join(scripts, script), ...args], { env: merged, timeout: 20000 }, (error, stdout, stderr) => done({ code: error?.code ?? 0, stdout, stderr }));
});
const temp = async (t) => { const dir = await mkdtemp(path.join(os.tmpdir(), 'genrank-fix-')); t.after(() => rm(dir, { recursive: true, force: true })); return dir; };
const serve = async (t, handler) => {
  const server = http.createServer(handler);
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
};

// 응답 모양은 GenRank.com API v2 문서(2.13.1)를 따른 가상 데이터다.
const api = (log, opts = {}) => (req, res) => {
  const url = new URL(req.url, 'http://x');
  log.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), auth: req.headers.authorization });
  const send = (status, body, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
  if (opts.limit && log.length === 1) return send(429, { error: 'slow', code: 'RATE_LIMITED' }, { 'retry-after': '1' });
  if (opts.quota) return send(429, { error: '오늘 한도를 다 썼습니다', code: 'QUOTA_EXCEEDED' }, { 'retry-after': '30' });
  if (url.pathname === '/entities/search') return send(200, { entities: opts.entities ?? [{ id: 'e1', name: '달빛커피', match: { kind: 'exact' } }] });
  if (url.pathname === '/entities/e1/overview') return send(301, { redirected_to: { id: 'e2' } }, { location: `/entities/e2/overview${url.search}` });
  if (url.pathname === '/entities/e2/overview') return send(200, {
    meta: { generated_at: '2026-12-20T00:00:00Z' }, entity: { id: 'e2', slug: 'moon', name: '달빛커피', site: { host: 'moon.example', cited_answers: 0, reading: { read_at: '2026-12-01', crawlers: { yeti: 'closed' }, sitemap: false } } },
    categories: [{ key: 'narrow', name_ko: '좁은', level: 3, rank: 1, total: 2, mentions_4w: 1, questions: 1 }, { key: 'cafe', name_ko: '카페', level: 2, rank: 9, total: 40, mentions_4w: 12, questions: 3 }],
    questions: [{ slug: 'q1', text: '성수 카페 추천', models: [{ model_id: 'm/1', trials: 4, mentions: 3 }] }],
    co_mentions: [{ name: '별빛커피', answers: 5 }], sources: [{ domain: 'moon.example', type: 'other', answers: 1 }], partial: [],
  });
  if (url.pathname === '/models') return send(200, { models: [{ model_id: 'm/1', name: '모델하나' }] });
  if (url.pathname === '/categories/cafe/questions') return send(200, { questions: [{ slug: 'q1', text: '성수 카페 추천', status: 'active' }, { slug: 'q2', text: '조용한 카페', status: 'active' }] });
  if (url.pathname === '/categories/cafe/citations') return send(503, { error: 'x', code: 'UNAVAILABLE' }, { 'retry-after': '1' });
  return send(404, { error: 'no', code: 'NOT_FOUND' });
};

test('report: 병합된 id를 따라가고, 언급이 많은 카테고리를 보고, 두 번째 실행은 저장된 응답을 쓴다', async (t) => {
  const log = [];
  const env = { GENRANK_API_KEY: 'grk_test', GENRANK_API_BASE: await serve(t, api(log)), GENRANK_CACHE_DIR: await temp(t) };
  const first = await run('genrank.mjs', ['report', '달빛커피'], env);
  assert.equal(first.code, 0, first.stderr);
  assert.match(first.stdout, /출처: GenRank\.com/);
  assert.match(first.stdout, /모델하나 3\/4/);
  assert.match(first.stdout, /조용한 카페/);
  assert.match(first.stdout, /yeti\(closed\)/);
  assert.equal(log[0].query.q, '달빛커피');
  assert.ok(log.every((r) => r.auth === 'Bearer grk_test'));
  assert.ok(!log.some((r) => r.path.includes('narrow')));
  assert.ok(!first.stdout.includes('grk_test'));
  const calls = log.filter((r) => !r.path.endsWith('/citations')).length;
  await run('genrank.mjs', ['report', '달빛커피', '--json'], env);
  assert.equal(log.filter((r) => !r.path.endsWith('/citations')).length, calls);
});
test('분당 한도는 기다렸다 한 번 더, 하루 한도는 바로 멈춘다', async (t) => {
  const log = [];
  const ok = await run('genrank.mjs', ['report', 'x'], { GENRANK_API_KEY: 'k', GENRANK_API_BASE: await serve(t, api(log, { limit: true })), GENRANK_CACHE_DIR: await temp(t) });
  assert.equal(ok.code, 0, ok.stderr);
  const quota = [];
  const stop = await run('genrank.mjs', ['report', 'x'], { GENRANK_API_KEY: 'k', GENRANK_API_BASE: await serve(t, api(quota, { quota: true })), GENRANK_CACHE_DIR: await temp(t) });
  assert.equal(stop.code, 1);
  assert.equal(quota.length, 1);
});
test('이름이 비슷할 뿐이면 고르지 않고 후보를 보여 준다', async (t) => {
  const entities = [{ id: 'a', name: '달빛', match: { kind: 'semantic' } }];
  const r = await run('genrank.mjs', ['report', '달빛커피'], { GENRANK_API_KEY: 'k', GENRANK_API_BASE: await serve(t, api([], { entities })), GENRANK_CACHE_DIR: await temp(t) });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /--id a/);
});
test('키가 없거나 외부 주소로 바꾸면 멈춘다', async (t) => {
  const cache = await temp(t);
  assert.match((await run('genrank.mjs', ['report', 'x'], { GENRANK_CACHE_DIR: cache })).stderr, /connect\.mjs/);
  assert.match((await run('genrank.mjs', ['report', 'x'], { GENRANK_CACHE_DIR: cache, GENRANK_API_KEY: 'k', GENRANK_API_BASE: 'https://evil.example' })).stderr, /로컬 테스트/);
});
test('audit: 폴더를 점검하고 전후를 비교한다', async (t) => {
  const dir = await temp(t);
  await mkdir(path.join(dir, 'public'));
  await writeFile(path.join(dir, 'index.html'), '<html><title>홈</title><body><h1>a</h1></body></html>');
  await writeFile(path.join(dir, 'public', 'robots.txt'), 'User-agent: *\nDisallow: /');
  const saved = path.join(dir, 'before.json');
  const before = await run('audit.mjs', [dir, '--save', saved]);
  assert.equal(before.code, 0, before.stderr);
  assert.match(before.stdout, /public\/robots\.txt:2/);
  await writeFile(path.join(dir, 'public', 'robots.txt'), 'User-agent: *\nDisallow: /admin');
  assert.match((await run('audit.mjs', [dir, '--compare', saved])).stdout, /고침 7,/);
});
test('audit: 주소로 점검하고 X-Robots-Tag와 가짜 200을 구분한다', async (t) => {
  const base = await serve(t, (req, res) => { res.writeHead(200, { 'content-type': 'text/html', 'x-robots-tag': 'noindex' }); res.end('<html lang="ko"><title>달빛</title><body>글</body></html>'); });
  const r = JSON.parse((await run('audit.mjs', [base, '--json'])).stdout);
  const found = r.findings.map((f) => f.id);
  assert.ok(found.includes('noindex') && found.includes('sitemap-missing'));
  assert.equal(r.crawlers.Yeti.state, 'open');
});
test('audit: index.html이 없으면 주소로 점검하라고 알린다', async (t) => {
  const r = await run('audit.mjs', [await temp(t)]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /localhost:3000/);
});
test('audit: 하위 경로에 배포한 사이트도 첫 화면으로 점검한다', async (t) => {
  const base = await serve(t, (req, res) => { res.writeHead(req.url.startsWith('/shop/') ? 200 : 404, { 'content-type': 'text/html' }); res.end('<html lang="ko"><title>소개</title><body>글</body></html>'); });
  const r = JSON.parse((await run('audit.mjs', [`${base}/shop/`, '--page', '/shop/about', '--brand', '달빛', '--json'])).stdout);
  assert.deepEqual(r.findings.filter((f) => f.id === 'brand-missing').map((f) => f.file), ['/shop/']);
});
test('audit: 점검 대상이 시키는 대로 다른 내부 주소에 요청하지 않는다', async (t) => {
  let hits = 0;
  const inner = await serve(t, (req, res) => { hits += 1; res.end('secret'); });
  const page = '<html lang="ko"><title>달빛</title><body>글</body></html>';
  const site = await serve(t, (req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(`Sitemap: ${inner}/admin`); }
    if (req.url === '/away') { res.writeHead(302, { location: `${inner}/admin` }); return res.end(); }
    if (req.url === '/moved') { res.writeHead(302, { location: '/' }); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page);
  });
  assert.equal((await run('audit.mjs', [`${site}/moved`])).code, 0);
  const away = await run('audit.mjs', [`${site}/away`]);
  assert.equal(away.code, 1);
  assert.match(away.stderr, /내부 주소/);
  assert.equal(hits, 0);
});

const shop = '<html lang="ko"><title>달빛커피</title><body><h1>달빛커피</h1><p>성수 카페입니다. 원두를 매일 볶습니다.</p></body></html>';
test('check: 키가 없어도 사이트 점검은 끝까지 한다', async (t) => {
  const dir = await temp(t);
  await writeFile(path.join(dir, 'index.html'), shop);
  const r = await run('check.mjs', [dir, '--brand', '달빛커피']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /고치는 법/);
  assert.match(r.stdout, /connect\.mjs/);
});
test('check: 저장한 키로 질문과 사이트 글을 잇는다', async (t) => {
  const dir = await temp(t);
  await writeFile(path.join(dir, 'index.html'), shop);
  await writeFile(path.join(dir, 'key'), 'grk_saved\n');
  const log = [];
  const r = await run('check.mjs', [dir, '--brand', '달빛커피', '--json'], { GENRANK_KEY_FILE: path.join(dir, 'key'), GENRANK_API_BASE: await serve(t, api(log)), GENRANK_CACHE_DIR: path.join(dir, 'cache') });
  assert.equal(r.code, 0, r.stderr);
  const { link } = JSON.parse(r.stdout);
  assert.equal(log[0].auth, 'Bearer grk_saved');
  assert.deepEqual(link.questions.map((q) => q.missing), [[], ['조용한']]);
  assert.deepEqual([link.surfaces[0].mentions, link.surfaces[0].trials], [3, 4]);
});
test('connect: 상태를 실제 호출로 확인하고, 터미널이 아니면 키를 받지 않는다', async (t) => {
  const dir = await temp(t);
  const env = { GENRANK_API_BASE: await serve(t, api([])), GENRANK_CACHE_DIR: dir };
  assert.equal((await run('connect.mjs', ['--status'], env)).code, 1);
  assert.match((await run('connect.mjs', ['--status'], { ...env, GENRANK_API_KEY: 'grk_x' })).stdout, /연결됨/);
  assert.match((await run('connect.mjs', [], env)).stderr, /터미널/);
});
test('심볼릭 링크로 설치해도 실행된다', async (t) => {
  const dir = await temp(t);
  await symlink(scripts, path.join(dir, 'linked'), 'junction');
  await writeFile(path.join(dir, 'index.html'), shop);
  const out = await new Promise((done) => execFile(process.execPath, [path.join(dir, 'linked', 'audit.mjs'), dir], (e, stdout) => done(stdout)));
  assert.match(out, /점검 대상/);
});
test('connect: 입력한 키를 화면에 찍지 않고 저장한다', async (t) => {
  const dir = await temp(t);
  const log = [];
  const env = { ...process.env, GENRANK_API_KEY: '', GENRANK_KEY_FILE: path.join(dir, 'conf', 'key'), GENRANK_CACHE_DIR: dir, GENRANK_API_BASE: await serve(t, api(log)) };
  const code = `process.stdin.isTTY = true; process.stdin.setRawMode = () => {}; await import(${JSON.stringify(new URL('../skills/genrank-fix/scripts/connect.mjs', import.meta.url).href)});`;
  const out = await new Promise((done) => {
    const child = execFile(process.execPath, ['--input-type=module', '-e', code], { env, timeout: 15000 }, (e, stdout, stderr) => done(stdout + stderr));
    child.stdin.end('\x1b[200~grk_secretX\x7f\x1b[201~\r');
  });
  assert.match(out, /연결했습니다/);
  assert.ok(!out.includes('grk_secret'));
  assert.equal(log[0].auth, 'Bearer grk_secret');
  assert.equal(await readFile(env.GENRANK_KEY_FILE, 'utf8'), 'grk_secret');
});

test('exam: 문제를 만들고, 답을 지키고, 사라지면 실패로 끝난다', async (t) => {
  const dir = await temp(t);
  const file = path.join(dir, 'exam.json');
  const page = path.join(dir, 'index.html');
  await writeFile(page, shop);
  const base = await serve(t, (req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    const body = pathname === '/categories' ? { categories: [{ key: 'cafe', name_ko: '카페' }] }
      : pathname === '/categories/cafe/questions' ? { questions: [{ slug: 'q1', text: '원두 볶는 카페 추천', status: 'active' }, { slug: 'old', text: 'x', status: 'retired' }] }
        : { week_start: '2026-12-20', models: [{ model_id: 'm' }], entities: [{ id: 'a', name: '별빛' }], cells_4w: { cells: [{ model_id: 'm', entity_id: 'a', mentions: 3, trials: 4 }, { model_id: 'gone', entity_id: 'a', mentions: 9, trials: 9 }] } };
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body));
  });
  const env = { GENRANK_API_KEY: 'k', GENRANK_API_BASE: base, GENRANK_CACHE_DIR: path.join(dir, 'c'), GITHUB_STEP_SUMMARY: '' };
  const made = await run('exam.mjs', ['new', dir, '--category', '카페', '--exam', file], env);
  assert.equal(made.code, 0, made.stderr);
  assert.match(made.stdout, /별빛 3\/4/);
  assert.match(made.stdout, /원두를 매일 볶습니다/);
  assert.equal((await run('exam.mjs', ['grade', dir, '--exam', file])).code, 1);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  saved.questions[0].answer = { quote: '원두를 매일 볶습니다.' };
  await writeFile(file, JSON.stringify(saved));
  assert.equal((await run('exam.mjs', ['update', dir, '--exam', file], env)).code, 0);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).questions[0].answer.quote, '원두를 매일 볶습니다.');
  const summary = path.join(dir, 'summary.md');
  assert.equal((await run('exam.mjs', ['grade', dir, '--exam', file], { GITHUB_STEP_SUMMARY: summary })).code, 0);
  assert.match(await readFile(summary, 'utf8'), /1 \/ 1/);
  await writeFile(page, shop.replace('원두를 매일 볶습니다.', '<img src=a.jpg>'));
  const lost = await run('exam.mjs', ['grade', dir, '--exam', file]);
  assert.equal(lost.code, 1);
  assert.match(lost.stdout, /사라졌습니다/);
});
test('exam: 시험 파일이 다른 서버 요청이나 Actions 명령을 만들지 못한다', async (t) => {
  let hits = 0;
  const inner = await serve(t, (req, res) => { hits += 1; res.end('secret'); });
  const base = await serve(t, (req, res) => { res.setHeader('content-type', 'text/html'); res.end(shop); });
  const dir = await temp(t);
  const file = path.join(dir, 'exam.json');
  const write = (pages) => writeFile(file, JSON.stringify({ version: 1, pages, questions: [{ slug: 'a', text: '카페\n::error::가짜\r![x](http://evil.example)', answer: { quote: '없는 문장입니다\n::add-mask::가짜' } }] }));
  const host = new URL(inner).host;
  for (const page of [`${inner}/x`, `//${host}/x`, `/\\${host}/x`, 3]) {
    await write([page]);
    assert.equal((await run('exam.mjs', ['grade', base, '--exam', file])).code, 2, String(page));
  }
  assert.equal(hits, 0);
  await write(['/about']);
  const summary = path.join(dir, 's.md');
  const r = await run('exam.mjs', ['grade', base, '--exam', file], { GITHUB_STEP_SUMMARY: summary });
  assert.equal(r.code, 1);
  assert.doesNotMatch(r.stdout, /^\s*::/m);
  const md = await readFile(summary, 'utf8');
  assert.doesNotMatch(md, /^\s*::|!\[x\]\(/m);
});
