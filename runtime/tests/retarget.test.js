import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion, QuaternionKeyframeTrack, Vector3} from 'three'
import {zipSync} from 'fflate'
import {createDemo} from '../src/motion.js'
import {loadModel} from '../src/assets.js'
import {glb, release} from '../src/model.js'
import {vrmaToMMD} from '../src/retarget.js'
import {vmd,vrm,vrma} from './assets-fixtures.js'

const file=(bytes,name)=>new File([bytes],name)
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-5, x+' vs '+y)

// Shift-JIS bytes for センター. Binary key timings and Bézier channels
// come from the same two-key VMD as native playback tests.
function vmdWithBone(encodedName){
  const motion=vmd()
  for(let offset=54;offset<54+222;offset+=111){
    motion.fill(0,offset,offset+15)
    motion.set(encodedName,offset)
  }
  return motion
}
for (const legacy of [false,true]) {
  test('VMD → VRM '+(legacy?'0.x':'1.0')+' / centre mode, failed swap, native VRMA priority',async()=>{
    const actor=await loadModel(file(vrm(legacy),'test.vrm'))
    try {
      const motion=vmdWithBone([0x83,0x5a,0x83,0x93,0x83,0x5e,0x81,0x5b])
      await actor.setMotion(file(motion,'dance.vmd'))
      assert.match(actor.report,/VMD → VRM/)
      assert.equal(actor.duration,1)
      actor.update(.016,.5,false,false,true)
      near(actor.body.position.x,.0125)
      near(actor.body.position.y,.0025)
      actor.update(.016,.5,true,false,true)
      near(actor.body.position.x,0)
      near(actor.body.position.y,.0025)
      await assert.rejects(actor.setMotion(file(vmd(''),'camera.vmd')),/カメラ/)
      await assert.rejects(actor.setMotion(file(vmd('unknown'),'alien.vmd')),/ボーン/)
      actor.update(.016,.5,false,false,true)
      near(actor.body.position.x,.0125)
      await actor.setMotion(file(zipSync({'dance.vmd':motion,'dance.vrma':vrma()}),'dance.zip'))
      actor.update(.016,.5,false,false,true)
      near(actor.body.position.length(),0)
      near(actor.vrm.humanoid.getNormalizedBoneNode('hips').position.x,legacy?-.25:.25)
      assert.match(actor.report,/VRMA 1トラック/)
    } finally {actor.dispose()}
  })
}

test('VRMA → MMD maps hip offsets and joint rotation to a Japanese bone rig',async()=>{
  const actor=createDemo()
  actor.mesh=actor.body.children[0]
  const labels=['下半身','上半身','頭']
  for(const side of ['左','右'])for(const bone of ['腕','ひじ','手首','足','ひざ','足首'])labels.push(side+bone)
  actor.mesh.skeleton.bones.forEach((b,i)=>b.name=labels[i])
  const source=await glb(vrma(),true)
  try {
    const animation=source.userData.vrmAnimations[0]
    const rotation=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),.6)
    animation.humanoidTracks.rotation.set('head',new QuaternionKeyframeTrack('head.quaternion',[0,1],[0,0,0,1,...rotation.toArray()]))
    const action=vrmaToMMD(animation,actor)
    action.sample(.5,false)
    assert.ok(actor.body.position.x>.1)
    const y=actor.body.position.y
    assert.ok(y>0)
    near(actor.body.getObjectByName('頭').quaternion.angleTo(new Quaternion()),.3)
    action.sample(.5,true)
    near(actor.body.position.x,0)
    near(actor.body.position.y,y)
    animation.restHipsPosition.y=0
    assert.throws(()=>vrmaToMMD(animation,actor),/腰/)
  } finally {release(source.scene);actor.dispose()}
})


test('VMD → VRM solves full-width Japanese foot IK keys in the destination rest frame',async()=>{
  const actor=await loadModel(file(vrm(),'test.vrm'))
  try {
    const motion=vmdWithBone([141,182,145,171,130,104,130,106]) // 左足ＩＫ
    await actor.setMotion(file(motion,'foot.vmd'))
    assert.match(actor.report,/足IK/)
    const foot=actor.vrm.humanoid.getNormalizedBoneNode('leftFoot')
    const before=foot.getWorldPosition(new Vector3())
    actor.update(.016,.5,true,false,true)
    const delta=foot.getWorldPosition(new Vector3()).sub(before)
    near(delta.x,.0125)
    near(delta.y,.0025)
    near(delta.z,0)
    near(actor.body.position.length(),0)
  } finally {actor.dispose()}
})
