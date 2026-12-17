import assert from 'node:assert/strict'
import test from 'node:test'
import {authoredBytes,authoredMaleBytes,authoredDonorBytes} from '../creator-asset-build.mjs'
import {avatarBytes} from '../src/creator-model.js'
import {parseAuthored,setAuthoredBase} from '../src/creator-authored.js'
import {compactStarter} from '../src/creator-starter.js'
import {colors,parts,eyeChoices,heroineDraft,settings,visiblePresets,wardrobeChoices} from '../src/creator-parts.js'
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
  assert.ok(visiblePresets.every(([n])=>!['ミント','あんず','すみれ','基準メッシュ・試作'].includes(n)))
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
    assert.equal(choices.length,id===2?4:8)
    assert.deepEqual(choices.map(([,d])=>d[id===2?'authoredMaleOutfit':'authoredOutfit']),id===2?[0,1,0,1]:[0,1,1,1,2,2,2,3])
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
  const plain=parseAuthored(avatarBytes({...heroineDraft,authoredOutfit:0,authoredIrisStyle:0,authoredCrownLock:0,authoredAccessory:2}),true).doc
  const original=doc.nodes.find(n=>n.name==='MW original heroine outfit')
  assert.ok(original)
  assert.deepEqual(doc.extensions.VRM.humanoid,plain.extensions.VRM.humanoid)
  assert.deepEqual(doc.extensions.VRM.blendShapeMaster,plain.extensions.VRM.blendShapeMaster)
  assert.ok(!doc.meshes.flatMap(m=>m.primitives).some(p=>/_(Tops|AccessoryNeck|Bottoms)_.*_CLOTH|_HAIR_02$/i.test(doc.materials[p.material].name)))
  const garments=doc.meshes[original.mesh].primitives
  assert.ok(garments.some(p=>doc.materials[p.material].name.includes('Inner shorts')))
  assert.ok(!garments.some(p=>doc.materials[p.material].name.includes('Navy hair ribbon')))
  const lined=parseAuthored(avatarBytes({...heroineDraft,authoredAccessory:1}),true).doc
  assert.ok(lined.meshes.at(-1).primitives.some(p=>lined.materials[p.material].name.includes('Navy hair ribbon')))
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

test('heroine has an independent painted iris, opaque seat cover, and selective leg volume',()=>{
  setAuthoredBase(authoredBytes(),1);setAuthoredBase(authoredDonorBytes(),3)
  const before=parseAuthored(avatarBytes({...heroineDraft,authoredLegVolume:0}),true)
  const after=parseAuthored(avatarBytes(heroineDraft),true)
  const {doc,bin}=after
  const iris=doc.materials.find(m=>/EyeIris/.test(m.name))
  const image=doc.images[doc.textures[iris.pbrMetallicRoughness.baseColorTexture.index].source]
  const png=doc.bufferViews[image.bufferView]
  assert.equal(image.name,'MW original mint iris')
  assert.equal(bin[png.byteOffset+25],6) // RGBA
  const garment=doc.meshes.find(m=>m.name==='MW original blazer, skort lining and star')
  const inner=garment.primitives.find(p=>doc.materials[p.material].name.includes('Inner shorts'))
  const pos=doc.accessors[inner.attributes.POSITION]
  assert.ok(pos.max[1]>.985&&pos.min[1]<.815)
  assert.ok(pos.min[2]<-.09&&pos.max[2]>.11)
  assert.deepEqual(faceBytes(before),faceBytes(after))
  const skin=doc.meshes[1].primitives.find(p=>/Body.*SKIN/.test(doc.materials[p.material].name))
  const attr=doc.accessors[skin.attributes.POSITION],b=doc.bufferViews[attr.bufferView]
  const offset=(b.byteOffset||0)+(attr.byteOffset||0)
  const prior=new DataView(before.bin.buffer,before.bin.byteOffset,before.bin.byteLength)
  const actual=new DataView(bin.buffer,bin.byteOffset,bin.byteLength)
  let calfChanged=false
  for(let i=0;i<attr.count;i++){
    const at=offset+i*(b.byteStride||12),y=prior.getFloat32(at+4,true)
    const delta=Math.abs(actual.getFloat32(at,true)-prior.getFloat32(at,true))
    if(y>.30&&y<.50&&delta>.001)calfChanged=true
    if(y>1.0)assert.equal(delta,0)
  }
  assert.ok(calfChanged)
})


test('heroine defaults, shared skort cloth and five authored hairstyles remain independent',()=>{
  setAuthoredBase(authoredBytes(),1);setAuthoredBase(authoredDonorBytes(),3)
  assert.equal(heroineDraft.authoredSkin,colors.authoredSkin[1])
  assert.equal(heroineDraft.authoredAccessory,0)
  assert.ok(heroineDraft.authoredWaist<0)
  assert.equal(parts.authoredHair.length,5)
  const summer=parseAuthored(avatarBytes({...heroineDraft,...wardrobeChoices(false).at(-1)[1]}),true).doc
  assert.ok(summer.meshes.at(-1).name.includes('summer shirt'))
  assert.ok(summer.meshes.at(-1).primitives.some(p=>summer.materials[p.material].name.includes('Summer shirt')))
  const edited=parseAuthored(avatarBytes(heroineDraft),true).doc
  const swatches=edited.materials.filter(m=>/Original • (Inner shorts|Pleated skirt)/.test(m.name))
  assert.equal(swatches.length,2)
  assert.deepEqual(swatches[0].pbrMetallicRoughness.baseColorFactor,swatches[1].pbrMetallicRoughness.baseColorFactor)
  // Use exact baked geometry, not labels, to distinguish variants.
  const signatures=parts.authoredHair.map((_,i)=>{
    const {doc,bin}=parseAuthored(avatarBytes({...heroineDraft,authoredHair:i}),true)
    const mesh=doc.meshes.find(m=>m.name==='MW Shino long hair')||doc.meshes[2]
    const a=doc.accessors[mesh.primitives[0].attributes.POSITION],v=doc.bufferViews[a.bufferView]
    return Buffer.from(bin.subarray(v.byteOffset,v.byteOffset+v.byteLength)).toString('base64')
  })
  assert.equal(new Set(signatures).size,5)
})

test('authored eye spacing moves gaze pivots and lids without changing expression bindings',()=>{
  setAuthoredBase(authoredBytes(),1);setAuthoredBase(authoredMaleBytes(),2)
  for(const assetBase of [1,2]){
    const a=settings({assetBase,authoredEyeGap:-100}),b={...a,authoredEyeGap:100}
    assert.notEqual(previewGeometryKey(a,[]),previewGeometryKey(b,[]))
    const qa=parseAuthored(avatarBytes(a),true),qb=parseAuthored(avatarBytes(b),true)
    const gap=({doc})=>{
      const eyes=doc.extensions.VRM.humanoid.humanBones.filter(x=>/Eye$/.test(x.bone))
      assert.equal(eyes.length,2)
      return Math.abs(eyes.map(e=>doc.nodes[e.node].translation[0]).reduce((x,y)=>x-y))
    }
    assert.ok(gap(qb)>gap(qa)+.01)
    assert.notDeepEqual(faceBytes(qa),faceBytes(qb))
    assert.deepEqual(qa.doc.extensions.VRM.blendShapeMaster,qb.doc.extensions.VRM.blendShapeMaster)
  }
})

test('wardrobe changes leave the exact face geometry, iris, expression bindings and hair intact',()=>{
  setAuthoredBase(authoredBytes(),1);setAuthoredBase(authoredDonorBytes(),3)
  const crop=(doc,bin,i)=>{const v=doc.bufferViews[i];return bin.slice(v.byteOffset,v.byteOffset+v.byteLength)}
  const partsOf=({doc,bin})=>{
    const p=doc.meshes.find(m=>m.name==='MW Shino long hair').primitives[0]
    const image=doc.images.find(i=>i.name==='MW original mint iris')
    const irisId=doc.materials.findIndex(m=>/EyeIris/.test(m.name))
    return [faceBytes({doc,bin}),crop(doc,bin,image.bufferView),
      crop(doc,bin,doc.accessors[p.attributes.POSITION].bufferView),
      doc.extensions.VRM.blendShapeMaster,doc.materials[irisId].pbrMetallicRoughness.baseColorFactor]
  }
  const fixtures=wardrobeChoices(false).map(([,p])=>partsOf(parseAuthored(avatarBytes({...heroineDraft,...p}),true)))
  for(const next of fixtures.slice(1))assert.deepEqual(next,fixtures[0])
  const old={...heroineDraft};delete old.authoredIrisStyle;delete old.authoredFringe
  const normalized=settings(old)
  assert.equal(normalized.authoredIrisStyle,1)
  assert.equal(settings({...normalized,authoredOutfit:0}).authoredIrisStyle,1)
})

test('fringe varieties change local geometry without moving the rear hair rig',()=>{
  setAuthoredBase(authoredBytes(),1);setAuthoredBase(authoredDonorBytes(),3)
  for(const authoredHair of [0,1,2,3,4]){
    const model=patch=>parseAuthored(avatarBytes({...heroineDraft,authoredHair,...patch}),true)
    const roots=doc=>{
      const head=doc.extensions.VRM.humanoid.humanBones.find(b=>b.bone==='head').node
      return doc.nodes[head].children.filter(i=>doc.nodes[i].name.includes('HairJoint-'))
    }
    const a=model({authoredFringe:0}),b=model({authoredFringe:4})
    assert.deepEqual(roots(a.doc).map(i=>a.doc.nodes[i]),roots(b.doc).map(i=>b.doc.nodes[i]))
    const vertices=({doc,bin})=>{
      const p=(doc.meshes.find(m=>m.name==='MW Shino long hair')||doc.meshes[2]).primitives[0]
      const a=doc.accessors[p.attributes.POSITION],v=doc.bufferViews[a.bufferView]
      return new Float32Array(bin.buffer,bin.byteOffset+v.byteOffset,a.count*3)
    }
    const before=vertices(a),after=vertices(b)
    let changed=0
    for(let k=0;k<before.length;k+=3){
      if(before[k+1]<1.43||before[k+2]>0)assert.equal(before[k+1],after[k+1])
      else if(before[k+1]!==after[k+1])changed++
    }
    assert.ok(changed>40)
  }
})
