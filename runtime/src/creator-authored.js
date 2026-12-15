// Direct editing of the pinned CC0 beta VRM. No mesh regeneration.
// The source is bundled at build time; no runtime network requests.
let source
export function setAuthoredBase(bytes){source=bytes}
function base(){
  if(!source){
    const encoded=globalThis.__mwAuthoredBase
    if(typeof encoded!=='string')throw Error('CC0 素体が同梱されていません')
    const binary=atob(encoded)
    source=new Uint8Array(binary.length)
    for(let i=0;i<binary.length;i++)source[i]=binary.charCodeAt(i)
    delete globalThis.__mwAuthoredBase
  }
  return source
}
export function parseAuthored(bytes,edited=false){
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if(v.getUint32(0,true)!==0x46546c67||v.getUint32(4,true)!==2||v.getUint32(8,true)!==bytes.length)throw Error('Invalid base GLB')
  const n=v.getUint32(12,true),off=28+n,binLength=v.getUint32(20+n,true)
  if(v.getUint32(16,true)!==0x4e4f534a||v.getUint32(24+n,true)!==0x004e4942||off+binLength!==bytes.length)throw Error('Invalid base chunks')
  const doc=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+n)))
  if(doc.extensions?.VRM?.meta?.licenseName!=='CC0'||(!edited&&doc.extensions.VRM.meta.title!=='Sendagaya Shibu'))throw Error('Unverified CC0 base metadata')
  return {doc,bin:bytes.subarray(off)}
}
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)
const neutral={hair:'#192438',iris:'#ffffff',jacketColor:'#ffffff',trim:'#ffffff'}
export function editAuthoredBase(d,bytes=base()){
  const {doc:j,bin:original}=parseAuthored(bytes),bin=new Uint8Array(original)
  const {VRM:vrm}=j.extensions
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
  // Preserve the original textures and MToon settings, tint only selected
  // materials. White means no tint. The source's second hair material is
  // an accessory/overlay and is intentionally left alone.
  for(const [key,ids] of Object.entries({hair:[4,14,15],iris:[5],jacketColor:[10,12],trim:[11]})){
    if(!d[key]||d[key]===neutral[key])continue
    const c=rgb(d[key])
    for(const id of ids){
      const m=j.materials[id],p=vrm.materialProperties[id],v=p.vectorProperties
      const old=v._Color||[1,1,1,1],oldShade=v._ShadeColor||[1,1,1,1]
      v._Color=[...c,old[3]]
      v._ShadeColor=[...c.map((x,i)=>key==='hair'?x*.66:x*oldShade[i]),oldShade[3]]
      if(key==='hair'&&v._EmissionColor)v._EmissionColor=[...c.map(x=>x*.08),v._EmissionColor[3]]
      m.pbrMetallicRoughness.baseColorFactor=[...c,old[3]]
    }
  }
  // A shared scene wrapper scales the entire skeleton and its meshes
  // together, preserving skin-space relationships.
  const scale=(d.height??162)/100/1.615961288831
  if(Math.abs(scale-1)>1e-6){
    const roots=j.scenes[0].nodes
    j.scenes[0].nodes=[j.nodes.length]
    j.nodes.push({name:'MW Height',children:roots,scale:[scale,scale,scale]})
  }
  vrm.meta.title='Meme Walker CC0 base edit'
  vrm.meta.author='pixiv Inc.; edited in Meme Walker'
  vrm.meta.reference='Sendagaya Shibu / VRoid Studio beta / CC0'
  const json=new TextEncoder().encode(JSON.stringify(j)),n=Math.ceil(json.length/4)*4
  const out=new Uint8Array(28+n+bin.length),v=new DataView(out.buffer)
  for(const [i,x] of [[0,0x46546c67],[4,2],[8,out.length],[12,n],[16,0x4e4f534a],[20+n,bin.length],[24+n,0x004e4942]])v.setUint32(i,x,true)
  out.fill(32,20,20+n);out.set(json,20);out.set(bin,28+n)
  return out
}
