// Deform the actual authored facial vertices, including expression targets.
// Mouth and eye landmarks are measured from the pinned mesh's material
// primitives. Lower-face edits taper away from the eyes; explicit eye
// edits taper away from the bridge, temple, scalp and neck. The original
// rig, UVs and skin weights remain intact.
const clamp=x=>Math.max(0,Math.min(1,x))
const smooth=x=>{x=clamp(x);return x*x*(3-2*x)}
const signed=x=>Math.max(-1,Math.min(1,(x||0)/100))
const unit=v=>{const len=Math.hypot(...v)||1;return v.map(x=>x/len)}
const sub=(a,b)=>a.map((x,i)=>x-b[i])
const add=(a,b)=>a.map((x,i)=>x+b[i])
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0)

export function sculptAuthoredFace(j,bin,d){
  const jaw=signed(d.jaw),mouth=signed(d.lips),nose=signed(d.nose)
  const cheek=signed(d.authoredCheeks),chin=signed(d.authoredChinLength),mouthHeight=signed(d.authoredMouthHeight)
  const eyeWidth=signed(d.authoredEyeWidth),eyeHeight=signed(d.authoredEyeHeight),eyeTilt=signed(d.authoredEyeTilt),eyeGap=signed(d.authoredEyeGap)
  const editEyes=!!(eyeWidth||eyeHeight||eyeTilt||eyeGap)
  const browShape=d.authoredBrowShape||0
  if(!jaw&&!mouth&&!nose&&!cheek&&!chin&&!mouthHeight&&!editEyes&&!browShape)return
  const view=new DataView(bin.buffer,bin.byteOffset,bin.byteLength)
  function access(id,type,components,bytes){
    const a=j.accessors[id],b=j.bufferViews[a.bufferView]
    if(a.type!==type||a.sparse||b.buffer!==0||!components.includes(a.componentType))throw Error('Unsupported face accessor')
    const start=(b.byteOffset||0)+(a.byteOffset||0),stride=b.byteStride||bytes
    if(start<0||stride<bytes||start+(a.count-1)*stride+bytes>bin.byteLength)throw Error('Face accessor outside buffer')
    return {a,start,stride}
  }
  const mesh=j.meshes[0],p=mesh.primitives[0],attrs=p.attributes
  if(mesh.primitives.some(q=>q.attributes.POSITION!==attrs.POSITION||q.attributes.NORMAL!==attrs.NORMAL||JSON.stringify(q.targets)!==JSON.stringify(p.targets)))throw Error('Unexpected authored face topology')
  const read3=a=>Array.from({length:a.a.count},(_,i)=>[0,4,8].map(k=>view.getFloat32(a.start+i*a.stride+k,true)))
  function write3(a,values){
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
    values.forEach((v,i)=>v.forEach((x,k)=>{
      const q=a.start+i*a.stride+4*k
      view.setFloat32(q,x,true);const f=view.getFloat32(q,true)
      min[k]=Math.min(min[k],f);max[k]=Math.max(max[k],f)
    }))
    if(a.a.min)a.a.min=min
    if(a.a.max)a.a.max=max
  }
  const vec=id=>access(id,'VEC3',[5126],12)
  const pos=vec(attrs.POSITION),normal=vec(attrs.NORMAL),base=read3(pos),baseN=read3(normal)
  function indices(q){
    const a=j.accessors[q.indices],bytes=a.componentType===5123?2:4
    const idx=access(q.indices,'SCALAR',[5123,5125],bytes)
    return Array.from({length:idx.a.count},(_,i)=>{
      const at=idx.start+i*idx.stride
      return bytes===2?view.getUint16(at,true):view.getUint32(at,true)
    })
  }
  function bounds(regex,accept=()=>true){
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
    let found=false
    for(const q of mesh.primitives){
      if(!regex.test(j.materials[q.material].name))continue
      for(const id of indices(q)){
        if(!base[id])throw Error('Invalid face index')
        if(!accept(base[id]))continue
        for(let k=0;k<3;k++){min[k]=Math.min(min[k],base[id][k]);max[k]=Math.max(max[k],base[id][k])}
        found=true
      }
    }
    if(!found)throw Error('Missing authored facial landmark')
    return {min,max,center:min.map((x,k)=>(x+max[k])/2)}
  }
  const eye=bounds(/EyeWhite/i),lip=bounds(/FaceMouth/i),midX=lip.center[0]
  const size=Math.abs(eye.center[1]-lip.center[1]),front=eye.center[2]<0?-1:1
  if(size<.015||size>.15)throw Error('Unexpected authored facial proportions')
  const halfMouth=(lip.max[0]-lip.min[0])/2
  const noseY=lip.center[1]+size*.63
  // Each eye has its own measured centre and width; use one continuous
  // field for sclera, iris, skin, line and expression vertices. The field
  // has zero displacement at the bridge, temples and back of the head.
  const eyes=editEyes?[-1,1].map(side=>{
    const b=bounds(/EyeWhite/i,v=>side*(v[0]-midX)>0)
    const halfX=(b.max[0]-b.min[0])/2,halfY=(b.max[1]-b.min[1])/2
    const radiusX=Math.abs(b.center[0]-midX)*.98
    if(halfX<.01||halfY<.005||radiusX<=halfX*1.1)throw Error('Unexpected eye landmark')
    return {side,center:b.center,halfX,halfY,radiusX}
  }):[]
  function eyeEdit(v){
    const [x,y,z]=v
    let nx=x,ny=y
    for(const {side,center,halfX,halfY,radiusX} of eyes){
      const dx=x-center[0],dy=y-center[1]
      const wx=smooth((radiusX-Math.abs(dx))/(radiusX-halfX*1.1))
      const wy=smooth((halfY*2.9-Math.abs(dy))/(halfY*1.7))
      const wz=smooth((front*(z-center[2])+size*.64)/(size*.36))
      const w=wx*wy*wz
      nx+=(dx*eyeWidth*.14+side*eyeGap*.0034)*w
      ny+=(dy*eyeHeight*.20+dx*side*eyeTilt*.19)*w
    }
    return [nx,ny,z]
  }
  // Eyebrows are an independent material island in both pinned sources.
  // Never shift vertices shared by another primitive (skin, lashes, etc.).
  const brow=/FaceBrow/i
  const other=browShape?new Set(mesh.primitives.filter(q=>!brow.test(j.materials[q.material].name)).flatMap(indices)):null
  const browIds=browShape?new Set(mesh.primitives.filter(q=>brow.test(j.materials[q.material].name)).flatMap(indices).filter(i=>!other.has(i))):null
  const brows=browShape?[-1,1].map(side=>bounds(brow,v=>side*(v[0]-midX)>0)):[]
  function browEdit(v,id){
    if(!browIds?.has(id))return v
    const [x,y,z]=v,side=base[id][0]<midX?-1:1,b=brows[side===1?1:0]
    const half=(b.max[0]-b.min[0])/2
    if(half<.005)return v
    const u=side*(x-b.center[0])/half
    const arc=1-Math.min(1,u*u)
    // Small displacements stay in front of the forehead rather than sinking
    // into it; preserve the original UV and expression movement.
    const dy=browShape===1?-.0025*arc:browShape===2?.0037*arc:.0045*Math.max(-1,Math.min(1,u))
    return [x,y+dy,z+front*Math.abs(dy)*.3]
  }
  // Surface fields taper smoothly so adjacent material primitives and
  // duplicate seam vertices receive precisely the same deformation.
  function deform(v,id){
    const [x,y,z]=v,dx=x-midX
    const forward=smooth((front*(z-lip.center[2])+size*1.1)/(size*.9))
    const lower=smooth((eye.center[1]-y)/(size*.8))*smooth((y-(lip.center[1]-size*1.2))/(size*.6))*forward
    const mouthZone=smooth(1-Math.abs(y-lip.center[1])/(size*.65))*smooth(1-Math.abs(dx)/(halfMouth*3))*forward
    const noseZone=smooth(1-Math.abs(dx)/(size*.42))*smooth(1-Math.abs(y-noseY)/(size*.53))*forward
    const cheekZone=smooth(1-Math.abs(y-(eye.center[1]-size*.55))/(size*.54))*
      smooth(1-Math.abs(Math.abs(dx)-size*.82)/(size*.48))*forward
    const chinZone=smooth((lip.center[1]-y)/(size*.83))*
      smooth((y-(lip.center[1]-size*1.75))/(size*.52))*smooth(1-Math.abs(dx)/(size*1.28))*forward
    return eyeEdit(browEdit([
      x+dx*(jaw*.23*lower+mouth*.38*mouthZone+cheek*.14*cheekZone),
      y+size*(mouthHeight*.10*mouthZone-chin*.18*chinZone),
      z+front*size*(nose*.18*noseZone+cheek*.11*cheekZone)
    ],id))
  }
  const changed=base.map(deform)
  // Columns of the Jacobian and cofactors for inverse-transpose normals.
  // Evaluate once per vertex; use the same local differential for expression
  // normal targets and exact endpoint deformation for expression positions.
  const transforms=base.map((v,i)=>{
    const h=1e-5,axes=[0,1,2].map(k=>{
      const a=v.slice(),b=v.slice();a[k]+=h;b[k]-=h
      return sub(deform(a,i),deform(b,i)).map(x=>x/(2*h))
    })
    const cof=[cross(axes[1],axes[2]),cross(axes[2],axes[0]),cross(axes[0],axes[1])]
    if(dot(axes[0],cof[0])<=.2)throw Error('Face edit folds surface')
    return n=>unit([0,1,2].map(k=>cof.reduce((sum,c,i)=>sum+c[k]*n[i],0)))
  })
  const normals=baseN.map((n,i)=>transforms[i](n))
  // Keep untouched vectors byte-for-byte when possible; all target arrays
  // are shared across the face materials and must only be updated once.
  for(const id of new Set((p.targets||[]).map(t=>t.POSITION).filter(i=>i!==undefined))){
    const a=vec(id),delta=read3(a)
    if(delta.length!==base.length)throw Error('Face target count mismatch')
    write3(a,delta.map((v,i)=>v.every(x=>x===0)?v:sub(deform(add(base[i],v),i),changed[i])))
  }
  for(const id of new Set((p.targets||[]).map(t=>t.NORMAL).filter(i=>i!==undefined))){
    const a=vec(id),delta=read3(a)
    if(delta.length!==base.length)throw Error('Face normal target count mismatch')
    write3(a,delta.map((v,i)=>v.every(x=>x===0)?v:sub(transforms[i](add(baseN[i],v)),normals[i])))
  }
  write3(pos,changed);write3(normal,normals)
  if(eyeGap){
    const vrm=j.extensions.VRM,seen=new Set()
    const nodes=new Map(['leftEye','rightEye'].map(name=>{
      const id=vrm.humanoid.humanBones.find(h=>h.bone===name)?.node
      const node=j.nodes[id]
      if(!node?.translation)throw Error('Missing pinned eye pivot')
      const dx=Math.sign(node.translation[0])*eyeGap*.0034
      node.translation[0]+=dx
      return [id,dx]
    }))
    for(const skin of j.skins){
      if(seen.has(skin.inverseBindMatrices))continue
      seen.add(skin.inverseBindMatrices)
      const a=access(skin.inverseBindMatrices,'MAT4',[5126],64)
      skin.joints.forEach((id,i)=>{
        if(!nodes.has(id))return
        const at=a.start+i*a.stride,dx=nodes.get(id)
        for(let k=0;k<3;k++)view.setFloat32(at+48+k*4,view.getFloat32(at+48+k*4,true)-dx*view.getFloat32(at+k*4,true),true)
      })
    }
  }
}
