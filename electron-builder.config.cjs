const path = require('node:path');
const fs = require('node:fs/promises');

const mode = process.env.RICOCHET_PACKAGE_TARGET || 'portable';
if (!['portable', 'installer'].includes(mode)) throw new Error('Unknown package target.');

module.exports = {
  appId: 'com.agenttank.ricochet',
  productName: 'Ricochet',
  executableName: 'Ricochet',
  electronVersion: '45.8.2',
  electronDist: path.join(__dirname, 'local-only', 'toolchain', 'node_modules', 'electron', 'dist'),
  directories: {
    app: __dirname,
    buildResources: path.join(__dirname, 'build'),
    output: path.join(__dirname, 'local-only', 'release', mode),
  },
  files: [
    'index.html',
    'src/**',
    'desktop/**',
    'assets/**',
    'package.json',
    '!**/*.map',
    '!**/AGENTS*.md',
  ],
  extraFiles: [
    { from: 'README.md', to: 'README.md' },
    { from: 'bot', to: 'bot', filter: ['*.js'] },
    { from: 'docs', to: 'docs', filter: ['**/*', '!**/AGENTS*.md'] },
  ],
  asar: true,
  compression: 'normal',
  npmRebuild: false,
  nodeGypRebuild: false,
  buildDependenciesFromSource: false,
  publish: null,
  artifactName: mode === 'portable'
    ? 'Ricochet-${version}-Windows-${arch}-Portable.${ext}'
    : 'Ricochet-${version}-Windows-${arch}-Setup.${ext}',
  win: {
    icon: 'build/icon.ico',
    target: [{ target: mode === 'portable' ? 'zip' : 'nsis', arch: ['x64'] }],
    signAndEditExecutable: true,
    verifyUpdateCodeSignature: false,
    requestedExecutionLevel: 'asInvoker',
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowElevation: true,
    // The custom NSIS include supplies the directory page so its default is
    // applied after the install-mode page (which otherwise resets $INSTDIR).
    allowToChangeInstallationDirectory: false,
    createDesktopShortcut: 'always',
    createStartMenuShortcut: true,
    shortcutName: 'Ricochet · 回响坦克',
    uninstallDisplayName: 'Ricochet · 回响坦克',
    installerIcon: 'build/icon.ico',
    uninstallerIcon: 'build/icon.ico',
    include: 'build/installer.nsh',
    deleteAppDataOnUninstall: false,
    runAfterFinish: true,
    differentialPackage: false,
    installerLanguages: ['zh_CN', 'en_US'],
    language: '2052',
  },
  async afterPack(context) {
    // This marker distinguishes installed copies from independently movable ZIPs.
    // Installed users edit their own userData/bot; originals remain beside the EXE.
    const marker = path.join(context.appOutDir, 'ricochet-installed');
    if (mode === 'installer') await fs.writeFile(marker, 'Ricochet installed edition\n');
    else await fs.rm(marker, { force: true });
  },
};
