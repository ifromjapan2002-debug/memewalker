import assert from 'node:assert/strict'
import test from 'node:test'
import {authoredBytes,authoredMaleBytes,authoredDonorBytes} from '../creator-asset-build.mjs'
import {avatarBytes} from '../src/creator-model.js'
import {parseAuthored,setAuthoredBase} from '../src/creator-authored.js'
import {compactStarter} from '../src/creator-starter.js'
import {eyeChoices,heroineDraft,settings,visiblePresets,wardrobeChoices} from '../src/creator-parts.js'
import {library,previewGeometryKey} from '../src/creator-state.js'

const faceBytes=({doc,bin})=>{
  const p=doc.meshes[0].primitives[0]
  const a=doc.accessors[p.attributes.POSITION],b=doc.bufferViews[a.bufferView]
  return bin.subarray(b.byteOffset,b.byteOffset+b.byteLength)
}
test('game heroine starts with the authored 160 cm long-hair profile without erasing legacy saves',()=>{
  assert.deepEqual(settings(heroineDraft),heroineDraft)
  assert.equal(visiblePresets[0][1],heroineDraft)
  assert.equal(heroineDraft.authoredHair,1)
  assert.equal(heroineDraft.height,160)
  assert.ok(visiblePresets.every(([n])=>!['ミント','あんず','すみれ'].includes(n)))
  const old=library({getItem:()=>JSON.stringify([{id:1,name:'旧作',style:{assetBase:0,bodyProfile:0,jacket:2}}])}).records[0]
  assert.equal(old.style.jacket,2)
  assert.equal(old.style.bodyProfile,0)
  assert.equal(old.style.authoredBrowShape,0)
})

test('eye and brow tiles deform both CC0 faces and reach the preview geometry key',()=>{
  for(const [id,bytes] of [[1,authoredBytes()],[2,authoredMaleBytes()]]){
    setAuthoredBase(bytes,id)
    const style=settings({assetBase:id}),mark=previewGeometryKey(style,[])
    const original=faceBytes(parseAuthored(avatarBytes(style),true))
    for(const patch of [...eyeChoices.slice(1).map(([,d])=>d),...([1,2,3].map(authoredBrowShape=>({authoredBrowShape}))) ]){
      const next={...style,...patch}
      assert.notEqual(previewGeometryKey(next,[]),mark)
      const edited=parseAuthored(avatarBytes(next),true)
      assert.notDeepEqual(faceBytes(edited),original)
      assert.equal(edited.doc.extensions.VRM.humanoid.humanBones.length,parseAuthored(bytes).doc.extensions.VRM.humanoid.humanBones.length)
    }
    const choices=wardrobeChoices(id===2)
    assert.equal(choices.length,id===2?4:5)
    assert.deepEqual(choices.map(([,d])=>d[id===2?'authoredMaleOutfit':'authoredOutfit']),id===2?[0,1,0,1]:[0,1,1,1,2])
  }
})

test('starter texture repack preserves all non-image buffer bytes and CC0 provenance',async()=>{
  setAuthoredBase(authoredBytes(),1);setAuthoredBase(authoredDonorBytes(),3)
  const original=avatarBytes(heroineDraft),a=parseAuthored(original,true)
  const b=parseAuthored(await compactStarter(original,()=>new Uint8Array([1,2,3])),true)
  assert.deepEqual(a.doc.nodes,b.doc.nodes)
  assert.deepEqual(a.doc.meshes,b.doc.meshes)
  assert.deepEqual(a.doc.accessors,b.doc.accessors)
  assert.match(b.doc.extensions.VRM.meta.reference,/Sendagaya Shibu \+ Sendagaya Shino/)
  const ids=new Set(b.doc.images.map(i=>i.bufferView))
  const slice=(bin,{byteOffset=0,byteLength})=>bin.subarray(byteOffset,byteOffset+byteLength)
  b.doc.bufferViews.forEach((v,i)=>{
    assert.equal(v.byteOffset%4,0)
    if(ids.has(i))assert.deepEqual(slice(b.bin,v),new Uint8Array([1,2,3]))
    else assert.deepEqual(slice(b.bin,v),slice(a.bin,a.doc.bufferViews[i]))
  })
})

test('original heroine uniform preserves rig and skin, replaces the sample top and pin, and distinguishes licence scopes',()=>{
  setAuthoredBase(authoredBytes(),1);setAuthoredBase(authoredDonorBytes(),3)
  const mixed=avatarBytes(heroineDraft),{doc,bin}=parseAuthored(mixed,true)
  const plain=parseAuthored(avatarBytes({...heroineDraft,authoredOutfit:0}),true).doc
  const original=doc.nodes.find(n=>n.name==='MW original heroine outfit')
  assert.ok(original)
  assert.deepEqual(doc.extensions.VRM.humanoid,plain.extensions.VRM.humanoid)
  assert.deepEqual(doc.extensions.VRM.blendShapeMaster,plain.extensions.VRM.blendShapeMaster)
  assert.ok(!doc.meshes.flatMap(m=>m.primitives).some(p=>/_(Tops|AccessoryNeck|Bottoms)_.*_CLOTH|_HAIR_02$/i.test(doc.materials[p.material].name)))
  const garments=doc.meshes[original.mesh].primitives
  assert.ok(garments.some(p=>doc.materials[p.material].name.includes('Inner shorts')))
  assert.ok(garments.some(p=>doc.materials[p.material].name.includes('Navy hair ribbon')))
  assert.equal(plain.extensions.VRM.meta.licenseName,'CC0')
  assert.equal(doc.extensions.VRM.meta.licenseName,'Other')
  assert.match(doc.extensions.VRM.meta.otherLicenseUrl,/COPYRIGHT\.md$/)
  assert.throws(()=>parseAuthored(mixed),/Unverified CC0/)
  for(const p of garments){
    const a=doc.accessors[p.attributes.WEIGHTS_0],v=doc.bufferViews[a.bufferView]
    const weights=new Float32Array(bin.buffer,bin.byteOffset+v.byteOffset,a.count*4)
    for(let i=0;i<weights.length;i+=4)assert.ok(Math.abs(weights[i]+weights[i+1]+weights[i+2]+weights[i+3]-1)<1e-6)
  }
  assert.doesNotThrow(()=>avatarBytes({...heroineDraft,authoredShoulders:100,authoredWaist:-100,authoredHipWidth:100,authoredLegLength:100}))
})
