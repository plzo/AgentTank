export class BotRunner {
  constructor(report = () => {}) { this.report = report; this.groups = []; this.actions = {}; this.closed = false; this.sequence = 0; }
  async start(roster, bots, seed) {
    const groups = new Map();
    for (const tank of roster.filter(t => t.controller === 'bot')) {
      const key = `${tank.team}:${tank.botId}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(tank);
    }
    await Promise.all([...groups.values()].map(tanks => this.createGroup(tanks, bots.find(b => b.id === tanks[0].botId), seed)));
  }
  createGroup(tanks, bot, seed) {
    return new Promise(resolve => {
      if (!bot) { this.report('未找到脚本，坦克将待机'); resolve(); return; }
      const worker = new Worker(new URL('./bot-worker.js', import.meta.url), { type: 'module' });
      const group = { worker, tanks, bot, active: true, resolveInit: resolve, resolveTick: null, timer: null };
      this.groups.push(group);
      const fail = message => {
        if (!group.active) return;
        group.active = false;
        clearTimeout(group.timer);
        worker.terminate();
        for (const tank of tanks) delete this.actions[tank.id];
        this.report(`${bot.name} · ${message}；该脚本的本编队坦克待机`);
        group.resolveInit?.(); group.resolveInit = null;
        group.resolveTick?.(); group.resolveTick = null;
      };
      group.fail = fail;
      worker.onerror = event => { event.preventDefault(); fail(event.message || '脚本运行错误'); };
      worker.onmessage = ({ data }) => {
        if (!group.active || !data) return;
        if (data.type === 'ready' && group.resolveInit) {
          clearTimeout(group.timer); group.resolveInit(); group.resolveInit = null;
        } else if (data.type === 'actions' && group.resolveTick && data.sequence === group.sequence) {
          clearTimeout(group.timer);
          for (const tank of tanks) {
            const a = data.actions?.[tank.id];
            if (a && typeof a === 'object') this.actions[tank.id] = {
              throttle: clamp(a.throttle), turn: clamp(a.turn),
              turretAngle: Number.isFinite(a.turretAngle) ? a.turretAngle : 0, fire: a.fire === true,
            };
          }
          group.resolveTick(); group.resolveTick = null;
        } else if (data.type === 'error') fail(String(data.message).slice(0, 240));
      };
      group.timer = setTimeout(() => fail('初始化超时（3 秒）'), 3000);
      worker.postMessage({ type: 'init', source: bot.source, tanks, seed });
    });
  }
  async tick(game, observe) {
    if (this.closed) return;
    const sequence = ++this.sequence;
    await Promise.all(this.groups.filter(g => g.active).map(group => new Promise(resolve => {
      const observations = group.tanks.filter(t => game.tanks.find(tank => tank.id === t.id)?.alive).map(t => observe(game, t.id));
      if (!observations.length) { resolve(); return; }
      group.resolveTick = resolve; group.sequence = sequence;
      group.timer = setTimeout(() => group.fail('决策超时（250 毫秒）'), 250);
      group.worker.postMessage({ type: 'tick', sequence, observations });
    })));
  }
  get activeCount() { return this.groups.filter(g => g.active).length; }
  close() {
    this.closed = true;
    for (const g of this.groups) {
      clearTimeout(g.timer); g.active = false; g.worker.terminate(); g.resolveInit?.(); g.resolveTick?.();
      g.resolveInit = null; g.resolveTick = null;
    }
    this.groups = []; this.actions = {};
  }
}
function clamp(x) { return Number.isFinite(x) ? Math.max(-1, Math.min(1, x)) : 0; }
