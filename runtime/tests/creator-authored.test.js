import assert from 'node:assert/strict'
import test from 'node:test'
import {authoredBytes,authoredMaleBytes} from '../creator-asset-build.mjs'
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

test('authored front, side and rear hair controls deform actual vertices and rebase only their spring chains',()=>{
  const {doc:a,bin:ab}=parseAuthored(source)
  const region={fringeLength:[17,20,23,34,37,40,43],sideLength:[26,30,46,58],backLength:[49,52,55]}
  const outputs=[]
  const slice=(bin,view)=>bin.subarray(view.byteOffset||0,(view.byteOffset||0)+view.byteLength)
  const bytesOf=(j,bin,id)=>slice(bin,j.bufferViews[j.accessors[id].bufferView])
  for(const [key,roots] of Object.entries(region)){
    const {doc:b,bin:bb}=parseAuthored(editAuthoredBase({...d,[key]:120},source),true)
    const changed=new Set()
    const collect=id=>{changed.add(id);for(const child of a.nodes[id].children||[])collect(child)}
    for(const root of roots){assert.deepEqual(b.nodes[root],a.nodes[root]);for(const child of a.nodes[root].children||[])collect(child)}
    for(let i=0;i<a.nodes.length;i++){
      if(changed.has(i))assert.ok(Math.abs(b.nodes[i].translation[1]-a.nodes[i].translation[1]*1.1)<1e-8)
      else assert.deepEqual(b.nodes[i],a.nodes[i])
    }
    const p=a.meshes[2].primitives[0]
    const edited=bytesOf(b,bb,p.attributes.POSITION)
    assert.notDeepEqual(edited,bytesOf(a,ab,p.attributes.POSITION))
    outputs.push(Buffer.from(edited))
    assert.deepEqual(b.meshes,a.meshes)
    assert.deepEqual(b.skins,a.skins)
    assert.deepEqual(b.extensions.VRM.secondaryAnimation,a.extensions.VRM.secondaryAnimation)
    for(const m of a.meshes)for(const p of m.primitives)for(const id of [p.indices,p.attributes.TEXCOORD_0,p.attributes.JOINTS_0,p.attributes.WEIGHTS_0]){
      if(id!==undefined)assert.ok(Buffer.from(bytesOf(b,bb,id)).equals(Buffer.from(bytesOf(a,ab,id))))
    }
    for(const s of a.skins){
      const old=bytesOf(a,ab,s.inverseBindMatrices),next=bytesOf(b,bb,s.inverseBindMatrices)
      const ov=new DataView(old.buffer,old.byteOffset,old.byteLength),nv=new DataView(next.buffer,next.byteOffset,next.byteLength)
      s.joints.forEach((id,i)=>{
        if(changed.has(id)){
          assert.notEqual(nv.getFloat32(i*64+52,true),ov.getFloat32(i*64+52,true))
          for(let k=0;k<12;k++)assert.equal(nv.getFloat32(i*64+k*4,true),ov.getFloat32(i*64+k*4,true))
        }else assert.ok(Buffer.from(old.subarray(i*64,i*64+64)).equals(Buffer.from(next.subarray(i*64,i*64+64))))
      })
    }
  }
  assert.ok(!outputs[0].equals(outputs[1])&&!outputs[1].equals(outputs[2])&&!outputs[0].equals(outputs[2]))
})

test('male CC0 preset uses the distinct authored male skeleton and geometry',()=>{
  const source=authoredMaleBytes(),male=presets.find(([,p])=>p.assetBase===2)[1]
  const {doc:a,bin:ab}=parseAuthored(source)
  assert.equal(a.extensions.VRM.meta.title,'Sakurada Fumiriya')
  assert.equal(a.accessors[a.meshes[1].primitives[0].attributes.POSITION].count,7824)
  assert.equal(a.accessors[a.meshes[2].primitives[0].attributes.POSITION].count,19198)
  setAuthoredBase(source,2)
  const {doc:b,bin:bb}=parseAuthored(avatarBytes(male),true)
  assert.deepEqual(a.meshes,b.meshes)
  assert.deepEqual(a.skins,b.skins)
  assert.deepEqual(a.extensions.VRM.humanoid,b.extensions.VRM.humanoid)
  assert.deepEqual(a.extensions.VRM.secondaryAnimation,b.extensions.VRM.secondaryAnimation)
  assert.deepEqual(a.extensions.VRM.blendShapeMaster,b.extensions.VRM.blendShapeMaster)
  assert.ok(Buffer.from(ab).equals(Buffer.from(bb)))
  assert.match(b.extensions.VRM.meta.reference,/Sakurada Fumiriya/)
  const {doc:c}=parseAuthored(avatarBytes({...male,hair:'#936542',iris:'#3270aa',width:50}),true)
  assert.deepEqual(c.materials[15].pbrMetallicRoughness.baseColorFactor.slice(0,3),[147/255,101/255,66/255])
  assert.deepEqual(c.materials[2].pbrMetallicRoughness.baseColorFactor.slice(0,3),[50/255,112/255,170/255])
  assert.deepEqual(c.extensions.VRM.humanoid,a.extensions.VRM.humanoid)
  assert.equal(parseAuthored(avatarBytes(d),true).doc.accessors[97].count,7796)
})
