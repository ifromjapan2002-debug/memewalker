// Exercise a user's local, paired JSON and VRMA exports against synthetic rigs.
// No video, motion or filenames are persisted. Test *variation*, not accuracy.
import {readFile,stat} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {vrm} from '../runtime/tests/assets-fixtures.js'
import {loadModel} from '../runtime/src/assets.js'
import {glb,release} from '../runtime/src/model.js'
import {createDemo,createDriver} from '../runtime/src/motion.js'
import {vrmaToMMD} from '../runtime/src/retarget.js'
import {sampleStudio,validatePose} from '../runtime/src/studio-pose.js'

async function file(path){
  if(!path)throw Error('Usage: node tools/verify_pose.mjs motion.mwpose.json motion.vrma')
  if((await stat(path)).size>5_000_000)throw Error('Export is over the 5 MB limit')
  return readFile(path)
}

function kneeRange(clip,knee,step){
  let min=Infinity,max=-Infinity
  for(let i=0;i<clip.frames.length;i++){
    step(i/clip.fps)
    const q=knee.quaternion
    assert.ok(Number.isFinite(q.length())&&Math.abs(q.length()-1)<1e-4)
    min=Math.min(min,q.x)
    max=Math.max(max,q.x)
  }
  return [min,max]
}

const clip=validatePose(JSON.parse(await file(process.argv[2])))
const bytes=await file(process.argv[3])
for(const legacy of [false,true]){
  const actor=await loadModel(new File([vrm(legacy)],'skeleton.vrm'))
  try{
    const driver=createDriver(actor)
    const knee=actor.vrm.humanoid.getNormalizedBoneNode('leftLowerLeg')
    const raw=kneeRange(clip,knee,time=>{
      driver.pose({action:'ai',time,dt:1/clip.fps,ai:sampleStudio(clip,time)})
      actor.update(1/clip.fps,time,false,false,false)
    })
    driver.reset()
    await actor.setMotion(new File([bytes],'motion.vrma'))
    assert.ok(Math.abs(actor.duration-clip.duration)<.001,'Different durations')
    const imported=kneeRange(clip,knee,t=>actor.update(1/clip.fps,t,false,false,true))
    console.log(legacy?'VRM 0':'VRM 1',{raw,imported})
    assert.ok(raw.every((v,i)=>Math.abs(v-imported[i])<.002),'Check pairing and rotations')
  }finally{actor.dispose()}
}
const actor=createDemo()
actor.mesh=actor.body.children[0]
const labels=['下半身','上半身','頭']
for(const side of ['左','右'])for(const bone of ['腕','ひじ','手首','足','ひざ','足首'])labels.push(side+bone)
actor.mesh.skeleton.bones.forEach((b,i)=>b.name=labels[i])
const source=await glb(Uint8Array.from(bytes),true)
try{
  const action=vrmaToMMD(source.userData.vrmAnimations[0],actor)
  const knee=actor.body.getObjectByName('左ひざ')
  console.log('Japanese rig',{imported:kneeRange(clip,knee,t=>action.sample(t,false))})
}finally{
  release(source.scene)
  actor.dispose()
}
