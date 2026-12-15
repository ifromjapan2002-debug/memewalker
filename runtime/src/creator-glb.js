// Direct GLB 2.0 writer. Model and live preview use identical skin weights,
// morph targets, humanoid mapping and VRMC_springBone data.
export function encodeModel({nodes,bones,humanBones,springs,colliders,surfaces,expressions,scale}) {
  const json={
    asset:{version:'2.0',generator:'Meme Walker | Procedural avatar prototype'},
    scene:0, scenes:[{nodes:[0]}], nodes, meshes:[], materials:[], bufferViews:[],accessors:[],
    extensionsUsed:['VRMC_vrm','VRMC_springBone'],
    extensions:{
      VRMC_vrm:{
        specVersion:'1.0',
        // The local record title may contain personal data. Keep it out of exports.
        meta:{name:'Meme Walker | Avatar prototype',authors:['Meme Walker'],
          copyrightInformation:'Original procedural parts for testing. Export grants no additional rights to publish or commercially redistribute them.',
          references:['https://github.com/ifromjapan2002-debug/memewalker/blob/development/astra-native/COPYRIGHT.md'],
          licenseUrl:'https://vrm.dev/licenses/1.0/' },
        humanoid:{humanBones},expressions:{preset:{}}
      },
      VRMC_springBone:{specVersion:'1.0',colliders,
        colliderGroups:[{name:'Body',colliders:colliders.map((_,i)=>i)}],springs}
    }
  }
  const chunks=[]
  let offset=0
  function bufferView(data){
    const view=json.bufferViews.length
    json.bufferViews.push({buffer:0,byteOffset:offset,byteLength:data.byteLength})
    chunks.push([offset,new Uint8Array(data.buffer,data.byteOffset,data.byteLength)])
    offset+=Math.ceil(data.byteLength/4)*4
    return view
  }
  function accessor(data,type,width,range=false){
    const view=bufferView(data)
    const record={bufferView:view,type,count:data.length/width,
      componentType:data instanceof Float32Array?5126:5123}
    if(range){
      record.min=Array(width).fill(Infinity)
      record.max=Array(width).fill(-Infinity)
      for(let i=0;i<data.length;i++){
        const j=i%width
        record.max[j]=Math.max(record.max[j],data[i])
        record.min[j]=Math.min(record.min[j],data[i])
      }
    }
    json.accessors.push(record)
    return json.accessors.length-1
  }
  const inverse=bones.flatMap(({pos:[x,y,z]})=>[1,0,0,0,0,1,0,0,0,0,1,0,-x*scale,-y*scale,-z*scale,1])
  json.skins=[{joints:bones.map((_,i)=>i),inverseBindMatrices:accessor(new Float32Array(inverse),'MAT4',16),skeleton:0}]
  json.materials.push({name:'Vertex colors',pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:.76}})
  for(const surface of surfaces){
    const {name,geometry:g,targets,weights}=surface
    const {position,normal,color,skinIndex,skinWeight}=g.attributes
    if(position.count>=65536)throw Error('パーツの頂点数が上限を超えました')
    const attributes={POSITION:accessor(position.array,'VEC3',3,true),NORMAL:accessor(normal.array,'VEC3',3),
      COLOR_0:accessor(color.array,'VEC3',3),JOINTS_0:accessor(skinIndex.array,'VEC4',4),WEIGHTS_0:accessor(skinWeight.array,'VEC4',4)}
    let material=0
    if(surface.toon){
      const {base,shade,shift,shadeColor=base.map(c=>c*shade),toony=.32,gi=.12,rim=.20}=surface.toon
      let textureInfo={}
      if(surface.texture){
        json.images??=[];json.textures??=[];json.samplers??=[{magFilter:9729,minFilter:9729,wrapS:33071,wrapT:33071}]
        const source=json.images.length,index=json.textures.length
        json.images.push({name:name+' baked color',mimeType:'image/png',bufferView:bufferView(surface.texture.png)})
        json.textures.push({source,sampler:0})
        attributes.TEXCOORD_0=accessor(g.attributes.uv.array,'VEC2',2)
        textureInfo={index}
      }
      if(!json.extensionsUsed.includes('VRMC_materials_mtoon'))json.extensionsUsed.push('VRMC_materials_mtoon')
      material=json.materials.length
      json.materials.push({name:name+' MToon',pbrMetallicRoughness:{baseColorFactor:[...base,1],metallicFactor:0,roughnessFactor:1,...(surface.texture?{baseColorTexture:textureInfo}:{})},
        extensions:{VRMC_materials_mtoon:{specVersion:'1.0',shadeColorFactor:shadeColor,shadingShiftFactor:shift,shadingToonyFactor:toony,giEqualizationFactor:gi,parametricRimColorFactor:base.map(c=>c*rim),parametricRimFresnelPowerFactor:3,parametricRimLiftFactor:.08,rimLightingMixFactor:.55,outlineWidthMode:'none',...(surface.texture?{shadeMultiplyTexture:textureInfo}:{})}}})
      // MToon ignores vertex colors by specification; omit the attribute
      // so glTF fallback readers also do not multiply the color twice.
      delete attributes.COLOR_0
    }
    const part={attributes,material,indices:accessor(new Uint16Array(g.index.array),'SCALAR',1)}
    const model={name,primitives:[part]}
    if(targets.length){
      model.weights=weights
      model.extras={targetNames:targets}
      part.targets=g.morphAttributes.position.map(a=>({POSITION:accessor(a.array,'VEC3',3,true)}))
      const preset=json.extensions.VRMC_vrm.expressions.preset
      for(const key of expressions){
        const index=targets.indexOf(key)
        if(index>=0)preset[key]={morphTargetBinds:[{node:nodes.length,index,weight:1}]}
      }
    }
    // glTF skinned mesh nodes are roots. All skin transforms come from joints.
    json.scenes[0].nodes.push(nodes.length)
    nodes.push({mesh:json.meshes.length,skin:0,name,...(surface.clothFit?{extras:{memeWalkerClothFit:surface.clothFit}}:{})})
    json.meshes.push(model)
    g.dispose()
  }
  json.buffers=[{byteLength:offset}]
  const text=new TextEncoder().encode(JSON.stringify(json))
  const size=Math.ceil(text.length/4)*4
  const bytes=new Uint8Array(28+size+offset)
  const view=new DataView(bytes.buffer)
  const header=(n,c)=>view.setUint32(n,c,true)
  header(0,0x46546c67);header(4,2);header(8,bytes.length)
  header(12,size);header(16,0x4e4f534a)
  bytes.fill(32,20,20+size);bytes.set(text,20)
  header(20+size,offset);header(24+size,0x004e4942)
  for(const [o,data] of chunks)bytes.set(data,28+size+o)
  return bytes
}
