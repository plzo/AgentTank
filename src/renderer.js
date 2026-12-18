export const TEAM_COLORS = ['#d8eb9e', '#edb47b', '#8dcbd0', '#c5a5e6'];
export const TEAM_NAMES = ['苔原', '余烬', '潮汐', '暮光'];
const TAU = Math.PI * 2;
function rounded(ctx, x, y, w, h, r = 4) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
export function drawMapMini(canvas, map) {
  canvas.width = 150; canvas.height = 100;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#172019'; ctx.fillRect(0, 0, 150, 100);
  ctx.scale(150 / map.width, 100 / map.height);
  ctx.fillStyle = '#6c7d5e';
  for (const w of map.walls) ctx.fillRect(w.x, w.y, w.w, w.h);
  ctx.strokeStyle = '#485a3e'; ctx.lineWidth = 8; ctx.strokeRect(10, 10, map.width - 20, map.height - 20);
}
export class ArenaRenderer {
  constructor(canvas) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d', { alpha: false });
    this.effects = []; this.trails = []; this.lastTime = 0; this.teams = []; this.lastEventTick = -1;
    this.canvas.width = 1200; this.canvas.height = 800;
  }
  reset(teams) { this.teams = teams; this.effects = []; this.trails = []; this.lastEventTick = -1; }
  color(team) { return TEAM_COLORS[this.teams.indexOf(team) % TEAM_COLORS.length] || TEAM_COLORS[0]; }
  events(events) {
    for (const e of events) {
      if (e.type === 'kill') this.effects.push({ ...e, age: 0, kind: 'explosion' });
      if (e.type === 'bounce') this.effects.push({ ...e, age: 0, kind: 'spark' });
      if (e.type === 'shot') this.effects.push({ ...e, age: 0, kind: 'flash' });
    }
    if (this.effects.length > 150) this.effects.splice(0, this.effects.length - 150);
  }
  draw(game, realDt = 1 / 60, humanId = null) {
    const c = this.ctx, map = game.map, width = map.width, height = map.height;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#18231c'; c.fillRect(0, 0, width, height);
    c.strokeStyle = '#27332a'; c.lineWidth = .7;
    c.beginPath();
    for (let x = 0; x < width; x += 40) { c.moveTo(x, 0); c.lineTo(x, height); }
    for (let y = 0; y < height; y += 40) { c.moveTo(0, y); c.lineTo(width, y); }
    c.stroke();
    c.fillStyle = '#43543c';
    for (let x = 80; x < width; x += 160) for (let y = 80; y < height; y += 160) {
      c.fillRect(x - 3, y, 7, 1); c.fillRect(x, y - 3, 1, 7);
    }
    // Subtle deployment markers; they are paint, not physical obstacles.
    const marks = [[70, 70], [width - 70, height - 70], [width - 70, 70], [70, height - 70]];
    marks.forEach(([x, y], i) => {
      c.strokeStyle = `${TEAM_COLORS[i]}27`; c.lineWidth = 1; c.setLineDash([4, 7]);
      c.beginPath(); c.arc(x, y, 36, 0, TAU); c.stroke(); c.setLineDash([]);
      c.fillStyle = `${TEAM_COLORS[i]}55`; c.font = '10px Consolas, monospace'; c.textAlign = 'center'; c.fillText(`0${i + 1}`, x, y + 4);
    });
    for (const wall of map.walls) this.wall(c, wall);
    c.strokeStyle = '#617453'; c.lineWidth = 8; c.strokeRect(4, 4, width - 8, height - 8);
    c.strokeStyle = '#3c4f36'; c.lineWidth = 1; c.strokeRect(13, 13, width - 26, height - 26);
    for (const tank of game.tanks) if (!tank.alive) this.wreck(c, tank);
    for (const b of game.bullets) this.bullet(c, b);
    for (const tank of game.tanks) if (tank.alive) this.tank(c, tank, tank.id === humanId);
    for (const effect of this.effects) {
      effect.age += realDt;
      const p = Math.max(0, 1 - effect.age / (effect.kind === 'explosion' ? .7 : .2));
      if (p <= 0) continue;
      c.save(); c.translate(effect.x || 0, effect.y || 0); c.globalAlpha = p;
      if (effect.kind === 'explosion') {
        c.strokeStyle = '#e9c68d'; c.lineWidth = p * 3;
        c.beginPath(); c.arc(0, 0, 12 + (1 - p) * 44, 0, TAU); c.stroke();
        c.fillStyle = '#eab77a';
        for (let n = 0; n < 12; n++) {
          const angle = n * 2.39996, distance = (1 - p) * (30 + (n % 3) * 14);
          c.fillRect(Math.cos(angle) * distance, Math.sin(angle) * distance, 3 * p + 1, 3 * p + 1);
        }
      } else {
        c.fillStyle = effect.kind === 'spark' ? '#fbdb9a' : '#f0eed0';
        c.beginPath(); c.arc(0, 0, p * 7, 0, TAU); c.fill();
      }
      c.restore();
    }
    this.effects = this.effects.filter(e => e.age < (e.kind === 'explosion' ? .7 : .2));
  }
  wall(c, w) {
    c.fillStyle = '#0b130e80'; rounded(c, w.x + 4, w.y + 6, w.w, w.h, 3); c.fill();
    c.fillStyle = '#344431'; rounded(c, w.x, w.y, w.w, w.h, 3); c.fill();
    c.strokeStyle = '#60704d'; c.lineWidth = 1; c.stroke();
    c.strokeStyle = '#78865a'; c.beginPath(); c.moveTo(w.x + 3, w.y + 1.5); c.lineTo(w.x + w.w - 3, w.y + 1.5); c.stroke();
    c.save(); c.beginPath(); c.rect(w.x + 2, w.y + 2, w.w - 4, w.h - 4); c.clip();
    c.strokeStyle = '#1f2d2170'; c.lineWidth = 1;
    const vertical = w.h > w.w;
    for (let n = 32; n < Math.max(w.w, w.h); n += 38) {
      c.beginPath();
      if (vertical) { c.moveTo(w.x + 2, w.y + n); c.lineTo(w.x + w.w - 2, w.y + n); }
      else { c.moveTo(w.x + n, w.y + 2); c.lineTo(w.x + n, w.y + w.h - 2); }
      c.stroke();
    }
    c.restore();
  }
  tank(c, t, human) {
    const color = this.color(t.team);
    c.save(); c.translate(t.x, t.y);
    if (human) {
      c.strokeStyle = `${color}a0`; c.lineWidth = 1.5; c.setLineDash([5, 4]);
      c.beginPath(); c.arc(0, 0, 27, 0, TAU); c.stroke(); c.setLineDash([]);
      c.fillStyle = color; c.font = '9px Segoe UI'; c.textAlign = 'center'; c.fillText('YOU', 0, -34);
    }
    c.save(); c.rotate(t.bodyAngle);
    c.fillStyle = '#07110b88'; rounded(c, -15, -13 + 3, 32, 28, 5); c.fill();
    for (const y of [-16, 10]) {
      c.fillStyle = '#101a13'; rounded(c, -17, y, 34, 7, 2); c.fill();
      c.strokeStyle = `${color}66`; c.lineWidth = 1;
      for (let x = -14; x < 16; x += 6) { c.beginPath(); c.moveTo(x, y + 1); c.lineTo(x, y + 6); c.stroke(); }
    }
    c.fillStyle = color; rounded(c, -14, -10, 29, 21, 3); c.fill();
    c.fillStyle = '#16231955'; c.fillRect(-10, -7, 7, 15); c.fillRect(6, -7, 5, 15);
    c.strokeStyle = '#16231999'; c.lineWidth = 1; c.strokeRect(-11, -8, 23, 17);
    c.restore();
    c.save(); c.rotate(t.turretAngle);
    c.fillStyle = '#0b150e'; c.fillRect(0, -4, 28, 8);
    c.fillStyle = color; c.fillRect(3, -2.5, 25, 5);
    c.fillStyle = '#101a14'; c.fillRect(25, -3.5, 5, 7);
    c.fillStyle = color; rounded(c, -9, -8, 20, 17, 5); c.fill();
    c.strokeStyle = '#1d2b1d'; c.lineWidth = 1.5; c.stroke();
    c.fillStyle = '#263925'; c.beginPath(); c.arc(-1, 0, 4, 0, TAU); c.fill();
    c.restore();
    c.font = '9px Consolas, monospace'; c.textAlign = 'center'; c.fillStyle = `${color}bb`;
    c.fillText(t.name || t.id, 0, 31);
    c.restore();
  }
  wreck(c, t) {
    c.save(); c.translate(t.x, t.y); c.rotate(t.bodyAngle); c.globalAlpha = .65;
    c.fillStyle = '#0c160e'; rounded(c, -17, -14, 34, 28, 4); c.fill();
    c.strokeStyle = '#4b4e38'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(-11, -8); c.lineTo(10, 8); c.moveTo(10, -8); c.lineTo(-11, 8); c.stroke(); c.restore();
  }
  bullet(c, b) {
    const color = this.color(b.team), vx = b.vx ?? 0, vy = b.vy ?? 0, speed = Math.hypot(vx, vy) || 1;
    c.strokeStyle = `${color}88`; c.lineWidth = 2;
    c.beginPath(); c.moveTo(b.x, b.y); c.lineTo(b.x - vx / speed * 14, b.y - vy / speed * 14); c.stroke();
    c.fillStyle = '#f3efc9'; c.beginPath(); c.arc(b.x, b.y, 3, 0, TAU); c.fill();
    if (b.bounces > 0) { c.strokeStyle = `${color}66`; c.lineWidth = 1; c.beginPath(); c.arc(b.x, b.y, 5, 0, TAU); c.stroke(); }
  }
}
