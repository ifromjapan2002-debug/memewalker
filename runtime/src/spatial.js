import * as T from 'three'

// Native samples are axial depth in millimetres, in displayed top-left UV.
// An invalid or stale frame must not leave a silhouette over the next frame.
export function decodeDepth(data, reuse) {
  const {w,h,mm}=data||{}
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w*h>128*128||
      typeof mm!=='string'||mm.length!==4*Math.ceil(2*w*h/3))return null
  let raw
  try{raw=atob(mm)}catch{return null}
  if(raw.length!==2*w*h)return null
  const metres=reuse?.length===w*h?reuse:new Float32Array(w*h)
  for(let i=0;i<metres.length;i++){
    const value=raw.charCodeAt(i*2)+256*raw.charCodeAt(i*2+1)
    metres[i]=value>=100&&value<12000?value/1000:0
  }
  return metres
}

export function makeOccluder(){
  const uniforms={map:{value:null},clip:{value:new T.Vector4()}}
  const material=new T.ShaderMaterial({uniforms,colorWrite:false,depthWrite:true,depthFunc:T.AlwaysDepth,
    vertexShader:`varying vec2 vUV;
      void main(){vUV=vec2(uv.x,1.-uv.y);gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`varying vec2 vUV;
      uniform sampler2D map;
      uniform vec4 clip;
      void main(){
        float m=texture2D(map,vUV).r;
        if(m<=0.) discard;
        // Bias toward the real surface's far side to retain shoes at contact.
        float z=-(m+0.025);
        float depth=(clip.x*z+clip.y)/(clip.z*z+clip.w);
        if(depth<=-1.||depth>=1.)discard;
        gl_FragDepth=0.5*depth+0.5;
      }`})
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),material)
  quad.frustumCulled=false
  const scene=new T.Scene()
  scene.add(quad)
  let texture,frame,stamp
  function set(data,now){
    frame=null
    const d=data?.depth
    const values=decodeDepth(d,texture?.image.data)
    if(!values)return
    if(!texture||texture.image.width!==d.w||texture.image.height!==d.h){
      texture?.dispose()
      texture=uniforms.map.value=new T.DataTexture(values,d.w,d.h,T.RedFormat,T.FloatType)
    }
    texture.needsUpdate=true
    const p=data.projection
    uniforms.clip.value.set(p[10],p[14],p[11],p[15])
    stamp=now
    frame=data
    return values
  }
  function draw(renderer,camera,current,now){
    if(!frame||frame!==current||now-stamp>200)return false
    renderer.render(scene,camera)
    return true
  }
  return {set,draw,clear(){frame=null}}
}

// Back-project the sparse display-aligned depth into the AR world. The grid
// can only add obstacles. It cannot certify a floor or a seat. A busy scene
// is coarsened rather than truncating solids in otherwise "free" space.
export function depthSolids(frame,metres){
  const {w,h}=frame.depth
  const projection=new T.Matrix4().fromArray(frame.projection).invert()
  const view=new T.Matrix4().fromArray(frame.view).invert()
  const [ax,ay,az]=frame.anchor.slice(12,15)
  const v=new T.Vector3()
  const cells=new Map()
  const side=.18
  for(let j=0;j<h;j+=2)for(let i=0;i<w;i+=2){
    const depth=metres[j*w+i]
    if(!(depth>.15&&depth<6))continue
    v.set((i+.5)*2/w-1,1-(j+.5)*2/h,.5).applyMatrix4(projection)
    if(v.z>=0)continue
    v.multiplyScalar(-depth/v.z).applyMatrix4(view)
    if(v.y<ay+.105||v.y>ay+2.2||Math.abs(v.x-ax)>3||Math.abs(v.z-az)>3)continue
    const x=Math.floor((v.x-ax)/side),z=Math.floor((v.z-az)/side)
    const key=x*100+z
    let cell=cells.get(key)
    if(!cell){cell={x,z,count:0,h:0};cells.set(key,cell)}
    cell.h=Math.max(v.y-ay,cell.h)
    cell.count++
  }
  let dense=[...cells.values()].filter(c=>c.count>=3)
  let width=side
  while(dense.length>48){
    const merged=new Map()
    for(const c of dense){
      const x=Math.floor(c.x/2),z=Math.floor(c.z/2),key=x*100+z
      merged.set(key,{x,z,h:Math.max(c.h,merged.get(key)?.h||0)})
    }
    dense=[...merged.values()]
    width*=2
  }
  return dense.map(c=>({kind:'obstacle',x:ax+(c.x+.5)*width,y:ay,z:az+(c.z+.5)*width,
    w:width,d:width,h:c.h,yaw:0}))
}

const kinds=['floor','wall','obstacle','seat','table']
function valid(b){
  return b&&kinds.includes(b.kind)&&[b.x,b.y,b.z,b.w,b.d,b.h,b.yaw??0].every(Number.isFinite)&&
    b.w>0&&b.d>0&&b.h>=0&&Math.max(b.w,b.d,b.h)<60
}
export function createRoom(){
  let boxes=[],stamp=0,depth=[],sampled=-Infinity
  const manual=[]
  return {
    manual,
    clear(){manual.length=0;boxes=[];stamp=0;depth=[];sampled=-Infinity},
    ingest(data,now,metres){
      if(!data||data.tracking!=='normal'||!data.anchor){boxes=[];depth=[];sampled=-Infinity;return}
      if(metres&&now-sampled>300&&!data.depthMode?.includes('メッシュ')){
        sampled=now
        depth=depthSolids(data,metres)
      }
      if(Array.isArray(data.boxes)){
        boxes=data.boxes.slice(0,128).filter(valid)
        stamp=now
      }
    },
    local(origin,now){
      if(now-stamp>950)boxes=[]
      // An explicit seat supersedes automatic solid detections of that same surface.
      const seats=manual.filter(b=>b.kind==='seat')
      if(now-sampled>600)depth=[]
      const local=boxes.concat(depth).map(b=>({...b,x:b.x-origin.x,y:b.y-origin.y,z:b.z-origin.z,manual:false,confirmed:false}))
      return manual.concat(local.filter(b=>!seats.some(s=>b.kind!=='wall'&&b.kind!=='floor'&&
        b.y+b.h<s.h+.16&&b.w<=s.w+.2&&b.d<=s.d+.2&&inside(s,b,.05))))
    }
  }
}
export function inside(b,p,pad=0){
  const c=Math.cos(b.yaw||0),s=Math.sin(b.yaw||0),x=p.x-b.x,z=p.z-b.z
  return Math.abs(c*x-s*z)<=b.w/2+pad&&Math.abs(s*x+c*z)<=b.d/2+pad
}

export function floorHit(camera,origin,u,v,y=0){
  const ray=new T.Raycaster()
  ray.setFromCamera(new T.Vector2(u*2-1,1-v*2),camera)
  const hit=ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),-origin.y-y),new T.Vector3())
  if(!hit||hit.distanceTo(ray.ray.origin)>12)return null
  hit.sub(origin)
  return {x:hit.x,z:hit.z}
}

// Draw only explicitly marked guides, never include them in captures.
export function makeGuides(world){
  const root=new T.Group()
  world.add(root)
  const unit=new T.BoxGeometry()
  const edges=new T.EdgesGeometry(unit)
  unit.dispose()
  const colours={seat:0x6ef9d5,table:0xffcf73,wall:0xff9388,obstacle:0xff9388,floor:0x89c5ff}
  const mats=Object.fromEntries(kinds.map(k=>[k,new T.LineBasicMaterial({color:colours[k]})]))
  const front=new T.BufferGeometry().setFromPoints([new T.Vector3(),new T.Vector3(0,0,.75)])
  return (manual,y,show)=>{
    root.visible=show
    if(!show)return
    root.position.y=y
    while(root.children.length<manual.length){
      const box=new T.LineSegments(edges,mats.floor)
      box.add(new T.LineSegments(front,mats.seat))
      root.add(box)
    }
    root.children.forEach((box,i)=>{
      const b=manual[i]
      box.visible=!!b
      if(!b)return
      box.children[0].visible=b.kind==='seat'
      box.material=mats[b.kind]
      box.position.set(b.x,b.y+b.h/2,b.z)
      box.rotation.y=b.yaw
      box.scale.set(b.w,Math.max(.008,b.h),b.d)
    })
  }
}
