// Bot code only executes here: never in the UI or Electron main process.
const send = globalThis.postMessage.bind(globalThis);
const loadModule = (url) => import(url);
const makeURL = URL.createObjectURL.bind(URL);
const revokeURL = URL.revokeObjectURL.bind(URL);
const receive = globalThis.addEventListener.bind(globalThis);
for (const key of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Worker', 'SharedWorker', 'BroadcastChannel', 'indexedDB', 'caches', 'importScripts', 'navigator', 'postMessage', 'close']) {
  try { Object.defineProperty(globalThis, key, { value: undefined, configurable: false, writable: false }); } catch { /* Unsupported browser feature. */ }
}
let agents = new Map();
let memory = {};
const number = (x, fallback = 0) => typeof x === 'number' && Number.isFinite(x) ? x : fallback;
function sanitizeAction(action) {
  if (!action || typeof action !== 'object' || typeof action.then === 'function') throw new Error('update 必须同步返回动作对象');
  return {
    throttle: Math.max(-1, Math.min(1, number(action.throttle))),
    turn: Math.max(-1, Math.min(1, number(action.turn))),
    turretAngle: number(action.turretAngle),
    fire: action.fire === true,
  };
}
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}
async function handle(event) {
  const message = event.data;
  try {
    if (message.type === 'init') {
      const url = makeURL(new Blob([message.source], { type: 'text/javascript' }));
      let module;
      try { module = await loadModule(url); } finally { revokeURL(url); }
      const bot = module.default;
      if (!bot || typeof bot.createAgent !== 'function') throw new Error('需要 default export 对象及 createAgent 函数');
      for (const tank of message.tanks) {
        const instance = bot.createAgent(freeze({ id: tank.id, team: tank.team, seed: message.seed }));
        if (!instance || typeof instance.update !== 'function') throw new Error('createAgent 必须返回 { update(observation) }');
        agents.set(tank.id, instance);
      }
      send({ type: 'ready' });
    } else if (message.type === 'tick') {
      const actions = {};
      for (const observation of message.observations) {
        const agent = agents.get(observation.self.id);
        if (!agent) continue;
        freeze(observation);
        actions[observation.self.id] = sanitizeAction(agent.update({ ...observation, teamMemory: memory }));
      }
      // Memory is deliberately small, serializable and private to this script/team.
      const encoded = JSON.stringify(memory);
      if (encoded.length > 16384) throw new Error('teamMemory 超出 16 KiB 限制');
      memory = JSON.parse(encoded);
      send({ type: 'actions', sequence: message.sequence, actions });
    }
  } catch (error) {
    send({ type: 'error', message: String(error?.message || error).slice(0, 240) });
  }
}
// Register before the module is loaded; scripts cannot replace our receive handler.
receive('message', handle);
Object.defineProperty(globalThis, 'onmessage', { value: null, writable: false, configurable: false });
