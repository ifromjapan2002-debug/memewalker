import {manufacturedParts} from '../assets/creator-parts/index.js'
import {isOriginalOutfit,usesLongDonor} from './creator-parts.js'
import {addHeroineOutfit,applyHeroineIris,draftTitle,projectRights,shapeHairProfile} from './creator-heroine-outfit.js'
import {composeAuthoredParts} from './creator-authored-parts.js'
import {sculptAuthoredBody} from './creator-authored-body.js'
import {sculptAuthoredFace} from './creator-authored-face.js'
// Direct editing of the pinned CC0 beta VRM. No mesh regeneration.
// The source is bundled at build time; no runtime network requests.
const sources=new Map()
export function setAuthoredBase(bytes,id=1){sources.set(id,bytes)}
function base(id=1){
  if(!sources.has(id)){
    const key=id===4?'__mwAuthoredMaleDonor':id===3?'__mwAuthoredDonor':id===2?'__mwAuthoredMale':'__mwAuthoredBase'
    const encoded=globalThis[key]
    if(typeof encoded!=='string')throw Error('CC0 素体が同梱されていません')
    const binary=atob(encoded),bytes=new Uint8Array(binary.length)
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i)
    sources.set(id,bytes)
    delete globalThis[key]
  }
  return sources.get(id)
}
export function parseAuthored(bytes,edited=false){
  if(!(bytes instanceof Uint8Array)||bytes.byteLength<28)throw Error('Invalid base GLB')
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if(v.getUint32(0,true)!==0x46546c67||v.getUint32(4,true)!==2||v.getUint32(8,true)!==bytes.length)throw Error('Invalid base GLB')
  const n=v.getUint32(12,true),off=28+n
  // Validate chunk bounds before reading the BIN header, even for a truncated GLB.
  if(n===0||n%4!==0||off>bytes.byteLength||v.getUint32(16,true)!==0x4e4f534a)throw Error('Invalid base chunks')
  const binLength=v.getUint32(20+n,true)
  if(binLength%4!==0||v.getUint32(24+n,true)!==0x004e4942||off+binLength!==bytes.length)throw Error('Invalid base chunks')
  let doc
  try{doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(20,20+n)))}catch{throw Error('Invalid base JSON')}
  const meta=doc?.extensions?.VRM?.meta
  const mixed=edited&&meta?.title===draftTitle&&meta?.licenseName==='Other'&&meta?.otherLicenseUrl===projectRights
  if(!mixed&&(meta?.licenseName!=='CC0'||(!edited&&!['Sendagaya Shibu','Sakurada Fumiriya','Sendagaya Shino','HairSample_Male'].includes(meta.title))))throw Error('Unverified CC0 base metadata')
  return {doc,bin:bytes.subarray(off)}
}
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)
const neutral={hair:'#192438',iris:'#ffffff',jacketColor:'#ffffff',trim:'#ffffff'}
// The pinned asset has 14 artist-authored spring chains. Classify whole
// chains by their root, not individual vertices, so neighboring strands
// retain their original topology and attachment to the scalp.
const hairRegions={fringeLength:[17,20,23,34,37,40,43],sideLength:[26,30,46,58],backLength:[49,52,55]}
function editHairLength(j,bin,d,regions=hairRegions){
  const factors=Object.fromEntries(Object.keys(regions).map(k=>[k,1+Math.max(-30,Math.min(30,(d[k]??100)-100))*(k==='authoredLongLength' ? .01 : .005)]))
  if(Object.values(factors).every(f=>f===1))return
  const view=new DataView(bin.buffer,bin.byteOffset,bin.byteLength)
  const accessor=(id,type,component,bytes)=>{
    const a=j.accessors[id],b=j.bufferViews[a.bufferView]
    if(a.type!==type||a.componentType!==component||a.sparse||b.buffer!==0)throw Error('Unsupported hair accessor')
    return {a,start:(b.byteOffset||0)+(a.byteOffset||0),stride:b.byteStride||bytes}
  }
  const skin=j.skins[j.nodes[132].skin],ib=accessor(skin.inverseBindMatrices,'MAT4',5126,64)
  const changes=new Map()
  const parent=new Map()
  j.nodes.forEach((node,id)=>(node.children||[]).forEach(child=>parent.set(child,id)))
  function globalY(id){
    let y=0
    for(let at=id;at!==undefined;at=parent.get(at))y+=j.nodes[at].translation?.[1]||0
    return y
  }
  const isHair=id=>/^(?:MW Shino )?HairJoint-/.test(j.nodes[id].name)
  // Mesh nodes and the pinned skeleton use identity rotation and scale.
  // The inverse-bind translation therefore gives the original root height.
  for(const [key,roots] of Object.entries(regions)){
    const factor=factors[key]
    if(factor===1)continue
    for(const root of roots){
      const index=skin.joints.indexOf(root)
      if(!isHair(root))throw Error('Unexpected hair rig')
      const pivot=index<0?globalY(root):-view.getFloat32(ib.start+index*ib.stride+52,true)
      const walk=(id,delta,first)=>{
        const node=j.nodes[id],t=node.translation
        if(!isHair(id)||!t)throw Error('Unexpected hair chain')
        const dy=first?0:t[1]*(factor-1)
        if(!first)node.translation=[t[0],t[1]+dy,t[2]]
        const total=delta+dy
        changes.set(id,{factor,pivot,delta:total})
        for(const child of node.children||[])walk(child,total,false)
      }
      walk(root,0,true)
    }
  }
  const mesh=j.meshes[j.nodes[132].mesh],attrs=mesh.primitives[0].attributes
  if(mesh.primitives.some(p=>['POSITION','NORMAL','JOINTS_0','WEIGHTS_0'].some(k=>p.attributes[k]!==attrs[k])))throw Error('Unexpected hair topology')
  const pos=accessor(attrs.POSITION,'VEC3',5126,12),norm=accessor(attrs.NORMAL,'VEC3',5126,12)
  const joints=accessor(attrs.JOINTS_0,'VEC4',5123,8),weights=accessor(attrs.WEIGHTS_0,'VEC4',5126,16)
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
  for(let i=0;i<pos.a.count;i++){
    const p=pos.start+i*pos.stride,n=norm.start+i*norm.stride
    const y=view.getFloat32(p+4,true)
    let dy=0,stretch=1
    for(let k=0;k<4;k++){
      const joint=skin.joints[view.getUint16(joints.start+i*joints.stride+k*2,true)]
      const c=changes.get(joint),w=view.getFloat32(weights.start+i*weights.stride+k*4,true)
      if(c){dy+=w*(y-c.pivot)*(c.factor-1);stretch+=w*(c.factor-1)}
    }
    if(dy||stretch!==1){
      view.setFloat32(p+4,y+dy,true)
      // Approximate inverse-transpose for the locally blended axial stretch.
      const nv=[view.getFloat32(n,true),view.getFloat32(n+4,true)/stretch,view.getFloat32(n+8,true)]
      const len=Math.hypot(...nv)||1
      for(let q=0;q<3;q++)view.setFloat32(n+q*4,nv[q]/len,true)
    }
    for(let q=0;q<3;q++){const val=view.getFloat32(p+q*4,true);lo[q]=Math.min(lo[q],val);hi[q]=Math.max(hi[q],val)}
  }
  pos.a.min=lo;pos.a.max=hi
  // Rebase every skin sharing the changed bones; otherwise the authored
  // spring chains would pull the edited vertices out of their rest pose.
  const done=new Set()
  for(const s of j.skins){
    if(done.has(s.inverseBindMatrices))continue
    done.add(s.inverseBindMatrices)
    const a=accessor(s.inverseBindMatrices,'MAT4',5126,64)
    s.joints.forEach((id,i)=>{
      const dy=changes.get(id)?.delta
      if(!dy)return
      const p=a.start+i*a.stride
      for(let q=0;q<3;q++)view.setFloat32(p+48+q*4,view.getFloat32(p+48+q*4,true)-dy*view.getFloat32(p+16+q*4,true),true)
    })
  }
}
// The pinned Shibu skin has thigh radial extents of approximately 87, 81
// and 72 mm at the three existing collider heights (see CreatorAnatomy).
// The stock 81 mm spheres plus 20 mm skirt particle radius produce an
// oversized collision envelope near the hem. Give the six skirt chains
// their own fitted colliders, leaving every other spring group untouched.
function fitAuthoredSkirt(j){
  const springs=j.extensions.VRM.secondaryAnimation
  const skirt=springs.boneGroups.find(g=>g.bones.length===6&&g.bones.every(id=>/^J_Sec_[LR]_Skirt(Back|Front|Side)$/.test(j.nodes[id].name)))
  if(!skirt||skirt.colliderGroups.length!==2)throw Error('Unexpected authored skirt rig')
  const radii=[.087,.081,.072]
  skirt.colliderGroups=skirt.colliderGroups.map(id=>{
    const source=springs.colliderGroups[id]
    if(!/^J_Bip_[LR]_UpperLeg$/.test(j.nodes[source.node].name)||source.colliders.length!==3)throw Error('Unexpected authored thigh colliders')
    const index=springs.colliderGroups.length
    springs.colliderGroups.push({...source,colliders:source.colliders.map((c,i)=>({...c,radius:radii[i]}))})
    return index
  })
  skirt.hitRadius=.006
}
export function editAuthoredBase(d,bytes=base(d.assetBase===2?2:1)){
  const {doc:j,bin:original}=parseAuthored(bytes)
  // Shino is a part donor, not an editable base: its mesh/material indices differ.
  if(['Sendagaya Shino','HairSample_Male'].includes(j.extensions.VRM.meta.title))throw Error('Part donor cannot be edited as a base')
  let bin=new Uint8Array(original)
  const {VRM:vrm}=j.extensions
  const male=vrm.meta.title==='Sakurada Fumiriya',sourceTitle=vrm.meta.title
  // Source has shared accessor arrays across material primitives. Edit each
  // accessor once; keep indices, UVs, skin weights, images and bones intact.
  const face=j.meshes[0],width=1+(d.width??0)*.0004
  if(width!==1){
    const positions=new Set(),normals=new Map()
    for(const p of face.primitives){
      positions.add(p.attributes.POSITION)
      normals.set(p.attributes.NORMAL,true)
      for(const t of p.targets||[]){if(t.POSITION!==undefined)positions.add(t.POSITION);if(t.NORMAL!==undefined)normals.set(t.NORMAL,false)}
    }
    const view=new DataView(bin.buffer)
    const edit=(id,normal=false,unit=false)=>{
      const a=j.accessors[id],b=j.bufferViews[a.bufferView]
      if(a.componentType!==5126||a.type!=='VEC3'||a.sparse||b.buffer!==0)throw Error('Unsupported source accessor')
      const stride=b.byteStride||12,start=(b.byteOffset||0)+(a.byteOffset||0),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
      for(let i=0;i<a.count;i++){
        const k=start+i*stride,p=[0,1,2].map(q=>view.getFloat32(k+q*4,true))
        p[0]*=normal?1/width:width
        if(unit){const len=Math.hypot(...p)||1;for(let q=0;q<3;q++)p[q]/=len}
        for(let q=0;q<3;q++){view.setFloat32(k+4*q,p[q],true);const val=view.getFloat32(k+4*q,true);lo[q]=Math.min(lo[q],val);hi[q]=Math.max(hi[q],val)}
      }
      if(a.min)a.min=lo
      if(a.max)a.max=hi
    }
    for(const id of positions)edit(id)
    for(const [id,unit] of normals)edit(id,true,unit)
  }
  sculptAuthoredFace(j,bin,d)
  if(!male&&!usesLongDonor(d.authoredHair))editHairLength(j,bin,d.authoredHair===4?{...d,sideLength:d.sideLength-23,backLength:d.backLength-29}:d)
  // Preserve the original textures and MToon settings, tint only selected
  // materials. White means no tint. The source's second hair material is
  // an accessory/overlay and is intentionally left alone.
  for(const [key,ids] of Object.entries(male?{hair:[0,14,15,16],iris:[2],jacketColor:[10,12],trim:[11]}:{hair:[4,14,15],iris:[5],jacketColor:[10,12],trim:[11]})){
    if(!d[key]||d[key]===neutral[key])continue
    const c=rgb(d[key])
    for(const id of ids){
      if(id===12&&d.authoredBottomMode===1)continue
      const m=j.materials[id],p=vrm.materialProperties[id],v=p.vectorProperties
      const old=v._Color||[1,1,1,1],oldShade=v._ShadeColor||[1,1,1,1]
      v._Color=[...c,old[3]]
      v._ShadeColor=[...c.map((x,i)=>key==='hair'?x*.66:x*oldShade[i]),oldShade[3]]
      if(key==='hair'&&v._EmissionColor)v._EmissionColor=[...c.map(x=>x*.08),v._EmissionColor[3]]
      m.pbrMetallicRoughness.baseColorFactor=[...c,old[3]]
    }
  }
  if(sourceTitle==='Sendagaya Shibu'&&(usesLongDonor(d.authoredHair)||d.authoredOutfit===1)){
    const donor=parseAuthored(base(3))
    if(donor.doc.extensions.VRM.meta.title!=='Sendagaya Shino')throw Error('Unexpected part donor')
    bin=composeAuthoredParts(j,bin,donor.doc,donor.bin,d)
  }
  if(male&&(d.authoredMaleHair===1||d.authoredMaleOutfit===1)){
    const donor=parseAuthored(base(4))
    if(donor.doc.extensions.VRM.meta.title!=='HairSample_Male')throw Error('Unexpected male part donor')
    bin=composeAuthoredParts(j,bin,donor.doc,donor.bin,d)
  }
  if(sourceTitle==='Sendagaya Shibu'){
    if(usesLongDonor(d.authoredHair)){
      const head=vrm.humanoid.humanBones.find(b=>b.bone==='head').node
      const roots=(j.nodes[head].children||[]).filter(i=>j.nodes[i].name.startsWith('MW Shino HairJoint-'))
      if(!roots.length)throw Error('Missing long hair roots')
      const requested=d.authoredLongLength??100
      const value=d.authoredHair===2?Math.round(71+(requested-85)*.58):requested
      // Roots over the brow belong to a distinct group in the pinned
      // donor. Back length doesn't scale them; H-front style doesn't edit
      // any rear or long side chain.
      const isFringe=i=>j.nodes[i].translation[1]>.117&&j.nodes[i].translation[2]<-.071
      editHairLength(j,bin,{...d,authoredLongLength:value},{
        authoredLongLength:roots.filter(i=>!isFringe(i)),fringeLength:roots.filter(isFringe)
      })
    }
    fitAuthoredSkirt(j)
  }
  // Independent, neutral-by-default tints. Apply after transplantation so
  // copied donor materials receive the same colors. White preserves textures.
  for(const [key,pattern] of [['authoredSkin',/_SKIN$/i],['authoredBottom',/_Bottoms_.*_CLOTH/i],['authoredShoes',/_Shoes_.*_CLOTH/i]]){
    if(key==='authoredBottom'&&d.authoredBottomMode!==1||!d[key]||d[key]==='#ffffff')continue
    const c=rgb(d[key])
    j.materials.forEach((m,id)=>{
      if(!pattern.test(m.name))return
      const v=vrm.materialProperties[id].vectorProperties,old=v._Color||[1,1,1,1],shade=v._ShadeColor||[1,1,1,1]
      v._Color=[...c,old[3]]
      v._ShadeColor=[...c.map((x,i)=>x*shade[i]),shade[3]]
      m.pbrMetallicRoughness.baseColorFactor=[...c,old[3]]
    })
  }
  const originalOutfit=!male&&isOriginalOutfit(d.authoredOutfit)
  const editedIris=!male&&d.authoredIrisStyle===1
  const editedHair=!male&&(d.authoredCrownLock===1||d.authoredAccessory!==2)
  if(!male)shapeHairProfile(j,bin,d)
  if(editedIris)bin=applyHeroineIris(j,bin,d)
  if(originalOutfit||editedHair)bin=addHeroineOutfit(j,bin,d,originalOutfit)

  // A shared scene wrapper scales the entire skeleton and its meshes
  // together, preserving skin-space relationships.
  const bodyLengthDelta=sculptAuthoredBody(j,bin,d)
  const scale=(d.height??(male?192:162))/100/((male?1.92155373:1.615961288831)+bodyLengthDelta)
  if(Math.abs(scale-1)>1e-6){
    const roots=j.scenes[0].nodes
    j.scenes[0].nodes=[j.nodes.length]
    j.nodes.push({name:'MW Height',children:roots,scale:[scale,scale,scale]})
  }
  vrm.meta.title='Meme Walker CC0 base edit'
  vrm.meta.author='pixiv Inc.; edited in Meme Walker'
  vrm.meta.reference=sourceTitle+((sourceTitle==='Sendagaya Shibu'&&(usesLongDonor(d.authoredHair)||d.authoredOutfit===1))?' + Sendagaya Shino':(male&&(d.authoredMaleHair===1||d.authoredMaleOutfit===1))?' + HairSample_Male':'')+' / VRoid Studio beta / CC0'
  if(originalOutfit||editedIris||editedHair&&(d.authoredCrownLock===1||d.authoredAccessory===1||d.authoredAccessory>=3)){
    Object.assign(vrm.meta,{title:draftTitle,author:'pixiv Inc. (CC0 base); Meme Walker (original parts)',
      licenseName:'Other',otherLicenseUrl:projectRights,otherPermissionUrl:projectRights,commercialUssageName:'Disallow'})
    vrm.meta.reference+='; Meme Walker original parts are not CC0'
  }
  const selectedPart=!male&&manufacturedParts[d.authoredAccessory-3]
  if(selectedPart){
    const c=selectedPart.credit
    vrm.meta.reference+='; '+[selectedPart.title,c.credit,c.source,c.license,c.licenseUrl,c.modifications].filter(Boolean).join(' | ')
  }
  const json=new TextEncoder().encode(JSON.stringify(j)),n=Math.ceil(json.length/4)*4
  const out=new Uint8Array(28+n+bin.length),v=new DataView(out.buffer)
  for(const [i,x] of [[0,0x46546c67],[4,2],[8,out.length],[12,n],[16,0x4e4f534a],[20+n,bin.length],[24+n,0x004e4942]])v.setUint32(i,x,true)
  out.fill(32,20,20+n);out.set(json,20);out.set(bin,28+n)
  return out
}
