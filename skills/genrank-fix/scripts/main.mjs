import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** 직접 실행됐는지 본다. 스킬이 심볼릭 링크로 설치되면 두 경로가 다르므로 실제 경로로 비교한다. */
export function isMain(url) {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(url)); } catch { return false; }
}
