import assert from 'node:assert/strict'
import test from 'node:test'
import {authoredBytes} from '../creator-asset-build.mjs'
import {parseAuthored,editAuthoredBase,setAuthoredBase} from '../src/creator-authored.js'
import {avatarBytes} from '../src/creator-model.js'
import {presets,settings} from '../src/creator-parts.js'
const source=authoredBytes(),d=presets[7][1]
test('pinned original CC0 asset has authored geometry, UVs, bones and blend shapes',()=>{
  const {doc}=parseAuthored(source)
  assert.equal(doc.extensions.VRM.meta.licenseName,'CC0')
  assert.equal(doc.meshes[0].primitives[0].targets.length,41)
  assert.ok(doc.extensions.VRM.humanoid.humanBones.length>=50)
  assert.equal(doc.accessors[doc.meshes[0].primitives[0].attributes.POSITION].count,2339)
  assert.equal(doc.accessors[doc.meshes[1].primitives[0].attributes.POSITION].count,7796)
  assert.equal(doc.accessors[doc.meshes[2].primitives[0].attributes.POSITION].count,15206)
  assert.ok(doc.images.length>20)
})
test('direct edit preserves original topology, UVs, textures, skin weights and expression bindings',()=>{
  const {doc:a,bin:ab}=parseAuthored(source)
  const {doc:b,bin:bb}=parseAuthored(editAuthoredBase({...d,width:100,hair:'#be925d',height:175},source),true)
  assert.deepEqual(b.meshes,a.meshes)
  assert.deepEqual(b.skins,a.skins)
  assert.deepEqual(b.extensions.VRM.blendShapeMaster,a.extensions.VRM.blendShapeMaster)
  assert.deepEqual(b.extensions.VRM.humanoid,a.extensions.VRM.humanoid)
  assert.deepEqual(b.extensions.VRM.secondaryAnimation,a.extensions.VRM.secondaryAnimation)
  assert.equal(b.extensions.VRM.meta.licenseName,'CC0')
  assert.equal(b.nodes.at(-1).name,'MW Height')
  assert.deepEqual(b.materials[15].pbrMetallicRoughness.baseColorFactor.slice(0,3),[190/255,146/255,93/255])
  const slice=(bin,view)=>bin.subarray(view.byteOffset||0,(view.byteOffset||0)+view.byteLength)
  const p=a.meshes[0].primitives[0],pos=p.attributes.POSITION
  assert.notDeepEqual(slice(ab,a.bufferViews[a.accessors[pos].bufferView]),slice(bb,b.bufferViews[b.accessors[pos].bufferView]))
  for(const m of a.meshes)for(const p of m.primitives)for(const id of [p.indices,p.attributes.TEXCOORD_0,p.attributes.JOINTS_0,p.attributes.WEIGHTS_0]){
    if(id!==undefined){const v=a.bufferViews[a.accessors[id].bufferView];assert.ok(Buffer.from(slice(ab,v)).equals(Buffer.from(slice(bb,v))))}
  }
  for(const image of a.images){const v=a.bufferViews[image.bufferView];assert.ok(Buffer.from(slice(ab,v)).equals(Buffer.from(slice(bb,v))))}
})
test('authored preset goes through the normal avatar export path, legacy remains VRM 1.0',()=>{
  setAuthoredBase(source)
  const {doc}=parseAuthored(avatarBytes(d),true)
  assert.equal(doc.extensions.VRM.meta.licenseName,'CC0')
  const legacy=avatarBytes(settings({})),v=new DataView(legacy.buffer)
  const j=JSON.parse(new TextDecoder().decode(legacy.subarray(20,20+v.getUint32(12,true))))
  assert.ok(j.extensions.VRMC_vrm)
})

test('authored edits never mutate the source or accumulate on subsequent exports',()=>{
  const snapshot=Buffer.from(source)
  const first=editAuthoredBase({...d,width:75},source)
  editAuthoredBase({...d,width:-75},source)
  const again=editAuthoredBase({...d,width:75},source)
  assert.ok(source.equals(snapshot))
  assert.deepEqual(first,again)
})
