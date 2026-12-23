#!/usr/bin/env node
// 사용법: node audit.mjs <폴더 | http(s)://주소> [--brand 이름] [--page /경로 ...] [--json] [--save 파일] [--compare 파일]
// 주소로 점검할 때는 처음 적은 주소를 첫 화면으로 본다. 하위 경로에 배포한 사이트도 있기 때문이다.
import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { auditSite, compareAudits, countFindings, SEARCH_BOTS, TRAINING_BOTS } from './core.mjs';

const SKIP = new Set(['node_modules', '.git', '.next', '.nuxt', '.svelte-kit', '.cache', 'coverage', 'test', 'tests', '__tests__', 'vendor']);
const ROOTS = ['dist', 'build', 'out', '_site', 'public', 'static', ''];
const MAX_PAGES = 50;
const MARK = { high: '[높음]', medium: '[중간]', low: '[낮음]', info: '[참고]' };
const STATE = { open: '열림', partial: '열림(일부 경로 제외)', closed: '막힘', unknown: '확인 못 함' };

const exists = async (file) => { try { return (await stat(file)).isFile(); } catch { return false; } };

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
  for (const file of ordered.slice(0, MAX_PAGES)) pages.push({ path: show(file), html: await readFile(file, 'utf8'), isHome: file === home });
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

async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'genrank-fix-audit' }, signal: AbortSignal.timeout(15000) });
  return { status: res.status, type: res.headers.get('content-type') ?? '', robotsTag: res.headers.get('x-robots-tag') ?? '', text: await res.text() };
}

async function readUrl(address, extra) {
  const base = new URL(address);
  const paths = [...new Set([base.pathname + base.search, ...extra])];
  const robots = await get(new URL('/robots.txt', base));
  const robotsOk = robots.status === 200 && !/html/i.test(robots.type);
  const listed = robotsOk ? robots.text.match(/^\s*sitemap\s*:\s*(\S+)/im)?.[1] : null;
  const sitemap = await get(new URL(listed ?? '/sitemap.xml', base)).catch(() => null);
  const pages = [];
  for (const p of paths) {
    const page = await get(new URL(p, base));
    if (page.status !== 200) throw new Error(`${p}: HTTP ${page.status}. 이 페이지는 점검할 수 없습니다.`);
    // 응답 헤더로 건 noindex도 meta와 같은 뜻이다.
    const header = page.robotsTag ? `<meta name="robots" content="${page.robotsTag.replace(/"/g, '')}">` : '';
    pages.push({ path: p, html: page.text + header, isHome: p === paths[0] });
  }
  return {
    robots: { found: robotsOk, text: robotsOk ? robots.text : '', unreadable: robots.status >= 500 || robots.status === 429 },
    sitemap: Boolean(sitemap?.status === 200 && /<(urlset|sitemapindex)\b/i.test(sitemap.text)),
    pages,
    skipped: 0,
  };
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    brand: { type: 'string' }, page: { type: 'string', multiple: true, default: [] }, json: { type: 'boolean' },
    save: { type: 'string' }, compare: { type: 'string' },
  },
});

try {
  const target = positionals[0] ?? '.';
  const site = /^https?:\/\//i.test(target) ? await readUrl(target, values.page) : await readFolder(path.resolve(target));
  const result = { target, brand: values.brand ?? null, ...auditSite({ ...site, brand: values.brand }), skipped: site.skipped };
  if (values.save) await writeFile(values.save, JSON.stringify(result, null, 2));
  const diff = values.compare ? compareAudits(JSON.parse(await readFile(values.compare, 'utf8')), result) : null;
  if (values.json) console.log(JSON.stringify(diff ? { ...result, diff } : result, null, 2));
  else print(result, diff);
} catch (error) {
  console.error(`점검 실패: ${error.message}${error.cause ? ` (${error.cause.code ?? error.cause.message})` : ''}`);
  process.exitCode = 1;
}

function print(result, diff) {
  const count = countFindings(result);
  console.log(`점검 대상: ${result.target} (페이지 ${result.pages.length}개)`);
  if (result.skipped) console.log(`주의: ${MAX_PAGES}개까지만 봤습니다. ${result.skipped}개는 점검하지 않았습니다.`);
  console.log(`높음 ${count.high}, 중간 ${count.medium}, 낮음 ${count.low}, 참고 ${count.info}\n`);
  console.log('크롤러 접근(첫 화면)');
  for (const bot of [...SEARCH_BOTS, ...TRAINING_BOTS]) console.log(`  ${bot.token}: ${STATE[result.crawlers[bot.token].state]}`);
  console.log('');
  for (const f of result.findings) {
    console.log(`${MARK[f.severity]} ${f.title}  (${f.file}${f.line ? `:${f.line}` : ''})`);
    console.log(`  이유: ${f.why}\n  방법: ${f.how}`);
  }
  if (diff) {
    console.log(`\n이전 점검과 비교: 고침 ${diff.fixed.length}, 남음 ${diff.remaining.length}, 새로 생김 ${diff.added.length}`);
    for (const f of diff.fixed) console.log(`  고침: ${f.title} (${f.file})`);
    for (const f of diff.added) console.log(`  새로 생김: ${f.title} (${f.file})`);
  }
}
