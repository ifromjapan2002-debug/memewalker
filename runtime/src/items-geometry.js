// Original local props, in units of one standing character. Each prop is a
// single draw call. Its origin is the grasp point, not the user's camera.
import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

export function createProp(kind) {
  const parts=[]
  const cylinder=(top,bottom,h)=>new T.CylinderGeometry(top,bottom,h,24)
  const oval=(x,y=x,z=x)=>new T.SphereGeometry(1,20,12).scale(x,y,z)
  const ring=(r,w)=>new T.TorusGeometry(r,w,8,32)
  function part(shape,color,x=0,y=0,z=0,rx=0,ry=0,rz=0){
    const g=shape.index?shape.toNonIndexed():shape
    if(g!==shape)shape.dispose()
    g.deleteAttribute('uv')
    g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z)
    const n=g.attributes.position.count
    const tint=new T.Color(color),colors=new Float32Array(n*3)
    for(let i=0;i<n;++i)tint.toArray(colors,i*3)
    g.setAttribute('color',new T.BufferAttribute(colors,3))
    parts.push(g)
  }
  const half=Math.PI/2
  switch(kind){
    case 'food': {
      // Rounded rice triangle with sesame and nori, readable from either side.
      const rice=new T.Shape()
      rice.moveTo(-.041,-.035)
      rice.quadraticCurveTo(-.063,-.033,-.048,-.007)
      rice.lineTo(-.014,.044)
      rice.quadraticCurveTo(0,.059,.014,.044)
      rice.lineTo(.048,-.007)
      rice.quadraticCurveTo(.063,-.033,.041,-.035)
      rice.closePath()
      part(new T.ExtrudeGeometry(rice,{depth:.032,bevelSize:.005,bevelThickness:.008,bevelSegments:3,curveSegments:5}),0xfff3dc,0,0,-.016)
      part(new T.BoxGeometry(.037,.041,.049),0x214546,0,-.02)
      for (const side of [-1,1]){
        part(oval(.009,.008,.004),0xfe6558,0,.013,side*.024)
        for(let i=0;i<7;i++){
          part(oval(.003,.0014,.001),0xc8a374,.023*Math.sin(i*2.4),.017+.011*Math.cos(i*2),side*.024,i*.18,0,i)
        }
      }
      break
    }
    case 'drink':
      part(cylinder(.037,.031,.089),0xf6fcf5)
      part(cylinder(.036,.033,.041),0x1a958e,0,-.003)
      part(cylinder(.034,.034,.003),0x804630,0,.045)
      part(ring(.036,.0028),0xffdf97,0,.047,0,half)
      part(ring(.023,.0058),0xf2f8eb,-.04)
      part(oval(.009,.009,.002),0xffcf70,0,-.003,.035)
      break
    case 'feed':
      part(cylinder(.033,.005,.106),0xff8735,0,-.008)
      part(oval(.033,.013,.033),0xffa544,0,.045)
      for(const s of [-1,0,1])part(oval(.01,.036,.008),s?0x6aa135:0x9bc74b,s*.012,.074,0,0,0,-s*.45)
      break
    case 'ball':
      for(let i=0;i<8;++i){
        part(new T.SphereGeometry(.069,6,16,i*Math.PI/4,Math.PI/4),
          [0xff5e46,0xfff7dc,0x27b3bb,0xffc150][i%4])
      }
      for(const s of [-1,1])part(oval(.014,.003,.014),0xfff7dc,0,s*.068)
      break
    default: throw Error('このアイテムは使えません')
  }
  const mesh=new T.Mesh(mergeGeometries(parts),new T.MeshStandardMaterial({vertexColors:true,roughness:.62}))
  for(const g of parts)g.dispose()
  mesh.name='prop-'+kind
  mesh.frustumCulled=false
  return mesh
}

export function dropProp(prop){
  if(!prop)return
  prop.removeFromParent()
  prop.geometry.dispose()
  prop.material.dispose()
}
