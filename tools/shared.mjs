import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { mkdirSync } from 'node:fs';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const LOCAL = path.join(ROOT, 'local-only');
export const TOOLCHAIN = path.join(LOCAL, 'toolchain');
export const ELECTRON_VERSION = '45.8.2';
export const BUILDER_VERSION = '26.18.0';

export function toolEnvironment(extra = {}) {
  const temporary = path.join(LOCAL, 'temp');
  mkdirSync(temporary, { recursive: true });
  const environment = {
    ...process.env,
    ELECTRON_CACHE: path.join(LOCAL, 'cache', 'electron'),
    ELECTRON_BUILDER_CACHE: path.join(LOCAL, 'cache', 'electron-builder'),
    npm_config_cache: path.join(LOCAL, 'cache', 'npm'),
    npm_config_update_notifier: 'false',
    TEMP: temporary,
    TMP: temporary,
    TMPDIR: temporary,
    ...extra,
  };
  // Electron launched from Node-aware terminals must still start its GUI process.
  delete environment.ELECTRON_RUN_AS_NODE;
  return environment;
}

export function run(command, args = [], options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: ROOT,
      env: toolEnvironment(),
      stdio: 'inherit',
      windowsHide: false,
      ...options,
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(command)} ${signal ? `被信号 ${signal} 中断` : `退出码 ${code}`}`));
    });
  });
}

export function isEntrypoint(url) {
  return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(url);
}
