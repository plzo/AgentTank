import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILDER_VERSION, ELECTRON_VERSION, LOCAL, TOOLCHAIN, isEntrypoint, run } from './shared.mjs';
import { installElectronWithCurl } from './install-electron.mjs';

const packageFile = path.join(TOOLCHAIN, 'package.json');
const lockDirectory = path.join(LOCAL, 'toolchain-setup.lock');

async function exists(file) {
  try { await access(file); return true; } catch { return false; }
}

export async function electronExecutable() {
  const packageDirectory = path.join(TOOLCHAIN, 'node_modules', 'electron');
  const executableName = (await readFile(path.join(packageDirectory, 'path.txt'), 'utf8')).trim();
  if (!['electron.exe', 'electron', 'Electron.app/Contents/MacOS/Electron'].includes(executableName)) {
    throw new Error('Electron 可执行文件路径无效。');
  }
  return path.join(packageDirectory, 'dist', executableName);
}

async function installedCorrectly() {
  try {
    for (const [name, expected] of [['electron', ELECTRON_VERSION], ['electron-builder', BUILDER_VERSION]]) {
      const metadata = JSON.parse(await readFile(path.join(TOOLCHAIN, 'node_modules', name, 'package.json'), 'utf8'));
      if (metadata.version !== expected) return false;
    }
    const runtimeVersion = (await readFile(path.join(TOOLCHAIN, 'node_modules', 'electron', 'dist', 'version'), 'utf8')).trim().replace(/^v/, '');
    return runtimeVersion === ELECTRON_VERSION && await exists(await electronExecutable());
  } catch { return false; }
}

async function npmCli() {
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.resolve(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (candidate.endsWith('.js') && await exists(candidate)) return candidate;
  }
  throw new Error('未找到 npm。请安装包含 npm 的 Node.js 22.12 或更新版本，然后重试。');
}

export async function ensureToolchain() {
  if (await installedCorrectly()) return;
  await mkdir(LOCAL, { recursive: true });
  try {
    await mkdir(lockDirectory);
  } catch (error) {
    if (error.code === 'EEXIST') {
      throw new Error('另一个打包工具正在准备依赖，请等待后重试。若之前的进程已退出，可删除 local-only/toolchain-setup.lock 后重试。');
    }
    throw error;
  }
  try {
    // Recheck once the lock is held, in case a preceding setup just finished.
    if (await installedCorrectly()) return;
    await mkdir(TOOLCHAIN, { recursive: true });
    await writeFile(packageFile, `${JSON.stringify({
      name: 'ricochet-local-toolchain',
      version: '1.0.0',
      private: true,
      dependencies: { electron: ELECTRON_VERSION, 'electron-builder': BUILDER_VERSION },
    }, null, 2)}\n`);
    console.log(`准备本地工具链：Electron ${ELECTRON_VERSION} / electron-builder ${BUILDER_VERSION}`);
    await run(process.execPath, [await npmCli(), 'install', '--prefix', TOOLCHAIN,
      '--no-audit', '--no-fund', '--include=dev', '--ignore-scripts=false']);
    // Recent Electron packages expose install-electron instead of a postinstall hook.
    // Explicit installation also repairs a package whose runtime download was interrupted.
    if (['curl', 'github-api'].includes(process.env.RICOCHET_ELECTRON_DOWNLOADER)) {
      await installElectronWithCurl();
    } else {
      try { await run(process.execPath, [path.join(TOOLCHAIN, 'node_modules', 'electron', 'install.js')]); }
      catch (error) {
        if (process.platform !== 'win32') throw error;
        console.warn(`标准 Electron 下载器失败：${error.message}`);
        await installElectronWithCurl();
      }
    }
    if (!await installedCorrectly()) throw new Error('Electron 运行时未完整下载，请检查网络后重试。');
    console.log('工具链准备完成。发布包包含 Electron，使用者无需安装 Node.js。');
  } finally {
    await rm(lockDirectory, { recursive: true, force: true });
  }
}

if (isEntrypoint(import.meta.url)) {
  ensureToolchain().catch(error => { console.error(error.message); process.exitCode = 1; });
}
