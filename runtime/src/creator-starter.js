import {avatarBytes} from './creator-model.js'
import {parseAuthored} from './creator-authored.js'
import {heroineDraft} from './creator-parts.js'

export const starterName='ヒロイン・3D試作'
const padded=n=>Math.ceil(n/4)*4
// Repack only the built-in draft's embedded images. The creator/export
// keeps full resolution. Retain exact geometry and all accessor indices.
export async function compactStarter(bytes,resize){
  const {doc,bin}=parseAuthored(bytes,true)
  const images=new Map(doc.images.map(i=>[i.bufferView,i]))
  const slices=[]
  let length=0
  for(const [i,b] of doc.bufferViews.entries()){
    const offset=b.byteOffset||0
    let data=bin.subarray(offset,offset+b.byteLength)
    const image=images.get(i)
    if(image)data=await resize(data,image.mimeType)
    b.byteOffset=length;b.byteLength=data.byteLength
    slices.push(data)
    length+=padded(data.byteLength)
  }
  doc.buffers[0].byteLength=length
  const json=new TextEncoder().encode(JSON.stringify(doc)),n=padded(json.length),start=28+n
  const out=new Uint8Array(start+length),v=new DataView(out.buffer)
  for(const [i,x] of [[0,0x46546c67],[4,2],[8,out.length],[12,n],[16,0x4e4f534a],[20+n,length],[24+n,0x004e4942]])v.setUint32(i,x,true)
  out.fill(32,20,20+n);out.set(json,20)
  slices.forEach((slice,i)=>out.set(slice,start+doc.bufferViews[i].byteOffset))
  return out
}
async function smallTexture(bytes,type){
  const url=URL.createObjectURL(new Blob([bytes],{type}))
  try{
    const image=new Image()
    image.src=url;await image.decode()
    const w=image.naturalWidth,h=image.naturalHeight,ratio=256/Math.max(w,h)
    if(ratio>=1)return bytes
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(w*ratio));canvas.height=Math.max(1,Math.round(h*ratio))
    const ctx=canvas.getContext('2d')
    if(!ctx)throw Error('標準キャラの画像を準備できません')
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(image,0,0,canvas.width,canvas.height)
    try{
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,type))
      if(!blob||blob.type!==type)throw Error('標準キャラの画像を変換できません')
      return new Uint8Array(await blob.arrayBuffer())
    }finally{canvas.width=canvas.height=1}
  }finally{URL.revokeObjectURL(url)}
}
let filePromise
export function starterFile(){
  if(!filePromise)filePromise=Promise.resolve()
    .then(()=>compactStarter(avatarBytes(heroineDraft),smallTexture))
    .then(bytes=>new File([bytes],starterName+'.vrm',{type:'model/gltf-binary'}))
    .catch(error=>{filePromise=null;throw error})
  return filePromise
}
