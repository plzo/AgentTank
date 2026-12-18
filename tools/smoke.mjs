import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { ensureToolchain, electronExecutable } from './setup.mjs';
import { ROOT, run, toolEnvironment } from './shared.mjs';

async function main() {
  await ensureToolchain();
  const folder = path.join(ROOT, '.agent-artifacts');
  await mkdir(folder, { recursive: true });
  const resultFile = path.join(folder, `desktop-smoke-${Date.now()}.json`);
  await run(await electronExecutable(), [ROOT], { env: toolEnvironment({ RICOCHET_SMOKE_RESULT: resultFile }) });
  console.log(await readFile(resultFile, 'utf8'));
  console.log(`桌面冒烟测试通过，结果：${resultFile}`);
}
main().catch(error => { console.error(`桌面冒烟测试失败：${error.message}`); process.exitCode = 1; });
