// Approximate only the buffers we can measure. Excludes video, WebView heaps,
// decoded JS objects, drivers and ARKit/ARCore allocations.
export function modelBytes(root){
  const arrays=new Set(), images=new Set()
  let bytes=0
  function count(attribute){
    const array=attribute?.array
    if(array&&!arrays.has(array.buffer)){
      arrays.add(array.buffer)
      bytes+=array.buffer.byteLength
    }
  }
  root.traverse(node=>{
    if(node.geometry){
      count(node.geometry.index)
      for(const a of Object.values(node.geometry.attributes))count(a)
      for(const attrs of Object.values(node.geometry.morphAttributes))for(const a of attrs)count(a)
    }
    for(const material of [].concat(node.material||[])){
      const uniforms=Object.values(material.uniforms||{}).map(u=>u?.value)
      for(const t of [...Object.values(material),...uniforms]){
        if(!t?.isTexture)continue
        const image=t.image
        if(!image||images.has(image))continue
        images.add(image)
        bytes+=(image.width||0)*(image.height||0)*4*(t.generateMipmaps?4/3:1)
      }
    }
  })
  return Math.ceil(bytes)
}
export function guardCast(bytes){
  const limit=(globalThis.navigator?.deviceMemory<=4?256:384)*1024*1024
  if(bytes>limit)throw Error('モデルの展開容量が大きすぎます。人数を減らすか、画像の小さい素材を選んでください。')
}
