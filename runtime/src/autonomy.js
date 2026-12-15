// Decision making is independent of the renderer and the model skeleton.
// Utility scores choose an intent infrequently. A small interruptible state
// machine owns the route, timed gestures and the contact phases of a sit.
// A behaviour tree would duplicate movement guards across these short tasks.
import { distance, validPoint, radius, geometry, navigation, planPath, seatTarget } from './autonomy-space.js'
export { moveSafely, planPath, seatPlacement } from './autonomy-space.js'

const clamp=(x,l,h)=>Math.min(h,Math.max(l,x))
const ease=t=>t*t*(3-2*t)
const angle=(a,b)=>Math.atan2(b.x-a.x,b.z-a.z)
const delta=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a))
const turn=(a,b,dt)=>a+clamp(delta(a,b),-dt*2.65,dt*2.65)
const eyes=p=>({x:p.x,y:Number.isFinite(p.y)?p.y:(p.height||1.6)*.88,z:p.z})
const profiles={
  calm:    {rest:1.25, greet:.49, sit:1.52, wander:.45, social:.52, follow:.9,  item:1.5},
  curious: {rest:.59,  greet:.75, sit:1,    wander:1.2, social:.74, follow:1.1, item:2.5},
  social:  {rest:.55,  greet:1.1, sit:.91,  wander:.62, social:1.2, follow:1.3, item:1.9}
}
// Alternative skeletons may supply a smaller set via actor.actions, e.g.
// ['idle','walk']. Never select a contact gesture on the user's behalf.
const species={
  human:{greet:'wave',social:'bow',item:'clap',sit:true},
  mascot:{greet:'cheer',social:'wave',item:'cheer',sit:false},
  dragon:{greet:'bow',social:'bow',item:'idle',sit:false}
}
function initial(id,seed){
  let s=seed|0
  for(const c of String(id))s=Math.imul(s^c.charCodeAt(0),16777619)
  function random(){s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296}
  return {random,clock:0,until:.3+random()*1.35,phase:'rest',elapsed:0,
    action:'idle',time:random()*2,distance:0,speed:0,ready:{},last:null,pose:null}
}
function enter(state,phase,duration){
  state.phase=phase
  state.until=state.clock+duration
  state.elapsed=0
}
function rest(s,duration=.9){
  enter(s,'rest',duration)
  s.route=null
  s.chair=null
  s.speed=0
  s.peer=null
}

function choose(s,a,w,canWalk,canPlan){
  const rig=species[a.species]||species.human
  const personality=profiles[a.personality]||profiles.calm
  const choices=[]
  const add=(kind,weight=1,target=null)=>{
    if((s.ready[kind]||0)>s.clock)return
    const score=personality[kind]*weight*(.68+s.random()*.64)*(s.last===kind?.5:1)
    choices.push({kind,score,target})
  }
  const near=validPoint(w.user)?distance(w.user,a):Infinity
  const r=radius(a)
  add('rest')
  if(near<4.5 && near>r+.35)add('greet')
  if(validPoint(w.item)&&distance(a,w.item)<Math.max(.85,2*a.height))add('item')
  const peer=w.actors.filter(p=>p.id!==a.id&&distance(p,a)<Math.max(.7,1.6*a.height))
    .sort((u,v)=>distance(u,a)-distance(v,a))[0]
  if(peer)add('social',1,peer)
  if(canWalk && canPlan && (!a.actions||a.actions.includes('walk'))){
    const desired=r+Math.max(.58,.53*a.height)
    if(near>desired+.46 && near<6){
      // Stand off by a personal radius. Keep the last tracked user as a
      // reference, and re-plan at low frequency while following.
      const t=1-desired/near
      add('follow',1.4,{x:a.x+(w.user.x-a.x)*t,z:a.z+(w.user.z-a.z)*t})
    }
    if(rig.sit&&(!a.actions||a.actions.includes('sit'))){
      const seats=w.geometry.solids.filter(b=>b.kind==='seat'&&(b.manual||b.confirmed))
        .map(b=>seatTarget(a,b,w)).filter(t=>t&&distance(t.approach,a)<3.5)
        .sort((u,v)=>distance(a,u.approach)-distance(a,v.approach))
      if(seats.length)add('sit',1.55,seats[0])
    }
    const theta=s.random()*Math.PI*2
    const d=clamp(a.height*(.45+s.random()*.55),.12,1.1)
    const goal={x:a.x+Math.sin(theta)*d,z:a.z+Math.cos(theta)*d}
    if(distance(goal,w.user)<Math.max(3.5,near))add('wander',1,goal)
  }
  const {kind,target}=choices.sort((x,y)=>y.score-x.score)[0]
  s.last=kind
  s.peer=null
  if(kind==='rest'){rest(s,1.45+s.random()*2.4);return false}
  s.ready[kind]=s.clock+({item:8,social:10,greet:12,sit:22,follow:1,wander:6})[kind]+s.random()*2
  if(target && kind!=='social'){
    const path=planPath(a,target.approach||target,w)
    if(!path.length){rest(s,1.1);return true}
    s.route=path
    s.userOrigin=eyes(w.user)
    s.chair=kind==='sit'?target:null
    enter(s,'travel',clamp(distance(a,target.approach||target)/a.height*4+4,5,15))
    return true
  }
  if(kind==='social')s.peer=target.id
  s.gesture=kind==='item'&&w.item.kind==='drink'&&rig.sit?'cheer':rig[kind]
  enter(s,kind,kind==='item'?2:2.35)
  return false
}

// A chair remains an obstacle to all other actors, including another actor
// simultaneously choosing it. Only the selected cushion can be entered and
// only from its known front. Re-check the body path on both sit and stand.
function matchingSeat(s,a,w){
  const b=s.chair.box
  const current=w.geometry.solids.find(p=>p.kind==='seat'&&(p.manual||p.confirmed)&&
    distance(b,p)<.015&&Math.abs(delta(b.yaw,p.yaw))<.02&&Math.abs(p.w-b.w)<.02&&
    Math.abs(p.d-b.d)<.02&&Math.abs(p.y+p.h-s.chair.top)<.02)
  return current&&seatTarget(a,current,w)
}

function advance(s,a,w,mode,canPlan){
  const dt=w.dt
  if(!w.tracking){
    // Freeze the last pose and invalidate walking when tracking is interrupted.
    if(s.phase==='travel')rest(s)
    return {pose:{...(s.pose||{action:'idle',time:s.time,distance:0,seat:0,expression:'neutral'}),
      x:a.x,z:a.z,yaw:a.yaw,gaze:null,reason:'tracking'}}
  }
  let {x,z,yaw}=a, action='idle',seat=0,gaze=validPoint(w.user)?eyes(w.user):null,planned=false
  const moving=mode==='full'&&w.trusted&&!w.split&&gaze&&w.geometry.floors.length>0
  s.clock+=dt
  s.elapsed+=dt
  if(s.phase==='travel'&&(!moving||s.clock>=s.until||
    (s.last==='follow'&&s.elapsed>.55&&distance(s.userOrigin,w.user)>.34)))rest(s,.4)
  if(s.phase==='turn'&&!moving)rest(s)
  if(s.phase==='item'&&!validPoint(w.item))rest(s)
  if(['rest','social','greet','item'].includes(s.phase)&&s.clock>=s.until){
    if(s.phase==='rest')planned=choose(s,a,w,moving,canPlan)
    else rest(s,1.15+s.random()*.9)
  }

  if(s.phase==='travel'){
    const target=s.route[0],dist=distance(a,target)
    if(dist<.012){
      s.route.shift()
      if(!s.route.length){
        if(s.chair)enter(s,'turn',3)
        else rest(s,.7)
      }
    } else {
      const desired=angle(a,target)
      yaw=turn(yaw,desired,dt)
      const speed=Math.min(a.height*.53,1.18)
      s.speed=Math.min(speed,s.speed+dt*speed*2.1)
      const step=Math.min(dist,s.speed*dt*Math.max(0,Math.cos(delta(yaw,desired))))
      const next={x:x+step*Math.sin(desired),z:z+step*Math.cos(desired)}
      const out=navigation(a,w).move(a,next)
      x=out.x;z=out.z
      const actual=distance(a,out)
      if(actual>1e-5){
        action='walk'
        s.distance+=actual/a.height
      }
      gaze=null
      if(out.blocked)rest(s,.8)
    }
  }
  if(s.phase==='turn'){
    if(!matchingSeat(s,a,w))rest(s)
    else {
      yaw=turn(yaw,s.chair.yaw,dt)
      if(Math.abs(delta(yaw,s.chair.yaw))<.02)enter(s,'sit',6+s.random()*6)
    }
  }
  if(s.phase==='sit'||s.phase==='stand'){
    const down=s.phase==='sit'
    const t=ease(clamp(s.elapsed/.64,0,1))
    const chair=moving&&matchingSeat(s,a,w)
    if(chair){
      const u=down?t:1-t
      x=chair.approach.x+(chair.pelvis.x-chair.approach.x)*u
      z=chair.approach.z+(chair.pelvis.z-chair.approach.z)*u
      yaw=chair.yaw
      if(down&&s.clock>=s.until)enter(s,'stand',.64)
      if(!down&&t===1)rest(s)
    } else {
      // No safe route to stand. Keep contact rather than stepping blindly.
      s.elapsed-=dt
      s.until+=dt
    }
    action=down?'sit':'idle'
    seat=down?s.chair.top:0
  }
  if(s.phase==='social'||s.phase==='greet'||s.phase==='item'){
    const target=s.phase==='social'?w.actors.find(p=>p.id===s.peer):s.phase==='item'?w.item:w.user
    if(validPoint(target)){
      gaze=eyes(target)
      action=s.gesture
    } else rest(s)
  }
  if(gaze&&mode==='full'&&!w.split&&!s.chair&&s.phase!=='travel'&&distance(a,gaze)>.12){
    yaw=turn(yaw,angle(a,gaze),dt*.56)
  }
  if(a.actions&&!a.actions.includes(action))action='idle'
  if(action!==s.action){s.action=action;s.time=0}
  else s.time+=dt
  const expression=['social','greet','item'].includes(s.phase)?'happy':'neutral'
  s.pose={x,z,yaw,action,time:s.time,distance:s.distance,seat,gaze,expression,
    reason:s.phase==='travel'?s.last:s.phase}
  return {pose:s.pose,planned}
}

export function createAutonomy({seed=1}={}){
  const states=new Map()
  function reset(id){
    if(id==null)states.clear()
    else states.delete(id)
  }
  function step({dt=0,mode='manual',actors=[],user,item,boxes=[],trusted=false,tracking=false,split=false}={}){
    const poses=actors.map((a,i)=>({...a,id:a.id??i,height:a.height||1.6,yaw:a.yaw||0}))
    const live=new Set(poses.map(p=>p.id))
    for(const id of states.keys())if(!live.has(id))states.delete(id)
    const w={dt:Number.isFinite(dt)?clamp(dt,0,.1):0,actors:poses,user,item,geometry:geometry(boxes),
      trusted:trusted===true,tracking:tracking===true,split,requireFloor:true}
    let canPlan=true
    return poses.map(a=>{
      const control=a.mode??mode
      if(a.locked||!['semi','full'].includes(control)||!validPoint(a)||
        !Number.isFinite(a.height)||a.height<=0||!Number.isFinite(a.yaw)){
        reset(a.id)
        return null
      }
      if(!states.has(a.id))states.set(a.id,initial(a.id,seed))
      // A prop locks its current participants only. Keep them in the crowd
      // for collision checks while the other actors continue their routines.
      const world=a.paused?{...w,tracking:false,dt:0}:w
      const {pose,planned}=advance(states.get(a.id),a,world,control,canPlan)
      // Later members of this frame see earlier members' accepted positions.
      // At most one bounded search per render tick across the whole cast.
      Object.assign(a,{x:pose.x,z:pose.z,yaw:pose.yaw})
      if(planned)canPlan=false
      return pose
    })
  }
  return {step,reset}
}
