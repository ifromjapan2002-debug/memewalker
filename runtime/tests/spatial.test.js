import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {decodeDepth,createRoom,inside,floorHit} from '../src/spatial.js'
test('little-endian axial depth, invalid and truncated samples, buffer reuse',()=>{
  const mm=Buffer.from([0,0,0xe8,3,0xff,0xff,0xc4,9]).toString('base64')
  const data={mm,w:2,h:2}
  const a=decodeDepth(data)
  assert.deepEqual([...a],[0,1,0,2.5])
  assert.equal(decodeDepth(data,a),a)
  for(const bad of [{mm,w:1,h:2},{...data,mm:mm.slice(0,-1)},{...data,mm:'$'.repeat(mm.length)},{...data,h:Infinity},null])
    assert.equal(decodeDepth(bad),null)
})
test('tracked room data expires, transforms into local floor space and does not claim manual confirmation',()=>{
  const room=createRoom(),o={x:2,y:1,z:-4}
  const b={kind:'seat',manual:true,...o,w:.5,h:.45,d:.4,yaw:0}
  const f={tracking:'normal',anchor:[],boxes:[b,{...b,x:NaN}]}
  room.ingest(f,100)
  assert.deepEqual(room.local(o,200),[{...b,manual:false,confirmed:false,x:0,y:0,z:0}])
  room.manual.push({...b,x:0,y:0,z:0})
  assert.deepEqual(room.local(o,250),room.manual)
  assert.deepEqual(room.local(o,1100),room.manual)
  room.clear()
  room.ingest(f,1200)
  room.ingest(null)
  assert.deepEqual(room.local(o,1300),[])
})
test('furniture marking rejects horizon, respects elevated seat and orientation',()=>{
  const c=new PerspectiveCamera(45,1,.1,100),o=new Vector3(1,2,0)
  c.position.set(1,3,1);c.lookAt(o);c.updateMatrixWorld()
  const p=floorHit(c,o,.5,.5,.5)
  assert.ok(Math.abs(p.z-.5)<1e-6&&Math.abs(p.x)<1e-6)
  c.lookAt(1,3,0);c.updateMatrixWorld()
  assert.equal(floorHit(c,o,.5,.5),null)
  assert.equal(inside({x:0,z:0,yaw:Math.PI/2,w:2,d:.1},p),true)
})
