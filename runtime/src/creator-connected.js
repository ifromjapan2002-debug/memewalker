// Connected, clothed T-pose body. Original topology; torso contours are CC0-derived.
export function connectedWardrobe(rows,rig,dims,style){
  const {hip,spine,chest,limbs}=rig,{h,y,a,build,width}=dims
  const n=32,vertices=[],triangles=[],rings=[]
  const clamp=t=>Math.max(0,Math.min(1,t))
  const smooth=t=>{t=clamp(t);return t*t*(3-2*t)}
  const blend=(a,b,t)=>[a,b,smooth(t)]
  const add=(p,bone,color,region='torso')=>{vertices.push({p,bone,color,region});return vertices.length-1}
  const quad=(a,b,c,d)=>triangles.push([a,b,c],[b,d,c])
  const coat=style.jacketColor,navy='#272845'
  const j0=rows.length-5,j1=rows.length-3
  const centerI=s=>s===1?8:24
  const inHole=(j,i)=>j>=j0&&j<j1&&limbs.some(l=>i>=centerI(l.sign)-4&&i<centerI(l.sign)+4)
  const rootWeight=p=>{
    const [x,v]=p
    for(const l of limbs)if(l.sign*x>0&&v>y-.067){
      const t=smooth((Math.abs(x)-a*.43)/(a*.60))*smooth((v-y+.072)/.043)
      // Keep the clavicle on the chest, but move the lower armhole with
      // the upper arm to avoid folding the front/back armpit into itself.
      if(t>0)return [chest,l.arm,t*(.08+.46*smooth((y-v+.010)/.045))]
    }
    return v<h+.065?blend(hip,spine,(v-h+.025)/.09):blend(spine,chest,(v-h-.065)/Math.max(.025,y-h-.12))
  }
  for(let j=0;j<rows.length;j++){
    rings.push(rows[j].map((p,i)=>add(p,rootWeight(p),j===0?navy:coat)))
  }
  for(let j=0;j<rings.length-1;j++)for(let i=0;i<n;i++){
    if(inHole(j,i))continue
    quad(rings[j][i],rings[j][(i+1)%n],rings[j+1][i],rings[j+1][(i+1)%n])
  }
  const stitch=(old,next)=>{for(let i=0;i<old.length;i++)quad(old[i],old[(i+1)%old.length],next[i],next[(i+1)%next.length])}
  // Match circular section phase to the ordered boundary; no duplicate
  // positions or disconnected skin islands at shoulders or pelvis.
  function tube(loop,axis,sections,weight,color){
    const plane=axis==='x'?[1,2]:[0,2]
    const center=plane.map(k=>loop.reduce((v,id)=>v+vertices[id].p[k],0)/loop.length)
    const angles=loop.map(id=>Math.atan2(vertices[id].p[plane[1]]-center[1],vertices[id].p[plane[0]]-center[0]))
    let winding=0
    for(let i=0;i<angles.length;i++){
      let diff=angles[(i+1)%angles.length]-angles[i]
      winding+=Math.atan2(Math.sin(diff),Math.cos(diff))
    }
    const direction=winding<0?-1:1
    let previous=loop,section=0
    // Preserve the actual perimeter phase in the transition rings. Gradually
    // regularize it farther from the outlet, where the limb is cylindrical.
    const unwrapped=[angles[0]]
    for(let i=1;i<angles.length;i++){
      const diff=angles[i]-angles[i-1]
      unwrapped.push(unwrapped.at(-1)+Math.atan2(Math.sin(diff),Math.cos(diff)))
    }
    for(const [cx,cy,cz,ra,rb] of sections){
      const next=loop.map((_,i)=>{
        const even=angles[0]+direction*2*Math.PI*i/loop.length
        const relax=axis==='x'?Math.min(1,(section+1)/3):Math.min(1,(section+1)/2)
        const theta=unwrapped[i]+(even-unwrapped[i])*relax
        const p=axis==='x'?[cx,cy+ra*Math.cos(theta),cz+rb*Math.sin(theta)]:
          [cx+ra*Math.cos(theta),cy,cz+rb*Math.sin(theta)]
        return add(p,weight(p),color,axis==='x'?'arm':'leg')
      })
      stitch(previous,next);previous=next;section++
    }
    return previous
  }
  for(const l of limbs){
    const {sign,elbow,wrist,arm,lower}=l,i0=centerI(sign)-4,i1=centerI(sign)+4
    // The hole's removed quads have this orientation.
    const loop=[]
    for(let i=i0;i<=i1;i++)loop.push(rings[j0][i])
    for(let j=j0+1;j<=j1;j++)loop.push(rings[j][i1])
    for(let i=i1-1;i>=i0;i--)loop.push(rings[j1][i])
    for(let j=j1-1;j>j0;j--)loop.push(rings[j][i0])
    const adult=style.bodyProfile===3
    const armSections=(adult?[
      [a+.010,y-.009,0,.029,.033],[a+.028,y-.004,-.001,.034,.035],
      [a+.050,y-.002,-.001,.034,.033],[a+.076,y,0,.032,.031],
      [elbow-.055,y,0,.029,.029],[elbow-.027,y,0,.026,.026],
      [elbow,y,0,.027,.026],[elbow+.024,y,0,.030,.029],
      [elbow+.048,y,0,.028,.026],[wrist-.040,y,0,.022,.023],
      [wrist-.014,y,0,.020,.021]
    ]:[
      [a+.012,y-.011,0,.024,.033],[a+.030,y-.005,0,.030,.034],[a+.054,y-.003,0,.033,.034],
      [elbow-.055,y,0,.031,.030],[elbow-.027,y,0,.028,.027],
      [elbow,y,0,.028,.027],[elbow+.027,y,0,.031,.030],
      [elbow+.055,y,0,.028,.027],[wrist-.040,y,0,.023,.024],
      [wrist-.014,y,0,.021,.022]
    ]).map(([x,v,z,ry,rz])=>[sign*x,v,z,ry*build,rz*build])
    if(adult)armSections.sort((a,b)=>sign*(a[0]-b[0]))
    tube(loop,'x',armSections,p=>{
      const x=Math.abs(p[0])
      if(x<a+.069){
        const inner=smooth((y-p[1]+.012)/.046)
        return [chest,arm,clamp(smooth((x-a+.025)/.079)+.18*inner*(1-smooth((x-a)/.069)))]
      }
      return blend(arm,lower,(x-elbow+.043)/.086)
    },coat)
  }
  // Reverse the bottom boundary of the torso. The central crotch arc
  // is shared (opposite winding) by both legs and sinks below the pelvis.
  const bottom=rings[0],front=vertices[bottom[0]].p,back=vertices[bottom[16]].p,bridge=[]
  for(let i=1;i<8;i++){
    const t=i/8
    bridge.push(add([0,front[1]-.030*Math.sin(Math.PI*t),front[2]+(back[2]-front[2])*t],hip,navy,'leg'))
  }
  for(const l of limbs){
    const {sign,x,knee,ankle,leg,shin}=l
    const loop=sign===1?[...Array.from({length:17},(_,i)=>bottom[16-i]),...bridge]:
      [bottom[0],...Array.from({length:16},(_,i)=>bottom[31-i]),...bridge.slice().reverse()]
    const legSections=[
      [x,h-.069,0,.046,.049],[x,h-.111,0,.044,.047],
      [x,knee+.065,.002,.033,.036],[x,knee+.030,.004,.030,.033],
      [x,knee,.006,.029,.032],[x,knee-.030,.003,.033,.035],
      [x,(knee+ankle)*.5,-.003,.033,.035],
      [x,ankle+.045,0,.023,.025],[x,ankle,0,.020,.022]
    ].map(([u,v,z,rx,rz])=>[sign*u,v,z,rx*build,rz*build])
    tube(loop,'y',legSections,p=>{
      const v=p[1]
      return v>h-.13?blend(hip,leg,(h-v+.013)/.143):blend(leg,shin,(knee-v+.043)/.086)
    },navy)
  }
  // Remove unused vertices inside the shoulder cutouts; retain all shared
  // boundaries, normals and weights in the one indexed garment surface.
  const used=new Set(triangles.flat()),mapping=new Map(),compact=[]
  for(let i=0;i<vertices.length;i++)if(used.has(i)){mapping.set(i,compact.length);compact.push(vertices[i])}
  return {vertices:compact,triangles:triangles.map(f=>f.map(i=>mapping.get(i))),weightAt:rootWeight}
}
