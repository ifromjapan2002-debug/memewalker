import {BufferAttribute,BufferGeometry,Vector3,Color,CatmullRomCurve3} from 'three'
import {bakeCreatorAtlas} from './creator-texture.js'
import {headBasis,basisRelief,shapeHead} from './creator-head-asset.js'
const tau=Math.PI*2
const vec=a=>new Vector3(...a)
const step=(a,b,x)=>Math.min(1,Math.max(0,(x-a)/(b-a)))
export const shade=(hex,strength)=>new Color(hex).multiplyScalar(strength)
export const mix=(a,b,t)=>new Color(a).lerp(new Color(b),t)

// Lofted sections share vertices, including at the seam. Their winding is
// constructed from a tangent and binormal in the part's own coordinates.
export function meshBuilder(name,scale,targets=[],weights=[],textured=false) {
  const p=[],index=[],colors=[],joints=[],influence=[],rawPoints=[],charts=[],seams=[]
  const record=(first,from)=>{if(textured)charts.push({first,last:p.length/3,from,to:index.length})}
  const changes=targets.map(()=>[])
  let coordinates=([x,y,z])=>[x,y,z]
  let change=null
  function point(raw,bone,rgb,uv){
    if(textured)rawPoints.push(...(uv||raw))
    const result=coordinates(raw)
    for(let i=0;i<3;i++)p.push(result[i]*scale)
    const joint=typeof bone==='function'?bone(raw):bone
    if(Array.isArray(joint)&&Array.isArray(joint[0])){
      const entries=joint.filter(([,w])=>w>1e-8).slice(0,4)
      const total=entries.reduce((v,[,w])=>v+w,0)
      if(!total)throw Error('Empty skin weights')
      for(let i=0;i<4;i++){
        joints.push(entries[i]?.[0]??0)
        influence.push((entries[i]?.[1]??0)/total)
      }
    }else if(Array.isArray(joint)){
      const [a,b,w]=joint
      // Omit indices for unused channels, including at skin blend endpoints.
      if(w===0||w===1){joints.push(w?b:a,0,0,0);influence.push(1,0,0,0)}
      else{joints.push(a,b,0,0);influence.push(1-w,w,0,0)}
    }else{joints.push(joint,0,0,0);influence.push(1,0,0,0)}
    const value=typeof rgb==='function'?rgb(raw):rgb
    colors.push(Math.min(value.r,1),Math.min(value.g,1),Math.min(value.b,1))
    const offsets=change?.(raw)
    for(let k=0;k<changes.length;k++){
      const d=offsets?.[targets[k]]
      if(!d){changes[k].push(0,0,0);continue}
      // Face contours displace the surface itself. Details such as
      // lashes must follow that displacement without reprojecting it.
      const to=d.world?result.map((v,i)=>v+(d.world[i]||0)):
        coordinates(raw.map((v,i)=>v+(d[i]||0)))
      for(let i=0;i<3;i++)changes[k].push((to[i]-result[i])*scale)
    }
  }
  function surface(bone,color,m,n,sample){
    const rgb=typeof color==='function'?color:new Color(color)
    const first=p.length/3,from=index.length
    for(let j=0;j<=m;j++){
      for(let i=0;i<n;i++){
        const a=i*tau/n
        point(sample(j,Math.sin(a),Math.cos(a)),bone,rgb)
        if(j===m)continue
        const k=first+j*n+i,l=first+j*n+(i+1)%n
        index.push(k,l,k+n,l,l+n,k+n)
      }
    }
    record(first,from)
  }
  function ball(bone,color,[x,y,z],[rx,ry=rx,rz=rx],n=14,m=9){
    surface(bone,color,m,n,(j,s,c)=>{
      // Tiny cap preserves valid normal vectors at both poles.
      const a=(j/m-.5)*(Math.PI-.001)
      const r=Math.cos(a)
      return [x+rx*s*r,y+Math.sin(a)*ry,z+rz*c*r]
    })
  }
  // rows [y, radiusX, radiusZ, centerZ, centerX], bottom to top.
  function loft(bone,color,rows,n=24){
    surface(bone,color,rows.length-1,n,(j,s,c)=>{
      const [y,w,d,z=0,x=0]=rows[j]
      return [x+w*s,y,z+d*c]
    })
  }
  function indexed(vertices,triangles,wrapU=false){
    const first=p.length/3,from=index.length
    const palette=new Map(),duplicates=new Map()
    const put=(v,uv=v.uv)=>{
      if(!palette.has(v.color))palette.set(v.color,new Color(v.color))
      point(v.p,v.bone,palette.get(v.color),uv)
    }
    for(const v of vertices)put(v)
    for(const f of triangles){
      const wrap=textured&&wrapU&&f.every(i=>vertices[i].uv)&&
        Math.max(...f.map(i=>vertices[i].uv[0]))-Math.min(...f.map(i=>vertices[i].uv[0]))>.5
      index.push(...f.map(i=>{
        const v=vertices[i]
        if(!wrap||v.uv[0]>=.5)return first+i
        if(!duplicates.has(i)){
          const next=p.length/3
          duplicates.set(i,next);seams.push([first+i,next])
          put(v,[v.uv[0]+1,v.uv[1],v.uv[2]])
        }
        return duplicates.get(i)
      }))
    }
    record(first,from)
  }
  function rings(bone,color,rows){
    const n=rows[0].length
    if(rows.some(row=>row.length!==n))throw Error('Inconsistent anatomy rings')
    const rgb=typeof color==='function'?color:new Color(color)
    const first=p.length/3,from=index.length
    for(let j=0;j<rows.length;j++)for(let i=0;i<n;i++){
      point(rows[j][i],bone,rgb)
      if(j===rows.length-1)continue
      const k=first+j*n+i,l=first+j*n+(i+1)%n
      index.push(k,l,k+n,l,l+n,k+n)
    }
    record(first,from)
  }
  function stroke(bone,color,points,radii,n=8,segments=0,ratio=1){
    const knots=points.map(vec)
    const count=segments||Math.max(5,points.length*2)
    const curve=new CatmullRomCurve3(knots)
    const radiiAt=t=>{
      if(typeof radii==='number')return radii
      const a=(radii.length-1)*t,i=Math.floor(a)
      return radii[i]+((radii[i+1]??radii[i])-radii[i])*(a-i)
    }
    const basis=[]
    for(let i=0;i<=count;i++){
      const t=i/count,k=curve.getPoint(t),tangent=curve.getTangent(t)
      let u=i?basis[i-1].u.clone():new Vector3(1,0,0)
      if(Math.abs(u.dot(tangent))>.95)u=new Vector3(0,1,0)
      if(Math.abs(u.dot(tangent))>.95)u=new Vector3(0,0,1)
      const v=new Vector3().crossVectors(u,tangent).normalize()
      u.crossVectors(tangent,v).normalize()
      basis.push({k,u,v,r:radiiAt(t)})
    }
    surface(bone,color,count,n,(j,s,c)=>{
      const {k,u,v,r}=basis[j]
      return [k.x+r*(u.x*s+v.x*c*ratio),k.y+r*(u.y*s+v.y*c*ratio),k.z+r*(u.z*s+v.z*c*ratio)]
    })
  }
  function finish(){
    const g=new BufferGeometry()
    const put=(key,a,n,Type=Float32Array)=>g.setAttribute(key,new BufferAttribute(new Type(a),n))
    put('position',p,3);put('color',colors,3);put('skinIndex',joints,4,Uint16Array);put('skinWeight',influence,4)
    g.setIndex(index)
    g.computeVertexNormals()
    const normals=g.attributes.normal
    // A UV seam is not a geometric crease. Average both seam normals.
    for(const [a,b] of seams){
      const n=new Vector3().fromBufferAttribute(normals,a).add(new Vector3().fromBufferAttribute(normals,b)).normalize()
      normals.setXYZ(a,n.x,n.y,n.z);normals.setXYZ(b,n.x,n.y,n.z)
    }
    for(let i=0;i<normals.count;i++)if(!normals.getX(i)&&!normals.getY(i)&&!normals.getZ(i))normals.setY(i,1)
    g.morphTargetsRelative=true
    g.morphAttributes.position=changes.map(a=>new BufferAttribute(new Float32Array(a),3))
    const texture=textured?bakeCreatorAtlas(rawPoints,colors,index,charts,name):null
    if(texture)g.setAttribute('uv',new BufferAttribute(texture.uv,2))
    return {name,targets,weights,geometry:g,...(texture?{texture}:{} )}
  }
  return {ball,loft,rings,indexed,stroke,finish,map:fn=>{coordinates=fn},morph:fn=>{change=fn}}
}

export function faceParts(surface,head,d,radius){
  const {loft,ball,stroke,morph}=surface
  const skin=d.skin,edge=mix(d.hair,'#0c0716',.8)
  const lip=mix(skin,d.makeup===3?'#aa1239':'#641527',.86)
  const profile=[
    [-1,.005,.008,.24],[-.986,.14,.17,.24],[-.922,.32,.35,.2],
    [-.826,.51,.526,.148],[-.683,.67,.656,.095],[-.53,.77,.748,.065],
    [-.38,.833,.808,.037],[-.2,.863,.838,.02],[0,.864,.856,0],
    [.17,.869,.865,-.01],[.37,.844,.83,-.02],[.57,.773,.734,-.025],
    [.753,.628,.598,-.016],[.896,.421,.4,0],[.962,.19,.18,0],[.99,.001,.001,0]
  ]
  const refined=d.bodyProfile===3,asset=refined&&d.faceBasis===1
  if(refined){
    // Adult anime head: independent jaw, chin, mouth and brow sections.
    // Keep the cranial envelope compatible with existing hair and eye controls.
    profile.splice(0,profile.length,
      [-1,.005,.008,.29],[-.982,.145,.146,.285],[-.935,.275,.270,.255],
      [-.868,.398,.396,.207],[-.790,.505,.515,.151],[-.700,.603,.625,.103],
      [-.610,.686,.686,.073],[-.530,.745,.726,.062],[-.450,.799,.774,.044],
      [-.350,.845,.817,.022],[-.235,.881,.846,.004],[-.110,.882,.856,-.008],
      [0,.871,.856,-.014],[.17,.869,.865,-.01],[.37,.844,.83,-.02],
      [.57,.773,.734,-.025],[.753,.628,.598,-.016],[.896,.421,.4,0],
      [.962,.19,.18,0],[.99,.001,.001,0])
  }
  // Shape-preserving cubic interpolation avoids visible rings on the cheeks
  // and keeps the facial details on exactly the same underlying contour.
  const slopes=profile.map((row,i)=>[1,2,3].map(k=>{
    const prev=profile[i-1],next=profile[i+1]
    const left=prev?(row[k]-prev[k])/(row[0]-prev[0]):null
    const right=next?(next[k]-row[k])/(next[0]-row[0]):null
    if(left===null)return right
    if(right===null)return left
    if(left*right<=0)return 0
    const h0=row[0]-prev[0],h1=next[0]-row[0]
    const w0=2*h1+h0,w1=h1+2*h0
    return (w0+w1)/(w0/left+w1/right)
  }))
  const rowAt=y=>{
    let i=profile.findIndex(row=>row[0]>y)
    if(i<0)i=profile.length-1
    i=Math.max(1,i)
    const a=profile[i-1],b=profile[i],h=b[0]-a[0]
    const t=step(a[0],b[0],y),t2=t*t,t3=t2*t
    return [a[0]+h*t,...[1,2,3].map(k=>
      (2*t3-3*t2+1)*a[k]+(t3-2*t2+t)*h*slopes[i-1][k-1]
      +(-2*t3+3*t2)*b[k]+(t3-t2)*h*slopes[i][k-1])]
  }
  const smoothProfile=profile.flatMap((a,i)=>i===profile.length-1?[a]:
    Array.from({length:4},(_,j)=>rowAt(a[0]+(profile[i+1][0]-a[0])*j/4)))
  // Integrate the nose bridge and tip into the face. Only the front
  // hemisphere receives this displacement; the rear skull stays unchanged.
  const nose=(x,y)=>(refined?.119:.093)*Math.exp(-((x/.104)**2)-(((y+.335)/.115)**2))
    +(refined?.043:.027)*Math.exp(-((x/.082)**2)-(((y+.19)/.19)**2))
    +(refined?.018:0)*Math.exp(-((x/.126)**2)-(((y+.39)/.047)**2))
  // Sculpt continuous orbital hollows, cheekbones, lip cushion and
  // chin transition into the same face surface used to place the eyes.
  const relief=(x,y)=>refined?(
    -.020*Math.exp(-(((Math.abs(x)-.38)/.23)**2)-(((y+.11)/.17)**2))
    +.021*Math.exp(-(((Math.abs(x)-.52)/.20)**2)-(((y+.35)/.15)**2))
    +.039*Math.exp(-((x/.19)**2)-(((y+.53)/.074)**2))
    -.022*Math.exp(-((x/.20)**2)-(((y+.69)/.075)**2))
    +.018*Math.exp(-((x/.22)**2)-(((y+.83)/.13)**2))):0
  const front=(x,y)=>{
    const [,w,d,z]=rowAt(y)
    const depth=Math.sqrt(Math.max(0,1-(x/w)**2))
    // Place details on the same attenuated relief used by the skull mesh.
    return z+d*depth+(refined?step(0,.6,depth)*nose(x,y)+step(0,.55,depth)*(relief(x,y)+(asset?basisRelief(x,y):0)):nose(x,y)+relief(x,y))
  }
  const contour=([x,y,z])=>{
    const jaw=step(-.31,-.97,y)
    return {width:{world:[x*.076*radius*(1-step(-.16,.53,y))]},
      jaw:{world:[x*.184*jaw*radius,-.079*jaw*radius]}}
  }
  const transformHead=asset?(p=>surface.faceMap(shapeHead(p,d.faceShape))):surface.faceMap
  const noseWeight=([x,y,z])=>{
    const [, ,depth,centerZ]=rowAt(y)
    return step(0,.6,(z-centerZ)/Math.max(.001,depth))*nose(x,y)
  }
  surface.map(p=>transformHead([p[0],p[1],p[2]+noseWeight(p)+step(0,.55,(p[2]-rowAt(p[1])[3])/Math.max(.001,rowAt(p[1])[2]))*relief(p[0],p[1])]))
  morph(p=>({...contour(p),nose:{world:[0,0,noseWeight(p)*radius*.55]}}))
  const faceColor=([x,y,z])=>{
    const cheek=Math.exp(-((Math.abs(x)-.52)**2+(y+.35)**2)/.03)
    if(!refined)return mix(skin,'#b34949',.11*cheek)
    const front=step(.18,.65,z),noseTint=Math.exp(-((x/.15)**2)-(((y+.34)/.095)**2))
    const lipTint=Math.exp(-((x/.19)**2)-(((y+.54)/.09)**2))
    const tint=front*((d.makeup===1?.20:.082)*cheek+.055*noseTint+.022*lipTint)
    return mix(skin,'#be6258',Math.min(.27,tint))
  }
  if(asset){
    // Fixed vertices and connectivity from the offline asset. Existing face
    // morph controls are applied to these same vertices, never remeshed.
    surface.map(transformHead)
    const vertices=[],triangles=[]
    for(let i=0;i<headBasis.positions.length;i+=3){
      const p=Array.from(headBasis.positions.subarray(i,i+3))
      vertices.push({p,bone:head,color:faceColor(p)})
    }
    for(let i=0;i<headBasis.indices.length;i+=3)triangles.push(Array.from(headBasis.indices.subarray(i,i+3)))
    surface.indexed(vertices,triangles)
  }else loft(head,faceColor,smoothProfile,88)
  surface.map(transformHead)
  for(const s of [-1,1]){
    morph(([x,y,z])=>({...contour([x,y,z]),ears:[(x-.837*s)*.34,(y+.237)*.29,z*.29]}))
    ball(head,skin,[.858*s,-.237,.015],[.109,.173,.105])
    ball(head,mix(skin,'#ae3e44',.26),[.881*s,-.24,.091],[.058,.09,.036],10,7)
    const cx=.373*s,cy=-.131
    const map=([x,y,z])=>[x,y,front(x,y)+z]
    const patch=(color,x,y,z,w,h,b=0)=>{
      // Render as curved patches on the facial surface. Each layer is
      // offset in depth so lashes stay attached to the sclera when blinking.
      ball(head,color,[x,y,z],[w,h,b||.006],16,7)
    }
    const transform=transformHead
    const face=([x,y,z])=>transform(map([x,y,z]))
    surface.map(face)
    morph(contour)
    if(d.makeup===1&&!refined){
      patch(mix(skin,'#fc6b72',.32),s*.531,-.373,.012,.124,.044)
      for(let k=0;k<3;k++)stroke(head,mix(skin,'#fdffef',.56),
        [[s*(.48+k*.044),-.39,.022],[s*(.464+k*.044),-.36,.022]],.008,5,2)
    }
    if(d.makeup===2){
      for(let k=0;k<5;k++)ball(head,mix(skin,'#723822',.56),
        [s*(.358+.059*k),-.368+.031*Math.sin(k*2),.026],[.013,.014,.005],7,4)
    }
    const eye=([x,y,z])=>({
      ...contour([x,y,z]),
      eyeSize:[(x-cx)*.165,(y-cy)*.19],
      eyeSpace:[s*.055],angle:[0,(s*x-.375)*.145],blink:[0,(cy-y)*.9,-z-.067],
      happy:[0,(cy-y)*.18+.044],angry:[0,(s*x-.375)*.23],
      sad:[0,-(s*x-.375)*.19],surprised:[0,(y-cy)*.095+.01]
    })
    // Additive eye-size and expression weights can leave the iris visible
    // even with a full blink. Retract it and raise a separate closed lid.
    morph(eye)
    if(refined){
      // Almond-shaped sclera, with the iris clipped to the same lid aperture.
      // The vertex samples stay in face coordinates, retaining live morphs.
      const aperture=x=>{
        const u=Math.max(-1,Math.min(1,(x-cx)/.235))
        const arch=Math.pow(Math.max(0,1-u*u),.76),tilt=.035*s*u
        return [cy-.106*arch+tilt,cy+.153*arch+tilt]
      }
      const ellipse=(color,rx,ry,z,dy=0,dx=0)=>{
        const rings=12,n=48,vertices=[],triangles=[]
        for(let j=0;j<=rings;j++)for(let i=0;i<n;i++){
          const a=i*2*Math.PI/n,t=Math.max(.0001,j/rings),x=cx+dx+rx*t*Math.cos(a)
          const limits=aperture(x),v=cy+dy+ry*t*Math.sin(a)
          const y=Math.max(limits[0]+.0005,Math.min(limits[1]-.0005,v))
          const p=[x,y,z*.66+.004*(1-t*t)]
          vertices.push({p,bone:head,color:typeof color==='function'?color(p):color})
          if(j<rings){const k=j*n+i,l=j*n+(i+1)%n;triangles.push([k,k+n,l],[l,k+n,l+n])}
        }
        surface.indexed(vertices,triangles)
      }
      const white=[]
      for(let j=0;j<=36;j++){
        const x=cx-.235+.47*j/36,[lo,hi]=aperture(x)
        const mid=(lo+hi)*.5
        white.push([x,mid,lo,hi])
      }
      const vs=[],fs=[],m=12
      for(let i=0;i<white.length;i++){
        const [x,,lo,hi]=white[i]
        for(let j=0;j<=m;j++){
          const t=j/m,y=lo+(hi-lo)*t
          vs.push({p:[x,y,.012+.009*Math.sin(Math.PI*t)*Math.sin(Math.PI*i/36)],bone:head,color:mix('#fff8f0','#aab3c4',.22*t*t)})
          if(i<white.length-1&&j<m){const k=i*(m+1)+j;fs.push([k,k+m+1,k+1],[k+1,k+m+1,k+m+2])}
        }
      }
      surface.indexed(vs,fs)
      ellipse(edge,.139,.150,.041)
      ellipse(([x,y])=>{
        const angle=Math.atan2(y-cy,x-cx),r=Math.hypot((x-cx)/.123,(y-cy)/.137)
        const upper=step(cy-.085,cy+.115,y),rim=step(.78,1,r)
        const fibers=.5+.5*Math.cos(angle*17+.65*Math.sin(angle*7)+r*4)
        const radial=step(.31,.57,r)*(1-step(.85,1,r))
        const tone=mix(d.iris,'#101c24',Math.min(.91,.66*upper+.48*rim))
        return mix(tone,mix(d.iris,'#fff5d4',.56),.33*radial*fibers*(1-upper))
      },.123,.137,.049)
      ellipse('#172026',.061,.089,.059,.018)
      ellipse('#fffef7',.031,.037,.074,.071,-.047)
      ellipse('#f4fff1',.013,.014,.073,-.060,.054)
      const lid=Array.from({length:13},(_,i)=>{
        const x=cx-.235+.47*i/12
        return [x,aperture(x)[1],.029]
      })
      // The eyelid crease sits above the actual lash line and follows all
      // eye controls. Use a tapered dark lash rather than a uniform tube.
      const crease=lid.map(([x,y,z],i)=>[x,y+.035*Math.sin(Math.PI*i/12),.019])
      stroke(head,mix(skin,edge,.30),crease,crease.map((_,i)=>.0015+.003*Math.sin(Math.PI*i/12)),7,24)
      stroke(head,edge,lid,lid.map((_,i)=>.0025+.017*Math.sin(Math.PI*i/12)**1.2),8,28)
      const lower=Array.from({length:10},(_,i)=>{const x=cx-.205+.410*i/9;return [x,aperture(x)[0],.017]})
      stroke(head,mix(skin,edge,.40),lower,.004,7,18)
      stroke(head,edge,[[s*.555,-.085,.045],[s*.608,-.066,.043],[s*.65,-.027,.04]],[.012,.010,.001],8,10)
      stroke(head,edge,[[s*.570,-.097,.035],[s*.612,-.085,.038],[s*.636,-.067,.035]],[.007,.004,.0007],7,8)
    }else{
      ball(head,'#fff6ea',[cx,cy,.024],[.202,.172,.021],22,10)
      ball(head,edge,[cx,cy,.051],[.149,.175,.009],22,10)
      ball(head,([,y])=>mix(d.iris,'#120b24',.79*step(-.25,.02,y)),[cx,cy,.066],[.127,.149,.009],20,10)
      ball(head,'#191126',[cx,cy+.025,.082],[.076,.108,.009],16,8)
      ball(head,'#ffffff',[cx-.053,cy+.084,.096],[.043,.047,.007],10,6)
      ball(head,'#fff9e6',[cx+.052,cy-.06,.094],[.016,.017,.007],8,5)
      stroke(head,edge,[[s*.168,-.119,.08],[s*.229,-.008,.085],[s*.36,.047,.085],[s*.51,.015,.081],[s*.56,-.026,.078],[s*.638,.014,.073]],
        [.004,.013,.023,.026,.028,.002],8,16)
      stroke(head,edge,[[s*.555,-.05,.067],[s*.586,-.073,.056],[s*.613,-.053,.05]],[.018,.012,.002],7,5)
    }
    morph(p=>({...eye(p),blink:[0,0,.093]}))
    stroke(head,edge,[[s*.18,-.129,-.047],[s*.31,-.163,-.047],
      [s*.475,-.159,-.047],[s*.585,-.103,-.047]],[.003,.018,.019,.003],8,13)
    morph(([x,y,z])=>({...contour([x,y,z]),brows:[0,.061],angry:[0,.48*(s*x-.37)-.039],sad:[0,-.38*(s*x-.37)],surprised:[0,.069]}))
    surface.map(face)
    const by=.168
    stroke(head,mix(d.hair,'#181224',.45),[[s*.202,by,.036],[s*.35,by+.032,.036],[s*.47,by+.023,.036],[s*.542,by-.02,.036]],
      [.014,.027,.018,.003],8,10)
    surface.map(transform)
  }
  const transform=transformHead
  surface.map(([x,y,z])=>transform([x,y,front(x,y)+z]))
  morph(([x,y,z])=>({...contour([x,y,z]),lips:[x*.38],happy:[x*.165,.067*Math.abs(x)/.15],sad:[0,-.067*Math.abs(x)/.15],aa:[0,(y+.552)*3],surprised:[0,(y+.552)*1.5]}))
  if(refined){
    // A thin neutral aperture becomes a genuine visible mouth opening on
    // the existing aa morph, with independently moving upper/lower edges.
    const vertices=[],triangles=[],n=40,m=6
    morph(([x,y,z])=>{const v=y+.552-.015*(x/.137)**2;return {...contour([x,y,z]),lips:[x*.38],happy:[x*.165,.042*Math.abs(x)/.15],sad:[0,-.052*Math.abs(x)/.15],aa:[0,v*11],surprised:[-x*.22,v*7]}})
    for(let j=0;j<=m;j++)for(let i=0;i<n;i++){
      const a=i*2*Math.PI/n,t=Math.max(.0001,j/m),x=.137*t*Math.cos(a),v=.008*t*Math.sin(a)
      vertices.push({p:[x,-.552+v+.015*(x/.137)**2,.032],bone:head,color:mix('#542937','#9a5459',.18*(1-t))})
      if(j<m){const k=j*n+i,l=j*n+(i+1)%n;triangles.push([k,k+n,l],[l,k+n,l+n])}
    }
    surface.indexed(vertices,triangles)
    for(const sign of [-1,1]){
      const lipPath=Array.from({length:13},(_,i)=>{const x=.137*(i/6-1),arch=Math.sin(Math.PI*i/12);return [x,-.552+.015*(x/.137)**2+sign*.009*arch,.040]})
      morph(([x,y,z])=>({...contour([x,y,z]),lips:[x*.38],happy:[x*.165,.042*Math.abs(x)/.15],sad:[0,-.052*Math.abs(x)/.15],aa:[0,sign*.068*Math.max(0,1-(x/.14)**2)],surprised:[-x*.22,sign*.043*Math.max(0,1-(x/.14)**2)]}))
      stroke(head,mix(skin,lip,sign===1?.65:.34),lipPath,lipPath.map((_,i)=>.0015+.0045*Math.sin(Math.PI*i/12)),8,22)
    }
  }else{
    stroke(head,lip,[[-.14,-.527,.038],[-.08,-.55,.042],[0,-.558,.044],[.08,-.55,.042],[.14,-.527,.038]],[.007,.015,.017,.015,.007],10,10)
    ball(head,lip,[0,-.554,.024],[.105,.016,.006],12,5)
  }
  surface.map(transform)
}
