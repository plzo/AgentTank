/** 折射：寻找边界墙的一次反弹射线。演示型策略，不保证每条反弹线都安全。 */
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
function clear(a,b,walls){
  return !walls.some(w=>{
    let lo=0,hi=1;
    for(const [p,d,min,max]of[[a.x,b.x-a.x,w.x-3,w.x+w.w+3],[a.y,b.y-a.y,w.y-3,w.y+w.h+3]]){
      if(Math.abs(d)<1e-8){if(p<min||p>max)return false;}
      else{const u=(min-p)/d,v=(max-p)/d;lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v));}
    }
    return lo<=hi&&hi>=0&&lo<=1;
  });
}
export default{
  name:'折射 · Bankshot',
  createAgent({id}){
    const side=id.charCodeAt(id.length-1)%2?1:-1;
    return{update(o){
      const s=o.self,t=[...o.enemies].sort((a,b)=>Math.hypot(a.x-s.x,a.y-s.y)-Math.hypot(b.x-s.x,b.y-s.y))[0];
      if(!t)return{throttle:0,turn:0,turretAngle:s.turretAngle,fire:false};
      let aim=Math.atan2(t.y-s.y,t.x-s.x),fire=clear(s,t,o.map.walls),bounce=null;
      if(!fire){
        const r=o.rules.bulletRadius,W=o.map.width,H=o.map.height;
        const mirrors=[{x:2*r-t.x,y:t.y,axis:'x',edge:r},{x:2*(W-r)-t.x,y:t.y,axis:'x',edge:W-r},{x:t.x,y:2*r-t.y,axis:'y',edge:r},{x:t.x,y:2*(H-r)-t.y,axis:'y',edge:H-r}];
        for(const m of mirrors){
          const f=(m.edge-s[m.axis])/(m[m.axis]-s[m.axis]);
          if(!(f>0&&f<1))continue;
          const p={x:s.x+(m.x-s.x)*f,y:s.y+(m.y-s.y)*f};
          if(p.x<r||p.y<r||p.x>W-r||p.y>H-r)continue;
          if(clear(s,p,o.map.walls)&&clear(p,t,o.map.walls)){
            aim=Math.atan2(p.y-s.y,p.x-s.x);fire=true;bounce=p;break;
          }
        }
      }
      let heading=Math.atan2(t.y-s.y,t.x-s.x)+side*(bounce?1.4:.4);
      for(const b of o.bullets){
        if(b.ownerId===s.id&&b.bounces===0)continue;
        const dx=s.x-b.x,dy=s.y-b.y,tau=(dx*b.vx+dy*b.vy)/(b.vx*b.vx+b.vy*b.vy);
        if(tau>0&&tau<.7&&Math.hypot(dx-b.vx*tau,dy-b.vy*tau)<60)heading=Math.atan2(b.vy,b.vx)+side*Math.PI/2;
      }
      const ahead={x:s.x+Math.cos(s.bodyAngle)*65,y:s.y+Math.sin(s.bodyAngle)*65};
      const blocked=ahead.x<30||ahead.y<30||ahead.x>o.map.width-30||ahead.y>o.map.height-30||o.map.walls.some(w=>ahead.x>w.x-25&&ahead.x<w.x+w.w+25&&ahead.y>w.y-25&&ahead.y<w.y+w.h+25);
      if(blocked)heading=s.bodyAngle+side*1.7;
      if(o.allies.some(a=>Math.hypot(a.x-s.x,a.y-s.y)<250&&Math.abs(wrap(Math.atan2(a.y-s.y,a.x-s.x)-aim))<.18))fire=false;
      return{throttle:blocked?-.35:1,turn:Math.max(-1,Math.min(1,wrap(heading-s.bodyAngle)*3)),turretAngle:aim,fire:fire&&Math.abs(wrap(aim-s.turretAngle))<.12};
    }};
  },
};
