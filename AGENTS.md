# AgentTank 协作说明

## 项目定位
- 开发一款 Windows 离线坦克对战游戏，支持真人操作及 bot 目录中的 JavaScript 脚本。
- 核心规则：最多 20 辆坦克、每车每秒最多 10 发、子弹最多反弹 3 次、命中即摧毁、友军伤害开启、车身和炮台独立转向。
- 正式用户文档统一放在 docs，README 作为入口；Bot 接口必须与实现和示例保持一致。

## 工作约定
- 开始操作前读取本文件和适用的子目录说明，保留其他会话的修改。
- 不初始化 Git，不自动提交或推送。
- 临时实验、截图、测试记录放在根目录 .agent-artifacts；依赖缓存、构建中间文件及发布包放在 local-only，均应被 Git 忽略。
- 交付便携版、Windows 向导安装版及各自独立的一键打包脚本；安装默认根目录 D:\software，并创建快捷方式。
- 不将外部 Bot 当作可信代码；不得给脚本授予 Node.js 或宿主文件系统权限，须隔离执行并处理异常、超时。

## 结构与关键调用链
- 技术栈：Electron + 原生 ES modules + Canvas 2D，无生产 npm 依赖，不使用远程服务。产品名「回响坦克 / Ricochet」。
- index.html → src/app.js：配置、真人输入、固定步长调度及结算；src/renderer.js 渲染，src/style.css 样式。
- src/core/engine.js：纯数据模拟。导出 RULES、MAPS、createGame、stepGame、observation；物理步长 1/120 秒，Bot 决策 1/30 秒。私有状态存在 WeakMap，不能拷贝 game 后继续 step。
- src/bot-runner.js → 静态 src/bot-worker.js → Blob ES module：每个 (team, botId) 独立 Worker，每车 createAgent 实例；团队记忆只在该 Worker 内共享。不得改为 UI 或主进程 eval/import 外部 Bot。
- desktop/main.cjs / preload.cjs / bot-store.cjs / security.cjs：窗口、严格 IPC、只读脚本文本加载、文件与网络限制。桌面入口使用安全标准 ricochet://app/ 协议，不使用 file://（Electron 45 下 file origin 的 Worker Blob 模块导入失败）。仅映射 index/src/assets，页面 script-src 'self'；静态 Worker 单独允许 blob 模块。Worker message 必须用 addEventListener 注册，仅重定义 onmessage 属性不会绑定浏览器事件。
- Windows 下 Chromium 会规范化磁盘字母大小写，验证本地文档不可只比较原始 file URL；仍须同时检查当前窗口、主框架与精确应用入口，拒绝子框架或非应用 URL。
- bot/*.js：4 个单文件示例；docs/BOT_API.md 为统一接口。bot/manifest.json 只供浏览器开发预览，桌面版自动扫描，无需维护清单。
- 战绩 kills 包含友军误伤与自毁，胜负仅依存活编队或超时存活数，文档不可写成敌方击杀专用分数。

## 启动、测试与打包
- 源码开发需要 Node.js >=22.12，Windows x64 为交付目标。npm 包工具链固定 Electron 45.8.2 / electron-builder 26.18.0，在 local-only/toolchain；不会生成根目录 node_modules。
- `npm start` 或 start.cmd 自动准备工具链并启动；`npm test` 运行 tests/*.test.mjs，无第三方测试依赖。
- `npm run preview` / preview.cmd：用已安装 Node 启动 127.0.0.1:4173 本地浏览器预览；tools/preview.mjs 动态提供经 desktop/bot-store 校验的清单与脚本文本，仅监听回环，不暴露系统文件。无需 Electron。静态服务器预览才需要维护 manifest.json。
- `npm run test:desktop` 为真实 Electron preload / Worker smoke，结果放 .agent-artifacts；需要 Electron 已成功下载，不等同于核心单测。
- `npm run package:portable` / package-portable.cmd；`npm run package:installer` / package-installer.cmd。输出 local-only/release/portable、local-only/release/installer，不自动发布。tools/build.mjs 也接受 all。
- tools/setup.mjs 安装隔离工具链，并显式执行 Electron install.js（此 Electron npm 版本没有 postinstall）。下载仅使用官方 GitHub release/API，校验 npm 包内固定 SHA-256；下载/解压目录独立，不从下载目录执行脚本。
- 可选 `RICOCHET_ELECTRON_DOWNLOADER=github-api` 或 curl 控制官方备用下载器；`RICOCHET_CURL` 指定下载工具。不能关闭 TLS 校验或擅自切换第三方来源；受到权限拒绝时停止，不转交其他代理绕过。
- 便携模式：exe/bot，exe/data 保存配置与缓存，解压位置必须可写。开发模式：根 bot，local-only/app-data。安装模式：exe 下 ricochet-installed 标记启用 %APPDATA%/Ricochet/bot，首次复制且不覆盖用户脚本。
- 安装向导自定义目录页默认 D:\software\Ricochet，无 D 盘回落当前用户应用目录；electron-builder 的 allowToChangeInstallationDirectory=false 是为了禁用重复内置页，不代表不能修改安装路径。

## 验证范围与已知限制
- 已在 Node.js 24.16.0 / Windows 10 上执行核心、4 Bot 跨全部地图、加载器、文件策略、IPC 与 Worker CSP 测试：39/39 通过。
- 已用本机 Chrome 真正启动并操作浏览器预览：全部 5 张地图的 4 编队 / 20 车、Worker 执行与发射、暂停恢复、真人行驶和鼠标射击均通过；死循环脚本超时后另一脚本继续运行也已验证。
- Electron 45.8.2 官方运行时已通过固定 SHA-256 校验并运行验证。`npm run test:desktop` 已通过，实际桌面 GUI 的独立脚本、20 车、暂停恢复、键鼠驾驶已通过自动操作与截图检查。
- 两类 electron-builder 构建均成功，使用 normal 压缩（maximum 的 ZIP 15-pass 在本机耗时过长）。便携 ZIP 已在新目录解压并启动，自动扫描该目录 bot 并完成实际对战；安装版 win-unpacked 也已验证启动与用户 Bot 初始化。安装向导实际打开并确认默认 D:\software\Ricochet 和浏览修改入口，未点击安装，不声称已验证系统写入、快捷方式生成或卸载。
- 打包期间必须冻结源码，避免 asar 混入跨文件不同步修改。修改结束后再构建，并比较 asar 与正式源码；源码测试通过不能替代发布包解压实测。
- Playwright _electron 对本机发布程序曾连接 inspector 超时；用已启动程序的 Chromium CDP 可验证正式 GUI。临时自动化脚本/截图不属于正式交付，后续可按需要补充正式 GUI 测试。
- Bot 隔离为稳定性设计，不承诺抵抗任意恶意内存/资源消耗。无在线对战、录像、LLM API 接入。
