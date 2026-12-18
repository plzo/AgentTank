import { access, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ensureToolchain } from './setup.mjs';
import { generateIcon } from './generate-icon.mjs';
import { LOCAL, ROOT, TOOLCHAIN, run, toolEnvironment } from './shared.mjs';

async function validateSources() {
  for (const file of ['index.html', 'desktop/main.cjs', 'desktop/preload.cjs', 'src/app.js']) {
    await access(path.join(ROOT, file)).catch(() => { throw new Error(`缺少必要文件：${file}`); });
  }
  const html = await readFile(path.join(ROOT, 'index.html'), 'utf8');
  if (!/script-src\s+'self'\s*(?:;|["<>])/i.test(html)) {
    throw new Error("index.html 必须使用严格的 script-src 'self' 内容安全策略。");
  }
  const bots = (await readdir(path.join(ROOT, 'bot'))).filter(name => /\.js$/i.test(name));
  if (bots.length === 0) throw new Error('bot 文件夹必须包含至少一个 .js 示例脚本。');
}

async function build(target) {
  const output = path.join(LOCAL, 'release', target);
  await mkdir(output, { recursive: true });
  const builder = path.join(TOOLCHAIN, 'node_modules', 'electron-builder', 'out', 'cli', 'cli.js');
  console.log(`开始打包 ${target === 'portable' ? '便携 ZIP' : 'Windows 安装版'}……`);
  await run(process.execPath, [builder, '--config', path.join(ROOT, 'electron-builder.config.cjs'),
    '--win', target === 'portable' ? 'zip' : 'nsis', '--x64', '--publish', 'never'], {
    env: toolEnvironment({ RICOCHET_PACKAGE_TARGET: target, CSC_IDENTITY_AUTO_DISCOVERY: 'false' }),
  });
  const extension = target === 'portable' ? '.zip' : '.exe';
  const packages = (await readdir(output)).filter(file => file.startsWith('Ricochet-') && file.endsWith(extension));
  if (packages.length === 0) throw new Error('构建进程结束，但未发现预期发布包。');
  console.log(`已输出：${packages.map(file => path.join(output, file)).join('\n')}`);
}

async function main() {
  const requested = process.argv[2] || 'all';
  if (!['portable', 'installer', 'all'].includes(requested)) throw new Error('用法：node tools/build.mjs portable|installer|all');
  if (process.platform !== 'win32') throw new Error('请在 Windows 上运行打包脚本，以生成并校验 Windows 可执行文件。');
  await validateSources();
  await mkdir(LOCAL, { recursive: true });
  const lock = path.join(LOCAL, 'build.lock');
  try { await mkdir(lock); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('已有打包任务运行中。请等待完成；若上次任务已退出，可删除 local-only/build.lock 后重试。');
    throw error;
  }
  try {
    await writeFile(path.join(lock, 'owner.txt'), `pid=${process.pid}\n`);
    await ensureToolchain();
    await generateIcon();
    if (requested === 'all' || requested === 'portable') await build('portable');
    if (requested === 'all' || requested === 'installer') await build('installer');
  } finally { await rm(lock, { recursive: true, force: true }); }
}

main().catch(error => { console.error(`打包失败：${error.message}`); process.exitCode = 1; });
