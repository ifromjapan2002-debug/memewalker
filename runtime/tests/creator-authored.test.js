import assert from 'node:assert/strict'
import test from 'node:test'
import {authoredBytes,authoredMaleBytes,authoredDonorBytes,authoredMaleDonorBytes,authoredMaleDonorPartBytes} from '../creator-asset-build.mjs'
import {parseAuthored,editAuthoredBase,setAuthoredBase} from '../src/creator-authored.js'
import {avatarBytes} from '../src/creator-model.js'
import {presets,settings} from '../src/creator-parts.js'
const source=authoredBytes(),d=presets[7][1]

// The only intended secondary-animation differences on a non-swapped
// female are the skirt hit radius and its two dedicated collision groups.
function assertSkirtFit(original,edited){
  const before=original.extensions.VRM.secondaryAnimation,after=edited.extensions.VRM.secondaryAnimation
  const index=before.boneGroups.findIndex(g=>g.bones.length===6&&g.bones.every(i=>original.nodes[i].name.includes('_Skirt')))
  assert.ok(index>=0)
  assert.equal(after.colliderGroups.length,before.colliderGroups.length+2)
  assert.deepEqual(after.colliderGroups.slice(0,before.colliderGroups.length),before.colliderGroups)
  assert.deepEqual(after.boneGroups.map((g,i)=>i===index?before.boneGroups[i]:g),before.boneGroups)
  const old=before.boneGroups[index],group=after.boneGroups[index]
  assert.equal(group.hitRadius,.006)
  assert.deepEqual({...group,hitRadius:old.hitRadius,colliderGroups:old.colliderGroups},old)
  assert.deepEqual(group.colliderGroups,[before.colliderGroups.length,before.colliderGroups.length+1])
  group.colliderGroups.forEach((id,i)=>{
    const source=before.colliderGroups[old.colliderGroups[i]],fitted=after.colliderGroups[id]
    assert.equal(fitted.node,source.node)
    assert.deepEqual(fitted.colliders.map(c=>c.offset),source.colliders.map(c=>c.offset))
    assert.deepEqual(fitted.colliders.map(c=>c.radius),[.087,.081,.072])
    assert.ok(fitted.colliders.every((c,k)=>c.radius+group.hitRadius<source.colliders[k].radius+old.hitRadius))
  })
}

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
  assertSkirtFit(a,b)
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
    assertSkirtFit(a,b)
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

test('CC0 hair and outfit swaps use real donor primitives independently on the same face and skin',()=>{
  const donor=authoredDonorBytes()
  setAuthoredBase(donor,3)
  const {doc:original}=parseAuthored(source),{doc:shino}=parseAuthored(donor)
  assert.equal(shino.extensions.VRM.meta.title,'Sendagaya Shino')
  const mesh=(j,id)=>j.meshes[j.nodes[id].mesh]
  const skinParts=j=>j.meshes[1].primitives.filter(p=>p.material===9)
  const result={}
  for(const [name,patch] of Object.entries({hair:{authoredHair:1},outfit:{authoredOutfit:1},both:{authoredHair:1,authoredOutfit:1}})){
    const {doc:j,bin}=parseAuthored(avatarBytes({...d,...patch}),true)
    result[name]=j
    assert.deepEqual(j.meshes[0],original.meshes[0])
    assert.deepEqual(skinParts(j),skinParts(original))
    assert.deepEqual(j.extensions.VRM.humanoid,original.extensions.VRM.humanoid)
    assert.deepEqual(j.extensions.VRM.blendShapeMaster,original.extensions.VRM.blendShapeMaster)
    assert.equal(j.buffers[0].byteLength,bin.length)
    assert.match(j.extensions.VRM.meta.reference,/Sendagaya Shino/)
    for(const n of j.nodes.filter(n=>n.skin!==undefined&&n.mesh!==undefined)){
      const skin=j.skins[n.skin]
      assert.equal(new Set(skin.joints).size,skin.joints.length)
      assert.equal(j.accessors[skin.inverseBindMatrices].count,skin.joints.length)
      for(const p of j.meshes[n.mesh].primitives){
        const a=j.accessors[p.attributes.JOINTS_0],v=j.bufferViews[a.bufferView]
        const view=new DataView(bin.buffer,bin.byteOffset,bin.byteLength)
        for(let i=0;i<a.count;i++)for(let k=0;k<4;k++)
          assert.ok(view.getUint16((v.byteOffset||0)+(a.byteOffset||0)+i*(v.byteStride||8)+2*k,true)<skin.joints.length)
      }
    }
    assert.ok(j.bufferViews.every(v=>(v.byteOffset||0)+v.byteLength<=bin.length))
  }
  assert.equal(result.hair.accessors[mesh(result.hair,132).primitives[0].attributes.POSITION].count,12832)
  assert.equal(result.hair.meshes[1].primitives.filter(p=>[10,11,12,13].includes(p.material)).length,4)
  assert.deepEqual(mesh(result.outfit,132),mesh(original,132))
  assert.equal(result.outfit.meshes[1].primitives.filter(p=>[10,11,12,13].includes(p.material)).length,0)
  assert.equal(result.outfit.meshes.find(m=>m.name==='MW Shino outfit').primitives.length,4)
  assert.ok(result.both.meshes.some(m=>m.name==='MW Shino long hair'))
  for(const j of Object.values(result)){
    const springs=j.extensions.VRM.secondaryAnimation
    const skirt=springs.boneGroups.find(g=>g.bones.length===6&&g.bones.every(i=>j.nodes[i].name.includes('_Skirt')))
    assert.equal(skirt.hitRadius,.006)
    assert.deepEqual(skirt.colliderGroups.map(i=>springs.colliderGroups[i].colliders.map(c=>c.radius)),[[.087,.081,.072],[.087,.081,.072]])
    for(const group of springs.boneGroups.filter(g=>g!==skirt))assert.ok(group.colliderGroups.every(i=>!skirt.colliderGroups.includes(i)))
  }
  assert.ok(result.both.extensions.VRM.secondaryAnimation.boneGroups.some(g=>g.bones.some(id=>result.both.nodes[id].name.startsWith('MW Shino HairJoint-'))))
  assert.deepEqual(parseAuthored(avatarBytes(d),true).doc.meshes,original.meshes)
})


test('malformed authored GLB headers and JSON fail before mesh editing',()=>{
  for(const n of [0,12,20,27])assert.throws(()=>parseAuthored(source.subarray(0,n)),/Invalid base GLB/)
  const tiny=new Uint8Array(32),v=new DataView(tiny.buffer)
  v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,tiny.length,true)
  v.setUint32(16,0x4e4f534a,true)
  for(const n of [0,3,8,0xfffffffc]){
    v.setUint32(12,n,true)
    assert.throws(()=>parseAuthored(tiny),/Invalid base chunks/)
  }
  v.setUint32(12,4,true);v.setUint32(24,0,true);v.setUint32(28,0x004e4942,true)
  tiny.set(new TextEncoder().encode('oops'),20)
  assert.throws(()=>parseAuthored(tiny),/Invalid base JSON/)
  tiny.set(new TextEncoder().encode('null'),20)
  assert.throws(()=>parseAuthored(tiny),/Unverified CC0 base metadata/)
  assert.throws(()=>editAuthoredBase(d,authoredDonorBytes()),/Part donor cannot be edited as a base/)
  assert.equal(parseAuthored(source).doc.extensions.VRM.meta.title,'Sendagaya Shibu')
})

test('female and male face sculpting edits real positions and expression deltas without altering rig or textures',()=>{
  for(const [source,style] of [[authoredBytes(),d],[authoredMaleBytes(),presets[8][1]]]){
    const {doc:a,bin:ab}=parseAuthored(source)
    const before=parseAuthored(editAuthoredBase(style,source),true)
    const bytes=(j,bin,id)=>{const v=j.bufferViews[j.accessors[id].bufferView];return Buffer.from(bin.subarray(v.byteOffset||0,(v.byteOffset||0)+v.byteLength))}
    const p=a.meshes[0].primitives[0]
    const variants=[]
    for(const key of ['jaw','nose','lips']){
      const {doc:b,bin:bb}=parseAuthored(editAuthoredBase({...style,[key]:75},source),true)
      assert.deepEqual(b.meshes,a.meshes)
      assert.deepEqual(b.skins,a.skins)
      assert.deepEqual(b.extensions.VRM.blendShapeMaster,a.extensions.VRM.blendShapeMaster)
      assert.deepEqual(b.extensions.VRM.humanoid,a.extensions.VRM.humanoid)
      const next=bytes(b,bb,p.attributes.POSITION)
      assert.notDeepEqual(next,bytes(a,ab,p.attributes.POSITION),key)
      variants.push(next)
      assert.ok(p.targets.some(t=>!Buffer.from(bytes(b,bb,t.POSITION)).equals(Buffer.from(bytes(a,ab,t.POSITION)))))
      for(const id of [p.attributes.POSITION,p.attributes.NORMAL,...p.targets.flatMap(t=>[t.POSITION,t.NORMAL])].filter(i=>i!==undefined)){
        const v=bytes(b,bb,id),f=new DataView(v.buffer,v.byteOffset,v.byteLength)
        for(let i=0;i<v.length;i+=4)assert.ok(Number.isFinite(f.getFloat32(i,true)))
      }
      for(const m of a.meshes)for(const p of m.primitives)for(const id of [p.indices,p.attributes.JOINTS_0,p.attributes.WEIGHTS_0,p.attributes.TEXCOORD_0])
        if(id!==undefined)assert.deepEqual(bytes(b,bb,id),bytes(a,ab,id))
    }
    assert.notDeepEqual(variants[0],variants[1]);assert.notDeepEqual(variants[1],variants[2])
    assert.deepEqual(before.doc.meshes,a.meshes)
  }
})
test('independent skin, bottom and shoe tint preserves prior coupled clothing defaults',()=>{
  setAuthoredBase(authoredDonorBytes(),3)
  for(const [source,style] of [[authoredBytes(),d],[authoredMaleBytes(),presets[8][1]],[authoredBytes(),{...d,authoredOutfit:1}]]){
    const {doc:j}=parseAuthored(editAuthoredBase({...style,jacketColor:'#8899aa',authoredBottomMode:1,authoredBottom:'#c0a080',authoredShoes:'#997755',authoredSkin:'#ffe0c0'},source),true)
    const active=new Set(j.nodes.filter(n=>n.mesh!==undefined).flatMap(n=>j.meshes[n.mesh].primitives.map(p=>p.material)))
    for(const [re,c] of [[/_SKIN$/i,[255,224,192]],[/_Bottoms_.*_CLOTH/i,[192,160,128]],[/_Shoes_.*_CLOTH/i,[153,119,85]]]){
      const materials=j.materials.filter((m,i)=>active.has(i)&&re.test(m.name))
      assert.ok(materials.length,re.toString())
      for(const m of materials)assert.deepEqual(m.pbrMetallicRoughness.baseColorFactor.slice(0,3),c.map(x=>x/255))
    }
    const {doc:old}=parseAuthored(editAuthoredBase({...style,jacketColor:'#8899aa'},source),true)
    assert.deepEqual(old.materials[12].pbrMetallicRoughness.baseColorFactor.slice(0,3),[136/255,153/255,170/255])
  }
})
test('donor long hair length changes grafted bones and vertices while preserving face and outfit',()=>{
  setAuthoredBase(authoredDonorBytes(),3)
  const a=parseAuthored(editAuthoredBase({...d,authoredHair:1},source),true)
  const b=parseAuthored(editAuthoredBase({...d,authoredHair:1,authoredLongLength:115},source),true)
  const node=a.doc.nodes.findIndex(n=>a.doc.meshes[n.mesh]?.name==='MW Shino long hair')
  assert.ok(node>=0)
  const id=a.doc.meshes[a.doc.nodes[node].mesh].primitives[0].attributes.POSITION
  const get=({doc,bin})=>{const v=doc.bufferViews[doc.accessors[id].bufferView];return bin.subarray(v.byteOffset,v.byteOffset+v.byteLength)}
  assert.notDeepEqual(get(a),get(b))
  assert.deepEqual(a.doc.meshes,b.doc.meshes)
  const changed=a.doc.nodes.filter((n,i)=>JSON.stringify(n)!==JSON.stringify(b.doc.nodes[i]))
  assert.ok(changed.length>0&&changed.every(n=>n.name.startsWith('MW Shino HairJoint-')))
  assert.deepEqual(a.doc.extensions.VRM.blendShapeMaster,b.doc.extensions.VRM.blendShapeMaster)
})

test('pinned male donor is CC0 and compact package preserves every transplant byte',()=>{
  const original=authoredMaleDonorBytes(),packed=authoredMaleDonorPartBytes()
  const source=authoredMaleBytes(),style=presets[8][1]
  const a=parseAuthored(original).doc,b=parseAuthored(packed).doc
  assert.equal(a.extensions.VRM.meta.title,'HairSample_Male')
  assert.equal(a.extensions.VRM.meta.licenseName,'CC0')
  assert.equal(a.extensions.VRM.meta.commercialUssageName,'Allow')
  assert.equal(b.extensions.VRM.meta.licenseName,'CC0')
  assert.ok(packed.length<original.length*.35)
  assert.equal(b.meshes.length,2)
  assert.equal(b.materials.length,4)
  assert.throws(()=>editAuthoredBase(style,original),/Part donor/)
  for(const patch of [{authoredMaleHair:1},{authoredMaleOutfit:1},{authoredMaleHair:1,authoredMaleOutfit:1}]){
    setAuthoredBase(original,4)
    const full=editAuthoredBase({...style,...patch},source)
    setAuthoredBase(packed,4)
    assert.deepEqual(editAuthoredBase({...style,...patch},source),full)
  }
})
test('male donor hair and hoodie interchange without replacing the original face, skin or humanoid',()=>{
  const source=authoredMaleBytes(),style=presets[8][1],a=parseAuthored(source).doc
  setAuthoredBase(authoredMaleDonorPartBytes(),4)
  const hairNode=a.nodes.findIndex(n=>n.mesh===2)
  const skin=a.meshes[1].primitives.filter(p=>p.material===9)
  for(const [name,patch] of Object.entries({hair:{authoredMaleHair:1},outfit:{authoredMaleOutfit:1},both:{authoredMaleHair:1,authoredMaleOutfit:1}})){
    const {doc:j,bin}=parseAuthored(editAuthoredBase({...style,...patch},source),true)
    assert.deepEqual(j.meshes[0],a.meshes[0],name)
    const editedSkin=j.meshes[1].primitives.filter(p=>p.material===9)
    if(!patch.authoredMaleOutfit)assert.deepEqual(editedSkin,skin)
    else{
      assert.equal(editedSkin.length,3)
      assert.deepEqual(editedSkin.slice(1),skin.slice(2))
      assert.deepEqual(editedSkin[0].attributes,skin[0].attributes)
      const p=editedSkin[0],idx=j.accessors[p.indices],pos=j.accessors[p.attributes.POSITION]
      assert.ok(idx.count<a.accessors[skin[0].indices].count)
      const iv=j.bufferViews[idx.bufferView],pv=j.bufferViews[pos.bufferView],v=new DataView(bin.buffer,bin.byteOffset,bin.byteLength)
      for(let i=0;i<idx.count;i+=3){
        const ys=[0,1,2].map(k=>v.getFloat32((pv.byteOffset||0)+(pos.byteOffset||0)+v.getUint32((iv.byteOffset||0)+(idx.byteOffset||0)+(i+k)*4,true)*(pv.byteStride||12)+4,true))
        assert.ok(ys.some(y=>y>=1.24704943))
        assert.ok(ys.every(y=>y>1.1),'covered leg skin is still referenced')
      }
      assert.deepEqual(j.materials[9],a.materials[9])
    }
    assert.deepEqual(j.extensions.VRM.humanoid,a.extensions.VRM.humanoid)
    assert.deepEqual(j.extensions.VRM.blendShapeMaster,a.extensions.VRM.blendShapeMaster)
    assert.match(j.extensions.VRM.meta.reference,/HairSample_Male/)
    const groups=j.extensions.VRM.secondaryAnimation.boneGroups
    const activeHair=groups.filter(g=>g.bones.some(id=>j.nodes[id].name.includes('HairJoint-')))
    assert.equal(activeHair.length,patch.authoredMaleHair?8:13)
    assert.equal(groups.filter(g=>['Hood','HoodString'].includes(g.comment)).length,patch.authoredMaleOutfit?2:0)
    if(patch.authoredMaleHair){
      assert.match(j.meshes[j.nodes[hairNode].mesh].name,/side swept hair/)
      assert.ok(j.meshes[1].primitives.every(p=>p.material!==14))
      assert.ok(activeHair.every(g=>g.bones.every(i=>j.nodes[i].name.startsWith('MW HairSample_Male '))))
    }else assert.deepEqual(j.nodes[hairNode],a.nodes[hairNode])
    if(patch.authoredMaleOutfit){
      const outfit=j.meshes.find(m=>m.name==='MW HairSample_Male outfit')
      assert.equal(outfit.primitives.length,3)
      assert.ok(j.meshes[1].primitives.every(p=>![10,11,12,13].includes(p.material)))
      for(const g of groups.filter(g=>['Hood','HoodString'].includes(g.comment)))assert.ok(g.bones.every(i=>j.nodes[i].name.startsWith('MW HairSample_Male J_Sec_')))
    }else assert.deepEqual(j.meshes[1].primitives.filter(p=>[10,11,12,13].includes(p.material)),a.meshes[1].primitives.filter(p=>[10,11,12,13].includes(p.material)))
    // All remapped skin slots and weights are valid for referenced vertices.
    for(const n of j.nodes.filter(n=>j.meshes[n.mesh]?.name.startsWith('MW HairSample_Male'))){
      const attrs=j.meshes[n.mesh].primitives[0].attributes,sk=j.skins[n.skin]
      const ja=j.accessors[attrs.JOINTS_0],jv=j.bufferViews[ja.bufferView]
      const wa=j.accessors[attrs.WEIGHTS_0],wv=j.bufferViews[wa.bufferView]
      const v=new DataView(bin.buffer,bin.byteOffset,bin.byteLength)
      for(let i=0;i<ja.count;i++){
        let total=0
        for(let k=0;k<4;k++){
          const slot=v.getUint16((jv.byteOffset||0)+(ja.byteOffset||0)+i*(jv.byteStride||8)+k*2,true)
          const weight=v.getFloat32((wv.byteOffset||0)+(wa.byteOffset||0)+i*(wv.byteStride||16)+k*4,true)
          if(weight>0)assert.ok(slot<sk.joints.length)
          total+=weight
        }
        assert.ok(Math.abs(total-1)<.02)
      }
    }
  }
  const {doc:tinted}=parseAuthored(editAuthoredBase({...style,authoredMaleHair:1,authoredMaleOutfit:1,hair:'#aa5544',jacketColor:'#223344',authoredBottomMode:1,authoredBottom:'#998877',authoredShoes:'#667788'},source),true)
  for(const [re,color] of [[/_Hair_.*HAIR/,[170,85,68]],[/_Tops_/,[34,51,68]],[/_Bottoms_/,[153,136,119]],[/_Shoes_/,[102,119,136]]]){
    const m=tinted.materials.find(m=>m.name.startsWith('MW HairSample_Male ')&&re.test(m.name))
    assert.ok(m,re.toString())
    assert.deepEqual(m.pbrMetallicRoughness.baseColorFactor.slice(0,3),color.map(x=>x/255))
  }
})


test('authored eye width, height and tilt independently edit both eyelids with bounded extreme combinations',()=>{
  for(const [source,style] of [[authoredBytes(),d],[authoredMaleBytes(),presets[8][1]]]){
    const neutral=parseAuthored(editAuthoredBase(style,source),true)
    const {doc:a,bin:ab}=neutral,mesh=a.meshes[0],p=mesh.primitives.find(p=>/EyeWhite/i.test(a.materials[p.material].name))
    const read=(j,bin,id,components)=>{
      const a=j.accessors[id],v=j.bufferViews[a.bufferView],view=new DataView(bin.buffer,bin.byteOffset,bin.byteLength)
      const bytes=a.componentType===5123?2:4,start=(v.byteOffset||0)+(a.byteOffset||0),stride=v.byteStride||bytes*components
      return Array.from({length:a.count},(_,i)=>Array.from({length:components},(_,k)=>{
        const q=start+i*stride+k*bytes
        return a.componentType===5126?view.getFloat32(q,true):bytes===2?view.getUint16(q,true):view.getUint32(q,true)
      }))
    }
    const pos=state=>read(state.doc,state.bin,p.attributes.POSITION,3)
    const before=pos(neutral),ids=[...new Set(read(a,ab,p.indices,1).flat())]
    const sides=[-1,1].map(side=>ids.filter(i=>before[i][0]*side>0))
    const extent=(vertices,ids,axis)=>Math.max(...ids.map(i=>vertices[i][axis]))-Math.min(...ids.map(i=>vertices[i][axis]))
    const variant=patch=>parseAuthored(editAuthoredBase({...style,...patch},source),true)
    const verify=state=>{
      assert.deepEqual(state.doc.meshes,a.meshes)
      assert.deepEqual(state.doc.nodes,a.nodes)
      assert.deepEqual(state.doc.skins,a.skins)
      assert.deepEqual(state.doc.images,a.images)
      assert.deepEqual(state.doc.extensions.VRM.blendShapeMaster,a.extensions.VRM.blendShapeMaster)
      for(const i of [1,2]){
        const k=a.meshes[i].primitives[0].attributes.POSITION
        assert.deepEqual(read(state.doc,state.bin,k,3),read(a,ab,k,3))
      }
      assert.ok(mesh.primitives[0].targets.some(t=>JSON.stringify(read(state.doc,state.bin,t.POSITION,3))!==JSON.stringify(read(a,ab,t.POSITION,3))))
      assert.ok(pos(state).every(v=>v.every(Number.isFinite)))
    }
    for(const [key,axis] of [['authoredEyeWidth',0],['authoredEyeHeight',1]]){
      const large=variant({[key]:100}),small=variant({[key]:-100})
      verify(large);verify(small)
      const lp=pos(large),sp=pos(small)
      for(const side of sides){
        const original=extent(before,side,axis)
        assert.ok(extent(lp,side,axis)>original*1.08,key+' increase')
        assert.ok(extent(sp,side,axis)<original*.92,key+' decrease')
      }
    }
    const tilted=variant({authoredEyeTilt:100}),down=variant({authoredEyeTilt:-100})
    verify(tilted);verify(down)
    const up=pos(tilted),dn=pos(down)
    for(const side of sides){
      const sorted=side.slice().sort((i,j)=>Math.abs(before[i][0])-Math.abs(before[j][0]))
      const inner=sorted[0],outer=sorted.at(-1)
      const shear=arr=>(arr[outer][1]-before[outer][1])-(arr[inner][1]-before[inner][1])
      assert.ok(shear(up)>.003)
      assert.ok(shear(dn)<-.003)
    }
    for(const w of [-100,100])for(const h of [-100,100])for(const t of [-100,100]){
      const state=variant({authoredEyeWidth:w,authoredEyeHeight:h,authoredEyeTilt:t})
      assert.ok(pos(state).every(v=>v.every(Number.isFinite)))
    }
    for(const x of [-100,100])variant({width:x,jaw:x,lips:x,nose:x,authoredEyeWidth:x,authoredEyeHeight:x,authoredEyeTilt:x})
    assert.deepEqual(editAuthoredBase({...style,authoredEyeWidth:0,authoredEyeHeight:0,authoredEyeTilt:0},source),editAuthoredBase(style,source))
  }
})

test('authored body editing moves actual skin, clothes and rig together while retaining topology',()=>{
  setAuthoredBase(authoredDonorBytes(),3)
  setAuthoredBase(authoredMaleDonorPartBytes(),4)
  const read=(j,bin,id,n)=>{
    const a=j.accessors[id],v=j.bufferViews[a.bufferView],dv=new DataView(bin.buffer,bin.byteOffset,bin.byteLength)
    const start=(v.byteOffset||0)+(a.byteOffset||0),stride=v.byteStride||n*4
    return Array.from({length:a.count},(_,i)=>Array.from({length:n},(_,k)=>dv.getFloat32(start+i*stride+k*4,true)))
  }
  const raw=(j,bin,id)=>{
    const v=j.bufferViews[j.accessors[id].bufferView]
    return Buffer.from(bin.subarray(v.byteOffset||0,(v.byteOffset||0)+v.byteLength))
  }
  function skeleton(j){
    const parent=new Map(),cache=new Map()
    j.nodes.forEach((n,i)=>(n.children||[]).forEach(c=>parent.set(c,i)))
    const get=i=>{
      if(cache.has(i))return cache.get(i)
      const v=(j.nodes[i].translation||[0,0,0]).map((x,k)=>x+(parent.has(i)?get(parent.get(i))[k]:0))
      cache.set(i,v);return v
    }
    return {get,bone:name=>get(j.extensions.VRM.humanoid.humanBones.find(b=>b.bone===name).node)}
  }
  const width=r=>Math.abs(r.bone('leftUpperArm')[0]-r.bone('rightUpperArm')[0])
  const scale=j=>j.nodes.find(n=>n.name==='MW Height')?.scale[0]||1
  const leg=(j,r)=>(r.bone('hips')[1]-r.bone('leftFoot')[1])*scale(j)
  for(const [source,style,swap] of [[authoredBytes(),d,{authoredHair:1,authoredOutfit:1,authoredLongLength:115}],[authoredMaleBytes(),presets[8][1],{authoredMaleHair:1,authoredMaleOutfit:1}]]){
    const variant=patch=>parseAuthored(editAuthoredBase({...style,...patch},source),true)
    const a=variant({}),rig=skeleton(a.doc),body=a.doc.meshes[1].primitives[0],pos=body.attributes.POSITION
    const normal=a.doc.meshes[1].primitives[0].attributes.NORMAL
    const wide=variant({authoredShoulders:100}),narrow=variant({authoredShoulders:-100})
    assert.ok(width(skeleton(wide.doc))>width(rig)*1.12)
    assert.ok(width(skeleton(narrow.doc))<width(rig)*.88)
    const waist=variant({authoredWaist:100}),w0=read(a.doc,a.bin,pos,3),w1=read(waist.doc,waist.bin,pos,3)
    const spine=rig.bone('spine'),hips=rig.bone('hips'),mid=hips[0],waistY=hips[1]+(spine[1]-hips[1])*.8
    const ids=w0.flatMap((v,i)=>Math.abs(v[1]-waistY)<.015&&Math.abs(v[0]-mid)>.055?[i]:[])
    assert.ok(ids.length>5)
    assert.ok(ids.some(i=>Math.abs(w1[i][0]-mid)>Math.abs(w0[i][0]-mid)*1.10))
    const hipY=hips[1]-(hips[1]-(rig.bone('leftLowerLeg')[1]+rig.bone('rightLowerLeg')[1])/2)*.12
    for(const options of [{},swap]){
      const base=variant(options),wide=variant({...options,authoredHipWidth:100}),narrow=variant({...options,authoredHipWidth:-100})
      const [points,larger,smaller]=[base,wide,narrow].map(({doc,bin})=>read(doc,bin,pos,3))
      const hipIds=points.flatMap((v,i)=>Math.abs(v[1]-hipY)<.025&&Math.abs(v[0]-mid)>.055?[i]:[])
      assert.ok(hipIds.length>5)
      assert.ok(hipIds.some(i=>Math.abs(larger[i][0]-mid)>Math.abs(points[i][0]-mid)*1.12))
      assert.ok(hipIds.some(i=>Math.abs(smaller[i][0]-mid)<Math.abs(points[i][0]-mid)*.88))
      const kneeY=rig.bone('leftLowerLeg')[1]
      for(const [i,v] of points.entries()){
        assert.deepEqual(larger[i].slice(1),v.slice(1))
        if(v[1]>=waistY||v[1]<=kneeY)assert.deepEqual(larger[i],v)
      }
    }
    const longer=variant({authoredLegLength:100}),shorter=variant({authoredLegLength:-100})
    assert.ok(leg(longer.doc,skeleton(longer.doc))>leg(a.doc,rig)*1.04)
    assert.ok(leg(shorter.doc,skeleton(shorter.doc))<leg(a.doc,rig)*.96)
    // The top of the base mesh and foot soles remain at the same displayed
    // height (the rest-space leg change is compensated by the height wrapper).
    function top(s){return Math.max(...s.doc.meshes.flatMap(m=>m.primitives.map(p=>s.doc.accessors[p.attributes.POSITION].max?.[1]||0)))*scale(s.doc)}
    assert.ok(Math.abs(top(longer)-top(a))<.003)
    assert.ok(Math.abs(top(shorter)-top(a))<.003)
    assert.deepEqual(editAuthoredBase({...style,authoredShoulders:0,authoredWaist:0,authoredHipWidth:0,authoredLegLength:0},source),editAuthoredBase(style,source))
    for(const [patch,reference] of [[{authoredShoulders:100,authoredWaist:-100,authoredHipWidth:100,authoredLegLength:100},a],[{...swap,authoredShoulders:-100,authoredWaist:100,authoredHipWidth:-100,authoredLegLength:-100},variant(swap)],[{...swap,authoredShoulders:100,authoredWaist:-100,authoredHipWidth:100,authoredLegLength:100},variant(swap)]]){
      const state=variant(patch),{doc:j,bin}=state,r=skeleton(j)
      assert.deepEqual(j.meshes,reference.doc.meshes)
      assert.deepEqual(j.skins,reference.doc.skins)
      assert.deepEqual(j.extensions.VRM.humanoid,reference.doc.extensions.VRM.humanoid)
      assert.deepEqual(j.extensions.VRM.blendShapeMaster,reference.doc.extensions.VRM.blendShapeMaster)
      assert.deepEqual(j.images,reference.doc.images)
      assert.notDeepEqual(raw(j,bin,pos),raw(reference.doc,reference.bin,pos))
      assert.notDeepEqual(raw(j,bin,normal),raw(reference.doc,reference.bin,normal))
      for(const m of j.meshes)for(const p of m.primitives){
        for(const id of [p.indices,p.attributes.JOINTS_0,p.attributes.WEIGHTS_0,p.attributes.TEXCOORD_0])
          if(id!==undefined)assert.deepEqual(raw(j,bin,id),raw(reference.doc,reference.bin,id))
      }
      for(const s of j.skins){
        const matrices=read(j,bin,s.inverseBindMatrices,16)
        s.joints.forEach((id,i)=>r.get(id).forEach((x,k)=>assert.ok(Math.abs(x+matrices[i][12+k])<1e-5)))
      }
      assert.ok(j.extensions.VRM.secondaryAnimation.colliderGroups.every(g=>g.colliders.every(c=>c.radius>0&&Number.isFinite(c.radius)&&Object.values(c.offset).every(Number.isFinite))))
    }
  }
})

test('each revised fringe bends the brow locks without moving the rear hair or facial geometry',()=>{
  setAuthoredBase(authoredDonorBytes(),3)
  for(const authoredHair of [0,1]){
    const build=authoredFringe=>parseAuthored(editAuthoredBase({...d,authoredHair,authoredFringe},source),true)
    const original=build(0)
    const positions=({doc:j,bin},id)=>{
      const a=j.accessors[id],b=j.bufferViews[a.bufferView],start=(b.byteOffset||0)+(a.byteOffset||0)
      const view=new DataView(bin.buffer,bin.byteOffset+start)
      return Array.from({length:a.count},(_,i)=>[0,4,8].map(k=>view.getFloat32(i*(b.byteStride||12)+k,true)))
    }
    const mesh=original.doc.meshes.find(m=>m.name==='MW Shino long hair')||original.doc.meshes[2]
    const p=mesh.primitives[0].attributes.POSITION,face=original.doc.meshes[0].primitives[0].attributes.POSITION
    const a=positions(original,p),originalFace=positions(original,face)
    for(const variant of [1,2,3,4]){
      const edited=build(variant),b=positions(edited,p)
      let changed=0
      a.forEach(([x,y,z],i)=>{
        const [xx,yy,zz]=b[i],delta=Math.hypot(xx-x,yy-y,zz-z)
        assert.ok(delta<.038,'fringe movement exceeded scalp-fitting range')
        if(z>.02)assert.equal(delta,0,'rear hair moved')
        if(delta>.001)changed++
      })
      assert.ok(changed>20,'fringe was not reshaped')
      assert.deepEqual(positions(edited,face),originalFace)
    }
  }
})

test('summer shirt reaches the waistband with a closed torso and blazer buttons are seated domes',()=>{
  const build=authoredOutfit=>parseAuthored(editAuthoredBase({...d,authoredOutfit},source),true)
  const find=({doc},name)=>doc.meshes.at(-1).primitives.find(p=>doc.materials[p.material].name.endsWith(name))
  const shirt=build(3),shirtShell=find(shirt,'Summer shirt')
  const a=shirt.doc.accessors[shirtShell.attributes.POSITION],b=shirt.doc.bufferViews[a.bufferView]
  const v=new DataView(shirt.bin.buffer,shirt.bin.byteOffset+(b.byteOffset||0)+(a.byteOffset||0))
  for(let i=0;i<48;i++)assert.ok(v.getFloat32(i*12+4,true)<1,'tucked hem stops above waistband')
  const id=shirt.doc.accessors[shirtShell.indices],ib=shirt.doc.bufferViews[id.bufferView]
  const ix=new DataView(shirt.bin.buffer,shirt.bin.byteOffset+(ib.byteOffset||0)+(id.byteOffset||0))
  assert.ok(Array.from({length:6},(_,i)=>ix.getUint16((47*6+i)*2,true)).includes(0),'front seam has an open slit')
  for(const p of shirt.doc.meshes[1].primitives.filter(p=>/_SKIN$/.test(shirt.doc.materials[p.material].name))){
    const ia=shirt.doc.accessors[p.indices],view=shirt.doc.bufferViews[ia.bufferView],vv=new DataView(shirt.bin.buffer,shirt.bin.byteOffset+(view.byteOffset||0)+(ia.byteOffset||0))
    const pos=shirt.doc.accessors[p.attributes.POSITION],pb=shirt.doc.bufferViews[pos.bufferView]
    const pv=new DataView(shirt.bin.buffer,shirt.bin.byteOffset+(pb.byteOffset||0)+(pos.byteOffset||0))
    for(let i=0;i<ia.count;i+=3)assert.ok(![0,1,2].every(k=>{
      const j=ia.componentType===5125?vv.getUint32((i+k)*4,true):vv.getUint16((i+k)*2,true)
      const offset=j*(pb.byteStride||12),y=pv.getFloat32(offset+4,true)
      return y>=.993&&y<=1.242&&Math.abs(pv.getFloat32(offset,true)-.00028)<.120
    }),'covered navel triangle is still drawn')
  }
  const coat=build(2),buttons=find(coat,'Antique brass')
  const pa=coat.doc.accessors[buttons.attributes.POSITION],pb=coat.doc.bufferViews[pa.bufferView]
  const p=new DataView(coat.bin.buffer,coat.bin.byteOffset+(pb.byteOffset||0)+(pa.byteOffset||0))
  for(let b=0;b<3;b++){
    const row=b*49,crown=(row+48)*12
    const rim=Array.from({length:16},(_,i)=>p.getFloat32((row+i)*12,true))
    assert.ok(Math.min(...rim)>.002,'button overlaps opening')
    assert.ok(p.getFloat32(crown+8,true)<p.getFloat32(row*12+8,true),'button has no domed profile')
  }
})
