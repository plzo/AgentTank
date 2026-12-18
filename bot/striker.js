/** 游骑：高速游走，预测敌人位移；遇险横切子弹方向。 */
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
export default {
  name:'游骑 · Striker',
  createAgent({id}) {
    let previous={},last={x:0,y:0},stuck=0;
    const side=id.charCodeAt(id.length-1)%2?1:-1;
    return { update(o) {
      const s=o.self,target=[...o.enemies].sort((a,b)=>Math.hypot(a.x-s.x,a.y-s.y)-Math.hypot(b.x-s.x,b.y-s.y))[0];
      let heading=s.bodyAngle,aim=s.turretAngle,throttle=1,fire=false;
      if(target) {
        const old=previous[target.id]||target,dist=Math.hypot(target.x-s.x,target.y-s.y),lead=Math.min(.6,dist/o.rules.bulletSpeed);
        const vx=Math.max(-210,Math.min(210,(target.x-old.x)/o.dt)),vy=Math.max(-210,Math.min(210,(target.y-old.y)/o.dt));
        aim=Math.atan2(target.y+vy*lead-s.y,target.x+vx*lead-s.x);
        heading=Math.atan2(target.y-s.y,target.x-s.x)+(dist<400?side*1.3:side*.2);
        fire=Math.abs(wrap(aim-s.turretAngle))<.18;
      }
      previous=Object.fromEntries(o.enemies.map(t=>[t.id,{x:t.x,y:t.y}]));
      for(const b of o.bullets) {
        if(b.ownerId===s.id&&b.bounces===0)continue;
        const dx=s.x-b.x,dy=s.y-b.y,t=(dx*b.vx+dy*b.vy)/(b.vx*b.vx+b.vy*b.vy);
        if(t>0&&t<.6&&Math.hypot(dx-b.vx*t,dy-b.vy*t)<65) heading=Math.atan2(b.vy,b.vx)+side*Math.PI/2;
      }
      const free=a=> {
        const x=s.x+Math.cos(a)*85,y=s.y+Math.sin(a)*85;
        return x>30&&y>30&&x<o.map.width-30&&y<o.map.height-30&&!o.map.walls.some(w=>x>w.x-24&&x<w.x+w.w+24&&y>w.y-24&&y<w.y+w.h+24);
      };
      if(!free(heading)) {
        const options=[side*.7,-side*.7,side*1.4,-side*1.4,Math.PI];
        heading+=options.find(a=>free(heading+a))??Math.PI;
      }
      if(Math.hypot(s.x-last.x,s.y-last.y)<.5)stuck++;else stuck=0;
      last={x:s.x,y:s.y};
      if(stuck>10){throttle=-1;heading=s.bodyAngle+side;}
      if(o.allies.some(a=>Math.abs(wrap(Math.atan2(a.y-s.y,a.x-s.x)-aim))<.15&&Math.hypot(a.x-s.x,a.y-s.y)<200))fire=false;
      return{throttle,turn:Math.max(-1,Math.min(1,wrap(heading-s.bodyAngle)*3)),turretAngle:aim,fire};
    }};
  },
};
