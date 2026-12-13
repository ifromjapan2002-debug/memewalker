import {createDemo,createDriver} from './motion.js'
import {sampleStudio,validatePose} from './studio-pose.js'

// VRMC_vrm_animation 1.0. Bake the same retargeter used in the live view on
// our original T-pose reference rig. No mesh, imported model, texture, source
// frame, filename, expression or audio is included in the exported GLB.
export function encodeVRMA(clip,rootMotion=true) {
  validatePose(clip)
  const actor=createDemo()
  try {
    const driver=createDriver(actor), bones=[]
    actor.body.traverse(node=>{if(node.isBone) bones.push(node)})
    const hips=bones.findIndex(b=>b.name==='hips')
    const humanBones=Object.fromEntries(bones.map((b,node)=>[b.name,{node}]))
    const nodes=bones.map(b=>{
      const children=b.children.filter(c=>c.isBone).map(c=>bones.indexOf(c))
      const node={name:b.name,translation:b.position.toArray()}
      if (children.length) node.children=children
      return node
    })
    const times=clip.frames.map((_,i)=>i/clip.fps)
    if(clip.duration-times.at(-1)>1e-5) times.push(clip.duration)
    const rotations=bones.map(()=>[])
    const translations=[]
    for (const time of times) {
      driver.pose({action:'ai',time,ai:sampleStudio(clip,time,rootMotion),dt:1/clip.fps})
      bones[hips].position.clone().applyQuaternion(actor.body.quaternion)
        .add(actor.body.position).toArray(translations,translations.length)
      bones.forEach((bone,i)=>{
        const q=bone.quaternion.clone()
        if (i===hips) q.premultiply(actor.body.quaternion)
        q.normalize()
        const r=rotations[i]
        const flip=r.length && q.x*r.at(-4)+q.y*r.at(-3)+q.z*r.at(-2)+q.w*r.at(-1)<0
        if(flip) r.push(-q.x,-q.y,-q.z,-q.w)
        else r.push(q.x,q.y,q.z,q.w)
      })
    }
    const bufferViews=[],accessors=[],chunks=[],channels=[],samplers=[]
    let byteLength=0
    function data(values,type) {
      if(!values.every(Number.isFinite)) throw Error('無効な関節が含まれています。')
      const floats=new Float32Array(values)
      const bufferView=bufferViews.length
      bufferViews.push({buffer:0,byteOffset:byteLength,byteLength:floats.byteLength})
      byteLength+=floats.byteLength
      chunks.push(new Uint8Array(floats.buffer))
      const accessor={bufferView,componentType:5126,count:times.length,type}
      if(type==='SCALAR') Object.assign(accessor,{min:[0],max:[floats.at(-1)]})
      accessors.push(accessor)
      return accessors.length-1
    }
    const input=data(times,'SCALAR')
    function track(node,path,values) {
      const output=data(values,path==='rotation'?'VEC4':'VEC3')
      channels.push({sampler:samplers.length,target:{node,path}})
      samplers.push({input,output,interpolation:'LINEAR'})
    }
    track(hips,'translation',translations)
    rotations.forEach((values,i)=>track(i,'rotation',values))
    const json=new TextEncoder().encode(JSON.stringify({
      asset:{version:'2.0',generator:'Meme Walker'},
      scene:0,scenes:[{nodes:[hips]}],nodes,
      extensionsUsed:['VRMC_vrm_animation'],
      extensions:{VRMC_vrm_animation:{specVersion:'1.0',humanoid:{humanBones}}},
      animations:[{name:'Motion',channels,samplers}],buffers:[{byteLength}],bufferViews,accessors
    }))
    const size=Math.ceil(json.length/4)*4
    const out=new Uint8Array(28+size+byteLength)
    const header=new DataView(out.buffer)
    const word=(p,n)=>header.setUint32(p,n,true)
    word(0,0x46546c67); word(4,2); word(8,out.length)
    word(12,size); word(16,0x4e4f534a)
    out.fill(32,20,20+size)
    out.set(json,20)
    word(20+size,byteLength); word(24+size,0x004e4942)
    let offset=28+size
    for(const chunk of chunks) {out.set(chunk,offset); offset+=chunk.length}
    return out
  } finally { actor.dispose() }
}
