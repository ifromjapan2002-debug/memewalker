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

import {encodeVRMA} from '../src/studio-vrma.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {VRMAnimationLoaderPlugin} from '@pixiv/three-vrm-animation'

test('VRMA exports a timed, mesh-free 15-bone skeleton read by the Pixiv plugin',async()=>{
  const frames=samples()
  for(let i=0;i<frames.length;i++) {
    const p=frames[i].landmarks
    for (const [j,x,y] of [[11,.17,.4],[12,-.17,.4],[13,.4,.4],[14,-.4,.4],[15,.6,.4+i*.01],[16,-.6,.4],
      [23,.1,0],[24,-.1,0],[25,.1,-.4],[26,-.1,-.4],[27,.1,-.8],[28,-.1,-.8]]) {
      p[j]={x,y,z:0,visibility:1}
    }
  }
  const clip=compilePose(frames,1)
  const loader=new GLTFLoader().register(parser=>new VRMAnimationLoaderPlugin(parser))
  for(const translate of [true,false]) {
    const gltf=await loader.parseAsync(encodeVRMA(clip,translate).buffer,'')
    assert.equal(gltf.parser.json.meshes,undefined)
    const animation=gltf.userData.vrmAnimations[0]
    assert.equal(animation.duration,1)
    assert.equal(animation.humanoidTracks.rotation.size,15)
    const arm=animation.humanoidTracks.rotation.get('leftLowerArm')
    assert.ok(Math.abs(arm.values.at(-2)-arm.values[2])>.1)
    const hips=animation.humanoidTracks.translation.get('hips')
    if (translate) assert.ok(hips.values.at(-3)>.2)
    else assert.equal(hips.values.at(-3),0)
  }
})

test('short occlusions are marked as estimates and full-frame loss counts for all joints',()=>{
  const seq=samples(45)
  seq[9]=null
  seq[10].landmarks[15].visibility=.05
  const clip=compilePose(seq,3)
  assert.equal(clip.detected,44)
  assert.equal(clip.quality.jointGaps[15],2)
  assert.equal(clip.quality.jointGaps[13],1)
  assert.ok(clip.frames[9].landmarks.every(p=>p.visibility<.4))
  assert.ok(clip.frames[10].landmarks[15].visibility<.4)
  assert.ok(clip.lowConfidence>=2)
})

test('long missing wrist is clearly flagged, follows its parent, and is never labelled measured',async()=>{
  const {qualityWarning}=await import('../src/studio-pose.js')
  const seq=samples(45)
  for(let i=0;i<seq.length;i++){
    const p=seq[i].landmarks
    p[11]={x:.15,y:.25,z:0,visibility:1}
    p[13]={x:.2+i*.005,y:.05,z:0,visibility:1}
    p[15]={x:p[13].x+.15,y:p[13].y-.13,z:0,visibility:i>=6&&i<39?0:.95}
    if(i>=6&&i<39)p[15].x=-4
  }
  const clip=compilePose(seq,3)
  assert.equal(clip.quality.jointGaps[15],33)
  assert.match(qualityWarning(clip),/左手首 2.2秒/)
  for(let i=6;i<39;i++){
    const p=clip.frames[i].landmarks
    assert.ok(p[15].visibility<.4 && p[15].visibility>.12)
    assert.ok(Math.abs(p[15].x-p[13].x)<.3)
  }
  // A full missing core joint is not a valid extraction.
  seq.forEach(m=>m.landmarks[15].visibility=0)
  assert.throws(()=>compilePose(seq,3),/腕や脚/)
})

test('fast arm swings retain amplitude while a held pose rejects small oscillating noise',()=>{
  const seq=samples(45)
  for(let i=0;i<seq.length;i++){
    const p=seq[i].landmarks
    const a=.65*Math.sin(2*Math.PI*3*i/15)
    p[11]={x:.15,y:.2,z:0,visibility:1}
    p[13]={x:.35,y:.2,z:0,visibility:1}
    p[15]={x:.35+.2*Math.cos(a),y:.2+.2*Math.sin(a),z:0,visibility:1}
    p[12]={x:-.15,y:.2,z:0,visibility:1}
    p[14]={x:-.35,y:.2,z:0,visibility:1}
    p[16]={x:-.55,y:.2+(i%2===0?.006:-.006),z:0,visibility:1}
  }
  const clip=compilePose(seq,3)
  const rawPeak=Math.max(...seq.slice(5,-5).map(m=>Math.abs(m.landmarks[15].y-.2)))
  const peak=Math.max(...clip.frames.slice(5,-5).map(m=>Math.abs(m.landmarks[15].y-.2)))
  assert.ok(peak/rawPeak>.9,'fast swing amplitude ratio '+peak/rawPeak)
  const error=Math.max(...clip.frames.slice(5,-5).map(m=>Math.abs(m.landmarks[16].y-.2)))
  assert.ok(error<.003,'held-pose jitter '+error)
})

test('legacy motion stays readable and optional 30Hz clips retain the original timeline',()=>{
  const clip=compilePose(samples(30),1,30)
  assert.equal(clip.fps,30)
  assert.equal(clip.frames.length,30)
  const old=compilePose(samples(),1)
  delete old.quality
  assert.equal(validatePose(old),old)
  assert.throws(()=>validatePose({...clip,quality:{jointGaps:Array(33).fill(1000)}}))
  assert.throws(()=>validatePose({...clip,fps:60}))
})

test('visible palm direction drives the wrist while unreliable fingers do not',async()=>{
  const {createDemo,createDriver}=await import('../src/motion.js')
  const {Quaternion}=await import('three')
  const actor=createDemo(),driver=createDriver(actor)
  const p=Array.from({length:33},()=>({x:0,y:0,z:0,visibility:0}))
  for(const [j,x,y,z] of [[11,.17,.4,0],[12,-.17,.4,0],[13,.35,.4,0],[14,-.35,.4,0],
    [15,.55,.4,0],[16,-.55,.4,0],[23,.1,0,0],[24,-.1,0,0],[25,.1,-.4,0],[26,-.1,-.4,0],[27,.1,-.8,0],[28,-.1,-.8,0]]){
    p[j]={x,y,z,visibility:1}
  }
  try{
    const hand=driver.rig.joints.leftHand.b,forearm=driver.rig.joints.leftLowerArm.b
    const pose=()=>driver.pose({action:'ai',ai:{landmarks:p,root:{x:0,y:0,z:0}},dt:1})
    pose()
    const h0=hand.getWorldQuaternion(new Quaternion()),f0=forearm.getWorldQuaternion(new Quaternion())
    p[17]={x:.57,y:.49,z:.01,visibility:.95};p[19]={x:.58,y:.50,z:-.01,visibility:.95}
    pose()
    assert.ok(hand.getWorldQuaternion(new Quaternion()).angleTo(h0)>.4)
    assert.ok(forearm.getWorldQuaternion(new Quaternion()).angleTo(f0)<1e-5)
    assert.ok(hand.getWorldQuaternion(new Quaternion()).angleTo(h0)<1)
    p[17].visibility=p[19].visibility=.1
    pose()
    assert.ok(hand.getWorldQuaternion(new Quaternion()).angleTo(h0)<1e-5)
  }finally{actor.dispose()}
})

test('AI dance grounds the estimated sole of a pitched shoe, not just its ankle',async()=>{
  const {createDriver}=await import('../src/motion.js')
  const {loadModel}=await import('../src/assets.js')
  const {avatarFile}=await import('../src/creator-model.js')
  const {defaults}=await import('../src/creator-parts.js')
  const {Quaternion,Vector3}=await import('three')
  const actor=await loadModel(avatarFile(defaults)),d=createDriver(actor)
  const legs=d.rig.limbs.map(({leg})=>({leg,rest:leg.c.b.getWorldQuaternion(new Quaternion()).invert()}))
  const p=Array.from({length:33},()=>({x:0,y:0,z:0,visibility:0}))
  for(const [j,x,y,z] of [[11,.17,.4,0],[12,-.17,.4,0],[13,.35,.4,0],[14,-.35,.4,0],
    [15,.55,.4,0],[16,-.55,.4,0],[23,.1,0,0],[24,-.1,0,0],[25,.1,-.4,0],[26,-.1,-.4,0],[27,.1,-.8,0],[28,-.1,-.8,0],
    [29,.1,-.85,-.03],[30,-.1,-.85,-.03],[31,.1,-.91,.08],[32,-.1,-.8,.08]]){
    p[j]={x,y,z,visibility:1}
  }
  try{
    for(let i=0;i<20;i++){
      p[31].y=-.85+.11*Math.sin(i*.3);p[32].y=-.85-.11*Math.sin(i*.3)
      d.pose({action:'ai',ai:{landmarks:p,root:{x:0,y:0,z:0}},dt:1/15,time:i/15})
      actor.update(1/15,i/15,false,false,false)
      let min=Infinity
      for(const {leg,rest} of legs){
        assert.ok(leg.sole)
        const foot=leg.c.b,q=foot.getWorldQuaternion(new Quaternion()).multiply(rest),pos=foot.getWorldPosition(new Vector3())
        for(const offset of Object.values(leg.sole))min=Math.min(min,pos.clone().add(offset.clone().applyQuaternion(q)).y)
      }
      assert.ok(Math.abs(min)<1e-5,'sole height '+min)
    }
  }finally{actor.dispose()}
})
