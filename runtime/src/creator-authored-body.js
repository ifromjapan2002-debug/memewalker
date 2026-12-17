// Shared rest-space body editing for the pinned translation-only CC0 rigs.
// A single continuous deformation moves skin, garments, donor parts, bones,
// morph endpoints and collision centres together. Never edit external VRM.
const clamp=x=>Math.max(0,Math.min(1,x))
const smooth=x=>{x=clamp(x);return x*x*(3-2*x)}
const signed=x=>Number.isFinite(x)?Math.max(-1,Math.min(1,x/100)):0
const add=(a,b)=>a.map((v,i)=>v+b[i])
const sub=(a,b)=>a.map((v,i)=>v-b[i])
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0)
const zero=[0,0,0]

export function sculptAuthoredBody(j,bin,d){
  const shoulder=signed(d.authoredShoulders),waist=signed(d.authoredWaist),leg=signed(d.authoredLegLength),hip=signed(d.authoredHipWidth),volume=signed(d.authoredLegVolume)
  if(!shoulder&&!waist&&!leg&&!hip&&!volume)return 0
  const vrm=j.extensions.VRM,parent=new Map(),world=new Map(),active=new Set()
  j.nodes.forEach((n,i)=>(n.children||[]).forEach(c=>{
    if(parent.has(c))throw Error('Multiple authored rig parents')
    parent.set(c,i)
  }))
  function get(id){
    if(world.has(id))return world.get(id)
    const n=j.nodes[id]
    if(!n||active.has(id)||n.matrix||n.rotation?.some((v,k)=>Math.abs(v-[0,0,0,1][k])>1e-6)||n.scale?.some(v=>Math.abs(v-1)>1e-6))throw Error('Unsupported body rest rig')
    active.add(id)
    const v=add(n.translation||zero,parent.has(id)?get(parent.get(id)):zero)
    active.delete(id);world.set(id,v);return v
  }
  j.nodes.forEach((_,i)=>get(i))
  const bone=name=>get(vrm.humanoid.humanBones.find(b=>b.bone===name)?.node)
  const hips=bone('hips'),spine=bone('spine'),chest=bone('chest'),neck=bone('neck')
  const armL=bone('leftUpperArm'),armR=bone('rightUpperArm')
  const armY=(armL[1]+armR[1])/2,armX=Math.abs(armL[0]-armR[0])/2,mid=hips[0]
  const knee=(bone('leftLowerLeg')[1]+bone('rightLowerLeg')[1])/2
  const ankle=(bone('leftFoot')[1]+bone('rightFoot')[1])/2
  const waistY=hips[1]+(spine[1]-hips[1])*.8
  const waistLow=hips[1]-(chest[1]-hips[1])*.22,waistHigh=chest[1]+(armY-chest[1])*.18
  if(!(ankle<hips[1]&&waistLow<waistY&&waistY<waistHigh&&chest[1]<armY&&armY<neck[1]&&armX>.06))throw Error('Unexpected body landmarks')
  // Fade the lateral hip edit to zero at the waist and above the knee.
  // Keep the pelvis centre and front/back depth unchanged.
  const hipLow=hips[1]-(hips[1]-knee)*.48
  const hipY=hips[1]-(hips[1]-knee)*.12
  if(hip&&!(ankle<knee&&knee<hipLow&&hipLow<hipY&&hipY<waistY))throw Error('Unexpected hip landmarks')
  const legs=volume?['left','right'].map(side=>[bone(side+'UpperLeg'),bone(side+'LowerLeg'),bone(side+'Foot')]):[]
  const length=leg*(hips[1]-ankle)*.10
  function deform([x,y,z]){
    const dx=x-mid,dist=Math.abs(dx)
    // At the shoulders, translate the outer arms instead of stretching
    // them laterally; smooth the transition into the neck and torso.
    const core=smooth((y-chest[1])/(armY-chest[1]))*smooth((neck[1]-y)/(neck[1]-armY))
    const outer=smooth((dist-armX)/(armX*.65))
    const arm=smooth((y-chest[1])/((armY-chest[1])*.65))*smooth((neck[1]+.07-y)/.07)
    const shoulderWeight=core*(1-outer)+arm*outer
    const shift=Math.sin(Math.PI/2*Math.max(-1,Math.min(1,dx/armX)))*armX*.14*shoulder*shoulderWeight
    const waistWeight=smooth((y-waistLow)/(waistY-waistLow))*smooth((waistHigh-y)/(waistHigh-waistY))
    const hipWeight=hip?smooth((y-hipLow)/(hipY-hipLow))*smooth((waistY-y)/(waistY-hipY)):0
    const dy=length*smooth((y-ankle)/(hips[1]-ankle))
    let sx=0,sz=0
    if(volume&&y<hips[1]&&y>ankle){
      const [thigh,lower,foot]=legs[x<mid?0:1],high=y>=lower[1]
      const [a,b]=high?[lower,thigh]:[foot,lower]
      const t=clamp((y-a[1])/(b[1]-a[1]))
      const offX=x-(a[0]+(b[0]-a[0])*t),offZ=z-(a[2]+(b[2]-a[2])*t)
      const edge=smooth(Math.abs(dx)/.029)
      const radial=smooth((.17-Math.hypot(offX,offZ))/.075)
      const weight=edge*radial*smooth((y-ankle)/.16)*smooth((hips[1]-y)/.105)
      sx=offX*volume*.145*weight;sz=offZ*volume*.18*weight
    }
    return [x+shift+dx*.15*waist*waistWeight+dx*.16*hip*hipWeight+sx,y+dy,z+(z-spine[2])*.10*waist*waistWeight+sz]
  }
  const view=new DataView(bin.buffer,bin.byteOffset,bin.byteLength)
  function accessor(id,type,size){
    const a=j.accessors[id],b=j.bufferViews[a.bufferView]
    const start=(b.byteOffset||0)+(a.byteOffset||0),stride=b.byteStride||size
    if(a.type!==type||a.componentType!==5126||a.sparse||b.buffer!==0||stride<size||start<0||start+(a.count-1)*stride+size>bin.byteLength)throw Error('Unsupported body accessor')
    return {a,start,stride}
  }
  const read=(a,i,count)=>Array.from({length:count},(_,k)=>view.getFloat32(a.start+i*a.stride+k*4,true))
  const read3=a=>Array.from({length:a.a.count},(_,i)=>read(a,i,3))
  function write3(a,values){
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
    for(let i=0;i<values.length;i++)for(let k=0;k<3;k++){
      const at=a.start+i*a.stride+k*4,x=values[i][k]
      if(!Number.isFinite(x))throw Error('Invalid body vertex')
      view.setFloat32(at,x,true);const f=view.getFloat32(at,true);lo[k]=Math.min(lo[k],f);hi[k]=Math.max(hi[k],f)
    }
    if(a.a.min)a.a.min=lo
    if(a.a.max)a.a.max=hi
  }
  function normalMap(v){
    const h=1e-5,axes=[0,1,2].map(k=>{
      const a=v.slice(),b=v.slice();a[k]+=h;b[k]-=h
      return sub(deform(a),deform(b)).map(x=>x/(2*h))
    })
    if(axes.every((a,i)=>a.every((x,k)=>Math.abs(x-(i===k?1:0))<1e-7)))return n=>n
    const cof=[cross(axes[1],axes[2]),cross(axes[2],axes[0]),cross(axes[0],axes[1])]
    if(dot(axes[0],cof[0])<.4)throw Error('Body edit folds surface')
    return n=>{
      const v=[0,1,2].map(k=>cof.reduce((sum,c,i)=>sum+c[k]*n[i],0))
      const len=Math.hypot(...v)||1
      return v.map(x=>x/len)
    }
  }
  // Authored primitives share vertex arrays across materials. A position
  // array and its normal/morph arrays must be processed together, only once.
  const done=new Set()
  for(const mesh of j.meshes)for(const p of mesh.primitives){
    const a=p.attributes,targets=p.targets||[]
    if(done.has(a.POSITION))continue
    done.add(a.POSITION)
    const pos=accessor(a.POSITION,'VEC3',12),nor=accessor(a.NORMAL,'VEC3',12)
    const points=read3(pos),normals=read3(nor)
    if(points.length!==normals.length)throw Error('Body position/normal mismatch')
    const next=points.map(deform),maps=points.map(normalMap),nn=normals.map((n,i)=>maps[i](n))
    for(const id of new Set(targets.map(t=>t.POSITION).filter(i=>i!==undefined))){
      const a=accessor(id,'VEC3',12),delta=read3(a)
      if(delta.length!==points.length)throw Error('Body position target mismatch')
      write3(a,delta.map((v,i)=>v.every(x=>x===0)?v:sub(deform(add(points[i],v)),next[i])))
    }
    for(const id of new Set(targets.map(t=>t.NORMAL).filter(i=>i!==undefined))){
      const a=accessor(id,'VEC3',12),delta=read3(a)
      if(delta.length!==points.length)throw Error('Body normal target mismatch')
      write3(a,delta.map((v,i)=>v.every(x=>x===0)?v:sub(maps[i](add(normals[i],v)),nn[i])))
    }
    write3(pos,next);write3(nor,nn)
  }
  const moved=new Map([...world].map(([i,v])=>[i,deform(v)]))
  // Parent-relative translations and inverse bind translations use the
  // same rest-space map. Retain every joint id, rotation, weight and index.
  for(const [i,n] of j.nodes.entries()){
    const old=world.get(i),next=moved.get(i)
    const t=sub(next,parent.has(i)?moved.get(parent.get(i)):zero)
    if(n.translation||t.some(x=>Math.abs(x)>1e-9))n.translation=t
    if(n.mesh!==undefined&&old.some(x=>Math.abs(x)>1e-6))throw Error('Unexpected mesh origin')
  }
  const matrices=new Set()
  for(const skin of j.skins){
    if(matrices.has(skin.inverseBindMatrices))continue
    matrices.add(skin.inverseBindMatrices)
    const a=accessor(skin.inverseBindMatrices,'MAT4',64)
    if(a.a.count!==skin.joints.length)throw Error('Body skin joint count mismatch')
    skin.joints.forEach((id,i)=>{
      const m=read(a,i,16),before=world.get(id),after=moved.get(id)
      if(m.some((v,k)=>(k<12||k===15)&&Math.abs(v-([0,5,10,15].includes(k)?1:0))>1e-5)||before.some((v,k)=>Math.abs(v+m[12+k])>1e-4))throw Error('Unexpected inverse bind rest matrix')
      for(let k=0;k<3;k++)view.setFloat32(a.start+i*a.stride+48+k*4,-after[k],true)
    })
  }
  // Colliders are joint-local. Refit centres and approximate transverse
  // radii; do not inflate skirt thigh spheres merely because legs lengthen.
  for(const group of vrm.secondaryAnimation.colliderGroups){
    const before=world.get(group.node),after=moved.get(group.node)
    for(const c of group.colliders){
      const centre=add(before,[c.offset.x,c.offset.y,c.offset.z]),target=deform(centre),offset=sub(target,after)
      c.offset={x:offset[0],y:offset[1],z:offset[2]}
      const scales=[0,2].map(k=>{
        const p=centre.slice(),q=centre.slice();p[k]+=1e-4;q[k]-=1e-4
        const v=sub(deform(p),deform(q))
        return Math.hypot(v[0],v[2])/.0002
      })
      c.radius*=Math.max(...scales)
    }
  }
  return length
}
