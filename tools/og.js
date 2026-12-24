// 주소마다 다른 공유 그림(og:image)을 만든다. dist/og/list.json에 적힌 내용을 크롬으로 1200×630 PNG로 찍는다.
// 사용법: npm run build 다음에 node tools/og.js [크롬 경로]. 크롬이 없거나 실패한 그림은 기본 그림(og.png)으로 채운다.
import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { esc } from '../src/view.js';

const run = promisify(execFile);
const DIST = path.join(import.meta.dirname, '..', 'dist');
const list = JSON.parse(await readFile(path.join(DIST, 'og', 'list.json'), 'utf8'));
const CHROME = process.argv[2] ?? (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome');
const html = ({ title, note, svg }) => `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Gothic+A1:wght@500;700;900&display=block">
<style>*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;overflow:hidden;background:#0c1512;color:#fff;font-family:"Gothic A1",sans-serif;word-break:keep-all;display:grid;grid-template-columns:${svg ? '1fr 496px' : '1fr'};gap:44px;align-items:center;padding:30px 40px 30px 64px}h1{font-weight:900;font-size:${svg ? 62 : 76}px;line-height:1.25;letter-spacing:-.03em;text-wrap:balance}p{font-weight:500;font-size:28px;line-height:1.5;margin-top:26px;color:#cfe3da}b{display:block;font-weight:900;font-size:30px;color:#ffd21f;margin-top:34px}svg{display:block;width:496px;height:auto}</style>
<div><h1>${esc(title)}</h1><p>${esc(note)}</p><b>가기 전에</b></div>${svg}`;

const temp = await mkdtemp(path.join(os.tmpdir(), 'og-'));
let failed = 0;
async function shoot(item, worker) {
  const out = path.join(DIST, 'og', `${item.name}.png`);
  try {
    const page = path.join(temp, `${worker}.html`);
    await writeFile(page, html(item));
    await run(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${path.join(temp, `p${worker}`)}`, '--window-size=1200,630', '--virtual-time-budget=6000', `--screenshot=${out}`, pathToFileURL(page).href], { timeout: 40000 });
    if ((await stat(out)).size < 5000) throw new Error('빈 그림');
  } catch (e) { failed += 1; if (failed === 1) console.log(`::warning::${item.name} 그림을 만들지 못해 기본 그림을 씁니다. ${e.message.slice(0, 200)}`); await copyFile(path.join(DIST, 'og.png'), out); }
}
const queue = [...list];
await Promise.all(Array.from({ length: 4 }, async (_, worker) => { while (queue.length) await shoot(queue.shift(), worker); }));
await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
console.log(`공유 그림 ${list.length}장, 기본 그림으로 채운 것 ${failed}장`);
