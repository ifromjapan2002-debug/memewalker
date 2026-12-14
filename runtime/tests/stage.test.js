import test from 'node:test'
import assert from 'node:assert/strict'
import {advance,lane,stride,validFrame,prepare} from '../src/stage.js'
test('shared timeline wraps with remainder, clamps, handles open duration',()=>{
  assert.deepEqual(advance(3,.5,2,4,false),{time:4,playing:false})
  assert.equal(advance(3,1,2,4,true).time,1)
  assert.equal(advance(3,1,2,0,true).time,5)
})
test('1..8 actors, centred even and odd rows, preserve original VMD positions',()=>{
  for(let n=1;n<=8;n++){
    for(const mode of ['rows','line','original']){
      const slots=Array.from({length:n},(_,i)=>lane(i,n,mode,1))
      assert.equal(slots.reduce((s,[x])=>s+x,0),0)
      assert.equal(new Set(slots.map(String)).size,mode==='original'?1:n)
    }
  }
})
test('same gait phase at all scales, camera-relative heading and deadzone',()=>{
  for(const h of [.05,.25,1.7,4,10]){
    assert.equal(stride(0,1,0,false,h,1).z,h*.7)
    assert.equal(stride(1,1,0,true,h,1).distance,1.65)
    assert.equal(stride(0,1,Math.PI/2,true,h,1).x,h*1.65)
  }
  assert.equal(stride(.01,0,0,true,1,1),null)
})
test('reject truncated and nonfinite matrices',()=>{
  const view=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
  assert.ok(!validFrame({view,projection:Array(16).fill(0)}))
  assert.ok(!validFrame({view:view.with(5,0),projection:view}))
  assert.ok(validFrame({view,projection:view,anchor:null}))
  assert.ok(!validFrame({view,projection:[1]}))
  assert.ok(!validFrame({view,projection:view,anchor:view.with(2,NaN)}))
})
test('bad member rolls back entire batch',async()=>{
  const disposed=[]
  await assert.rejects(prepare([1,2,3],async i=>{
    if(i===3)throw Error()
    return {dispose(){disposed.push(i)}}
  }))
  assert.deepEqual(disposed,[1,2])
})

import {modelBytes,guardCast} from '../src/memory.js'
import {Mesh,BoxGeometry,MeshBasicMaterial,Group,Texture} from 'three'
test('budget counts shared geometry and textures once and rejects an oversized cast',()=>{
  const root=new Group()
  const map=new Texture({width:1024,height:1024})
  const mesh=new Mesh(new BoxGeometry(),new MeshBasicMaterial({map}))
  root.add(mesh)
  const bytes=modelBytes(root)
  assert.ok(bytes>4*1024**2 && bytes<6*1024**2)
  root.add(mesh.clone())
  assert.equal(modelBytes(root),bytes)
  assert.throws(()=>guardCast(512*1024**2))
  guardCast(bytes*8)
})
