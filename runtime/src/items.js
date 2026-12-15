import {MathUtils,Quaternion,Vector3} from 'three'
import {createProp,dropProp} from './items-geometry.js'
import {ItemRig} from './items-rig.js'

const V=(...args)=>new Vector3(...args)
const {smoothstep,clamp}=MathUtils
const duration={offer:1.8,give:.82,use:2.35,cheers:2.16,pass:1.32,throw:.86}
const pulse=(x,a,b,c,d)=>smoothstep(x,a,b)*(1-smoothstep(x,c,d))
const axis=rig=>rig.actor.body.getWorldQuaternion(new Quaternion())
const move=(rig,x,y,z)=>V(x,y,z).applyQuaternion(axis(rig)).multiplyScalar(rig.h)

function atScreen(camera,x,y,metres){
  // The native view matrix may be updated without decomposing camera.position.
  const origin=V().setFromMatrixPosition(camera.matrixWorld)
  const point=V(x*2-1,1-y*2,.5).unproject(camera)
  return point.sub(origin).normalize().multiplyScalar(metres).add(origin)
}
function screenDistance(camera,point,x,y){
  const p=point.clone().project(camera)
  return p.z< -1||p.z>1?Infinity:Math.hypot((p.x+1)*.5-x,(1-p.y)*.5-y)
}

// The active object lives under the AR anchor. -1 denotes a user-held item.
// Only idle or seated actors grant the overlay control of their arms and face.
export function createItems(world,notify=()=>{}){
  const known=new WeakMap()
  let rigs=[],camera,split=false,visible=false,clock=0
  let prop=null,guest=null,kind=null,owner=-1,role=0,phase='empty',elapsed=0
  let focus=null,origin=null,drag=null,size=1,side=-1,flight=0
  function rigFor(actor){
    if(!known.has(actor))known.set(actor,new ItemRig(actor))
    return known.get(actor)
  }
  function clear(){
    dropProp(prop)
    dropProp(guest)
    for(const rig of rigs){
      rig.reset()
      rig.weight=0
      rig.previousGoal=null
    }
    kind=prop=guest=origin=focus=drag=null
    role=0
    owner=side=-1
    phase='empty'
  }
  function spawn(type,index=0){
    if(!['food','drink','feed','ball'].includes(type))return false
    clear()
    kind=type
    role=index
    prop=createProp(type)
    prop.visible=false
    world.add(prop)
    phase='ready'
    return true
  }
  function reject(text){notify(text);return false}
  function start(action,index=0,target){
    if(action==='clear'){clear();return true}
    if(!kind)return reject('先にアイテムを選んでください')
    if(!Object.hasOwn(duration,action))return false
    if(kind==='ball'&&action==='use')action='throw'
    if(action==='cheers'&&kind!=='drink')return reject('飲み物を選ぶと乾杯できます')
    if(action==='throw'&&kind!=='ball')return reject('ボールを選ぶと投げられます')
    let next=owner<0?index:owner
    if(action==='pass'){
      if(rigs.length<2)return reject('次の人に渡すには2人以上配置してください')
      next=target??(next+1)%rigs.length
      if(next===owner)return reject('別の相手を選んでください')
    }
    if(rigs.length&&!rigs[next])return reject('相手を選び直してください')
    if(action==='give'&&owner>=0){
      if(owner===index)return reject('すでに手に持っています')
      action='pass'
      next=index
    }
    role=next
    phase=action
    flight=0
    elapsed=0
    origin=focus?.clone()||null
    drag=null
    dropProp(guest)
    guest=null
    if(phase==='cheers'){
      guest=createProp('drink')
      guest.visible=false
      world.add(guest)
    }
    return true
  }
  function pointer(type,x,y){
    if(!visible||split||!focus||!prop?.visible||![x,y].every(Number.isFinite)){
      drag=null
      return false
    }
    if(type==='down'){
      if(!['ready','held'].includes(phase))return false
      const view=V().setFromMatrixPosition(camera.matrixWorld)
      const distance=view.distanceTo(focus)
      const reach=clamp(camera.projectionMatrix.elements[5]*size*.042/distance,.055,.15)
      if(screenDistance(camera,focus,x,y)>reach)return false
      drag={x,y,startX:x,startY:y,distance,moved:false}
      return true
    }
    if(!drag)return false
    if(type==='cancel'){drag=null;return true}
    drag.x=x
    drag.y=y
    if(Math.hypot(x-drag.startX,y-drag.startY)>.016)drag.moved=true
    if(type==='up'){
      const moved=drag.moved
      drag=null
      if(!moved)return start('use',role)
      let best=null
      for(const [index,rig] of rigs.entries()){
        if(!rig.active)continue
        const face=rig.face()
        const d=screenDistance(camera,face,x,y)
        const center=rig.handGoal()
        center.x=(center.x+face.x)/2
        center.z=(center.z+face.z)/2
        const dist=Math.min(d,screenDistance(camera,center,x,y))
        if(!best||dist<best.dist)best={dist,index,mouth:d<.085}
      }
      if(best?.dist<.155){
        const {index,mouth}=best
        if(owner>=0&&owner!==index)return start('pass',owner,index)
        if(kind==='ball')return start('throw',index)
        if(mouth)return start('use',index)
        if(owner!==index)return start('give',index)
      }
    }
    return true
  }
  function draw(object,point,attitude,scale){
    object.visible=true
    object.position.copy(world.worldToLocal(point.clone()))
    object.quaternion.copy(world.getWorldQuaternion(new Quaternion()).invert().multiply(attitude))
    object.scale.setScalar(scale/world.getWorldScale(V()).y)
  }
  function update({cast,camera:view,dt,height,split:stereo=false,floor=0,table=null,valid=true,blocked=false,actions=[],species=[]}){
    const delta=Number.isFinite(dt)?clamp(dt,0,.1):0
    clock+=delta
    camera=view
    split=stereo
    visible=valid&&!blocked&&!!camera
    if(!visible||split)drag=null
    if(kind&&[owner,role].some(i=>i>=0&&rigs[i]&&cast[i]!==rigs[i].actor))clear()
    rigs=cast.map(rigFor)
    const ground=world.localToWorld(V(0,floor,0)).y
    for(const [i,rig] of rigs.entries()){
      rig.begin(species[i],visible?(actions[i]||'idle'):'paused',clock)
      if(Number.isFinite(table)&&table>0)rig.table=ground+table
    }
    if(!kind)return
    const recipient=rigs[role],sender=rigs[owner]
    if(!recipient){clear();return}
    if(visible&&phase==='ready'&&!recipient.active&&!sender){
      // A character can greet someone while the user still holds the prop.
      // Keep it reachable without taking control of the character's bones.
      const eye=V().setFromMatrixPosition(camera.matrixWorld)
      const depth=Math.max(.085,Math.min(recipient.h*(split?.95:.78),eye.distanceTo(recipient.face())*.68))
      size=Math.min(recipient.h,depth*(split?.89:1.15))
      focus=atScreen(camera,split?.39:.25,.73,depth)
      draw(prop,focus,axis(recipient),size)
      return
    }
    if(!visible||!recipient.active||(sender&&!sender.active)){
      prop.visible=false
      if(guest)guest.visible=false
      drag=null
      return
    }
    elapsed+=delta
    const use=phase==='use',toss=phase==='throw',pass=phase==='pass',toast=phase==='cheers'
    const drink=kind==='drink'
    const h=recipient.h || height
    const cameraPosition=V().setFromMatrixPosition(camera.matrixWorld)
    const distance=Math.max(.1,cameraPosition.distanceTo(recipient.face()))
    const trayDepth=Math.max(.085,Math.min(h*(split?.95:.78),distance*.68))
    const tray=atScreen(camera,split?.39:.25,.73,trayDepth)
    const userSize=Math.min(h,trayDepth*(split?.89:1.15))
    if(toss&&!flight){
      const start=origin||(sender?sender.handGoal(side):tray)
      const end=sender?tray:recipient.handGoal()
      flight=clamp(.35+.14*start.distanceTo(end),.38,.86)
    }
    const p=duration[phase]?Math.min(1,elapsed/(flight||duration[phase])):0
    const lift=use?pulse(p,.04,.41,.59,.92):toast?pulse(p,.07,.41,.54,.94):0
    const offer=phase==='offer'?pulse(p,0,.39,.63,1):0
    const reply=pulse(p,.46,.66,.81,1)
    const bite=use&&!drink?pulse(p,.21,.39,.47,.61):0
    const sip=use&&drink?pulse(p,.28,.43,.56,.73):0
    const receiving=pass||phase==='give'||(toss&&!sender)
    const crossing=receiving?smoothstep(p,.05,.91):toss?smoothstep(p,.05,.97):0
    const blend=sender?(toss?1-crossing:1):toast?smoothstep(p,0,.34):Math.max(lift,offer,crossing)
    size=MathUtils.lerp(userSize,h,blend)
    const from=sender&&sender!==recipient?sender:null
    const interest=phase==='ready'?.15:phase==='held'?.08:Math.max(offer,pulse(p,0,.25,.81,1))
    const look=from?.face()||focus||tray
    recipient.react({focus:look,interest:interest*(1-.9*lift),t:clock,
      happy:reply*(toss?.6:1),surprise:toss?pulse(p,.07,.35,.51,.78):0,bite,sip})
    const mouth=recipient.face()
    const touch=mouth.clone().add(drink?move(recipient,0,-.044+.027*sip,.04+.017*sip):
      kind==='feed'?move(recipient,0,.013,.056):move(recipient,0,-.020,.027))
    let takeSide=sender===recipient?side:-1
    if(from){
      const relative=recipient.actor.root.worldToLocal(from.actor.root.getWorldPosition(V()))
      takeSide=relative.x>0?1:-1
      from.react({focus:mouth,interest,t:clock,happy:reply})
    }
    const grip=recipient.handGoal(takeSide,toast?.12*lift:.05*offer,toast?.063*lift:.06*offer)
    if(use)grip.lerp(touch,lift)
    const handoff=pulse(p,.01,.42,.58,.97)
    if(from){
      const giveSide=side
      const meet=from.handGoal(giveSide).lerp(grip,.5)
      from.aim(from.handGoal(giveSide).lerp(meet,handoff),giveSide)
      grip.lerp(meet,handoff)
    }
    if(sender===recipient||receiving||toast||offer>0)recipient.aim(grip,takeSide)
    const palms=rigs.map(r=>r.placePalm(delta))
    const palm=palms[role]||grip
    const startAt=origin||tray
    let point=sender?palm:tray
    if(use&&!sender)point=startAt.clone().lerp(touch,lift).lerp(tray,smoothstep(p,.78,1))
    if(offer>0&&!sender)point=tray.clone().lerp(palm,offer)
    if(receiving)point=(from?palms[owner]:startAt).clone().lerp(palm,from?smoothstep(p,.29,.72):crossing)
    if(toast){
      point=sender?palm:startAt.clone().lerp(palm,smoothstep(p,0,.36))
      const userCup=atScreen(camera,.69,.73,trayDepth).lerp(palm.clone().add(move(recipient,.026,.005,.074)),lift)
      draw(guest,userCup,axis(recipient),MathUtils.lerp(userSize,h,lift)*pulse(p,0,.12,.84,1))
    }
    if(toss){
      const end=sender?tray:palm
      point=startAt.clone().lerp(end,p)
      // Ballistic interpolation with a short, distance-dependent flight.
      point.y+=.5*9.81*flight*flight*p*(1-p)
      point.y=Math.max(point.y,ground+size*.07)
    }
    if(drag?.moved)point=atScreen(camera,drag.x,drag.y,drag.distance)
    const attitude=axis(recipient)
    if(drink)attitude.multiply(new Quaternion().setFromAxisAngle(V(1,0,0),-.54*sip))
    if(kind==='feed')attitude.multiply(new Quaternion().setFromAxisAngle(V(1,0,0),1.4*lift))
    if(toss)attitude.multiply(new Quaternion().setFromAxisAngle(V(1,.4,0).normalize(),Math.PI*4*p))
    focus=point.clone()
    draw(prop,point,attitude,size)
    if(p===1){
      if(receiving||toast){owner=role;side=takeSide}
      else if(toss)owner=-1
      dropProp(guest)
      guest=null
      phase=owner<0?'ready':'held'
      origin=null
      elapsed=0
    }
  }
  return {clear,spawn,do:start,update,pointer,
    hint:actor=>actor?rigFor(actor).hint():'',
    get busy(){return !!drag||!!duration[phase]},
    get focus(){return focus},
    get owner(){return owner},
    get role(){return role},
    get phase(){return phase},
    get kind(){return kind}
  }
}
