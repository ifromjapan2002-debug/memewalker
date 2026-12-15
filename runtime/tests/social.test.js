import assert from 'node:assert/strict'
import test from 'node:test'
import {actorAt,relativeSlot,formationStep,chooseChair} from '../src/social.js'
const placement={height:1.65,count:2,gap:.85,formation:'line',origin:{x:1,z:-3},yaw:.6}
test('preserve independent actor transforms in a rotated and translated group',()=>{
  const p=actorAt({},1,placement)
  const slot=relativeSlot(p,placement)
  const b=actorAt({slot},1,placement)
  assert.ok(Math.hypot(p.x-b.x,p.z-b.z)<1e-10)
  assert.ok(Math.abs(slot.x-.425*placement.height)<1e-10)
})
test('formation rotates or advances only when every actor has clearance',()=>{
  const p={...placement,yaw:0}
  const boxes=[{kind:'wall',x:1.7,z:-2.5,h:2,w:.08,d:.03}]
  assert.equal(formationStep([{},{}],p,0,1,0,{boxes}),null)
  assert.equal(formationStep([{},{}],p,0,0,-Math.PI,{boxes}),null)
  assert.ok(formationStep([{},{}],p,0,-1,0,{boxes}))
})
test('seating alongside and opposite chooses only a confirmed facing seat',()=>{
  const actor={height:1.65,x:0,z:0}
  const seat={manual:true,kind:'seat',w:.6,d:.55,h:.45,y:0}
  const across={...seat,x:0,z:-1.8,yaw:0}
  const beside={...seat,x:.9,z:0,yaw:Math.PI}
  const env={boxes:[across,beside],actors:[],user:{x:0,z:0},forward:{x:0,z:-1}}
  for(const [mode,target] of [['beside',beside],['across',across]]){
    assert.equal(chooseChair(actor,env.boxes,mode,0,env)?.chair,target)
    assert.equal(chooseChair(actor,[{...target,manual:false}],mode,0,env),null)
  }
})

import {backSupport,facingRole} from '../src/social.js'
import {createDemo,createDriver} from '../src/motion.js'
import {Vector3} from 'three'
test('backrest height and direction affect seated torso, pelvis and feet remain planted',()=>{
  const p={x:0,z:0,yaw:Math.PI/2,height:1.65}
  const b={x:-.15,z:0,w:.08,d:.9,h:1.1,kind:'wall',y:0,yaw:0}
  const k=backSupport(p,.46,[b])
  assert.ok(k>.7)
  assert.equal(backSupport(p,.46,[{...b,x:.15}]),0)
  assert.equal(backSupport(p,.46,[{...b,h:.49}]),0)
  const a=createDemo(),d=createDriver(a),j=d.rig.joints
  const sit=backrest=>d.pose({action:'sit',dt:1/60,time:1,seat:.28,backrest})
  const at=id=>j[id].b.getWorldPosition(new Vector3())
  sit(0)
  const foot=at('rightFoot'),hips=at('hips'),spine=j.spine.b.quaternion.clone()
  for(let i=0;i<45;i++)sit(k)
  assert.ok(spine.angleTo(j.spine.b.quaternion)>.06)
  assert.ok(at('rightFoot').distanceTo(foot)<1e-6&&at('hips').distanceTo(hips)<1e-6)
  a.dispose()
})
test('viewer pointing selects a nearby role, never a distant or off-axis role',()=>{
  const u={x:0,y:1.2,z:2}
  const a={x:0,z:0,height:1.55,id:0}
  const roles=[a,{...a,x:2,id:1},{...a,z:-4,id:2}]
  assert.equal(facingRole(u,new Vector3(0,0,-1),roles),0)
  assert.equal(facingRole(u,new Vector3(1,0,-1).normalize(),roles),1)
  assert.equal(facingRole(u,new Vector3(0,0,1),roles),null)
})

import {profile} from '../src/library.js'
test('height and behaviour restore independently while old cast snapshots retain common sizing',()=>{
  assert.deepEqual(profile(undefined),{})
  assert.deepEqual(profile({cm:Infinity,personality:'bad',species:'unlisted'}),{})
  const p={...placement,spacing:2}
  const spec={cm:75,personality:'curious',species:'mascot'}
  assert.deepEqual(profile(spec),spec)
  const a=actorAt({spec},0,p),b=actorAt({},1,p)
  assert.equal(a.height,.75)
  assert.equal(b.height,1.65)
  assert.ok(Math.abs(Math.hypot(a.x-b.x,a.z-b.z)-1.7)<.001)
})
