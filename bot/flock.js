/** 蜂群：全队共享目标位置，用队列偏移和队友斥力保持松散编队。 */
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
export default {
  name:'蜂群 · Flock',
  createAgent({id}) {
    const slot=Number(id.split('-').at(-1))||1;
    let stuck=0,lastX=0,lastY=0;
    return {update(o){
      const s=o.self,m=o.teamMemory;
      // Only the first living instance chooses the team focus once per tick.
      if(m.tick!==o.tick){
        const focus=o.enemies.reduce((best,e)=>!best||Math.hypot(e.x-o.map.width/2,e.y-o.map.height/2)<Math.hypot(best.x-o.map.width/2,best.y-o.map.height/2)?e:best,null);
        m.target=focus?.id;m.tick=o.tick;
      }
      const target=o.enemies.find(e=>e.id===m.target)||o.enemies[0];
      if(!target)return{throttle:0,turn:0,turretAngle:s.turretAngle,fire:false};
      const aim=Math.atan2(target.y-s.y,target.x-s.x),dist=Math.hypot(target.x-s.x,target.y-s.y);
      let dx=target.x-s.x,dy=target.y-s.y;
      // Approach different points around the shared focus instead of stacking.
      const offset=(slot%5-2)*45;
      dx+=Math.cos(aim+Math.PI/2)*offset;dy+=Math.sin(aim+Math.PI/2)*offset;
      if(dist<250){dx=-dx*.4;dy=-dy*.4;}
      for(const ally of o.allies){
        const ax=s.x-ally.x,ay=s.y-ally.y,d=Math.hypot(ax,ay)||1;
        if(d<115){dx+=ax/d*(115-d)*7;dy+=ay/d*(115-d)*7;}
      }
      for(const b of o.bullets){
        if(b.ownerId===s.id&&b.bounces===0)continue;
        const rx=s.x-b.x,ry=s.y-b.y,t=(rx*b.vx+ry*b.vy)/(b.vx*b.vx+b.vy*b.vy);
        if(t>0&&t<.65&&Math.hypot(rx-b.vx*t,ry-b.vy*t)<60){
          const side=(rx*(-b.vy)+ry*b.vx)>=0?1:-1;dx+=-b.vy*side;dy+=b.vx*side;
        }
      }
      let heading=Math.atan2(dy,dx);
      const free=a=>{const x=s.x+Math.cos(a)*68,y=s.y+Math.sin(a)*68;return x>26&&y>26&&x<o.map.width-26&&y<o.map.height-26&&!o.map.walls.some(w=>x>w.x-24&&x<w.x+w.w+24&&y>w.y-24&&y<w.y+w.h+24);};
      if(!free(heading))heading+=[.8,-.8,1.6,-1.6,Math.PI].find(a=>free(heading+a))??Math.PI;
      if(Math.hypot(s.x-lastX,s.y-lastY)<.45)stuck++;else stuck=0;lastX=s.x;lastY=s.y;
      const allyInLine=o.allies.some(a=>Math.hypot(a.x-s.x,a.y-s.y)<dist&&Math.abs(wrap(Math.atan2(a.y-s.y,a.x-s.x)-aim))<.18);
      return{throttle:stuck>12?-.8:1,turn:Math.max(-1,Math.min(1,wrap(heading-s.bodyAngle)*3)),turretAngle:aim,fire:!allyInLine&&Math.abs(wrap(aim-s.turretAngle))<.12};
    }};
  },
};
