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
