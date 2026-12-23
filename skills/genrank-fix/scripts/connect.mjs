#!/usr/bin/env node
// GenRank.com 키를 한 번만 연결한다. 사용법: node connect.mjs [--status | --remove]
// 입력한 키는 화면에 보이지 않고, 명령 기록이나 채팅에도 남지 않는다.
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { call, keyFile, loadKey } from './genrank.mjs';

const KEY_PAGE = 'https://www.genrank.com/api-key';

function askHidden(question) {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    stdout.write(question);
    let typed = '';
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    const finish = (error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stdout.write('\n');
      if (error) reject(error); else resolve(typed.trim());
    };
    const onData = (chunk) => {
      for (const c of chunk.replace(/\x1b\[20[01]~/g, '')) {
        if (c === '\r' || c === '\n') return finish();
        if (c === '\x03') return finish(new Error('취소했습니다.'));
        if (c === '\x7f' || c === '\b') typed = typed.slice(0, -1);
        else if (c >= ' ') typed += c;
      }
    };
    stdin.on('data', onData);
  });
}

async function test(key) {
  // 저장된 응답이 아니라 실제 호출로 확인한다.
  process.env.GENRANK_API_KEY = key;
  await call('/models', { language: 'ko' }, { fresh: true });
}

try {
  const option = process.argv[2];
  const saved = await loadKey();
  if (option === '--remove') {
    await rm(keyFile(), { force: true });
    console.log('저장한 키를 지웠습니다. 환경 변수에 넣은 키는 그대로입니다.');
  } else if (option === '--status') {
    if (!saved) { console.log('연결 안 됨'); process.exitCode = 1; }
    else { await test(saved.key); console.log(`연결됨 (${saved.from})`); }
  } else if (!process.stdin.isTTY) {
    throw new Error('키를 숨겨서 입력받아야 하므로 직접 연 터미널에서 실행하세요.');
  } else {
    console.log(`무료 키 받기: ${KEY_PAGE}`);
    const key = await askHidden('키를 붙여 넣고 Enter (화면에는 보이지 않습니다): ');
    if (!/^grk_\S+$/.test(key)) throw new Error('grk_로 시작하는 키가 아닙니다.');
    await test(key);
    await mkdir(path.dirname(keyFile()), { recursive: true });
    await writeFile(keyFile(), key, { mode: 0o600 });
    await chmod(keyFile(), 0o600);
    console.log(`연결했습니다. 저장 위치: ${keyFile()}`);
  }
} catch (error) {
  console.error(`연결 실패: ${error.message}`);
  process.exitCode = 1;
}
