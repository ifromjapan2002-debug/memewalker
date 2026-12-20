import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {loadModel} from '../src/assets.js'
import {createDriver} from '../src/motion.js'
import {companionDistance,steerStep} from '../src/stage.js'
import {formationStep} from '../src/social.js'
import {vrm} from './assets-fixtures.js'

for(const legacy of [true,false])for(const fps of [30,60,120]){
  test('VRM '+(legacy?'0.x':'1.0')+' walk keeps contacts and bounds knee snaps at '+fps+' fps',async()=>{
    const actor=await loadModel(new File([vrm(legacy)],'walk.vrm'))
    try{
      const driver=createDriver(actor),dt=1/fps
      const stride=1.42*driver.rig.length
      const legs=['left','right'].map((side,i)=>({
        knee:driver.rig.joints[side+'LowerLeg'].b,ankle:driver.rig.joints[side+'Foot'],
        offset:i*.5,contacts:0,peak:0,lift:0
      }))
      for(let i=0;i<fps*4;i++){
        const distance=.7*i/fps
        actor.root.position.z=distance
        driver.pose({action:'walk',time:i/fps,dt,distance})
        actor.update(dt,i/fps,false,false,false)
        for(const leg of legs){
          const q=leg.knee.quaternion
          if(leg.previous)leg.peak=Math.max(leg.peak,leg.previous.angleTo(q))
          leg.previous=q.clone()
          const p=leg.ankle.b.getWorldPosition(new Vector3())
          const lift=p.y-leg.ankle.p.y
          assert.ok(lift>=-1e-5)
          leg.lift=Math.max(leg.lift,lift)
          if((distance/stride+.30+leg.offset)%1<.60){
            assert.ok(Math.abs(lift)<1e-5)
            if(leg.planted)assert.ok(leg.planted.distanceTo(p)<1e-5)
            leg.planted=p
            leg.contacts++
          }else leg.planted=null
        }
      }
      for(const leg of legs){
        assert.ok(leg.contacts>fps*2 && leg.lift>.035)
        assert.ok(leg.peak*fps<9,'peak angular velocity '+leg.peak*fps)
      }
    }finally{actor.dispose()}
  })
}

test('steering crosses the yaw seam, turns before reversing and stops on release',()=>{
  const dt=1/60
  const wrap=steerStep(Math.PI-.01,-Math.PI+.01,.01,dt)
  assert.ok(wrap.yaw>Math.PI-.01&&wrap.yaw<Math.PI+.01)
  let yaw=0,speed=0
  for(let i=0;i<60;i++){
    const s=steerStep(yaw,Math.PI,.02,dt,speed)
    assert.ok(s.yaw>=yaw&&s.yaw-yaw<=7.5*dt+1e-9)
    assert.ok(Math.abs(s.x)<1e-8&&s.z<=0)
    if(i<10)assert.equal(s.distance,0)
    yaw=s.yaw
    speed=s.distance/dt
  }
  assert.ok(speed>1.19&&speed<=1.2)
  assert.equal(steerStep(yaw,yaw,0,dt,speed).distance,0)
  assert.equal(steerStep(yaw,0,1,0,speed).yaw,yaw)
})

test('gradual start scales with height, respects the entire swept step and stops on missing floor',()=>{
  for(const h of [.05,.25,1.7,4]){
    const s=steerStep(0,0,.7*h/60,1/60)
    assert.ok(s.z>0 && s.z<.7*h/60)
    const p={height:h,count:1,gap:1,formation:'line',origin:{x:0,z:0},yaw:0}
    const options={requireFloor:true,boxes:[]}
    assert.equal(formationStep([{}],p,s.x,s.z,s.yaw,options),null)
    options.boxes.push({kind:'floor',x:0,z:0,w:8,d:8})
    assert.equal(formationStep([{}],p,s.x,s.z,s.yaw,options).z,s.distance)
    options.boxes.push({kind:'wall',x:0,z:Math.max(.025,h*.165)+s.z/2,w:2,d:.00001,h:2})
    assert.equal(formationStep([{}],p,s.x,s.z,s.yaw,options),null)
  }
})

test('follow does not restart on tracking noise but approach still respects its own gap',()=>{
  let walking=true,starts=0
  for(const len of [.3,.19,.18,.184,.17,.2,.239,.241,.21,.179]){
    const next=companionDistance('follow',len,.7,walking)>0
    if(next&&!walking)starts++
    walking=next
  }
  assert.equal(starts,1)
  assert.equal(walking,false)
  assert.equal(companionDistance('approach',.68,.7,true),0)
  assert.ok(Math.abs(companionDistance('approach',.71,.7,false)-.01)<1e-8)
})

// Use the actual built-in VRM creator model, which has a forward toe bone.
// Check the planted *sole* contact instead of forcing the ankle itself
// to remain motionless during heel strike and push-off.
test('human profile transfers weight, counter-rotates hips and chest and rolls the planted sole',async()=>{
  const {avatarFile}=await import('../src/creator-model.js')
  const {defaults}=await import('../src/creator-parts.js')
  const {Quaternion}=await import('three')
  const actor=await loadModel(avatarFile(defaults))
  try{
    const d=createDriver(actor), dt=1/120, stride=Math.min(.66,1.42*d.rig.length)
    const {hips,spine}=d.rig.joints
    const rest=hips.b.getWorldQuaternion(new Quaternion())
    const spineRest=spine.b.getWorldQuaternion(new Quaternion())
    const legs=d.rig.limbs.map(({leg})=>({leg,rest:leg.c.b.getWorldQuaternion(new Quaternion()).invert(),last:{},roll:0,contacts:0}))
    let minY=Infinity, maxY=-Infinity, minX=Infinity, maxX=-Infinity, counter=0
    for(let i=0;i<360;i++){
      const distance=i*.7*dt
      actor.root.position.z=distance
      d.pose({action:'walk',time:i*dt,distance,dt})
      actor.update(dt,i*dt,false,false,false)
      const hip=hips.b.getWorldQuaternion(new Quaternion()).multiply(rest.clone().invert())
      const torso=spine.b.getWorldQuaternion(new Quaternion()).multiply(spineRest.clone().invert())
      if(hip.y*torso.y<0)counter++
      minY=Math.min(minY,actor.body.position.y);maxY=Math.max(maxY,actor.body.position.y)
      minX=Math.min(minX,actor.body.position.x);maxX=Math.max(maxX,actor.body.position.x)
      for(const [j,o] of legs.entries()){
        assert.ok(o.leg.sole)
        const phase=(distance/stride+.3+j*.5)%1
        const foot=o.leg.c.b, q=foot.getWorldQuaternion(new Quaternion()).multiply(o.rest)
        o.roll=Math.max(o.roll,q.angleTo(new Quaternion()))
        const pos=foot.getWorldPosition(new Vector3())
        for(const [name,offset] of Object.entries(o.leg.sole)){
          const p=offset.clone().applyQuaternion(q).add(pos)
          assert.ok(p.y>=-1e-5,'sole penetrated floor')
          const contact=phase<.115?name==='heel':phase<.49?true:phase<.60?name==='toe':false
          if(contact){
            assert.ok(Math.abs(p.y)<1e-5,'stance contact lost')
            if(o.last[name])assert.ok(p.distanceTo(o.last[name])<1e-5,'planted sole slipped')
            o.contacts++
            o.last[name]=p
          }else delete o.last[name]
        }
      }
    }
    assert.ok(counter>180 && maxX-minX>.015 && maxY-minY>.006)
    for(const o of legs)assert.ok(o.roll>.28 && o.contacts>220)
    // Changing action must not leave the measured pelvis rotation behind.
    for(const action of ['idle','sit','dance','idle']){
      for(let i=0;i<75;i++)d.pose({action,dt,time:i*dt,distance:2.1})
      assert.ok(hips.b.getWorldQuaternion(new Quaternion()).angleTo(rest)<1e-5)
    }
  }finally{actor.dispose()}
})

test('measured curve and heel-to-toe cycle are periodic and symmetrized',async()=>{
  const {humanWalk,footRoll}=await import('../src/walk-profile.js')
  const p=humanWalk(.17), q=humanWalk(.67), end=humanWalk(1), start=humanWalk(0)
  for(const k of Object.keys(start))assert.ok(Math.abs(start[k]-end[k])<1e-10)
  for(const k of ['sway','yaw','roll','torsoYaw','torsoRoll'])assert.ok(Math.abs(p[k]+q[k])<1e-10)
  for(const k of ['rise','pitch'])assert.ok(Math.abs(p[k]-q[k])<1e-10)
  assert.equal(footRoll(0),footRoll(1))
  assert.ok(footRoll(0)<0 && footRoll(.25)===0 && footRoll(.6)>.3)
})

test('stopping from each gait phase keeps estimated heel and toe above floor',async()=>{
  const {avatarFile}=await import('../src/creator-model.js')
  const {defaults}=await import('../src/creator-parts.js')
  const {Quaternion}=await import('three')
  const actor=await loadModel(avatarFile(defaults))
  try{
    const driver=createDriver(actor), dt=1/120, stride=Math.min(.66,1.42*driver.rig.length)
    for(let j=0;j<24;j++){
      driver.reset()
      const legs=driver.rig.limbs.map(({leg})=>({leg,rest:leg.c.b.getWorldQuaternion(new Quaternion()).invert()}))
      const distance=j*stride/24
      driver.pose({action:'walk',distance,dt})
      for(let i=0;i<40;i++){
        driver.pose({action:'idle',distance,dt,time:i*dt})
        actor.update(dt,i*dt,false,false,false)
        for(const {leg,rest} of legs){
          const foot=leg.c.b, q=foot.getWorldQuaternion(new Quaternion()).multiply(rest)
          const pos=foot.getWorldPosition(new Vector3())
          for(const off of Object.values(leg.sole))assert.ok(off.clone().applyQuaternion(q).add(pos).y>=-1e-5)
        }
      }
    }
  }finally{actor.dispose()}
})
