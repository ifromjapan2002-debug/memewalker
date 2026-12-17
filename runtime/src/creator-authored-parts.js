import {usesLongDonor} from './creator-parts.js'
// Transplant authored CC0 primitives without replacing the target face or skin.
// The pinned beta VRMs have translation-only rest skeletons. Remap weights
// by exact joint name; preserve artist topology, UVs and texture data.
const clone=x=>JSON.parse(JSON.stringify(x))
const add=(a,b)=>a.map((x,i)=>x+b[i])
const sub=(a,b)=>a.map((x,i)=>x-b[i])
const zero=[0,0,0]
function worldPositions(j){
  const parent=new Map(),cache=new Map(),visiting=new Set()
  j.nodes.forEach((n,i)=>(n.children||[]).forEach(c=>{
    if(parent.has(c))throw Error('Multiple parents in authored rig')
    parent.set(c,i)
  }))
  function get(i){
    if(cache.has(i))return cache.get(i)
    const n=j.nodes[i]
    if(!n||visiting.has(i)||n.matrix||n.rotation?.some((v,k)=>Math.abs(v-[0,0,0,1][k])>1e-6)||n.scale?.some(v=>Math.abs(v-1)>1e-6))throw Error('Unsupported authored rig transform')
    visiting.add(i)
    const value=add(parent.has(i)?get(parent.get(i)):zero,n.translation||zero)
    visiting.delete(i);cache.set(i,value)
    return value
  }
  return get
}
function accessor(j,bin,id,type,component,bytes){
  const a=j.accessors[id],v=j.bufferViews[a.bufferView]
  if(a.type!==type||a.componentType!==component||a.sparse||v.buffer!==0)throw Error('Unsupported donor accessor')
  const start=(v.byteOffset||0)+(a.byteOffset||0),stride=v.byteStride||bytes
  if(start<0||stride<bytes||start+(a.count-1)*stride+bytes>bin.length)throw Error('Invalid donor accessor')
  return {a,view:new DataView(bin.buffer,bin.byteOffset,bin.byteLength),start,stride}
}
const vec=(a,i,k)=>a.view.getFloat32(a.start+i*a.stride+k*4,true)
function head(j){return j.extensions.VRM.humanoid.humanBones.find(b=>b.bone==='head').node}
function named(j,name){return j.nodes.findIndex(n=>n.name===name)}
function meshNode(j,mesh){return j.nodes.findIndex(n=>n.mesh===mesh)}
function materialTint(j,id,key,d){
  const neutral=key==='hair'?'#192438':'#ffffff'
  if(!d[key]||d[key]===neutral)return
  const c=[1,3,5].map(i=>parseInt(d[key].slice(i,i+2),16)/255)
  const m=j.materials[id],p=j.extensions.VRM.materialProperties[id].vectorProperties
  const old=p._Color||[1,1,1,1],shade=p._ShadeColor||[1,1,1,1]
  p._Color=[...c,old[3]];p._ShadeColor=[...c.map((x,i)=>key==='hair'?x*.66:x*shade[i]),shade[3]]
  if(key==='hair'&&p._EmissionColor)p._EmissionColor=[...c.map(x=>x*.08),p._EmissionColor[3]]
  m.pbrMetallicRoughness.baseColorFactor=[...c,old[3]]
}
export function composeAuthoredParts(j,bin,s,sbin,d){
  const targetTitle=j.extensions.VRM.meta.title,donorTitle=s.extensions.VRM.meta.title
  const male=targetTitle==='Sakurada Fumiriya'&&donorTitle==='HairSample_Male'
  if(!male&&(targetTitle!=='Sendagaya Shibu'||donorTitle!=='Sendagaya Shino'))throw Error('Unexpected CC0 part pairing')
  const prefix=male?'MW HairSample_Male ':'MW Shino '
  const swapHair=(male?d.authoredMaleHair===1:usesLongDonor(d.authoredHair)),swapOutfit=(male?d.authoredMaleOutfit:d.authoredOutfit)===1
  const donorBodyMesh=male?s.meshes.findIndex(m=>m.name==='Body.baked'):1
  const donorHairMesh=male?s.meshes.findIndex(m=>m.name==='Hair001.baked'):2
  if(donorBodyMesh<0||donorHairMesh<0)throw Error('Missing donor mesh')
  const targetHead=head(j),sourceHead=head(s),targetHair=meshNode(j,2),sourceHair=meshNode(s,donorHairMesh)
  const partMap=new Map(),roots=[]
  const isHood=name=>/^J_Sec_(?:C_Hood|[LR]_HoodString[12])(?:_end)?$/.test(name)
  function graft(id,kind){
    const n=s.nodes[id]
    if(!(kind==='hair'?n.name.startsWith('HairJoint-'):isHood(n.name))||n.mesh!==undefined||n.skin!==undefined)throw Error('Unexpected donor part chain')
    const index=j.nodes.length;partMap.set(id,index)
    const out=clone(n);out.name=prefix+n.name;delete out.children
    j.nodes.push(out)
    if(n.children?.length)out.children=n.children.map(child=>graft(child,kind))
    return index
  }
  if(swapHair){
    for(const id of s.nodes[sourceHead].children||[])if(s.nodes[id].name.startsWith('HairJoint-'))roots.push(graft(id,'hair'))
    if(!roots.length)throw Error('Missing donor hair roots')
    j.nodes[targetHead].children=[...(j.nodes[targetHead].children||[]),...roots]
    // Remove unused original hair spring chains; keep all body spring data.
    const ts=j.extensions.VRM.secondaryAnimation
    ts.boneGroups=ts.boneGroups.filter(g=>!g.bones.some(id=>j.nodes[id].name.startsWith('HairJoint-')))
  }
  if(male&&swapOutfit){
    // The hoodie has three extra chains attached to the upper chest, which
    // are absent in the vest base. Graft just those checked chains.
    const sourceChest=named(s,'J_Bip_C_UpperChest'),targetChest=named(j,'J_Bip_C_UpperChest')
    const hoodRoots=(s.nodes[sourceChest].children||[]).filter(id=>isHood(s.nodes[id].name))
    if(hoodRoots.length!==3||targetChest<0)throw Error('Unexpected hoodie rig')
    j.nodes[targetChest].children=[...(j.nodes[targetChest].children||[]),...hoodRoots.map(id=>graft(id,'hood'))]
  }
  {
    const ts=j.extensions.VRM.secondaryAnimation,ss=s.extensions.VRM.secondaryAnimation
    for(const g of ss.boneGroups.filter(g=>g.bones.every(id=>partMap.has(id)))){
      if(!g.bones.length)continue
      const group=clone(g)
      group.bones=g.bones.map(id=>partMap.get(id))
      group.colliderGroups=(g.colliderGroups||[]).map(i=>{
        const name=s.nodes[ss.colliderGroups[i].node].name
        const mapped=ts.colliderGroups.findIndex(c=>j.nodes[c.node].name===name)
        if(mapped<0)throw Error('Missing target hair collider')
        return mapped
      })
      if(group.center>=0){
        group.center=partMap.get(group.center)??named(j,s.nodes[group.center].name)
        if(group.center<0)throw Error('Missing target spring center')
      }
      ts.boneGroups.push(group)
    }
  }
  const sourceWorld=worldPositions(s),targetWorld=worldPositions(j)
  // All appended resources are remapped, and only referenced donor buffer
  // views are copied. Existing buffer offsets, indices and expressions stay.
  const chunks=[bin];let length=bin.length
  function append(bytes,desc={}){
    const pad=(4-length%4)%4
    if(pad){chunks.push(new Uint8Array(pad));length+=pad}
    const id=j.bufferViews.length
    j.bufferViews.push({...desc,buffer:0,byteOffset:length,byteLength:bytes.byteLength})
    chunks.push(bytes);length+=bytes.byteLength
    return id
  }
  function memo(fn){const map=new Map();return id=>{if(!map.has(id))map.set(id,fn(id));return map.get(id)}}
  const copyView=memo(id=>{
    const v=s.bufferViews[id]
    if(v.buffer!==0)throw Error('Unexpected donor buffer')
    return append(sbin.subarray(v.byteOffset||0,(v.byteOffset||0)+v.byteLength),v)
  })
  const copyAccessor=memo(id=>{
    const a=clone(s.accessors[id])
    if(a.sparse)throw Error('Unsupported sparse donor data')
    a.bufferView=copyView(a.bufferView)
    const index=j.accessors.length;j.accessors.push(a);return index
  })
  const copyImage=memo(id=>{
    const im=clone(s.images[id]);if(im.uri||im.bufferView===undefined)throw Error('Unexpected donor image')
    im.bufferView=copyView(im.bufferView)
    const index=j.images.length;j.images.push(im);return index
  })
  const copySampler=memo(id=>{const index=j.samplers.length;j.samplers.push(clone(s.samplers[id]));return index})
  const copyTexture=memo(id=>{
    const t=clone(s.textures[id]);t.source=copyImage(t.source)
    if(t.sampler!==undefined)t.sampler=copySampler(t.sampler)
    const index=j.textures.length;j.textures.push(t);return index
  })
  const copyMaterial=memo(id=>{
    const m=clone(s.materials[id]),vrm=clone(s.extensions.VRM.materialProperties[id])
    m.name=vrm.name=prefix+m.name
    for(const holder of [m,m.pbrMetallicRoughness||{}])for(const key of ['baseColorTexture','metallicRoughnessTexture','normalTexture','occlusionTexture','emissiveTexture']){
      if(holder[key])holder[key].index=copyTexture(holder[key].index)
    }
    for(const key of Object.keys(vrm.textureProperties||{}))if(vrm.textureProperties[key]>=0)vrm.textureProperties[key]=copyTexture(vrm.textureProperties[key])
    const index=j.materials.length;j.materials.push(m);j.extensions.VRM.materialProperties.push(vrm)
    const materialName=s.materials[id].name
    const bottom=male?/_Bottoms_.*_CLOTH/.test(materialName):id===12
    const key=male?(/_HAIR(?:_|$)/.test(materialName)?'hair':bottom||/_Tops_.*_CLOTH/.test(materialName)?'jacketColor':null):(id===14||id===15?'hair':id===10||id===12?'jacketColor':id===11?'trim':null)
    if(key&&!(bottom&&d.authoredBottomMode===1))materialTint(j,index,key,d)
    return index
  })
  function newAccessor(a,bytes,target,overrides={}){
    const v=append(new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength),target?{target}:{})
    const id=j.accessors.length
    j.accessors.push({...clone(a),...overrides,bufferView:v,byteOffset:0})
    return id
  }
  function remapMesh(mesh,skin){
    const src=s.meshes[mesh],original=s.skins[skin],at=src.primitives[0].attributes
    const positions=accessor(s,sbin,at.POSITION,'VEC3',5126,12)
    const joints=accessor(s,sbin,at.JOINTS_0,'VEC4',5123,8)
    const weights=accessor(s,sbin,at.WEIGHTS_0,'VEC4',5126,16)
    if(joints.a.count!==positions.a.count||weights.a.count!==positions.a.count)throw Error('Mismatched donor skin')
    if(src.primitives.some(p=>p.targets?.length||['POSITION','NORMAL','TEXCOORD_0','JOINTS_0','WEIGHTS_0'].some(k=>p.attributes[k]!==at[k])))throw Error('Unsupported donor mesh layout')
    const outPos=new Float32Array(positions.a.count*3),outJoints=new Uint16Array(positions.a.count*4)
    const map=new Map(),newJoints=[],offsets=new Map(),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
    function joint(slot){
      if(!offsets.has(slot)){
        const originalNode=original.joints[slot]
        if(originalNode===undefined)throw Error('Invalid donor skin joint')
        const id=partMap.get(originalNode)??named(j,s.nodes[originalNode].name)
        if(id<0)throw Error('Missing target joint: '+s.nodes[originalNode].name)
        if(!map.has(id)){map.set(id,newJoints.length);newJoints.push(id)}
        offsets.set(slot,{index:map.get(id),delta:sub(targetWorld(id),sourceWorld(originalNode))})
      }
      return offsets.get(slot)
    }
    for(let i=0;i<positions.a.count;i++){
      const v=[vec(positions,i,0),vec(positions,i,1),vec(positions,i,2)]
      let total=0
      for(let k=0;k<4;k++){
        const w=vec(weights,i,k)
        if(!Number.isFinite(w)||w<0)throw Error('Invalid donor skin weight')
        if(w===0)continue
        total+=w
        const slot=joints.view.getUint16(joints.start+i*joints.stride+k*2,true),m=joint(slot)
        outJoints[i*4+k]=m.index
        for(let q=0;q<3;q++)v[q]+=w*m.delta[q]
      }
      if(Math.abs(total-1)>.02)throw Error('Unexpected donor skin weight sum')
      for(let q=0;q<3;q++){
        outPos[i*3+q]=v[q];lo[q]=Math.min(lo[q],outPos[i*3+q]);hi[q]=Math.max(hi[q],outPos[i*3+q])
      }
    }
    const ib=new Float32Array(newJoints.length*16)
    newJoints.forEach((id,i)=>{
      const a=i*16,t=targetWorld(id)
      ib[a]=ib[a+5]=ib[a+10]=ib[a+15]=1
      for(let q=0;q<3;q++)ib[a+12+q]=-t[q]
    })
    const ibAccessor=newAccessor({type:'MAT4',componentType:5126,count:newJoints.length},ib)
    const skinId=j.skins.length
    j.skins.push({joints:newJoints,inverseBindMatrices:ibAccessor,skeleton:named(j,'Root')})
    const attrs={POSITION:newAccessor(positions.a,outPos,34962,{min:lo,max:hi}),
      JOINTS_0:newAccessor(joints.a,outJoints,34962,{min:undefined,max:undefined})}
    for(const [key,id] of Object.entries(at))if(!(key in attrs))attrs[key]=copyAccessor(id)
    return {skin:skinId,primitive:p=>({...clone(p),attributes:{...attrs},indices:copyAccessor(p.indices),material:copyMaterial(p.material)})}
  }
  const donorBodyMaterials=new Set(),removeBodyMaterials=new Set()
  // HairSample_Male contains no separate scalp cap. Remove the vest
  // model's cap, which would otherwise show through the alternate hair.
  if(swapHair){removeBodyMaterials.add(14);if(!male)donorBodyMaterials.add(14)}
  if(swapOutfit){
    for(const id of [10,11,12,13])removeBodyMaterials.add(id)
    const ids=male?s.materials.flatMap((m,id)=>/_(Tops|Bottoms|Shoes)_.*_CLOTH/.test(m.name)?[id]:[]):[10,11,12,13]
    if(ids.length!==(male?3:4))throw Error('Unexpected donor outfit materials')
    for(const id of ids)donorBodyMaterials.add(id)
  }
  j.meshes[1].primitives=j.meshes[1].primitives.filter(p=>!removeBodyMaterials.has(p.material))
  if(male&&swapOutfit){
    // The fitted donor trousers/shoes are narrower than Fumiriya's rest
    // body. Hide the covered lower-body skin triangles rather than enlarging
    // the artist mesh. Keep the original hands, neck, head, upper body,
    // skin material and shared vertex/weight data. The long hoodie overlaps
    // the cutoff (hip height + 10 cm), including in the seated pose.
    const cutoff=targetWorld(named(j,'J_Bip_C_Hips'))[1]+.10
    j.meshes[1].primitives=j.meshes[1].primitives.flatMap(p=>{
      if(p.material!==9)return [p]
      const pos=accessor(j,bin,p.attributes.POSITION,'VEC3',5126,12)
      const idx=accessor(j,bin,p.indices,'SCALAR',5125,4)
      if(idx.a.count%3)throw Error('Unexpected body skin triangles')
      const kept=[]
      for(let i=0;i<idx.a.count;i+=3){
        const tri=[0,1,2].map(k=>idx.view.getUint32(idx.start+(i+k)*idx.stride,true))
        if(tri.some(id=>id>=pos.a.count))throw Error('Invalid skin index')
        if(tri.some(id=>vec(pos,id,1)>=cutoff))kept.push(...tri)
      }
      if(!kept.length)return []
      if(kept.length===idx.a.count)return [p]
      return [{...p,indices:newAccessor(idx.a,Uint32Array.from(kept),34963,{count:kept.length,min:undefined,max:undefined})}]
    })
  }
  if(donorBodyMaterials.size){
    const body=meshNode(s,donorBodyMesh),mapped=remapMesh(donorBodyMesh,s.nodes[body].skin)
    const primitives=s.meshes[donorBodyMesh].primitives.filter(p=>donorBodyMaterials.has(p.material)).map(mapped.primitive)
    if(primitives.length!==donorBodyMaterials.size)throw Error('Missing donor body part')
    const index=j.meshes.length
    j.meshes.push({name:prefix+(!male&&swapHair&&swapOutfit?'scalp and outfit':!male&&swapHair?'scalp':'outfit'),primitives})
    const node=j.nodes.length;j.nodes.push({name:prefix+'body parts',mesh:index,skin:mapped.skin})
    j.scenes[j.scene||0].nodes.push(node)
  }
  if(swapHair){
    const mapped=remapMesh(donorHairMesh,s.nodes[sourceHair].skin),index=j.meshes.length
    j.meshes.push({name:prefix+(male?'side swept hair':'long hair'),primitives:s.meshes[donorHairMesh].primitives.map(mapped.primitive)})
    j.nodes[targetHair].mesh=index;j.nodes[targetHair].skin=mapped.skin
  }
  const pad=(4-length%4)%4
  const out=new Uint8Array(length+pad);let offset=0
  for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.byteLength}
  j.buffers[0].byteLength=out.length
  return out
}

