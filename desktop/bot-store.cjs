'use strict';

const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');

const MAX_BOT_BYTES = 128 * 1024;
const MAX_BOT_FILES = 128;
const MAX_DIRECTORY_ENTRIES = 2048;
const MAX_ERRORS = 32;

function resolveBotFolder({ isPackaged, executableDirectory, projectDirectory, userDataDirectory, installed }) {
  if (!isPackaged) return path.join(projectDirectory, 'bot');
  return path.join(installed ? userDataDirectory : executableDirectory, 'bot');
}

async function listBotSources(folder) {
  const result = { bots: [], folder: path.resolve(folder), errors: [] };
  const error = message => { if (result.errors.length < MAX_ERRORS) result.errors.push(message); };
  const candidates = [];
  let entries = 0;
  try {
    const directory = await fs.opendir(result.folder);
    for await (const entry of directory) {
      entries += 1;
      if (entries > MAX_DIRECTORY_ENTRIES) {
        error(`文件夹内容过多，仅检查前 ${MAX_DIRECTORY_ENTRIES} 个目录项。`);
        break;
      }
      if (!/\.js$/i.test(entry.name)) continue;
      if (!entry.isFile()) {
        error(`${entry.name}：只支持普通 JavaScript 文件，不读取链接或目录。`);
        continue;
      }
      if (candidates.length >= MAX_BOT_FILES) {
        error(`Bot 数量超过 ${MAX_BOT_FILES} 个，请移走多余脚本后刷新。`);
        break;
      }
      candidates.push(entry.name);
    }
  } catch (cause) {
    error(cause.code === 'ENOENT'
      ? 'Bot 文件夹尚不存在，请打开文件夹后放入 .js 脚本。'
      : `无法读取 Bot 文件夹：${cause.message}`);
    return result;
  }

  candidates.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const ids = new Set();
  for (const file of candidates) {
    const id = file.slice(0, -3);
    const canonicalId = id.toLocaleLowerCase('en');
    if (!id || ids.has(canonicalId)) {
      error(`${file}：文件名为空或与另一个 Bot 重复。`);
      continue;
    }
    let handle;
    try {
      const fullPath = path.join(result.folder, file);
      // Check both the directory entry and current path; never follow user-created links.
      const before = await fs.lstat(fullPath);
      if (!before.isFile() || before.isSymbolicLink()) throw new Error('不读取链接或非普通文件');
      handle = await fs.open(fullPath, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      const metadata = await handle.stat();
      if (!metadata.isFile() || metadata.dev !== before.dev || metadata.ino !== before.ino) {
        throw new Error('读取期间文件发生变化，请刷新重试');
      }
      if (metadata.size > MAX_BOT_BYTES) throw new Error('脚本大小不得超过 128 KiB');
      const buffer = Buffer.alloc(MAX_BOT_BYTES + 1);
      let length = 0;
      while (length < buffer.length) {
        const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
        if (bytesRead === 0) break;
        length += bytesRead;
      }
      if (length > MAX_BOT_BYTES) throw new Error('脚本大小不得超过 128 KiB');
      let source;
      try { source = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)); }
      catch { throw new Error('请使用 UTF-8 编码保存脚本'); }
      ids.add(canonicalId);
      result.bots.push({ id, name: id, source, file });
    } catch (cause) {
      error(`${file}：${cause.message}`);
    } finally {
      if (handle) await handle.close().catch(() => {});
    }
  }
  return result;
}

async function initializeBotFolder({ bundledFolder, userFolder }) {
  await fs.mkdir(userFolder, { recursive: true });
  if (path.resolve(bundledFolder) === path.resolve(userFolder)) return;
  const marker = path.join(userFolder, '.ricochet-initialized-v1');
  try { await fs.access(marker); return; } catch (cause) { if (cause.code !== 'ENOENT') throw cause; }
  const { bots, errors } = await listBotSources(bundledFolder);
  if (bots.length === 0 && errors.length > 0) throw new Error(errors.join('\n'));
  for (const bot of bots) {
    try { await fs.writeFile(path.join(userFolder, bot.file), bot.source, { flag: 'wx' }); }
    catch (cause) { if (cause.code !== 'EEXIST') throw cause; }
  }
  await fs.writeFile(marker, 'Bundled bots copied on first use. Existing scripts are never overwritten.\n', { flag: 'wx' })
    .catch(cause => { if (cause.code !== 'EEXIST') throw cause; });
}

module.exports = { MAX_BOT_BYTES, MAX_BOT_FILES, MAX_DIRECTORY_ENTRIES, listBotSources, initializeBotFolder, resolveBotFolder };
