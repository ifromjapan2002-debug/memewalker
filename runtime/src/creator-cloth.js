import {Matrix4,Vector3} from 'three'

// A bounded, pose-space capsule projection for our own generated skort.
// No state is accumulated across frames; external models are not modified
// unless they explicitly carry our versioned authoring metadata.
export function creatorClothFit(scene,vrm){
  const skirt=scene.getObjectByName('Skort'),meta=skirt?.userData?.memeWalkerClothFit
  if(!skirt?.isSkinnedMesh||meta?.version!==1||!Number.isFinite(meta.scale)||meta.scale<1||meta.scale>2.2||
      !Number.isFinite(meta.build)||meta.build<.75||meta.build>1.3||!vrm)return null
  const g=skirt.geometry,pos=g.attributes.position,ids=g.attributes.skinIndex,weights=g.attributes.skinWeight
  if(pos.count>5000||!ids||!weights)return null
  const bones=['left','right'].map(side=>[vrm.humanoid.getRawBoneNode(side+'UpperLeg'),vrm.humanoid.getRawBoneNode(side+'LowerLeg')])
  if(bones.some(pair=>pair.some(b=>!b)))return null
  const rest=pos.array.slice(),matrices=skirt.skeleton.bones.map(()=>new Matrix4())
  const invWorld=new Matrix4(),blend=new Matrix4(),inv=new Matrix4()
  const v=new Vector3(),p=new Vector3(),nearest=new Vector3(),delta=new Vector3(),axis=new Vector3()
  const capsules=bones.map(()=>({a:new Vector3(),b:new Vector3(),axis:new Vector3()}))
  const radius=.045*meta.scale*(.5+.5*meta.build)
  const kneeRadius=.032*meta.scale*(.5+.5*meta.build)
  const baseY=Math.max(...Array.from({length:pos.count},(_,i)=>rest[i*3+1]))
  let changed=false
  return enabled=>{
    if(!enabled){
      if(changed){pos.array.set(rest);pos.needsUpdate=true;g.computeVertexNormals();changed=false}
      return {corrected:0,before:0,after:0}
    }
    scene.updateWorldMatrix(true,true)
    skirt.updateMatrixWorld(true)
    invWorld.copy(skirt.matrixWorld).invert()
    for(let i=0;i<bones.length;i++){
      const c=capsules[i]
      c.a.setFromMatrixPosition(bones[i][0].matrixWorld).applyMatrix4(invWorld)
      c.b.setFromMatrixPosition(bones[i][1].matrixWorld).applyMatrix4(invWorld)
      c.axis.subVectors(c.b,c.a)
    }
    for(let i=0;i<matrices.length;i++){
      matrices[i].copy(skirt.bindMatrixInverse).multiply(skirt.skeleton.bones[i].matrixWorld)
        .multiply(skirt.skeleton.boneInverses[i]).multiply(skirt.bindMatrix)
    }
    let corrected=0,before=0,after=0
    const distance=(p,c)=>{
      const t=Math.max(0,Math.min(1,delta.subVectors(p,c.a).dot(c.axis)/Math.max(1e-9,c.axis.lengthSq())))
      nearest.copy(c.a).addScaledVector(c.axis,t)
      delta.subVectors(p,nearest)
      return radius+(kneeRadius-radius)*t+.002*meta.scale-delta.length()
    }
    for(let i=0;i<pos.count;i++){
      v.fromArray(rest,i*3)
      if(baseY-v.y<.024*meta.scale){pos.setXYZ(i,v.x,v.y,v.z);continue}
      const e=blend.elements;e.fill(0)
      for(let j=0;j<4;j++){
        const w=weights.array[i*4+j],m=matrices[ids.array[i*4+j]]
        if(!w||!m)continue
        for(let k=0;k<16;k++)e[k]+=m.elements[k]*w
      }
      p.copy(v).applyMatrix4(blend)
      const penetration=Math.max(0,...capsules.map(c=>distance(p,c)))
      before=Math.max(before,penetration)
      if(penetration>1e-6&&Math.abs(blend.determinant())>1e-8){
        for(let pass=0;pass<3;pass++)for(const c of capsules){
          const depth=distance(p,c)
          if(depth<=0)continue
          if(delta.lengthSq()<1e-10)delta.set(p.x>=0?1:-1,0,0)
          p.addScaledVector(delta.normalize(),depth)
        }
        // Clamp displacement to avoid large jumps at extreme retargeted poses.
        axis.copy(v).applyMatrix4(blend)
        delta.subVectors(p,axis).clampLength(0,.065*meta.scale)
        p.copy(axis).add(delta)
        after=Math.max(after,0,...capsules.map(c=>distance(p,c)))
        v.copy(p).applyMatrix4(inv.copy(blend).invert());corrected++
      }else after=Math.max(after,penetration)
      pos.setXYZ(i,v.x,v.y,v.z)
    }
    if(corrected||changed){pos.needsUpdate=true;g.computeVertexNormals()}
    changed=corrected>0
    return {corrected,before,after}
  }
}
