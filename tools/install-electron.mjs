import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ELECTRON_VERSION, LOCAL, TOOLCHAIN, run } from './shared.mjs';

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export async function installElectronWithCurl() {
  if (process.platform !== 'win32') throw new Error('curl 备用下载器目前仅支持 Windows。');
  if (!['x64', 'arm64'].includes(process.arch)) throw new Error('请使用 64 位 Node.js 准备 Windows 运行时。');
  const packageDirectory = path.join(TOOLCHAIN, 'node_modules', 'electron');
  const filename = `electron-v${ELECTRON_VERSION}-win32-${process.arch}.zip`;
  const pinned = JSON.parse(await readFile(path.join(packageDirectory, 'checksums.json'), 'utf8'))[filename];
  if (!/^[a-f0-9]{64}$/.test(pinned || '')) throw new Error('Electron 包中缺少有效的 SHA-256 摘要。');
  const downloads = path.join(LOCAL, 'downloads');
  await mkdir(downloads, { recursive: true });
  // Every archive and extraction gets a fresh directory, never used as cwd or script source.
  const work = await mkdtemp(path.join(downloads, `electron-${ELECTRON_VERSION}-`));
  const archive = path.join(work, filename);
  const checksums = path.join(work, 'SHASUMS256.txt');
  const origin = `https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/`;
  const candidates = [
    process.env.RICOCHET_CURL,
    path.join(process.env.ProgramFiles || 'C:/Program Files', 'Git', 'mingw64', 'bin', 'curl.exe'),
    path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'curl.exe'),
  ].filter(Boolean);
  let curl;
  for (const candidate of candidates) {
    try { await access(candidate); curl = candidate; break; } catch { /* Try the next known executable. */ }
  }
  if (!curl) throw new Error('未找到 curl.exe，可通过 RICOCHET_CURL 指定完整路径。');
  const curlDownload = (url, destination, api = false) => run(curl, [
    '--fail', '--location', '--proto', '=https', '--proto-redir', '=https',
    '--tlsv1.2', '--retry', '1', '--connect-timeout', '10', '--max-time', '600',
    ...(api ? ['--header', 'Accept: application/octet-stream', '--header', 'X-GitHub-Api-Version: 2022-11-28'] : []),
    '--output', destination, url,
  ]);
  let assets;
  async function downloadFromApi(name, destination) {
    if (!assets) {
      const metadata = path.join(work, 'release.json');
      await curlDownload(`https://api.github.com/repos/electron/electron/releases/tags/v${ELECTRON_VERSION}`, metadata);
      const release = JSON.parse(await readFile(metadata, 'utf8'));
      if (release.tag_name !== `v${ELECTRON_VERSION}` || !Array.isArray(release.assets)) throw new Error('GitHub 发布元数据无效。');
      assets = release.assets;
    }
    const asset = assets.find(item => item.name === name);
    if (!asset || !/^https:\/\/api\.github\.com\/repos\/electron\/electron\/releases\/assets\/\d+$/.test(asset.url)) {
      throw new Error(`官方发布中未找到 ${name}。`);
    }
    if (name === filename && asset.digest && asset.digest !== `sha256:${pinned}`) throw new Error('GitHub 资产摘要与 npm 包摘要不一致。');
    await curlDownload(asset.url, destination, true);
  }
  async function download(name, destination) {
    if (process.env.RICOCHET_ELECTRON_DOWNLOADER === 'github-api') return downloadFromApi(name, destination);
    try { await curlDownload(`${origin}${name}`, destination); }
    catch (error) {
      console.warn(`GitHub 发布直链失败，尝试官方 API：${error.message}`);
      await downloadFromApi(name, destination);
    }
  }
  console.log('使用 curl 从 Electron 官方 GitHub 下载并校验运行时……');
  await download('SHASUMS256.txt', checksums);
  const remote = (await readFile(checksums, 'utf8')).split(/\r?\n/)
    .map(line => line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i))
    .find(parts => parts?.[2] === filename)?.[1].toLowerCase();
  if (remote !== pinned) throw new Error('发布站点摘要与 npm 包内固定摘要不一致，已停止安装。');
  await download(filename, archive);
  if (await sha256(archive) !== pinned) throw new Error('Electron 下载文件 SHA-256 校验失败，已停止安装。');
  const extracted = path.join(work, 'extracted');
  await mkdir(extracted);
  const { extract } = await import(pathToFileURL(path.join(TOOLCHAIN, 'node_modules', '@electron-internal', 'extract-zip', 'index.js')).href);
  await extract(archive, { dir: extracted });
  const version = (await readFile(path.join(extracted, 'version'), 'utf8')).trim().replace(/^v/, '');
  if (version !== ELECTRON_VERSION) throw new Error('下载运行时的版本不匹配。');
  await access(path.join(extracted, 'electron.exe'));
  const dist = path.join(packageDirectory, 'dist');
  await rm(dist, { recursive: true, force: true });
  await cp(extracted, dist, { recursive: true });
  await writeFile(path.join(packageDirectory, 'path.txt'), 'electron.exe');
  console.log('Electron 运行时下载、SHA-256 校验及解压完成。');
}
