import {test} from 'node:test'
import assert from 'node:assert/strict'
import {measurePose,compilePose,sampleStudio,validatePose} from '../src/studio-pose.js'

function raw() {
  const worldLandmarks=[Array.from({length:33},()=>({x:.2,y:.1,z:-.1,visibility:.9}))]
  const landmarks=[Array.from({length:33},(_,j)=>({x:.5,y:j<23?.2:.5,z:.1}))]
  return {landmarks,worldLandmarks}
}
function samples(n=15) {
  return Array.from({length:n},(_,i)=>{
    const m=measurePose(raw(),1)
    m.center.x+=i*.02
    return m
  })
}

test('pose conversion preserves 3D orientation and confidence, rejects absent subjects',()=>{
  const input=raw()
  const m=measurePose(input,2)
  assert.deepEqual(m.landmarks[0], {x:.2,y:-.1,z:.1,visibility:.9})
  assert.deepEqual(m.center,{x:1,y:-.5,z:0})
  input.worldLandmarks[0][11].visibility=.1
  assert.equal(measurePose(input,2),null)
  assert.equal(measurePose({landmarks:[],worldLandmarks:[]},1),null)
})
test('interpolates short losses, constrains bone lengths and optionally removes drift',()=>{
  const sequence=samples()
  for (let i=0;i<sequence.length;i++) sequence[i].landmarks[13].x=.45+i*.01
  sequence[6]=null
  sequence[7].landmarks[13].visibility=0
  sequence[7].landmarks[13].x=-4
  const clip=compilePose(sequence,1)
  const lengths=clip.frames.map(f=>f.landmarks[13].x-f.landmarks[11].x)
  assert.ok(Math.min(...lengths)>.2 && Math.max(...lengths)-Math.min(...lengths)<1e-6)
  assert.equal(clip.detected,14)
  assert.ok(sampleStudio(clip,.5).root.x>.09)
  assert.equal(sampleStudio(clip,.5,false).root.x,0)
  assert.deepEqual(sampleStudio(clip,0).root,{x:0,y:0,z:0})
  assert.deepEqual(sampleStudio(clip,3).root,clip.frames.at(-1).root)
  assert.ok(Math.abs(sampleStudio(clip,.5).root.x - .5*(clip.frames[7].root.x+clip.frames[8].root.x))<1e-6)
})
test('whole-body absence and prolonged loss fail instead of manufacturing a clip',()=>{
  assert.throws(()=>compilePose(Array(15).fill(null),1),/全身/)
  const sequence=samples(60)
  sequence.fill(null,4,22)
  assert.throws(()=>compilePose(sequence,4),/1秒/)
})
test('JSON import checks clip length, shape, finite coordinates and visibility',()=>{
  const valid=JSON.parse(JSON.stringify(compilePose(samples(),1)))
  assert.equal(validatePose(valid).frames.length,15)
  for(const partial of [{fps:0},{frames:[]},{duration:2},{kind:'invalid'}]) {
    assert.throws(()=>validatePose({...valid,...partial}))
  }
  valid.frames[3].landmarks[0].visibility=1.01
  assert.throws(()=>validatePose(valid))
  valid.frames[3].landmarks[0].visibility=1
  valid.frames[3].root.x=Infinity
  assert.throws(()=>validatePose(valid))
})
