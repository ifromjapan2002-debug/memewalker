import {Quaternion,Vector3} from 'three'

// Render-only correction, after Ammo / VRM springs. Never feed a furniture
// correction back into a spring, retargeted clip or rigid body simulation.
const secondary=/hair|ponytail|skirt|sleeve|ribbon|wing|tail|髪|もみあげ|ツインテ|スカート|袖|リボン|翼|羽根|尻尾|しっぽ|^lock[lr]\d/
const blocked=/ik|helper|ctrl|control|hips|head|neck|spine|arm|hand|finger|leg|foot|腰|首|頭|腕|ひじ|手|足|制御|操作/
const name=n=>n.name.normalize('NFKC').toLowerCase()
const upright=new Quaternion()
const maxAngle=.19

function tips(actor){
  const joints=new Set(Object.values(actor.driver?.rig?.joints||{}).map(j=>j?.b))
  for(const j of Object.values(actor.vrm?.humanoid?.rawHumanBones||{}))joints.add(j.node)
  const result=[]
  actor.body.traverse(bone=>{
    // Terminal pairs only. A turn cannot disturb a child chain, a shared
    // branch, a humanoid joint or a mesh attached directly to an accessory.
    if(result.length>=40||!bone.isBone||joints.has(bone)||bone.children.length!==1)return
    const child=bone.children[0]
    if(!child.isBone||joints.has(child)||child.children.length||!secondary.test(name(bone)))return
    if(blocked.test(name(bone))||blocked.test(name(child)))return
    if(!secondary.test(name(child))&&!/^(end|tip|先|先端|終端)\d*$/.test(name(child)))return
    result.push({bone,child,last:new Quaternion(),frame:-2})
  })
  return result
}

function bounds(boxes){
  const solids=[]
  for(const b of boxes){
    if(!(b.w>0&&b.d>0&&b.h>=0)||![b.x,b.y,b.z,b.yaw??0,b.w,b.d,b.h].every(Number.isFinite))continue
    const floor=b.kind==='floor'
    solids.push({x:b.x,y:floor?b.y-.1:b.y+b.h*.5,z:b.z,
      w:b.w*.5,h:floor?.1:b.h*.5,d:b.d*.5,
      c:Math.cos(b.yaw||0),s:Math.sin(b.yaw||0),floor})
  }
  return solids
}

// Distance to the nearest face of the box inflated by the tip radius.
// Positive values are inside. A floor can only push upwards.
function penetration(b,p,r,out){
  const x=p.x-b.x,z=p.z-b.z
  const u=b.c*x-b.s*z,v=b.s*x+b.c*z,y=p.y-b.y
  const dx=b.w+r-Math.abs(u),dy=b.h+r-Math.abs(y),dz=b.d+r-Math.abs(v)
  if(Math.min(dx,dy,dz)<=0)return 0
  if(b.floor||dy<=dx&&dy<=dz){
    out?.set(0,b.floor||y>=0?1:-1,0)
    return b.floor?b.h+r-y:dy
  }
  if(dx<=dz){
    out?.set(b.c,0,-b.s).multiplyScalar(u>=0?1:-1)
    return dx
  }
  out?.set(b.s,0,b.c).multiplyScalar(v>=0?1:-1)
  return dz
}

export function createClearance(){
  const cache=new WeakMap(),changes=[]
  const base=new Vector3(),tip=new Vector3(),axis=new Vector3(),push=new Vector3()
  const from=new Vector3(),to=new Vector3(),q=new Quaternion(),parent=new Quaternion()
  let frame=0,source,solids
  function restore(){
    for(const {bone,before,after} of changes){
      if(!bone.quaternion.equals(after))continue
      bone.quaternion.copy(before)
      // VRM spring joints can have matrixAutoUpdate disabled.
      bone.updateMatrix()
      bone.updateWorldMatrix(true,true)
    }
    changes.length=0
    source=null
    frame++
  }
  function apply(actor,boxes,origin,dt){
    if(!boxes?.length||!actor?.body||!(dt>0))return
    if(source!==boxes){source=boxes;solids=bounds(boxes)}
    if(!cache.has(actor))cache.set(actor,tips(actor))
    for(const state of cache.get(actor)){
      const {bone,child}=state
      child.updateWorldMatrix(true,false)
      base.setFromMatrixPosition(bone.matrixWorld).sub(origin)
      tip.setFromMatrixPosition(child.matrixWorld).sub(origin)
      from.subVectors(tip,base)
      const length=from.length()
      if(!(length>.001&&length<2))continue
      const radius=Math.min(.035,length*.115)
      let depth=0
      for(const box of solids){
        const d=penetration(box,tip,radius,axis)
        if(d>depth){depth=d;push.copy(axis)}
      }
      if(!depth)continue
      // Solve the shortest bounded swing in the parent's coordinate system.
      // A nonuniform or reflected basis would invalidate the rigid segment.
      bone.parent.matrixWorld.decompose(to,parent,axis)
      const min=Math.min(axis.x,axis.y,axis.z)
      if(!(min>0&&Math.max(axis.x,axis.y,axis.z)<min*1.001))continue
      parent.invert()
      to.copy(from).addScaledVector(push,Math.min(depth,length*.3)).normalize().applyQuaternion(parent)
      from.normalize().applyQuaternion(parent)
      q.setFromUnitVectors(from,to)
      if(q.w<Math.cos(maxAngle*.5))q.rotateTowards(upright,q.angleTo(upright)-maxAngle)
      if(state.frame!==frame-1)state.last.identity()
      state.last.slerp(q,1-Math.exp(-24*dt))
      if(state.last.w>.99999999)continue
      to.copy(from).applyQuaternion(state.last).applyQuaternion(parent.invert()).multiplyScalar(length).add(base)
      // A second adjacent surface can make even a small correction worse.
      if(solids.some(b=>penetration(b,to,radius)>penetration(b,tip,radius)+1e-6))continue
      const before=bone.quaternion.clone()
      bone.quaternion.premultiply(state.last).normalize()
      bone.updateMatrix()
      bone.updateWorldMatrix(false,true)
      changes.push({bone,before,after:bone.quaternion.clone()})
      state.frame=frame
    }
  }
  return {restore,apply}
}
