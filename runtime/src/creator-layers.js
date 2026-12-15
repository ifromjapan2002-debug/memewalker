// Generate independent body and garment surfaces from the same skin topology.
// All surfaces retain the same weights. Hidden skin is inset beneath cloth,
// rather than duplicating coplanar geometry that would flicker.
export function bodyLayers(surface,h,knee,style){
  const {vertices,triangles}=surface, normals=vertices.map(()=>[0,0,0])
  for(const [i,j,k] of triangles){
    const a=vertices[i].p,b=vertices[j].p,c=vertices[k].p
    const u=b.map((x,n)=>x-a[n]),v=c.map((x,n)=>x-a[n])
    const cross=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]]
    for(const id of [i,j,k])for(let n=0;n<3;n++)normals[id][n]+=cross[n]
  }
  const skort=style.bottom===1
  const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t)}
  const shortEnd=h-.111,sockTop=knee-.030
  const skin=vertices.map((v,i)=>{
    const n=normals[i],l=Math.hypot(...n)||1
    // Keep skin within jacket/shorts/socks and ease to exposed thighs.
    const y=v.p[1]
    const inset=skort?.008*Math.max(smooth((y-shortEnd+.018)/.018),smooth((sockTop+.018-y)/.018)):.008
    return {...v,color:style.skin,p:v.p.map((x,j)=>x-inset*n[j]/l)}
  })
  const subset=(filter,color)=>{
    const faces=triangles.filter(f=>filter(f.map(i=>vertices[i])))
    const ids=[...new Set(faces.flat())],index=new Map(ids.map((id,i)=>[id,i]))
    return {vertices:ids.map(i=>({...vertices[i],color})),triangles:faces.map(f=>f.map(i=>index.get(i)))}
  }
  const torso=f=>f.some(v=>v.region==='torso'||v.region==='arm')&&!f.some(v=>v.region==='leg')
  const leg=f=>!torso(f)
  const jacket=subset(torso,style.jacketColor)
  const shorts=subset(f=>leg(f)&&(!skort||f.every(v=>v.p[1]>=shortEnd-1e-7)),'#272845')
  const socks=skort?subset(f=>leg(f)&&f.every(v=>v.p[1]<=sockTop+1e-7),'#272845'):null
  return {body:{vertices:skin,triangles},jacket,shorts,socks}
}

// Pleats have a continuous folded outer/inner wall and shared hem. A
// conservative hem follows the upper-leg weights, with shorts underneath.
// This is skeletal cloth, not full collision simulation.
export function pleatedSkort(rows,h,hip,limbs,style){
  const top=h+.035,end=h-.119*(style.skirtLength??100)/100,n=96,levels=16
  const waistRow=rows.reduce((a,b)=>Math.abs(a[0][1]-top)<Math.abs(b[0][1]-top)?a:b)
  const wx=Math.max(...waistRow.map(v=>Math.abs(v[0])))+.007
  const wz=Math.max(...waistRow.map(v=>Math.abs(v[2]-.008)))+.008
  const hipWidth=Math.max(...rows.slice(0,8).flat().map(v=>Math.abs(v[0])))
  const hemX=Math.max(wx*1.36,hipWidth+.048),hemZ=Math.max(wz*1.58,.114)
  const vertices=[],triangles=[]
  const add=(p,bone,color)=>{vertices.push({p,bone,color});return vertices.length-1}
  const outer=[],inner=[]
  for(let j=0;j<=levels;j++){
    const t=j/levels
    for(const inside of [false,true]){
      const ring=[]
      for(let i=0;i<n;i++){
        const a=2*Math.PI*i/n,s=Math.sin(a),c=Math.cos(a)
        // Four samples per pleat: ridge, face, valley, face.
        const fold=[1,.35,-1,-.35][i%4]*(.001+.0065*t)
        const rx=wx+(hemX-wx)*t+fold-(inside?.002:0)
        const rz=wz+(hemZ-wz)*t+fold-(inside?.002:0)
        const p=[s*rx,top+(end-top)*t,c*rz+.008]
        const left=limbs.find(l=>l.sign===1).leg,right=limbs.find(l=>l.sign===-1).leg
        // The front/back center must blend between both thighs rather than
        // switch bones at the sign of X. This keeps the pleated hem continuous.
        const u=Math.max(0,Math.min(1,.5+s*1.15)),side=u*u*(3-2*u)
        // Front follows the thighs; back drapes primarily from the pelvis.
        const weight=(.40+.50*Math.max(0,c)+.16*Math.abs(s))*t*(2-t)
        const id=add(p,[[hip,1-weight],[left,weight*side],[right,weight*(1-side)]],style.jacketColor)
        vertices[id].sitDrape=seatedSkortOffset(p,h,a,fold,top-end)
        ring.push(id)
      }
      ;(inside?inner:outer).push(ring)
    }
  }
  const quad=(a,b,c,d,reverse=false)=>triangles.push(...(reverse?[[a,c,b],[b,c,d]]:[[a,b,c],[b,d,c]]))
  for(let j=0;j<levels;j++)for(let i=0;i<n;i++){
    const k=(i+1)%n
    quad(outer[j][i],outer[j+1][i],outer[j][k],outer[j+1][k])
    quad(inner[j][i],inner[j+1][i],inner[j][k],inner[j+1][k],true)
  }
  for(let i=0;i<n;i++){
    const k=(i+1)%n
    quad(outer[0][i],outer[0][k],inner[0][i],inner[0][k])
    quad(outer[levels][i],inner[levels][i],outer[levels][k],inner[levels][k])
  }
  return {vertices,triangles}
}

// Pose-space corrective shape in the original bind coordinates. Extend the
// front over the lap, release the sides, and tuck the back toward the seat.
// The inner and outer wall receive the same continuous field.
export function seatedSkortOffset([x,y,z],h,a=Math.atan2(x,z-.008),fold=0,length=.154){
  const t=Math.max(0,Math.min(1,(h+.035-y)/length))
  const e=t*t*(3-2*t),s=Math.sin(a),c=Math.cos(a)
  const front=Math.max(0,c),back=Math.max(0,-c)
  // Release 80% of the accordion depth over the lap. Both cloth walls use
  // the exact same angular sample, preserving thickness at their paired hem.
  const relax=.8*fold*e
  return [-.012*s*e-relax*s,-.063*front*e+.044*back*e,
    .039*front*e-.012*back*e-relax*c]
}
