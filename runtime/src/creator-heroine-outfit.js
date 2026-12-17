// Meme Walker original garment/accessory geometry, fitted to the pinned
// Shibu rest rig. No model/texture taken from another character.
import {BufferGeometry,Float32BufferAttribute} from 'three'
export const projectRights='https://github.com/ifromjapan2002-debug/memewalker/blob/development/astra-native/COPYRIGHT.md'
const clamp=(n,lo=0,hi=1)=>Math.max(lo,Math.min(hi,n))
const blend=(a,b,t)=>a+(b-a)*t
const smooth=t=>{t=clamp(t);return t*t*(3-2*t)}
const hex=(s,fallback)=>/^#[0-9a-f]{6}$/i.test(s)?s:fallback
const linear=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4
const rgb=s=>[1,3,5].map(i=>linear(parseInt(s.slice(i,i+2),16)/255))
const draftTitle='Meme Walker Heroine Draft'
export {draftTitle}

// Profiles in metres: height, half width, front Z, rear Z. These are
// contemporary tailored blazer proportions, not an existing game asset.
const profiles=[
  [.904,.177,-.170,.154],[.929,.169,-.160,.144],[.982,.146,-.144,.117],
  [1.023,.134,-.136,.101],[1.065,.119,-.130,.087],[1.115,.125,-.140,.082],
  [1.157,.137,-.147,.083],[1.197,.148,-.143,.082],[1.237,.156,-.125,.080],
  [1.268,.151,-.102,.079],[1.291,.135,-.080,.076],[1.312,.084,-.064,.071],
  [1.332,.049,-.050,.066]
]
function profile(y){
  const i=profiles.findIndex(a=>a[0]>=y)
  if(i<=0)return profiles[i===0?0:profiles.length-1]
  const a=profiles[i-1],b=profiles[i],t=(y-a[0])/(b[0]-a[0])
  return a.map((x,k)=>blend(x,b[k],t))
}
function front(x,y){
  const [,w,f,b]=profile(y),c=(f+b)/2
  return c+(f-c)*Math.sqrt(1-clamp(x/w,-.995,.995)**2)
}

function sweepFringe(j,bin){
  const mesh=j.meshes.find(m=>m.name==='MW Shino long hair')
  if(!mesh)return
  const v=new DataView(bin.buffer,bin.byteOffset,bin.byteLength)
  for(const id of new Set(mesh.primitives.map(p=>p.attributes.POSITION))){
    const a=j.accessors[id],b=j.bufferViews[a.bufferView],stride=b.byteStride||12,base=(b.byteOffset||0)+(a.byteOffset||0)
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
    for(let k=0;k<a.count;k++){
      const at=base+k*stride,p=[0,4,8].map(i=>v.getFloat32(at+i,true))
      const [x,y,z]=p
      const w=smooth((-.047-z)/.044)*smooth((y-1.455)/.037)*smooth((1.574-y)/.050)
      p[0]+=.010*w;p[1]+=(.007+.016*clamp(x/.067,-1,1))*w
      for(let i=0;i<3;i++){
        v.setFloat32(at+i*4,p[i],true)
        const f=v.getFloat32(at+i*4,true);lo[i]=Math.min(f,lo[i]);hi[i]=Math.max(f,hi[i])
      }
    }
    a.min=lo;a.max=hi
  }
}

export function addHeroineOutfit(j,bin,d){
  if(d.authoredHair===1)sweepFringe(j,bin)

  const vrm=j.extensions.VRM
  const sources=j.nodes.find(n=>n.mesh===1&&n.skin!==undefined)
  const skin=j.skins[sources.skin]
  const bone=name=>vrm.humanoid.humanBones.find(b=>b.bone===name)?.node
  const slot=name=>skin.joints.indexOf(bone(name))
  const bodyNodeId=j.nodes.indexOf(sources)
  const meshes=j.meshes
  const mid=.00028
  const world=(id)=>{
    const p=j.nodes.findIndex(n=>n.children?.includes(id)),t=j.nodes[id].translation||[0,0,0]
    return p<0?t:world(p).map((v,k)=>v+t[k])
  }
  const pieces=[],chunked=[bin];let length=bin.length
  function arr(data,type,width,target){
    const align=(4-length%4)%4
    if(align){chunked.push(new Uint8Array(align));length+=align}
    const bytes=new Uint8Array(data.buffer,data.byteOffset,data.byteLength)
    const bufferView=j.bufferViews.length
    j.bufferViews.push({buffer:0,byteOffset:length,byteLength:bytes.byteLength,...(target?{target}:{})})
    chunked.push(bytes);length+=bytes.byteLength
    const id=j.accessors.length,count=data.length/width
    const rec={bufferView,componentType:data instanceof Float32Array?5126:5123,type,count}
    if(type==='VEC3'&&target===34962){
      rec.min=[Infinity,Infinity,Infinity];rec.max=[-Infinity,-Infinity,-Infinity]
      for(let i=0;i<data.length;i++){
        const k=i%3;rec.min[k]=Math.min(rec.min[k],data[i]);rec.max[k]=Math.max(rec.max[k],data[i])
      }
    }
    j.accessors.push(rec);return id
  }
  function fabric(name,color,roughness=.94,metallic=0){
    const k=j.materials.length
    j.materials.push({name,doubleSided:true,pbrMetallicRoughness:{baseColorFactor:[...rgb(color),1],roughnessFactor:roughness,metallicFactor:metallic}})
    // VRM0 GLTF plugin: VRM_USE_GLTFSHADER leaves the native glTF material.
    vrm.materialProperties.push({name,shader:'VRM_USE_GLTFSHADER',renderQueue:-1,floatProperties:{},vectorProperties:{},textureProperties:{},keywordMap:{},tagMap:{}})
    return k
  }
  function shape(material){
    const points=[],joint=[],weight=[],indices=[]
    const api={points,indices,material,
      v(p,bones){
        const i=points.length/3
        const selected=bones.filter(b=>b[1]>0)
        if(selected.length>4||!selected.length)throw Error('Bad heroine garment weights')
        const total=selected.reduce((n,b)=>n+b[1],0)
        points.push(...p)
        for(let k=0;k<4;k++){
          const entry=selected[k],id=entry?slot(entry[0]):0
          if(id<0)throw Error('Missing heroine garment joint')
          joint.push(id);weight.push(entry?entry[1]/total:0)
        }
        return i
      },
      quad(a,b,c,d,rev=false){indices.push(...(rev?[a,c,b,a,d,c]:[a,b,c,a,c,d]))},
      flush(){
        if(!indices.length)throw Error('Empty heroine part')
        const g=new BufferGeometry()
        g.setAttribute('position',new Float32BufferAttribute(points,3))
        g.setIndex(indices);g.computeVertexNormals()
        const a={POSITION:arr(g.attributes.position.array,'VEC3',3,34962),NORMAL:arr(g.attributes.normal.array,'VEC3',3,34962),
          JOINTS_0:arr(Uint16Array.from(joint),'VEC4',4,34962),WEIGHTS_0:arr(Float32Array.from(weight),'VEC4',4,34962)}
        const p={attributes:a,indices:arr(Uint16Array.from(indices),'SCALAR',1,34963),material}
        g.dispose();return p
      }
    }
    pieces.push(api);return api
  }
  const cloth=hex(d.jacketColor,'#253659'),outer=cloth==='#ffffff'?'#263758':cloth
  const navy=shape(fabric('MW Original • Blazer wool',outer))
  const lapel=shape(fabric('MW Original • Lapel satin','#34486e'))
  const seam=shape(fabric('MW Original • Tailoring seams','#192745'))
  const white=shape(fabric('MW Original • Shirt and cuffs','#e6e9f3'))
  const ribbon=shape(fabric('MW Original • Burgundy ribbon',hex(d.trim,'#812c46')==='#ffffff'?'#812c46':hex(d.trim,'#812c46'),.68))
  const bronze=shape(fabric('MW Original • Antique brass','#ba9559',.49,.22))
  const shorts=shape(fabric('MW Original • Inner shorts','#27314a'))
  const pin=shape(fabric('MW Original • Navy hair ribbon','#344471',.58))
  const skirt=shape(fabric('MW Original • Pleated skirt','#343956'))
  const wisp=shape(fabric('MW Original • Crown lock',hex(d.hair,'#edc47f'),.66))
  const core=(p)=>{
    const [x,y]=p
    const hip=1-smooth((y-.955)/.100),chest=smooth((y-1.036)/.145)
    const shoulder=smooth((Math.abs(x-mid)-.058)/.095)*smooth((y-1.185)/.08)*.35
    const side=x<mid?'left':'right'
    return [['hips',hip],['spine',Math.max(0,1-hip-chest)],['chest',chest-shoulder],[side+'UpperArm',shoulder]]
  }
  const ring=(rows,n,make,part,rev=false)=>{
    const grid=rows.map(row=>Array.from({length:n},(_,i)=>make(part,row,i/n*2*Math.PI)))
    for(let k=1;k<grid.length;k++)for(let i=0;i<n;i++){
      const next=(i+1)%n
      part.quad(grid[k-1][i],grid[k-1][next],grid[k][next],grid[k][i],rev)
    }
  }
  ring(profiles,40,(m,[y,w,f,b],theta)=>{
    const x=mid+Math.sin(theta)*w,z=(f+b)/2+Math.cos(theta)*(f-b)/2
    const p=[x,y,z];return m.v(p,core(p))
  },navy,true)
  ring([[.904,.178,-.171,.155],[.912,.175,-.168,.152]],40,(m,[y,w,f,b],theta)=>{
    const p=[mid+Math.sin(theta)*w,y,(f+b)/2+Math.cos(theta)*(f-b)/2]
    return m.v(p,core(p))
  },white,true)

  const skirtRows=[[1.035,.126,.107],[1.01,.132,.118],[.948,.151,.133],
    [.889,.174,.150],[.821,.187,.159],[.764,.196,.165],[.754,.198,.166],
    [.745,.200,.167],[.736,.201,.168],[.723,.204,.169]]
  for(let i=1;i<skirtRows.length;i++){
    ring(skirtRows.slice(i-1,i+1),96,(m,[y,rx,rz],a)=>{
      const fac=clamp((1.035-y)/.312)
      const fold=[0,.96,.53,-.45][Math.round(a/(2*Math.PI)*96)%4]*(.003+.008*fac)
      const x=Math.sin(a)*(rx+fold),z=-.002+Math.cos(a)*(rz+fold)
      const leg=.94*smooth((1.025-y)/.28)
      const left=smooth((-x+.07)/.140)
      return m.v([mid+x,y,z],[['hips',1-leg],['leftUpperLeg',leg*left],['rightUpperLeg',leg*(1-left)]])
    },i===6||i===8?white:skirt,false)
  }

  for(const side of [-1,1]){
    const label=side<0?'left':'right'
    const armShape=[
      [.112,1.268,.055,.056,.007],[.143,1.270,.049,.053,.005],[.185,1.267,.043,.048,.002],
      [.224,1.265,.042,.045,.001],[.269,1.264,.038,.042,.003],[.307,1.264,.036,.040,.004],
      [.333,1.263,.037,.040,.005],[.366,1.263,.040,.041,.003],[.410,1.263,.038,.040,0],
      [.461,1.263,.034,.037,-.007],[.506,1.263,.029,.032,-.010],[.526,1.263,.027,.030,-.011]]
    const sleeve=(m,[x,y,ry,rz,z],theta)=>{
      const p=[mid+side*x,y+ry*Math.sin(theta),z+rz*Math.cos(theta)]
      const chest=1-smooth((x-.103)/.089),lower=smooth((x-.289)/.078)
      return m.v(p,[['chest',chest],[label+'UpperArm',(1-chest)*(1-lower)],[label+'LowerArm',(1-chest)*lower]])
    }
    ring(armShape,24,sleeve,navy,side>0)
    ring([[.523,1.263,.027,.030,-.011],[.535,1.263,.025,.028,-.012]],24,sleeve,white,side>0)
    ring([[.513,1.263,.029,.031,-.011],[.523,1.263,.028,.031,-.011]],24,sleeve,seam,side>0)
    const l=world(bone(label+'UpperLeg')),w=l[0]-mid
    // Opaque separate short legs, fully above the skirt hem in rest pose.
    const legRows=[[.885,w*.81,.066,.080,-.009],[.848,w,.073,.084,-.011],[.814,w,.066,.078,-.009],[.779,w*.98,.062,.073,-.009],[.765,w*.97,.061,.070,-.009]]
    ring(legRows,24,(m,[y,x,rx,rz,z],a)=>{
      const hip=.42*smooth((y-.813)/.072)
      return m.v([mid+x+Math.sin(a)*rx,y,z+Math.cos(a)*rz],[['hips',hip],[label+'UpperLeg',1-hip]])
    },shorts,false)
  }
  function panel(m,points,extra=.004){
    // Subdivide each fan triangle before projecting it onto the curved
    // jacket, so the shirt/lapels do not dive through the torso between
    // distant corners during movement.
    const steps=6
    for(let t=1;t<points.length-1;t++){
      const a=points[0],b=points[t],c=points[t+1],grid=[]
      for(let i=0;i<=steps;i++){
        grid[i]=[]
        for(let k=0;k<=steps-i;k++){
          const u=i/steps,v=k/steps,w=1-u-v
          const x=w*a[0]+u*b[0]+v*c[0],y=w*a[1]+u*b[1]+v*c[1]
          const p=[mid+x,y,front(x,y)-extra]
          grid[i][k]=m.v(p,core(p))
        }
      }
      for(let i=0;i<steps;i++)for(let k=0;k<steps-i;k++){
        m.indices.push(grid[i][k],grid[i][k+1],grid[i+1][k])
        if(k<steps-i-1)m.indices.push(grid[i][k+1],grid[i+1][k+1],grid[i+1][k])
      }
    }
  }
  panel(white,[[0,1.088],[-.048,1.236],[-.049,1.327],[0,1.317],[.049,1.327],[.048,1.236]],.007)
  for(const side of [-1,1]){
    const x=(a)=>a*side
    panel(lapel,[[x(.01),1.092],[x(.066),1.175],[x(.104),1.256],[x(.072),1.264],[x(.045),1.325],[x(.043),1.236]],.012)
    panel(white,[[x(.01),1.091],[x(.014),1.096],[x(.105),1.257],[x(.101),1.257]],.016)
    panel(seam,[[x(.037),.987],[x(.117),1.005],[x(.117),1.023],[x(.037),1.004]],.009)
    panel(lapel,[[x(.037),.999],[x(.117),1.017],[x(.117),1.028],[x(.037),1.011]],.013)
    panel(white,[[x(.037),1.000],[x(.117),1.017],[x(.117),1.022],[x(.037),1.005]],.016)
    panel(ribbon,[[x(.004),1.231],[x(.052),1.264],[x(.053),1.221],[x(.036),1.212]],.026)
    panel(ribbon,[[x(.003),1.231],[x(.032),1.215],[x(.043),1.181],[x(.029),1.186],[x(.025),1.175]],.018)
  }
  panel(ribbon,[[-.013,1.222],[.013,1.222],[.012,1.246],[-.012,1.246]],.032)
  for(const y of [1.045,.993,.944])panel(bronze,Array.from({length:10},(_,i)=>{
    const a=i*Math.PI/5;return [.004+Math.sin(a)*.008,y+Math.cos(a)*.008]
  }),.012)
  function headPatch(m,points){
    const ids=points.map(p=>m.v(p,[['head',1]]))
    for(let i=1;i<ids.length-1;i++)m.indices.push(ids[0],ids[i],ids[i+1])
  }
  function star(m,center,r){
    const points=Array.from({length:10},(_,i)=>{
      const a=i*Math.PI/5,v=r*(i%2?.48:1)
      return m.v([center[0]+Math.sin(a)*v,center[1]+Math.cos(a)*v,center[2]],[['head',1]])
    })
    const [x,y,z]=center,c=m.v([x,y,z-.004],[['head',1]])
    for(let i=0;i<10;i++)m.indices.push(c,points[i],points[(i+1)%10])
  }
  const a=d.authoredHair===1?-.094:.082,side=Math.sign(a)
  // Folded ribbon uses curved closed loops, not a quad billboard.
  for(const angle of [1.00,-.70]){
    const aim=[side*Math.cos(angle),Math.sin(angle)],normal=[-aim[1],aim[0]],rows=[]
    for(let k=0;k<=9;k++){
      const t=k/9,l=.065*t,r=.012*Math.sin(t*Math.PI*.83)+.005*sinEase(t)
      const y=1.542+aim[1]*l,x=a+aim[0]*l,z=.020-.02*Math.sin(Math.PI*t)
      rows.push(Array.from({length:12},(_,i)=>{
        const q=i*Math.PI/6
        return pin.v([x+normal[0]*r*Math.cos(q),y+normal[1]*r*Math.cos(q),z+.010*Math.sin(q)*Math.sin(Math.PI*t)],[['head',1]])
      }))
    }
    for(let k=1;k<rows.length;k++)for(let i=0;i<12;i++)pin.quad(rows[k-1][i],rows[k][i],rows[k][(i+1)%12],rows[k-1][(i+1)%12])
    const x=a+aim[0]*.046,y=1.542+aim[1]*.046
    headPatch(white,[[x+normal[0]*.010,y+normal[1]*.010,.002],[x-normal[0]*.010,y-normal[1]*.010,.002],
      [x+aim[0]*.005-normal[0]*.012,y+aim[1]*.005-normal[1]*.012,.003],[x+aim[0]*.005+normal[0]*.012,y+aim[1]*.005+normal[1]*.012,.003]])
  }
  function sinEase(t){return Math.sin(t*Math.PI*.5)}
  headPatch(pin,[[a,1.539,-.014],[a+side*.034,1.496,.009],[a+side*.048,1.448,.016],[a+side*.028,1.464,.016],[a+side*.019,1.458,.012]])
  headPatch(pin,[[a,1.537,-.012],[a-side*.013,1.497,.010],[a+side*.012,1.459,.010],[a+side*.020,1.486,.010]])
  const tuft=Array.from({length:18},(_,k)=>{
    const t=k/17,rx=.0038*(1-t)+.0006,angle=Math.PI*1.45*t
    const x=-.010+Math.sin(angle)*.023,y=1.600+Math.sin(t*Math.PI*.84)*.049,z=-.011-.026*t
    return Array.from({length:8},(_,i)=>{
      const q=i*Math.PI/4;return wisp.v([x+Math.cos(q)*rx,y+Math.sin(q)*rx,z+Math.sin(q)*rx*.6],[['head',1]])
    })
  })
  for(let k=1;k<tuft.length;k++)for(let i=0;i<8;i++)wisp.quad(tuft[k-1][i],tuft[k][i],tuft[k][(i+1)%8],tuft[k-1][(i+1)%8])
  headPatch(pin,[[a-.010,1.512,-.020],[a+.013,1.512,-.020],[a+.013,1.542,-.016],[a-.010,1.541,-.016]])
  headPatch(bronze,[[a+side*.023,1.520,-.041],[a+side*.026,1.520,-.041],[a+side*.042,1.444,-.055],[a+side*.039,1.444,-.055]])
  star(bronze,[a+side*.040,1.440,-.056],.018)
  for(const s of [-1,1])headPatch(pin,[
    [a-.018,1.478-.012*s,-.080],[a-.015,1.475-.012*s,-.083],
    [a+.019,1.478+.012*s,-.079],[a+.016,1.482+.012*s,-.077]])
  // Small geometric crest on the chest, not a borrowed school logo.
  const crest=Array.from({length:10},(_,i)=>{
    const a=i*Math.PI/5,r=i%2?.006:.014
    return [.081+Math.sin(a)*r,1.190+Math.cos(a)*r]
  })
  for(let i=0;i<crest.length;i++)panel(bronze,[[.081,1.190],crest[i],crest[(i+1)%crest.length]],.012)
  // Keep shoes, hair springs, skin and expressions; replace the
  // source top/neck and the donor's blue clip with our authored geometry.
  for(const mesh of meshes)mesh.primitives=mesh.primitives.filter(p=>{
    const n=j.materials[p.material].name
    return !/_(Tops|AccessoryNeck|Bottoms)_.*_CLOTH|_HAIR_02$/i.test(n)
  })
  // Add garnishes to the same rest skin as the torso. That makes exported
  // VRM, animation, body sculpt and live preview use the same deformation.
  const mesh=meshes.length
  meshes.push({name:'MW original blazer, skort lining and star',primitives:pieces.map(p=>p.flush())})
  j.scenes[j.scene||0].nodes.push(j.nodes.length)
  j.nodes.push({name:'MW original heroine outfit',mesh,skin:j.nodes[bodyNodeId].skin})
  const out=new Uint8Array(Math.ceil(length/4)*4)
  let offset=0
  for(const bytes of chunked){out.set(bytes,offset);offset+=bytes.byteLength}
  j.buffers[0].byteLength=out.byteLength
  return out
}
