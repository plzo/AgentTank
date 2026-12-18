import { ensureToolchain, electronExecutable } from './setup.mjs';
import { ROOT, run } from './shared.mjs';

async function main() {
  await ensureToolchain();
  await run(await electronExecutable(), [ROOT, ...process.argv.slice(2)]);
}

main().catch(error => { console.error(`启动失败：${error.message}`); process.exitCode = 1; });
