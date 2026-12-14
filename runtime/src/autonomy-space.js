// Metres above an anchor-local floor. +Z is forward; yaw is a right-handed
// rotation about +Y. These solids are for navigation, never image occlusion.
export const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z)
export const validPoint = p => !!p && Number.isFinite(p.x) && Number.isFinite(p.z)
export const radius = a => {
  const height=Number.isFinite(a.height)&&a.height>0?a.height:1.6
  const scale=Number.isFinite(a.radiusScale)&&a.radiusScale>0?a.radiusScale:(a.species==='dragon' ? .26 : .165)
  return Math.max(.025,height*scale)
}
const epsilon=1e-6
const mix=(a,b,t)=>({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t})
const forward=(box,d)=>({x:box.x+box.sin*d,z:box.z+box.cos*d})

export function geometry(boxes=[]) {
  const floors=[], solids=[]
  for(const b of boxes){
    if(!validPoint(b)||!(b.w>0 && b.d>0)||
       ![b.w,b.d,b.y??0,b.h??0,b.yaw??0].every(Number.isFinite)) continue
    const box={...b,y:b.y??0,yaw:b.yaw??0,cos:Math.cos(b.yaw||0),sin:Math.sin(b.yaw||0)}
    if(b.kind==='floor'){
      if(Math.abs(box.y)<=.081) floors.push(box)
    } else if(b.h>0 && box.y+b.h>.015) solids.push(box)
  }
  return {floors,solids}
}

// Clip a swept horizontal segment to an oriented rectangle. Grow solids by
// the body radius (conservative at corners), shrink floors by the same amount.
function interval(a,b,box,margin) {
  const hw=box.w*.5+margin, hd=box.d*.5+margin
  if(hw<0||hd<0) return null
  const x=a.x-box.x,z=a.z-box.z, dx=b.x-a.x,dz=b.z-a.z
  const u=x*box.cos-z*box.sin, v=x*box.sin+z*box.cos
  const du=dx*box.cos-dz*box.sin,dv=dx*box.sin+dz*box.cos
  let lo=0,hi=1
  if(Math.abs(du)<epsilon){if(Math.abs(u)>hw)return null}
  else{
    const t=-u/du,r=hw/Math.abs(du)
    lo=Math.max(lo,t-r);hi=Math.min(hi,t+r)
  }
  if(lo>hi)return null
  if(Math.abs(dv)<epsilon){if(Math.abs(v)>hd)return null}
  else{
    const t=-v/dv,r=hd/Math.abs(dv)
    lo=Math.max(lo,t-r);hi=Math.min(hi,t+r)
  }
  return lo<=hi ? [lo,hi] : null
}

// A destination inside a recognised floor is insufficient: check every point
// along the way, including gaps between two disconnected patches.
function supported(a,b,floors,r) {
  const spans=[]
  for(const floor of floors){
    const hit=interval(a,b,floor,-r)
    if(hit){
      if(hit[0]===0 && hit[1]===1)return 1
      spans.push(hit)
    }
  }
  let end=0
  for(const [lo,hi] of spans.sort((x,y)=>x[0]-y[0])){
    if(lo>end+epsilon)break
    end=Math.max(end,hi)
  }
  return end
}

// A newly scanned wall can overlap an already placed character. Allow
// retreat only along an outward normal of its nearest face. Crossing the
// centreline, walking deeper or remaining inside are never valid routes.
function escaping(a,b,box,r){
  const x=a.x-box.x,z=a.z-box.z,dx=b.x-a.x,dz=b.z-a.z
  const u=x*box.cos-z*box.sin,v=x*box.sin+z*box.cos
  const du=dx*box.cos-dz*box.sin,dv=dx*box.sin+dz*box.cos
  const side=box.w*.5+r-Math.abs(u),front=box.d*.5+r-Math.abs(v)
  return (side<=front && Math.abs(du)>epsilon && u*du>=0)||
    (front<=side && Math.abs(dv)>epsilon && v*dv>=0)
}

function circleHit(a,b,other,r) {
  const x=a.x-other.x,z=a.z-other.z,dx=b.x-a.x,dz=b.z-a.z
  const c=x*x+z*z-r*r, dot=x*dx+z*dz
  // If the user steps into the actor, allow only motion away from them.
  if(dot>=0)return 1
  if(c<0)return 0
  const speed2=dx*dx+dz*dz, disc=dot*dot-speed2*c
  return disc<=0 ? 1 : Math.max(0,(Math.sqrt(disc)+dot)/-speed2)
}

export function navigation(from,options={}) {
  const {actors=[],user,split=false,requireFloor=false}=options
  const {floors,solids}=options.geometry || geometry(options.boxes)
  const r=radius(from),h=from.height||1.6
  const obstacles=solids.filter(s=>s.y<h+.035 && s!==options.seat)
  const circles=[]
  if(validPoint(user))circles.push([user, r+(split?.62:.36)])
  for(const p of actors){
    if(validPoint(p)&&p!==from&&(from.id==null||p.id!==from.id))
      circles.push([p,r+radius(p)+.03])
  }
  function fraction(a,b){
    let end=requireFloor?supported(a,b,floors,r):1
    for(const s of obstacles){
      const hit=interval(a,b,s,r)
      if(hit&&!(hit[0]===0 && escaping(a,b,s,r)))end=Math.min(end,hit[0])
      if(end===0)return 0
    }
    for(const [p,clearance] of circles)end=Math.min(end,circleHit(a,b,p,clearance))
    return end
  }
  function free(p){
    return validPoint(p)&&fraction(p,p)===1&&circles.every(([q,d])=>distance(p,q)>=d)
  }
  function move(a,b){
    const yaw=Number.isFinite(b?.yaw)?b.yaw:(Number.isFinite(a.yaw)?a.yaw:0)
    if(!validPoint(a)||!validPoint(b))return {x:a.x,z:a.z,yaw,blocked:true}
    const t=fraction(a,b)
    const blocked=t<1
    const safe=blocked?Math.max(0,t-.002/Math.max(epsilon,distance(a,b))):1
    return {...mix(a,b,safe),yaw,blocked}
  }
  return {free,move,fraction}
}

// Manual locomotion may retain its pre-existing behaviour when no floor was
// scanned. Autonomy always sets requireFloor and rechecks every rendered step.
export function moveSafely(from,to,options={}){
  return navigation(from,options).move(from,to)
}

// Fixed-budget A* with swept edges, including diagonals. No random retry or
// fallback straight through an obstacle when a path cannot be found.
const edges=[[-1,0],[0,-1],[1,0],[0,1],[1,1],[-1,-1],[-1,1],[1,-1]]
export function planPath(from,to,options={}){
  const nav=navigation(from,{requireFloor:true,...options})
  if(!nav.free(from)||!nav.free(to))return []
  if(nav.fraction(from,to)===1)return [to]
  const cell=Math.max(.065,Math.min(.24,radius(from)*.78))
  const maxNodes=360
  if(distance(from,to)>cell*maxNodes)return []
  const open=[],best=new Map()
  function add(i,j,g,parent){
    const key=i*2048+j
    if((best.get(key)??Infinity)<=g+epsilon)return
    const x=from.x+i*cell,z=from.z+j*cell
    const p={x,z,i,j,g,key,parent,f:g+Math.hypot(to.x-x,to.z-z)}
    if(parent&&nav.fraction(parent,p)<1)return
    best.set(key,g)
    // Binary insertion in descending order allows O(1) removal of minimum.
    let l=0,h=open.length
    while(l<h){
      const m=(l+h)>>1
      if(open[m].f>p.f)l=m+1
      else h=m
    }
    open.splice(l,0,p)
  }
  add(0,0,0,null)
  for(let k=0;open.length && k<maxNodes;k++){
    const p=open.pop()
    if(p.g>best.get(p.key))continue
    if(nav.fraction(p,to)===1){
      const chain=[to],path=[]
      for(let q=p;q.parent;q=q.parent)chain.push({x:q.x,z:q.z})
      let prev=from
      while(chain.length){
        let next=chain.pop()
        while(chain.length&&nav.fraction(prev,chain.at(-1))===1)next=chain.pop()
        path.push(next)
        prev=next
      }
      return path
    }
    for(const [dx,dz] of edges)add(p.i+dx,p.j+dz,p.g+cell*(dx&&dz?Math.SQRT2:1),p)
  }
  return []
}

// Approach only from the open front. Do not treat every detected plane as a
// chair. Sit backwards from the standing waypoint, ignoring only that cushion.
export function seatTarget(actor,box,world,side=0){
  const top=box.y+box.h, h=actor.height
  if(box.kind!=='seat'||top<h*.17||top>h*.38||box.w<radius(actor)*2||box.d<h*.17)return null
  const shift=Math.sign(side)*Math.min(box.w*.5-radius(actor),box.w*.26)
  const base={...box,x:box.x+shift*box.cos,z:box.z-shift*box.sin}
  const approach=forward(base,box.d*.5+radius(actor)+.04)
  const pelvis=forward(base,box.d*.5-.11*h)
  const nav=navigation(actor,{...world,seat:box})
  if(!nav.free(approach)||!nav.free(pelvis)||nav.fraction(approach,pelvis)<1)return null
  return {approach,pelvis,top,yaw:box.yaw,box}
}

// User-directed seated placement is not autonomous walking: require a
// confirmed seat and a clear body envelope, but allow an unscanned floor.
export function seatPlacement(actor,box,{boxes=[],actors=[],user,side=0,split=false}={}){
  if(!box?.manual||!Number.isFinite(actor?.height)||actor.height<=0||!Number.isFinite(side))return null
  const cushion=geometry([box]).solids[0]
  if(!cushion)return null
  const spatial=geometry(boxes.filter(b=>!(b===box||b?.kind==='seat'&&b.manual&&
    b.x===box.x&&b.z===box.z&&b.w===box.w&&b.d===box.d&&
    b.h===box.h&&(b.y??0)===(box.y??0)&&(b.yaw??0)===(box.yaw??0))))
  const seat=seatTarget(actor,cushion,{geometry:spatial,user,actors,split},side)
  return seat?{...seat.pelvis,yaw:seat.yaw,seat:seat.top}:null
}
