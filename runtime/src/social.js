import {lane} from './stage.js'
import {seatPlacement,moveSafely} from './autonomy.js'

export function actorAt(actor,id,placement){
  const {formation,gap,origin,yaw}=placement
  const height=actor.spec?.cm/100||placement.height
  const spacing=placement.spacing||placement.height
  const [x,z]=lane(id,placement.count,formation,gap)
  const slot=actor.slot||{x:x*spacing,z:z*spacing,yaw:0}
  const c=Math.cos(yaw),s=Math.sin(yaw)
  return {
    id,height,x:origin.x+slot.x*c+slot.z*s,z:origin.z+slot.z*c-slot.x*s,
    yaw:yaw+slot.yaw,personality:actor.personality||['calm','curious','social'][id%3],
    species:actor.species||'human'
  }
}
export function relativeSlot(point,{origin,yaw}){
  const c=Math.cos(yaw),s=Math.sin(yaw),x=point.x-origin.x,z=point.z-origin.z
  return {x:x*c-z*s,z:z*c+x*s,yaw:point.yaw-yaw}
}

// Test every role's sweep before translating or turning a formation.
// Rigidly moving peers preserve their mutual spacing.
export function formationStep(cast,placement,dx,dz,yaw,options){
  const origin={x:placement.origin.x+dx,z:placement.origin.z+dz}
  const turn=Math.atan2(Math.sin(yaw-placement.yaw),Math.cos(yaw-placement.yaw))
  const steps=Math.max(1,Math.ceil(Math.abs(turn)/.12))
  for(const [id,a] of cast.entries()){
    let p=actorAt(a,id,placement)
    for(let j=1;j<=steps;j++){
      const t=j/steps
      const q=actorAt(a,id,{...placement,yaw:placement.yaw+t*turn,
        origin:{x:placement.origin.x+t*dx,z:placement.origin.z+t*dz}})
      if(moveSafely(p,q,options).blocked)return null
      p=q
    }
  }
  return {...origin,yaw}
}

// A "beside" seat faces the same way as the camera. An "across" seat
// faces the user. Never infer a seat from an arbitrary raised plane.
export function chooseChair(actor,chairs,side,index,env){
  const user=env.user
  const direction=env.forward
  const automatic=side==='beside'||side==='across'
  const candidates=[]
  for(const [i,b] of chairs.entries()){
    if(!automatic&&i!==index)continue
    for(const offset of automatic?[0,-1,1]:[side==='left'?1:side==='right'?-1:0]){
      const seat=seatPlacement(actor,b,{...env,side:offset})
      if(!seat)continue
      let score=0
      if(automatic){
        const x=seat.x-user.x,z=seat.z-user.z,d=Math.hypot(x,z)
        if(d<.01||d>3.5)continue
        const along=(direction.x*x+direction.z*z)/d
        const sx=Math.sin(seat.yaw),sz=Math.cos(seat.yaw)
        if(side==='across'){
          if(along<.54||-(sx*x+sz*z)/d<.60)continue
          score=Math.abs(d-1.6)+1-along
        }else{
          if(Math.abs(along)>.65||sx*direction.x+sz*direction.z<.5||d>1.6)continue
          score=Math.abs(d-.85)+Math.abs(along)
        }
      }
      candidates.push({...seat,score,chair:b})
    }
  }
  return candidates.sort((a,b)=>a.score-b.score)[0]||null
}

// Evaluate the back of a seated torso only. The seat itself is handled by
// leg IK; tables affect reaching. This is a conservative rotated projection
// of a nearby solid into the actor's lateral and forward axes.
export function backSupport(actor,seat,boxes){
  const {x,z,yaw,height:h}=actor
  const c=Math.cos(yaw),s=Math.sin(yaw)
  let weight=0
  for(const b of boxes){
    if(b.kind==='floor'||b.kind==='seat'||b.kind==='table')continue
    const top=b.y+b.h
    if(top<seat+.09*h||b.y>seat+.36*h)continue
    const angle=(b.yaw||0)-yaw
    const u=Math.abs(Math.cos(angle)),v=Math.abs(Math.sin(angle))
    const lateral=(b.x-x)*c-(b.z-z)*s
    const behind=(x-b.x)*s+(z-b.z)*c
    if(behind<=0||Math.abs(lateral)>(b.w*u+b.d*v)/2+.11*h)continue
    const gap=behind-(b.w*v+b.d*u)/2
    if(gap<-.025*h)continue
    weight=Math.max(weight,Math.min(1,(.18-gap/h)/.12,(top-seat)/(.28*h)))
  }
  return weight
}

// Phone pointing is a rough proxy for head direction in a seated viewer.
// Never infer eye movements, consent or a contact gesture from this ray.
export function facingRole(user,ray,actors){
  let best=null,angle=.955
  for(const a of actors){
    const dx=a.x-user.x,dz=a.z-user.z,dy=(a.seat?a.seat+.31*a.height:.79*a.height)-user.y
    const d=Math.hypot(dx,dy,dz)
    if(d<.15||d>5)continue
    const dot=(dx*ray.x+dy*ray.y+dz*ray.z)/d
    if(dot>angle){angle=dot;best=a.id}
  }
  return best
}
