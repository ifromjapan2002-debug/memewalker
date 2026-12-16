// The commercial app only needs HairSample_Male's exchangeable parts.
// Verify the complete CC0 source first, then package referenced geometry,
// rig and texture data. Do not ship the donor's unused head/skin/thumbnail.
import {parseAuthored} from './src/creator-authored.js'
const clone=x=>JSON.parse(JSON.stringify(x))
export function compactMaleDonor(bytes){
  const {doc:src,bin}=parseAuthored(bytes)
  if(src.extensions.VRM.meta.title!=='HairSample_Male')throw Error('Unexpected male donor')
  const doc=clone(src),vrm=doc.extensions.VRM
  for(const key of ['bufferViews','accessors','images','samplers','textures','materials','meshes','skins'])doc[key]=[]
  vrm.materialProperties=[]
  vrm.blendShapeMaster.blendShapeGroups=[]
  vrm.firstPerson.meshAnnotations=[]
  delete vrm.meta.texture
  const chunks=[]
  let length=0
  const memo=fn=>{const map=new Map();return id=>{if(!map.has(id))map.set(id,fn(id));return map.get(id)}}
  const push=(key,value)=>doc[key].push(value)-1
  const copyView=memo(id=>{
    const v=src.bufferViews[id]
    if(v.buffer!==0)throw Error('Unsupported male donor buffer')
    const start=v.byteOffset||0,pad=(4-length%4)%4
    if(start+v.byteLength>bin.length)throw Error('Malformed donor buffer view')
    if(pad){chunks.push(Buffer.alloc(pad));length+=pad}
    const index=push('bufferViews',{...v,byteOffset:length})
    chunks.push(bin.subarray(start,start+v.byteLength));length+=v.byteLength
    return index
  })
  const copyAccessor=memo(id=>{
    const a=src.accessors[id]
    if(a.sparse)throw Error('Unsupported sparse donor accessor')
    return push('accessors',{...a,bufferView:copyView(a.bufferView)})
  })
  const copyImage=memo(id=>{
    const im=src.images[id]
    if(im.uri||im.bufferView===undefined)throw Error('Unsupported donor image')
    return push('images',{...im,bufferView:copyView(im.bufferView)})
  })
  const copySampler=memo(id=>push('samplers',clone(src.samplers[id])))
  const copyTexture=memo(id=>{
    const t=clone(src.textures[id]);t.source=copyImage(t.source)
    if(t.sampler!==undefined)t.sampler=copySampler(t.sampler)
    return push('textures',t)
  })
  const copyMaterial=memo(id=>{
    const m=clone(src.materials[id]),v=clone(src.extensions.VRM.materialProperties[id])
    for(const holder of [m,m.pbrMetallicRoughness||{}])for(const key of ['baseColorTexture','metallicRoughnessTexture','normalTexture','occlusionTexture','emissiveTexture'])
      if(holder[key])holder[key].index=copyTexture(holder[key].index)
    for(const k of Object.keys(v.textureProperties||{}))if(v.textureProperties[k]>=0)v.textureProperties[k]=copyTexture(v.textureProperties[k])
    vrm.materialProperties.push(v)
    return push('materials',m)
  })
  const copySkin=memo(id=>{
    const s=clone(src.skins[id])
    if(s.inverseBindMatrices!==undefined)s.inverseBindMatrices=copyAccessor(s.inverseBindMatrices)
    return push('skins',s)
  })
  const copyMesh=memo(id=>{
    const m=src.meshes[id],body=m.name==='Body.baked'
    if(!body&&m.name!=='Hair001.baked')throw Error('Unexpected donor mesh')
    const primitives=m.primitives.filter(p=>!body||/_(Tops|Bottoms|Shoes)_.*_CLOTH/.test(src.materials[p.material].name))
    if(!primitives.length||primitives.some(p=>p.targets?.length))throw Error('Unexpected donor primitive')
    return push('meshes',{name:m.name,primitives:primitives.map(p=>({...p,indices:copyAccessor(p.indices),material:copyMaterial(p.material),
      attributes:Object.fromEntries(Object.entries(p.attributes).map(([k,v])=>[k,copyAccessor(v)]))}))})
  })
  for(const node of doc.nodes){
    if(node.mesh===undefined)continue
    if(src.meshes[node.mesh].name==='Face.baked'){delete node.mesh;delete node.skin;continue}
    node.mesh=copyMesh(node.mesh);node.skin=copySkin(node.skin)
  }
  if(doc.meshes.length!==2||doc.materials.length!==4)throw Error('Unexpected compact donor contents')
  const pad=(4-length%4)%4
  if(pad){chunks.push(Buffer.alloc(pad));length+=pad}
  doc.buffers=[{byteLength:length}]
  const json=Buffer.from(JSON.stringify(doc)),n=Math.ceil(json.length/4)*4
  const header=Buffer.alloc(28+n,32)
  for(const [offset,value] of [[0,0x46546c67],[4,2],[8,28+n+length],[12,n],[16,0x4e4f534a],[20+n,length],[24+n,0x004e4942]])header.writeUInt32LE(value,offset)
  json.copy(header,20)
  return Buffer.concat([header,...chunks],28+n+length)
}
