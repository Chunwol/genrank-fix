#!/usr/bin/env node
// 사용법: node audit.mjs <폴더 | http(s)://주소> [--brand 이름] [--page /경로 ...] [--json] [--save 파일] [--compare 파일]
// 주소로 점검할 때는 처음 적은 주소를 첫 화면으로 본다. 하위 경로에 배포한 사이트도 있기 때문이다.
import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { isMain } from './main.mjs';
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { BlockList } from 'node:net';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { auditSite, compareAudits, countFindings, SEARCH_BOTS, TRAINING_BOTS } from './core.mjs';

const SKIP = new Set(['node_modules', '.git', '.next', '.nuxt', '.svelte-kit', '.cache', 'coverage', 'test', 'tests', '__tests__', 'vendor']);
const ROOTS = ['dist', 'build', 'out', '_site', 'public', 'static', ''];
const MAX_PAGES = 50;
const MARK = { high: '[높음]', medium: '[중간]', low: '[낮음]', info: '[참고]' };
const STATE = { open: '열림', partial: '열림(일부 경로 제외)', closed: '막힘', unknown: '확인 못 함' };

const exists = async (file) => { try { return (await stat(file)).isFile(); } catch { return false; } };

/** 사이트나 시험 파일에서 온 글을 한 줄로 만든다. 줄이 바뀌면 GitHub Actions가 명령으로 읽을 수 있다. */
export const plain = (t) => String(t).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ');

async function readFolder(folder) {
  let root = null;
  for (const sub of ROOTS) if (await exists(path.join(folder, sub, 'index.html'))) { root = path.join(folder, sub); break; }
  if (!root) throw new Error('index.html을 찾지 못했습니다. Next.js처럼 서버가 HTML을 만드는 프로젝트는 서버를 켠 뒤 주소로 점검하세요. 예: node audit.mjs http://localhost:3000');
  const files = [];
  const walk = async (dir) => {
    for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isDirectory()) { if (!SKIP.has(entry.name) && !entry.name.startsWith('.')) await walk(path.join(dir, entry.name)); }
      else if (/\.html?$/i.test(entry.name) && !/^(404|500)\.html?$/i.test(entry.name)) files.push(path.join(dir, entry.name));
    }
  };
  await walk(root);
  const home = path.join(root, 'index.html');
  const ordered = [home, ...files.filter((f) => f !== home)];
  const show = (file) => path.relative(folder, file).split(path.sep).join('/');
  const pages = [];
  for (const file of ordered.slice(0, MAX_PAGES)) pages.push({ path: show(file), route: `/${path.relative(root, file).split(path.sep).join('/').replace(/(^|\/)index\.html?$/i, '$1')}`, html: await readFile(file, 'utf8'), isHome: file === home });
  // 빌드 전 폴더를 볼 때는 public/에 둔 파일도 배포 루트에 놓인다.
  const find = async (name) => {
    for (const dir of new Set([root, path.join(folder, 'public'), path.join(folder, 'static')])) if (await exists(path.join(dir, name))) return path.join(dir, name);
    return null;
  };
  const robots = await find('robots.txt');
  return {
    robots: { found: Boolean(robots), text: robots ? await readFile(robots, 'utf8') : '', path: robots ? show(robots) : 'robots.txt' },
    sitemap: Boolean(await find('sitemap.xml') ?? await find('sitemap-index.xml') ?? await find('sitemap_index.xml')),
    pages,
    skipped: Math.max(0, ordered.length - MAX_PAGES),
  };
}

const PRIVATE = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16]]) PRIVATE.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10]]) PRIVATE.addSubnet(net, bits, 'ipv6');

const MAX_BYTES = 5 * 1024 * 1024;
const pinned = new Map();

// 이름을 한 번만 풀어 그 IP에만 연결한다. 확인한 뒤에 DNS 답이 바뀌어도 다른 곳으로 가지 않는다.
async function resolveOnce(url) {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!pinned.has(host)) {
    const addresses = await lookup(host, { all: true });
    pinned.set(host, { addresses, internal: addresses.some((a) => PRIVATE.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4')) });
  }
  return pinned.get(host);
}

function request(url, addresses) {
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).get(url, {
      headers: { 'User-Agent': 'genrank-fix-audit', 'Accept-Encoding': 'identity' },
      signal: AbortSignal.timeout(15000),
      lookup: (_host, options, done) => (options.all ? done(null, addresses) : done(null, addresses[0].address, addresses[0].family)),
    }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_BYTES) req.destroy(new Error('응답이 5MB를 넘어 멈췄습니다.'));
        else chunks.push(chunk);
      });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

/** 사용자가 적은 origin은 내부 주소여도 되지만, 사이트가 넘긴 다른 origin은 공개 주소여야 한다. */
async function get(start, { sameOrigin = false } = {}) {
  let url = start;
  for (let hop = 0; hop < 6; hop += 1) {
    if (!/^https?:$/.test(url.protocol)) throw new Error(`${url.protocol} 주소로 넘겨서 멈췄습니다.`);
    const { addresses, internal } = await resolveOnce(url);
    if (url.origin !== start.origin) {
      if (sameOrigin) throw new Error('다른 사이트로 넘겼습니다.');
      if (internal) throw new Error(`내부 주소(${url.host})로 넘겨서 멈췄습니다.`);
    }
    const res = await request(url, addresses);
    if (res.status < 300 || res.status >= 400 || !res.headers.location) {
      return { status: res.status, type: res.headers['content-type'] ?? '', robotsTag: res.headers['x-robots-tag'] ?? '', text: res.text };
    }
    url = new URL(res.headers.location, url);
  }
  throw new Error('리디렉션이 너무 많습니다.');
}

async function readUrl(address, extra) {
  const base = new URL(address);
  // 시험 파일은 남이 PR로 바꿀 수 있다. 거기 적힌 페이지로 다른 서버에 요청하지 않는다.
  for (const p of extra) {
    if (typeof p !== 'string' || !URL.canParse(p, base) || new URL(p, base).origin !== base.origin) throw new Error(`페이지는 ${base.origin} 안의 경로로 적으세요: ${plain(p)}`);
  }
  const paths = [...new Set([base.pathname + base.search, ...extra])];
  const robots = await get(new URL('/robots.txt', base));
  const robotsOk = robots.status === 200 && !/html/i.test(robots.type);
  const listed = robotsOk ? robots.text.match(/^\s*sitemap\s*:\s*(\S+)/im)?.[1] : null;
  const sitemapUrl = URL.canParse(listed ?? '', base) ? new URL(listed ?? '/sitemap.xml', base) : null;
  // 다른 도메인의 사이트맵은 정상적인 설정이지만 요청하지 않고, 적혀 있다는 사실만 믿는다.
  const elsewhere = Boolean(listed && sitemapUrl && sitemapUrl.origin !== base.origin);
  const sitemap = sitemapUrl && !elsewhere ? await get(sitemapUrl, { sameOrigin: true }).catch(() => null) : null;
  const pages = [];
  for (const p of paths) {
    const page = await get(new URL(p, base));
    if (page.status !== 200) throw new Error(`${p}: HTTP ${page.status}. 이 페이지는 점검할 수 없습니다.`);
    // 응답 헤더로 건 noindex도 meta와 같은 뜻이다.
    const header = page.robotsTag ? `<meta name="robots" content="${page.robotsTag.replace(/"/g, '')}">` : '';
    pages.push({ path: p, route: p, html: page.text + header, isHome: p === paths[0] });
  }
  return {
    robots: { found: robotsOk, text: robotsOk ? robots.text : '', unreadable: robots.status >= 500 || robots.status === 429 },
    sitemap: elsewhere || Boolean(sitemap?.status === 200 && /<(urlset|sitemapindex)\b/i.test(sitemap.text)),
    pages,
    skipped: 0,
  };
}

export async function collect(target, pages = []) {
  return /^https?:\/\//i.test(target) ? readUrl(target, pages) : readFolder(path.resolve(target));
}

export async function auditTarget(target, { brand, pages, save, compare } = {}) {
  const site = await collect(target, pages);
  const result = { target, brand: brand ?? null, ...auditSite({ ...site, brand }), skipped: site.skipped };
  if (save) await writeFile(save, JSON.stringify(result, null, 2));
  const diff = compare ? compareAudits(JSON.parse(await readFile(compare, 'utf8')), result) : null;
  return { site, result, diff };
}

export const explain = (error) => `${error.message}${error.cause ? ` (${error.cause.code ?? error.cause.message})` : ''}`;

export function printAudit(result, diff) {
  const count = countFindings(result);
  console.log(`점검 대상: ${result.target} (페이지 ${result.pages.length}개)`);
  if (result.skipped) console.log(`주의: ${MAX_PAGES}개까지만 봤습니다. ${result.skipped}개는 점검하지 않았습니다.`);
  console.log(`높음 ${count.high}, 중간 ${count.medium}, 낮음 ${count.low}, 참고 ${count.info}\n`);
  console.log('크롤러 접근(첫 화면)');
  for (const bot of [...SEARCH_BOTS, ...TRAINING_BOTS]) console.log(`  ${bot.token}: ${STATE[result.crawlers[bot.token].state]}`);
  console.log('');
  for (const f of result.findings) {
    console.log(`${MARK[f.severity]} ${f.title}  (${f.file}${f.line ? `:${f.line}` : ''})`);
    console.log(`  이유: ${f.why}\n  고치는 법: ${f.how}`);
    if (f.example) console.log(`  예시:\n${f.example.replace(/^/gm, '    ')}`);
  }
  if (diff) {
    console.log(`\n이전 점검과 비교: 고침 ${diff.fixed.length}, 남음 ${diff.remaining.length}, 새로 생김 ${diff.added.length}`);
    for (const f of diff.fixed) console.log(`  고침: ${f.title} (${f.file})`);
    for (const f of diff.added) console.log(`  새로 생김: ${f.title} (${f.file})`);
  }
}

if (isMain(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      brand: { type: 'string' }, page: { type: 'string', multiple: true, default: [] }, json: { type: 'boolean' },
      save: { type: 'string' }, compare: { type: 'string' },
    },
  });
  try {
    const { result, diff } = await auditTarget(positionals[0] ?? '.', { ...values, pages: values.page });
    if (values.json) console.log(JSON.stringify(diff ? { ...result, diff } : result, null, 2));
    else printAudit(result, diff);
  } catch (error) {
    console.error(`점검 실패: ${explain(error)}`);
    process.exitCode = 1;
  }
}
