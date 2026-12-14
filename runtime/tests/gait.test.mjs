import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, Vector3 } from 'three'
import { createDemo, createDriver } from '../src/motion.js'
import { mmdDynamics, vrmSprings } from '../src/dynamics.js'
import { vmdClip } from '../src/assets.js'
import { vmd } from './assets-fixtures.js'

const position = bone => bone.getWorldPosition(new Vector3())
const near = (a,b,tol=1e-5) => assert.ok(Math.abs(a-b)<tol, a+' vs '+b)

for (const action of ['walk','run']) {
  test('Restarting a '+action+' from accumulated travel anchors the stance foot throughout takeoff',()=>{
    const a=createDemo(), driver=createDriver(a)
    const step=(action==='walk'?.7:1.65)/120
    driver.pose({dt:1/120,distance:2.3})
    const foot=driver.rig.joints.leftFoot.b, start=position(foot)
    for (let i=1;i<=14;i++) {
      a.root.position.z+=step
      driver.pose({action,distance:2.3+i*step,dt:1/120,time:i/120})
      near(position(foot).distanceTo(start),0)
    }
    a.dispose()
  })
}

test('Seated weight shift holds contacts while gaze turns gradually and fades behind',()=>{
  const actor=createDemo(), d=createDriver(actor), {spine,hips,head,rightFoot}=d.rig.joints
  const pose=(time,gaze)=>d.pose({action:'sit',seat:.3,time,gaze,dt:1/60})
  const target=new Vector3(1,1,1)
  pose(0,null)
  const body=spine.b.quaternion.clone(), foot=position(rightFoot.b), pelvis=position(hips.b)
  const start=head.b.quaternion.clone()
  pose(0,target)
  const turn=start.angleTo(head.b.quaternion)
  assert.ok(turn>.02 && turn<.12)
  for (let i=1;i<=90;i++) pose(i/60,target)
  assert.ok(start.angleTo(head.b.quaternion)>.45)
  assert.ok(body.angleTo(spine.b.quaternion)>.01)
  near(position(rightFoot.b).distanceTo(foot),0)
  near(position(hips.b).distanceTo(pelvis),0)
  for (let i=0;i<90;i++) pose(0,new Vector3(i%2?.001:-.001,1,-1))
  near(start.angleTo(head.b.quaternion),0,.001)
  actor.dispose()
})

test('Independent blink timing, eased happy expression and external playback reset',()=>{
  const a=createDemo(), b=createDemo(), d=createDriver(a), e=createDriver(b)
  const w=a.body.children[0].morphTargetInfluences, other=b.body.children[0].morphTargetInfluences
  for (let i=0;i<125;i++) {
    d.pose({dt:1/60,style:0})
    e.pose({dt:1/60,style:1})
  }
  near(w[0],1)
  near(other[0],0)
  d.pose({dt:.25,expression:'happy'})
  near(w[0],0)
  assert.ok(w[1]>.5)
  const smile=w[1]
  d.pose({dt:.1})
  assert.ok(w[1]>0 && w[1]<smile)
  d.reset()
  assert.deepEqual(w,[0,0])
  a.dispose()
  b.dispose()
})

test('VRM paired eye presets and PMX Japanese face channels keep unrelated weights intact',()=>{
  const a=createDemo(), mesh=a.body.children[0]
  a.mesh=mesh
  mesh.morphTargetDictionary={'まばたき':0,'笑い':1}
  const d=createDriver(a)
  d.pose({dt:.5,expression:'happy'})
  assert.ok(mesh.morphTargetInfluences[1]>.7)
  d.pose({dt:1,action:'sleep'})
  assert.ok(mesh.morphTargetInfluences[0]>.99)
  const values={aa:.4}
  a.mesh=null
  a.vrm={humanoid:{getNormalizedBoneNode:k=>a.body.getObjectByName(k)},
    expressionManager:{getExpression:()=>null,setValue:(k,v)=>{values[k]=v}}}
  const e=createDriver(a)
  e.pose({dt:1,action:'sleep'})
  assert.ok(values.blinkLeft>.99 && values.blinkRight>.99)
  near(values.aa,.4)
  e.reset()
  near(values.blinkLeft,0)
  a.dispose()
})

test('VRM cloth resets on relocation, rotation, rescale, suspension and disable, not ordinary walking',()=>{
  const root=new Group(), body=new Group()
  root.add(body)
  let resets=0
  const steps=[]
  const drive=vrmSprings(body,{reset(){resets++},update(dt){steps.push(dt)}})
  drive(.03,true,false)
  assert.equal(steps.length,2)
  root.position.z+=.05
  drive(.02,true,false)
  assert.equal(resets,1)
  root.position.z+=1
  drive(.02,true,false)
  root.rotation.y+=.9
  drive(.02,true,false)
  root.scale.setScalar(.25)
  drive(.02,true,false)
  drive(.3,true,false)
  assert.equal(resets,5)
  const count=steps.length
  drive(.02,false,false)
  drive(.02,false,false)
  assert.equal(resets,6)
  assert.equal(steps.length,count)
  assert.ok(steps.every(s=>s>0 && s<=1/60))
})

test('A local sleeve rotation and position grant feeds its nonlocal child even in reverse PMX order',()=>{
  const a=createDemo(), mesh=a.body.children[0]
  const rest=mesh.skeleton.bones.map(b=>({position:b.position.clone(),quaternion:b.quaternion.clone()}))
  const bones=rest.map((_,index)=>({index,transformationClass:0}))
  const grants=[{index:3,parentIndex:4,isLocal:false},{index:4,parentIndex:5,isLocal:true}]
  for (const g of grants) {
    Object.assign(g,{affectRotation:true,affectPosition:true,ratio:.5})
    bones[g.index].grant=g
  }
  mesh.geometry.userData.MMD={format:'pmx',bones,grants,iks:[],rigidBodies:[],constraints:[]}
  const solver=mmdDynamics(mesh,rest)
  mesh.skeleton.bones[5].rotation.z=.8
  mesh.skeleton.bones[5].position.z=.4
  solver.update(1/60,false,false,false)
  near(mesh.skeleton.bones[3].rotation.z,.2)
  near(mesh.skeleton.bones[3].position.z,.1)
  solver.dispose()
  a.dispose()
})

test('Direct VMD accepts Shift-JIS knee spelling aliases and sliced archive bytes',()=>{
  const motion=vmd(), bytes=new Uint8Array(motion.length+6)
  for (const offset of [54,165]) motion.set([141,182,130,208,130,180,0],offset) // 左ひざ
  bytes.set(motion,3)
  const bones=[{name:'左膝',position:new Vector3()}]
  const {clip}=vmdClip(bytes.subarray(3,-3),{skeleton:{bones},morphTargetDictionary:{}},bones)
  assert.ok(clip.tracks.some(t=>t.name==='.bones[左膝].quaternion'))
})
