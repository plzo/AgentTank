/** 哨兵：直射预判、避弹与墙面探测。独立 ES module，无外部依赖。 */
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = a => Math.max(-1, Math.min(1, a));
function clear(a, b, map, margin = 0) {
  for (const w of map.walls) {
    let lo = 0, hi = 1;
    for (const [p, d, min, max] of [[a.x, b.x-a.x, w.x-margin,w.x+w.w+margin],[a.y,b.y-a.y,w.y-margin,w.y+w.h+margin]]) {
      if (Math.abs(d) < 1e-8) { if (p < min || p > max) { lo = 2; break; } }
      else { const t1=(min-p)/d,t2=(max-p)/d; lo=Math.max(lo,Math.min(t1,t2)); hi=Math.min(hi,Math.max(t1,t2)); }
    }
    if (lo <= hi && hi >= 0 && lo <= 1) return false;
  }
  return true;
}
export default {
  name: '哨兵 · Sentinel',
  createAgent({ id }) {
    let last = { x: 0, y: 0 }, stuck = 0, side = id.charCodeAt(id.length - 1) % 2 ? 1 : -1;
    return { update(o) {
      const s=o.self, target=[...o.enemies].sort((a,b)=>Math.hypot(a.x-s.x,a.y-s.y)-Math.hypot(b.x-s.x,b.y-s.y))[0];
      if (!target) return { throttle:0, turn:0, turretAngle:s.turretAngle, fire:false };
      const distance=Math.hypot(target.x-s.x,target.y-s.y);
      const aim=Math.atan2(target.y-s.y,target.x-s.x);
      let desired=aim + (distance<300 ? side*1.15 : 0), throttle=1;
      for (const b of o.bullets) {
        if (b.ownerId === s.id && b.bounces === 0) continue;
        const rx=s.x-b.x,ry=s.y-b.y,t=(rx*b.vx+ry*b.vy)/(b.vx*b.vx+b.vy*b.vy);
        if (t>0 && t<.65 && Math.hypot(rx-b.vx*t,ry-b.vy*t)<55) {
          desired=Math.atan2(b.vy,b.vx)+side*Math.PI/2; break;
        }
      }
      if (Math.hypot(s.x-last.x,s.y-last.y)<.45) stuck++; else stuck=0;
      last={x:s.x,y:s.y};
      const ahead={x:s.x+Math.cos(s.bodyAngle)*72,y:s.y+Math.sin(s.bodyAngle)*72};
      const safe = p => p.x>27&&p.y>27&&p.x<o.map.width-27&&p.y<o.map.height-27&&clear(s,p,o.map,20);
      if (!safe(ahead) || stuck>9) {
        const left={x:s.x+Math.cos(s.bodyAngle+side*1.2)*80,y:s.y+Math.sin(s.bodyAngle+side*1.2)*80};
        if (!safe(left)) side=-side;
        desired=s.bodyAngle+side*1.4; throttle=stuck>12?-.7:.25;
      }
      const turn=clamp(wrap(desired-s.bodyAngle)*3);
      const allyBlocked=o.allies.some(a=>Math.hypot(a.x-s.x,a.y-s.y)<distance&&Math.abs(wrap(Math.atan2(a.y-s.y,a.x-s.x)-aim))<.16);
      return { throttle,turn,turretAngle:aim,fire:!allyBlocked&&clear(s,target,o.map,3)&&Math.abs(wrap(aim-s.turretAngle))<.13 };
    }};
  },
};
