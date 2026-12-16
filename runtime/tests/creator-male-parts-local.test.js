import assert from 'node:assert/strict';import test from 'node:test';import {authoredMaleBytes,authoredMaleDonorBytes,authoredMaleDonorPartBytes} from '../creator-asset-build.mjs';import {parseAuthored,editAuthoredBase,setAuthoredBase} from '../src/creator-authored.js';import {presets} from '../src/creator-parts.js';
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

