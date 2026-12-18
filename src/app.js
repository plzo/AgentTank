import { MAPS, RULES, createGame, stepGame, observation } from './core/engine.js';
import { BotRunner } from './bot-runner.js';
import { ArenaRenderer, TEAM_COLORS, TEAM_NAMES, drawMapMini } from './renderer.js';

const $ = id => document.getElementById(id);
const renderer = new ArenaRenderer($('arena'));
let bots = [], teams = [{ id: 'team-1', count: 3, botId: 'sentinel' }, { id: 'team-2', count: 3, botId: 'striker' }];
let mapId = MAPS[0].id, game, runner, paused = false, starting = false, speed = 1, generation = 0, humanId = null;
let accumulator = 0, lastFrame = performance.now(), processing = false, controlTick = 0, seenEvents = new WeakSet();
let nextTeamId = 3;
const keys = new Set(), mouse = { x: 600, y: 400, down: false };
const isTyping = target => ['INPUT', 'SELECT', 'TEXTAREA'].includes(target?.tagName);
function teamIndex(id) { return teams.findIndex(t => t.id === id); }
function teamName(id) { return TEAM_NAMES[teamIndex(id)] || String(id); }
function timeText(seconds) { seconds = Math.max(0, Math.ceil(seconds)); return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`; }
function log(message, type = 'system', team = null) {
  if ($('event-log').querySelector('.empty-log')) $('event-log').textContent = '';
  const item = document.createElement('div'); item.className = `log-item ${type}`;
  if (team) item.style.setProperty('--team', TEAM_COLORS[teamIndex(team)]);
  const time = document.createElement('time'); time.textContent = timeText(game?.elapsed || 0);
  const text = document.createElement('strong'); text.textContent = message;
  item.append(time, text); $('event-log').prepend(item);
  while ($('event-log').children.length > 32) $('event-log').lastElementChild.remove();
}
function error(message) { $('setup-error').textContent = message; }
function refreshTotal() {
  const total = teams.reduce((sum, t) => sum + t.count, 0);
  $('tank-total').textContent = `${total} / 20 辆坦克`;
  $('tank-total').style.color = total > 20 ? '#f4b7a4' : '';
  return total;
}
function renderMaps() {
  $('map-count').textContent = `${MAPS.length} 张地图`;
  $('map-list').textContent = '';
  MAPS.forEach((map, index) => {
    const button = document.createElement('button'); button.className = `map-card${map.id === mapId ? ' active' : ''}`;
    button.title = map.subtitle; button.setAttribute('aria-pressed', String(map.id === mapId));
    const canvas = document.createElement('canvas'); drawMapMini(canvas, map);
    const name = document.createElement('span'); name.textContent = map.name;
    button.append(canvas, name); button.onclick = () => {
      mapId = map.id; renderMaps();
      if (!game || game.preview) preview();
      $('arena-label').textContent = `ARENA ${String(index + 1).padStart(2, '0')}`;
    };
    $('map-list').append(button);
  });
}
function renderTeams() {
  const previousHuman = $('human-team').value;
  $('team-list').textContent = ''; $('human-team').textContent = '';
  teams.forEach((team, index) => {
    const card = document.createElement('div'); card.className = 'team-card'; card.style.setProperty('--team', TEAM_COLORS[index]);
    const header = document.createElement('div'); header.className = 'team-heading';
    const mark = document.createElement('span'); mark.className = 'team-mark';
    const label = document.createElement('span'); label.textContent = `${TEAM_NAMES[index]}编队`;
    header.append(mark, label);
    if (teams.length > 2) {
      const remove = document.createElement('button'); remove.className = 'remove-team'; remove.textContent = '×'; remove.title = '移除此编队';
      remove.onclick = () => { if (live()) { error('请在本局结束后调整编队，或先重新开局。'); return; } teams = teams.filter(t => t !== team); renderTeams(); preview(); };
      header.append(remove);
    }
    const settings = document.createElement('div'); settings.className = 'team-settings';
    const select = document.createElement('select'); select.className = 'bot-select'; select.setAttribute('aria-label', `${TEAM_NAMES[index]}编队脚本`);
    bots.forEach(bot => { const option = document.createElement('option'); option.value = bot.id; option.textContent = bot.name; select.append(option); });
    if (bots.length && !bots.some(b => b.id === team.botId)) team.botId = bots[index % Math.max(1, bots.length)]?.id;
    select.value = team.botId || ''; select.onchange = () => { team.botId = select.value; };
    const count = document.createElement('input'); count.type = 'number'; count.min = 1; count.max = 19; count.value = team.count; count.className = 'count-input'; count.setAttribute('aria-label', `${TEAM_NAMES[index]}编队数量`);
    count.onchange = () => { team.count = Math.max(1, Math.min(19, Math.round(Number(count.value) || 1))); count.value = team.count; refreshTotal(); if (game?.preview && refreshTotal() <= 20) preview(); };
    settings.append(select, count); card.append(header, settings); $('team-list').append(card);
    const option = document.createElement('option'); option.value = team.id; option.textContent = `${TEAM_NAMES[index]}编队`; $('human-team').append(option);
  });
  if (teams.some(t => t.id === previousHuman)) $('human-team').value = previousHuman;
  $('add-team').disabled = teams.length >= 4; refreshTotal();
}
function roster() {
  const result = [];
  teams.forEach((team, i) => {
    for (let n = 0; n < team.count; n++) result.push({
      id: `${team.id}-${n + 1}`, name: `${String.fromCharCode(65 + i)}${n + 1}`,
      team: team.id, botId: team.botId,
      controller: $('human-enabled').checked && $('human-team').value === team.id && n === 0 ? 'human' : 'bot',
    });
  });
  return result;
}
function live() { return game && !game.preview && game.status === 'running'; }
function preview() {
  if (refreshTotal() > 20) return;
  humanId = null;
  game = createGame({ mapId, roster: roster(), seed: Number($('seed').value) || 2048, timeLimit: Number($('time-limit').value) });
  game.preview = true; renderer.reset(teams.map(t => t.id));
  $('arena-name').textContent = game.map.name;
  $('arena-label').textContent = `ARENA ${String(MAPS.findIndex(m => m.id === mapId) + 1).padStart(2, '0')}`;
  updateHUD();
}
async function loadBots() {
  if (live() || starting) { error('脚本在每局开始时加载，请在本局结束后重载。'); return; }
  error('');
  try {
    let result;
    if (window.arenaDesktop) result = await window.arenaDesktop.listBots();
    else {
      const manifest = await fetch('./bot/manifest.json').then(r => { if (!r.ok) throw new Error('无法读取 bot 清单'); return r.json(); });
      const loaded = await Promise.all(manifest.map(async b => ({ ...b, source: await fetch(`./bot/${encodeURIComponent(b.file)}`).then(r => { if (!r.ok) throw new Error(`${b.file} 读取失败`); return r.text(); }) })));
      result = { bots: loaded, folder: 'bot/ · 本机浏览器预览；桌面版可直接打开文件夹', errors: [] };
    }
    bots = result.bots.map(b => ({ ...b, name: builtinNames[b.id] || b.name }));
    $('bot-folder').textContent = result.folder;
    $('bot-status').textContent = `${bots.length} 个 Agent 已就绪`;
    renderTeams(); if (!game || game.preview) preview();
    for (const message of result.errors || []) log(message, 'error');
    if (!bots.length) error('bot 文件夹中没有 .js 脚本。请添加脚本后重载。');
  } catch (e) { error(`加载脚本失败：${e.message}`); $('bot-status').textContent = '脚本加载失败'; }
}
const builtinNames = { sentinel: '哨兵 · Sentinel', striker: '游骑 · Striker', flock: '蜂群 · Flock', bankshot: '折射 · Bankshot' };
function setSetupLocked(locked) {
  for (const element of document.querySelectorAll('.map-card, .bot-select, .count-input, #human-enabled, #human-team, #time-limit, #seed, .remove-team, #reload-bots')) element.disabled = locked;
  $('add-team').disabled = locked || teams.length >= 4;
}
async function startMatch() {
  if (starting) return;
  error(''); if (refreshTotal() > 20) { error('单张地图最多容纳 20 辆坦克，请减少编队数量。'); return; }
  if (teams.some(t => !bots.some(b => b.id === t.botId))) { error('请为每个编队选择有效的 Bot 脚本。'); return; }
  const current = ++generation;
  setSetupLocked(true);
  runner?.close(); starting = true; paused = false; accumulator = 0; controlTick = 0; keys.clear(); mouse.down = false;
  $('start-button').disabled = true; $('start-button').firstElementChild.textContent = '正在部署…';
  $('arena-overlay').classList.add('hidden'); $('event-log').textContent = '';
  try {
    const lineup = roster();
    const seed = Math.max(1, Math.min(999999, Math.round(Number($('seed').value) || 2048))); $('seed').value = seed;
    game = createGame({ mapId, roster: lineup, seed, timeLimit: Number($('time-limit').value) });
    humanId = lineup.find(t => t.controller === 'human')?.id || null;
    document.body.classList.toggle('playing-human', Boolean(humanId)); if (humanId) speed = 1;
    $('speed-button').textContent = `${speed}×`; $('speed-button').disabled = Boolean(humanId);
    renderer.reset(teams.map(t => t.id)); seenEvents = new WeakSet();
    $('arena-name').textContent = game.map.name;
    const thisRunner = new BotRunner(message => log(message, 'error')); runner = thisRunner;
    await thisRunner.start(lineup, bots, seed);
    if (current !== generation) return;
    log(`${game.map.name} · ${lineup.length} 辆坦克已部署 · 随机种子 ${seed}`);
    $('pause-button').disabled = false; $('restart-button').disabled = false; $('end-button').disabled = false;
    $('pause-button').textContent = '暂停'; $('overlay-start').textContent = '再战一局 ↗';
    $('bot-status').textContent = `${runner.activeCount} 个脚本编队运行中`;
    lastFrame = performance.now(); updateHUD();
  } catch (e) { log(`无法开始：${e.message}`, 'error'); error(e.message); runner?.close(); setSetupLocked(false); showOverlay('部署失败', '检查脚本与编队配置，然后重试。', '重新部署 ↗'); }
  finally { if (current === generation) { starting = false; $('start-button').disabled = false; $('start-button').firstElementChild.textContent = '开始新对战'; } }
}
function showOverlay(title, text, button) {
  $('overlay-title').textContent = title; $('overlay-text').textContent = text; $('overlay-start').textContent = button;
  $('arena-overlay').classList.remove('hidden');
}
function togglePause(force = null) {
  if (!live() || starting) return;
  paused = force === null ? !paused : force; keys.clear(); mouse.down = false; accumulator = 0;
  $('pause-button').textContent = paused ? '继续' : '暂停';
  if (paused) showOverlay('战场暂歇。', '比赛时间已冻结。准备好后，继续这场交锋。', '继续对战 ↗');
  else { $('arena-overlay').classList.add('hidden'); lastFrame = performance.now(); }
  updateHUD();
}
function updateHUD() {
  if (!game) return;
  const active = game.tanks.filter(t => t.alive);
  $('round-clock').textContent = timeText(game.timeLimit - game.elapsed);
  $('survivor-count').textContent = `${active.length} / ${game.tanks.length} 存活`;
  const status = game.preview ? '准备就绪' : starting ? '正在部署' : game.status === 'finished' ? '对战结束' : paused ? '已暂停' : '交战中';
  $('match-status').textContent = status; $('arena-state').textContent = status;
  $('match-dot').style.background = paused || game.preview ? '#71846a' : 'var(--accent)';
  $('score-strip').textContent = '';
  teams.forEach((team, i) => {
    const all = game.tanks.filter(t => t.team === team.id), living = all.filter(t => t.alive).length;
    const div = document.createElement('div'); div.className = 'score-team'; div.style.setProperty('--team', TEAM_COLORS[i]);
    const dot = document.createElement('span'); dot.className = 'team-mark';
    const name = document.createElement('span'); name.textContent = `${TEAM_NAMES[i]}编队`;
    const score = document.createElement('b'); score.textContent = `${living}/${all.length}`;
    const kills = document.createElement('small'); kills.textContent = `${all.reduce((n, t) => n + t.kills, 0)} 击毁`;
    div.append(dot, name, score, kills); $('score-strip').append(div);
  });
}
function collectEvents() {
  const fresh = (game.events || []).filter(e => { if (seenEvents.has(e)) return false; seenEvents.add(e); return true; });
  renderer.events(fresh);
  for (const e of fresh) if (e.type === 'kill') {
    const killer = game.tanks.find(t => t.id === e.killerId), victim = game.tanks.find(t => t.id === e.victimId);
    const friendly = killer && victim && killer.team === victim.team;
    log(`${killer?.name || '子弹'} ${friendly ? '误伤' : '击毁'} ${victim?.name || '坦克'}${killer?.id === victim?.id ? '（自身反弹）' : ''}`, '', killer?.team);
  }
}
function finishMatch() {
  runner?.close(); keys.clear(); mouse.down = false; accumulator = 0; setSetupLocked(false); $('end-button').disabled = true;
  const winner = game.winner;
  const title = winner == null || winner === 'draw' ? '势均力敌，本局平局。' : `${teamName(winner)}编队，胜出。`;
  const timedOut = game.elapsed >= game.timeLimit;
  showOverlay(title, `${timedOut ? '时间到，按存活数结算。' : '最后一支编队留在了战场。'} 调整策略，或在同一种子下再次交锋。`, '再战一局 ↗');
  log(title); $('pause-button').disabled = true; $('bot-status').textContent = '本局已结算'; updateHUD();
}
async function advance(frameDt) {
  if (processing || !live() || paused || starting) return;
  processing = true; const current = generation, currentGame = game;
  // Bound catch-up to prevent a background tab from producing a simulation spiral.
  accumulator = Math.min(.2, accumulator + Math.min(frameDt, .1) * speed);
  try {
    while (accumulator >= 1 / 120 && live() && !paused && current === generation) {
      if (controlTick % 4 === 0) await runner.tick(game, observation);
      if (current !== generation || paused || starting) break;
      const actions = { ...runner.actions };
      if (humanId) {
        const human = game.tanks.find(t => t.id === humanId);
        if (human?.alive) actions[humanId] = {
          throttle: Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown')),
          turn: Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft')),
          turretAngle: Math.atan2(mouse.y - human.y, mouse.x - human.x), fire: mouse.down,
        };
      }
      stepGame(game, 1 / 120, actions); controlTick++; accumulator -= 1 / 120; collectEvents();
      if (game.status === 'finished') finishMatch();
    }
  } catch (e) { log(`模拟中止：${e.message}`, 'error'); togglePause(true); }
  finally { processing = false; if (game === currentGame) updateHUD(); }
}
function frame(now) {
  const dt = Math.min(.05, (now - lastFrame) / 1000); lastFrame = now;
  if (game) renderer.draw(game, paused ? 0 : dt, humanId);
  void advance(dt); requestAnimationFrame(frame);
}
$('start-button').onclick = startMatch;
$('overlay-start').onclick = () => paused && live() ? togglePause(false) : startMatch();
$('restart-button').onclick = startMatch;
$('end-button').onclick = () => {
  generation++; runner?.close(); starting = false; paused = false; accumulator = 0; keys.clear(); mouse.down = false; humanId = null;
  setSetupLocked(false); $('pause-button').disabled = true; $('end-button').disabled = true;
  $('start-button').disabled = false; $('start-button').firstElementChild.textContent = '开始对战';
  $('speed-button').disabled = false; preview(); showOverlay('重新部署，改变战局。', '调整地图、脚本或编队数量，准备下一次交锋。', '开始对战 ↗');
};
$('pause-button').onclick = () => togglePause();
$('speed-button').onclick = () => { if (humanId && live()) return; speed = speed === 1 ? 2 : 1; $('speed-button').textContent = `${speed}×`; };
$('add-team').onclick = () => {
  if (live()) { error('请在本局结束后添加编队。'); return; }
  if (teams.length >= 4) return;
  teams.push({ id: `team-${nextTeamId++}`, count: 2, botId: bots[teams.length % Math.max(1, bots.length)]?.id }); renderTeams(); preview();
};
$('reload-bots').onclick = loadBots;
$('open-bots').onclick = () => { if (window.arenaDesktop) window.arenaDesktop.openBotFolder().catch(e => error(e.message)); else log('浏览器预览：请打开项目的 bot 文件夹；桌面版支持自动扫描。'); };
$('help-button').onclick = () => { if (live()) togglePause(true); $('help-dialog').showModal(); };
$('close-help').onclick = () => $('help-dialog').close();
$('time-limit').onchange = () => { if (game?.preview) preview(); };
$('human-enabled').onchange = () => { if (game?.preview) preview(); };
$('human-team').onchange = () => { if (game?.preview) preview(); };
window.addEventListener('keydown', event => {
  if (isTyping(event.target) || $('help-dialog').open) return;
  if (['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(event.code)) event.preventDefault();
  keys.add(event.code);
  if (event.code === 'Space' && !event.repeat) togglePause();
  if (event.code === 'KeyR' && !event.repeat && !starting) startMatch();
});
window.addEventListener('keyup', event => keys.delete(event.code));
window.addEventListener('blur', () => { keys.clear(); mouse.down = false; if (live() && !paused) togglePause(true); });
document.addEventListener('visibilitychange', () => { if (document.hidden && live() && !paused) togglePause(true); });
$('arena').addEventListener('pointermove', event => {
  const rect = $('arena').getBoundingClientRect(), scale = Math.min(rect.width / 1200, rect.height / 800);
  mouse.x = (event.clientX - rect.left - (rect.width - scale * 1200) / 2) / scale;
  mouse.y = (event.clientY - rect.top - (rect.height - scale * 800) / 2) / scale;
});
$('arena').addEventListener('pointerdown', event => { if (event.button === 0 && live() && !paused) { mouse.down = true; $('arena').setPointerCapture(event.pointerId); event.preventDefault(); } });
window.addEventListener('pointerup', () => { mouse.down = false; });
$('arena').addEventListener('pointercancel', () => { mouse.down = false; });
$('arena').addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('beforeunload', () => runner?.close());
renderMaps(); renderTeams(); preview();
loadBots(); requestAnimationFrame(frame);
window.arenaDesktop?.getVersion().then(v => { $('version').textContent = `v${v}`; });
// A deliberately read-only inspector for local smoke tests; no bot or desktop capabilities.
Object.defineProperty(window, 'ricochetInspect', { value: () => ({ status: game?.status, preview: Boolean(game?.preview), paused, starting, elapsed: game?.elapsed, tanks: game?.tanks.map(({ id, x, y, alive, shots, kills }) => ({ id, x, y, alive, shots, kills })), bullets: game?.bullets.length, botGroups: runner?.activeCount || 0 }), writable: false });
