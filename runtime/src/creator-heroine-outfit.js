import {manufacturedParts} from '../assets/creator-parts/index.js'
// Meme Walker original garment/accessory geometry, fitted to the pinned
// Shibu rest rig. No model/texture taken from another character.
import {BufferGeometry,Float32BufferAttribute} from 'three'
import {rgbaPng} from './creator-texture.js'
import {usesLongDonor} from './creator-parts.js'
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
  [1.268,.143,-.101,.077],[1.291,.118,-.079,.072],[1.313,.074,-.062,.064],
  [1.332,.043,-.047,.056]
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

export function shapeHairProfile(j,bin,d){
  if(!d.authoredFringe&&!d.authoredHair)return
  const mesh=j.meshes.find(m=>m.name==='MW Shino long hair')||j.meshes[2]
  const v=new DataView(bin.buffer,bin.byteOffset,bin.byteLength)
  const node=j.nodes.find(n=>j.meshes[n.mesh]===mesh)
  const head=j.extensions.VRM.humanoid.humanBones.find(b=>b.bone==='head').node
  const skin=j.skins[node.skin]
  // Bend supported front locks from their own roots, not an XYZ selection
  // that includes the temple/side hair or displaces the scalp attachment.
  const rootBySlot=new Map()
  function collect(index,root){
    const slot=skin.joints.indexOf(index)
    if(slot>=0)rootBySlot.set(slot,root)
    for(const c of j.nodes[index].children||[])collect(c,root)
  }
  for(const index of j.nodes[head].children||[]){
    const n=j.nodes[index],[x,y,z]=n.translation||[]
    if(n.name.includes('HairJoint-')&&y>.117&&z<-.071)collect(index,[x,y,z])
  }
  function data(id){
    const a=j.accessors[id],b=j.bufferViews[a.bufferView]
    return [a,(b.byteOffset||0)+(a.byteOffset||0),b.byteStride]
  }
  const processed=new Set()
  for(const {attributes} of mesh.primitives){
    const id=attributes.POSITION
    if(processed.has(id))continue
    processed.add(id)
    const [a,base,ps=12]=data(id),[,joint,js=8]=data(attributes.JOINTS_0)
    const [,weight,ws=16]=data(attributes.WEIGHTS_0),[,normal,ns=12]=data(attributes.NORMAL)
    const headY=(j.nodes[head].translation||[])[1]
    // Compute absolute bind height, including the parents above the head.
    let crown=headY,parent=head
    for(;;){
      parent=j.nodes.findIndex(n=>n.children?.includes(parent))
      if(parent<0)break
      crown+=j.nodes[parent].translation?.[1]||0
    }
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
    for(let k=0;k<a.count;k++){
      const at=base+k*ps,p=[0,4,8].map(i=>v.getFloat32(at+i,true))
      const [x,y,z]=p
      let m=0,rootX=0,rootY=0
      for(let q=0;q<4;q++){
        const r=rootBySlot.get(v.getUint16(joint+k*js+q*2,true))
        if(!r)continue
        const w=v.getFloat32(weight+k*ws+q*4,true)
        m+=w;rootX+=r[0]*w;rootY+=r[1]*w
      }
      if(m>.0001){
        const rx=rootX/m,ry=crown+rootY/m
        // Small root-relative arcs keep donor volume and a smooth hairline.
        // The brow limit lifts very low locks without creating a shelf.
        const side=clamp(rx/.066,-1,1)
        const atTip=yy=>m*smooth((ry+.018-yy)/.105)
        function offset(yy){
          const tip=atTip(yy),clearance=.010*smooth((1.482-yy)/.045)
          const [dx,dy]=[[0,.003],[.019,.006+.011*side],[.001*side,.004+.012*Math.abs(side)],
            [.005*side,.006+.009*Math.cos(side*4.8)],[.002*side,.023]][d.authoredFringe]||[0,0]
          return [dx*tip,(dy+clearance)*tip,.0035*tip]
        }
        const o=offset(y),n0=offset(y-.0005),n1=offset(y+.0005)
        for(let i=0;i<3;i++)p[i]+=o[i]
        // For displacements depending on height, transform vertex normals
        // by the inverse transpose of the deformation Jacobian.
        const nt=normal+k*ns,n=[0,4,8].map(i=>v.getFloat32(nt+i,true))
        const [dx,dy,dz]=n1.map((x,i)=>(x-n0[i])*1000)
        n[1]=(n[1]-dx*n[0]-dz*n[2])/(1+dy)
        const length=Math.hypot(...n)
        if(length>0)for(let i=0;i<3;i++)v.setFloat32(nt+4*i,n[i]/length,true)
      }
      if(d.authoredHair===3){
        const wave=smooth((1.439-y)/.212)*smooth((z+.024)/.080)
        p[0]+=.023*wave*Math.sin((y-1.077)*24+x*9)
        p[2]+=.014*wave*Math.sin((y-1.077)*28-x*14)
      }
      for(let i=0;i<3;i++){
        v.setFloat32(at+i*4,p[i],true)
        const f=v.getFloat32(at+i*4,true);lo[i]=Math.min(f,lo[i]);hi[i]=Math.max(f,hi[i])
      }
    }
    a.min=lo;a.max=hi
  }
}

// Redraw the referenced pale mint iris instead of darkening the existing
// CC0 amber/indigo iris. Atlas is authored here with the source's UV islands.
export function heroineIrisPng(color){
  const width=256,height=128,rgba=new Uint8Array(width*height*4)
  const base=hex(color,'#93d6ab').slice(1).match(/../g).map(s=>parseInt(s,16))
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const xx=((x+.5)%128-64)/29,yy=(y+.5-64)/33
    const r=Math.hypot(xx,yy),angle=Math.atan2(yy,xx),i=(y*width+x)*4
    const light=smooth((yy+.67)/1.28),rim=smooth((r-.86)/.16)
    const flecks=(Math.cos(angle*29)+Math.sin(angle*19+r*14))*.023
    const shade=base.map((v,k)=>blend(v*.41+[4,9,13][k],v*.84+[44,40,23][k],light+flecks))
    const pupil=1-smooth((Math.hypot(xx/.36,(yy+.02)/.43)-.87)/.22)
    const glint=1-smooth((Math.hypot((xx+.39)/.15,(yy+.44)/.16)-.76)/.31)
    const small=.7*(1-smooth((Math.hypot((xx-.39)/.10,(yy-.38)/.09)-.60)/.45))
    for(let k=0;k<3;k++)rgba[i+k]=clamp(blend(blend(blend(shade[k],[29,57,51][k],rim),[21,37,31][k],pupil),[251,255,243][k],Math.max(glint,small)),0,255)
    rgba[i+3]=Math.round(255*(1-smooth((r-.965)/.07)))
  }
  return rgbaPng(width,height,rgba)
}
export function applyHeroineIris(j,bin,d){
  const vrm=j.extensions.VRM
  const png=heroineIrisPng(d.iris)
  const length=bin.length,bufferView=j.bufferViews.length
  j.bufferViews.push({buffer:0,byteOffset:length,byteLength:png.length})
  const out=new Uint8Array(Math.ceil((length+png.length)/4)*4)
  out.set(bin);out.set(png,length);j.buffers[0].byteLength=out.length
  const image=j.images.length,texture=j.textures.length
  j.images.push({name:'MW original mint iris',mimeType:'image/png',bufferView})
  j.textures.push({source:image,sampler:j.textures[9].sampler})
  const iris=j.materials.findIndex(m=>/EyeIris/i.test(m.name)),iv=vrm.materialProperties[iris]
  const mat=j.materials[iris]
  mat.pbrMetallicRoughness.baseColorTexture={index:texture}
  mat.pbrMetallicRoughness.baseColorFactor=[1,1,1,1]
  iv.textureProperties._MainTex=iv.textureProperties._ShadeTexture=texture
  iv.vectorProperties._Color=[1,1,1,1];iv.vectorProperties._ShadeColor=[.94,.94,.94,1]
  iv.vectorProperties._EmissionColor=[.04,.06,.05,1]
  j.meshes[0].primitives=j.meshes[0].primitives.filter(p=>!/EyeHighlight/i.test(j.materials[p.material].name))
  return out
}
function hairPoints(j,bin){
  const mesh=j.meshes.find(m=>m.name==='MW Shino long hair')||j.meshes[2]
  const ids=new Set(mesh.primitives.filter(p=>!/_HAIR_02$/i.test(j.materials[p.material].name)).map(p=>p.attributes.POSITION))
  const v=new DataView(bin.buffer,bin.byteOffset,bin.byteLength),points=[]
  for(const id of ids){
    const a=j.accessors[id],b=j.bufferViews[a.bufferView],start=(b.byteOffset||0)+(a.byteOffset||0),stride=b.byteStride||12
    for(let i=0;i<a.count;i++){
      const t=start+i*stride
      const p=[0,4,8].map(k=>v.getFloat32(t+k,true))
      if(p[1]>1.435)points.push(p)
    }
  }
  return points
}

export function addHeroineOutfit(j,bin,d,garment){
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
  const summer=d.authoredOutfit===3
  const summerProfiles=[
    [.992,.123,-.103,.100],[1.015,.128,-.118,.099],[1.038,.131,-.137,.098],
    ...profiles.filter(([y])=>y>=1.065).map(([y,w,f,b])=>[y,w*.99,f-.005*smooth((y-1.065)/.07)*(1-smooth((y-1.201)/.07)),b*.98])
  ]
  const shirtFront=(x,y)=>{
    let i=summerProfiles.findIndex(r=>r[0]>=y)
    if(i<=0)i=i===0?1:summerProfiles.length-1
    const a=summerProfiles[i-1],b=summerProfiles[i],t=clamp((y-a[0])/(b[0]-a[0]))
    const [,w,f,rear]=a.map((v,k)=>blend(v,b[k],t)),c=(f+rear)/2
    return c+(f-c)*Math.sqrt(1-clamp(x/w,-.995,.995)**2)
  }
  const cloth=hex(d.jacketColor,'#253659'),outer=cloth==='#ffffff'?'#263758':cloth
  const navy=shape(fabric(summer?'MW Original • Summer shirt':'MW Original • Blazer wool',summer&&cloth==='#ffffff'?'#e6e9f3':outer))
  const lapel=shape(fabric('MW Original • Lapel satin','#34486e'))
  const seam=shape(fabric('MW Original • Tailoring seams','#192745'))
  const white=shape(fabric('MW Original • Shirt and cuffs','#e6e9f3'))
  const ribbon=shape(fabric('MW Original • Burgundy ribbon',hex(d.trim,'#812c46')==='#ffffff'?'#812c46':hex(d.trim,'#812c46'),.68))
  const bronze=shape(fabric('MW Original • Antique brass','#ba9559',.49,.22))
  const selected=hex(d.authoredBottom,'#343956')
  const skortColor=d.authoredBottomMode===1&&selected!=='#ffffff'?selected:'#343956'
  const shorts=shape(fabric('MW Original • Inner shorts',skortColor))
  const pin=shape(fabric('MW Original • Navy hair ribbon','#344471',.58))
  const skirt=shape(fabric('MW Original • Pleated skirt',skortColor))
  const manufactured=manufacturedParts[d.authoredAccessory-3]
  const decoration=manufactured?shape(fabric('MW original • '+manufactured.id,manufactured.color,.54,.08)):null
  const hairWhite=shape(fabric('MW Original • Hair ribbon stripe','#e6e9f3'))
  const hairGold=shape(fabric('MW Original • Star charm','#ba9559',.49,.22))
  const wisp=shape(fabric('MW Original • Crown lock',hex(d.hair,'#edc47f'),.66))
  const core=(p)=>{
    const [x,y]=p
    const hip=1-smooth((y-.955)/.100),chest=smooth((y-1.036)/.145)
    const shoulder=smooth((Math.abs(x-mid)-.058)/.095)*smooth((y-1.185)/.08)*.35
    const side=x<mid?'left':'right'
    const tail=.19*smooth((.985-y)/.081)
    if(tail){
      const left=smooth((-x+mid+.06)/.12)
      return [['hips',hip-tail],['spine',1-hip],['leftUpperLeg',tail*left],['rightUpperLeg',tail*(1-left)]]
    }
    return [['hips',hip],['spine',Math.max(0,1-hip-chest)],['chest',chest-shoulder],[side+'UpperArm',shoulder]]
  }
  const ring=(rows,n,make,part,rev=false)=>{
    const grid=rows.map(row=>Array.from({length:n},(_,i)=>make(part,row,i/n*2*Math.PI)))
    for(let k=1;k<grid.length;k++)for(let i=0;i<n;i++){
      const next=(i+1)%n
      part.quad(grid[k-1][i],grid[k-1][next],grid[k][next],grid[k][i],rev)
    }
  }
  // Model the jacket as an opening rather than an unbroken tube with a
  // white panel pasted over it. The shirt sits behind both cut edges.
  const opening=y=>{
    if(summer)return 0
    const [,w]=profile(y)
    const chest=.052*smooth((y-1.08)/.23)
    const split=.030*(1-smooth((y-.904)/.091))
    return Math.min(w*.72,.0014+chest+split)
  }
  const jacketArc=(m,rows,offset=0)=>{
    const n=48,grid=rows.map(([y,w,f,b])=>{
      const edge=Math.asin(opening(y)/w)
      return Array.from({length:summer?n:n+1},(_,i)=>{
        const a=edge+(2*Math.PI-2*edge)*i/n
        const p=[mid+Math.sin(a)*w,y,(f+b)/2+Math.cos(a)*(f-b)/2+offset]
        return m.v(p,core(p))
      })
    })
    for(let k=1;k<grid.length;k++)for(let i=0;i<n;i++){
      const next=summer?(i+1)%n:i+1
      m.quad(grid[k-1][i],grid[k-1][next],grid[k][next],grid[k][i],true)
    }
  }
  if(summer){
    // A tucked, fitted shirt with separately patterned short sleeves.
    jacketArc(navy,summerProfiles)
  }else{
    jacketArc(navy,profiles)
    jacketArc(white,[[.904,.178,-.171,.155],[.911,.175,-.168,.152]],-.001)
  }
  // Separate white shirt torso: the curves are offset behind the coat
  // and only show through its actual opening.
  const shirtRows=[.986,1.023,1.064,1.082,1.110,1.150,1.190,1.230,1.275,1.310,1.330]
  const shirt=shirtRows.map(y=>Array.from({length:17},(_,i)=>{
    const x=(i/8-1)*(opening(y)+.018)
    const p=[mid+x,y,front(x,y)+.009]
    return white.v(p,core(p))
  }))
  if(!summer)for(let k=1;k<shirt.length;k++)for(let i=0;i<16;i++)white.quad(shirt[k-1][i],shirt[k][i],shirt[k][i+1],shirt[k-1][i+1])
  if(!summer)for(const side of [-1,1]){
    const line=Array.from({length:41},(_,i)=>{
      const y=blend(.907,1.328,i/40),x=side*opening(y)
      return [x,x+side*.0037].map(v=>{
        const p=[mid+v,y,front(v,y)-.0018]
        return white.v(p,core(p))
      })
    })
    for(let k=1;k<line.length;k++)white.quad(line[k-1][0],line[k][0],line[k][1],line[k-1][1])
  }

  // The inner collar bridges the skin at the base of the neck and the
  // blazer opening. Its weight blends into the neck rather than floating
  // independently on a planar bib.
  ring([[1.319,.046,-.052,.058],[1.333,.044,-.049,.056],[1.346,.039,-.044,.053]],32,
    (m,[y,w,f,b],a)=>m.v([mid+Math.sin(a)*w,y,(f+b)/2+Math.cos(a)*(f-b)/2],
      [['neck',.36+.20*smooth((y-1.321)/.025)],['chest',.64-.20*smooth((y-1.321)/.025)]]),white,true)
  const skirtRows=[[1.035,.126,.107],[1.01,.132,.118],[.948,.151,.133],
    [.889,.174,.150],[.821,.187,.159],[.764,.196,.165],[.754,.198,.166],
    [.745,.200,.167],[.736,.201,.168],[.723,.204,.169]]
  for(let i=1;i<skirtRows.length;i++){
    ring(skirtRows.slice(i-1,i+1),96,(m,[y,rx,rz],a)=>{
      const fac=clamp((1.035-y)/.312)
      const fold=[0,.96,.53,-.45][Math.round(a/(2*Math.PI)*96)%4]*(.003+.008*fac)
      const x=Math.sin(a)*(rx+fold),z=-.002+Math.cos(a)*(rz+fold)
      const facing=smooth((.09-z)/.165)
      const leg=(.72+.26*facing)*smooth((1.006-y)/.244)
      const left=smooth((-x+.07)/.140)
      return m.v([mid+x,y,z],[['hips',1-leg],['leftUpperLeg',leg*left],['rightUpperLeg',leg*(1-left)]])
    },i===6||i===8?white:skirt,false)
  }

  // Single continuous waistband/seat shell before splitting into the legs:
  // covers the rear and crotch even when the legs rotate independently.
  ring([[.989,.124,.101],[.958,.135,.114],[.925,.144,.119],[.894,.140,.117],[.865,.128,.104]],
    40,(m,[y,rx,rz],a)=>{
      const x=Math.sin(a)*rx,z=.005+Math.cos(a)*rz
      const l=.43*smooth((.937-y)/.082),left=smooth((-x+.052)/.104)
      return m.v([mid+x,y,z],[['hips',1-l],['leftUpperLeg',l*left],['rightUpperLeg',l*(1-left)]])
    },shorts,false)
  const crotchGrid=[]
  for(let i=0;i<=10;i++){
    const t=i/10,z=blend(-.076,.106,t),y=.855+.031*(2*t-1)**2
    const w=.032+.020*(2*t-1)**2
    crotchGrid.push([-1,1].map(side=>shorts.v([mid+side*w,y,z],
      [['hips',.52],[side<0?'leftUpperLeg':'rightUpperLeg',.48]])))
  }
  for(let i=1;i<crotchGrid.length;i++)shorts.quad(crotchGrid[i-1][0],crotchGrid[i-1][1],crotchGrid[i][1],crotchGrid[i][0])

  for(const side of [-1,1]){
    const label=side<0?'left':'right'
    const armShape=[
      [.085,1.268,.032,.036,.008],[.108,1.269,.040,.041,.007],[.137,1.268,.045,.048,.004],[.178,1.267,.041,.045,.002],
      [.224,1.265,.042,.045,.001],[.269,1.264,.038,.042,.003],[.307,1.264,.036,.040,.004],
      [.333,1.263,.037,.040,.005],[.366,1.263,.040,.041,.003],[.410,1.263,.038,.040,0],
      [.461,1.263,.034,.037,-.007],[.506,1.263,.029,.032,-.010],[.526,1.263,.027,.030,-.011]]
    const sleeve=(m,[x,y,ry,rz,z],theta)=>{
      const p=[mid+side*x,y+ry*Math.sin(theta),z+rz*Math.cos(theta)]
      const chest=1-smooth((x-.104)/.094),lower=smooth((x-.289)/.078)
      return m.v(p,[['chest',chest],[label+'UpperArm',(1-chest)*(1-lower)],[label+'LowerArm',(1-chest)*lower]])
    }
    ring(summer?armShape.slice(0,5):armShape,24,sleeve,navy,side>0)
    if(summer)ring([[.216,1.265,.043,.046,.001],[.227,1.265,.042,.046,.001]],24,sleeve,white,side>0)
    else{
      ring([[.523,1.263,.027,.030,-.011],[.535,1.263,.025,.028,-.012]],24,sleeve,white,side>0)
      ring([[.513,1.263,.029,.031,-.011],[.523,1.263,.028,.031,-.011]],24,sleeve,seam,side>0)
    }
    const l=world(bone(label+'UpperLeg')),w=l[0]-mid
    // Opaque separate short legs, fully above the skirt hem in rest pose.
    const legRows=[[.915,w*.83,.061,.079,-.009],[.891,w*.87,.066,.080,-.010],[.860,w*.96,.069,.080,-.011],[.832,w,.064,.074,-.009],[.813,w*.99,.061,.069,-.009]]
    ring(legRows,24,(m,[y,x,rx,rz,z],a)=>{
      const hip=.67*smooth((y-.840)/.075)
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
          const p=[mid+x,y,(summer?shirtFront(x,y):front(x,y))-extra]
          grid[i][k]=m.v(p,core(p))
        }
      }
      for(let i=0;i<steps;i++)for(let k=0;k<steps-i;k++){
        m.indices.push(grid[i][k],grid[i][k+1],grid[i+1][k])
        if(k<steps-i-1)m.indices.push(grid[i][k+1],grid[i+1][k+1],grid[i+1][k])
      }
    }
  }
  for(const side of [-1,1]){
    const x=(a)=>a*side
    panel(white,[[x(.003),1.322],[x(.029),1.329],[x(.034),1.300],[x(.017),1.268]],-.002)
    if(!summer){
    panel(lapel,[[x(.010),1.092],[x(.065),1.175],[x(.102),1.251],[x(.070),1.261],[x(.048),1.309],[x(.049),1.231]],.0035)
    panel(seam,[[x(.037),.987],[x(.117),1.005],[x(.117),1.023],[x(.037),1.004]],.004)
    panel(lapel,[[x(.037),.999],[x(.117),1.017],[x(.117),1.028],[x(.037),1.011]],.006)
    panel(white,[[x(.037),1.000],[x(.117),1.017],[x(.117),1.022],[x(.037),1.005]],.009)
    }
    panel(ribbon,[[x(.004),1.231],[x(.052),1.264],[x(.053),1.221],[x(.036),1.212]],.004)
    panel(ribbon,[[x(.003),1.231],[x(.032),1.215],[x(.043),1.181],[x(.029),1.186],[x(.025),1.175]],summer?.003:-.002)
  }
  panel(ribbon,[[-.013,1.222],[.013,1.222],[.012,1.246],[-.012,1.246]],.007)
  // Put each button on the overlapping navy panel, not the center gap.
  // A low dome on the local fabric tangent reads as sewn-on, not a ring.
  if(!summer)for(const y of [1.044,1.002,.958]){
    const r=.0058,x=opening(y+.006)+r+.002
    const weights=core([mid+x,y])
    const point=(dx,dy,lift)=>bronze.v([mid+x+dx,y+dy,front(x+dx,y+dy)-lift],weights)
    let previous
    for(const [radius,lift] of [[r,-.0006],[r,.0013],[r*.81,.0025]]){
      const ring=Array.from({length:16},(_,i)=>{
        const a=i*Math.PI/8
        return point(radius*Math.cos(a),radius*Math.sin(a),lift)
      })
      if(previous)for(let i=0;i<16;i++)bronze.quad(previous[i],previous[(i+1)%16],ring[(i+1)%16],ring[i],true)
      previous=ring
    }
    const crown=point(0,0,.0030)
    for(let i=0;i<16;i++)bronze.indices.push(crown,previous[(i+1)%16],previous[i])
  }
  const hair=hairPoints(j,bin)
  function surface(x,y,wantZ){
    let best=null,score=Infinity
    for(const p of hair){
      if(Math.abs(p[0]-x)>.044||Math.abs(p[1]-y)>.040)continue
      const t=(p[0]-x)**2+(p[1]-y)**2+(wantZ===undefined?0:.24*(p[2]-wantZ)**2)
      if(t<score){best=p;score=t}
    }
    return best||[x,y,wantZ??-.080]
  }
  let bowDelta=[0,0,0]
  function headPatch(m,points,placement='bow'){
    const ids=points.map(p=>m.v(placement==='pin'?
      [p[0],p[1],surface(p[0],p[1],-.084)[2]-.004]:
      p.map((x,k)=>x+bowDelta[k]),[['head',1]]))
    for(let i=1;i<ids.length-1;i++)m.indices.push(ids[0],ids[i],ids[i+1])
  }
  function star(m,center,r){
    const points=Array.from({length:10},(_,i)=>{
      const a=i*Math.PI/5,v=r*(i%2?.48:1)
      return m.v([center[0]+Math.sin(a)*v,center[1]+Math.cos(a)*v,center[2]].map((x,k)=>x+bowDelta[k]),[['head',1]])
    })
    const [x,y,z]=center,c=m.v([x,y,z-.004].map((x,k)=>x+bowDelta[k]),[['head',1]])
    for(let i=0;i<10;i++)m.indices.push(c,points[i],points[(i+1)%10])
  }
  if(d.authoredAccessory===1){
  const a=usesLongDonor(d.authoredHair)?-.094:.082,side=Math.sign(a)
  const anchor=surface(a-side*.031,1.536,.021)
  bowDelta=[anchor[0]-a,anchor[1]-1.530,anchor[2]-.017]
  // Folded ribbon uses curved closed loops, not a quad billboard.
  for(const angle of [1.00,-.70]){
    const aim=[side*Math.cos(angle),Math.sin(angle)],normal=[-aim[1],aim[0]],rows=[]
    for(let k=0;k<=9;k++){
      const t=k/9,l=.065*t,r=.012*Math.sin(t*Math.PI*.83)+.005*sinEase(t)
      const y=1.542+aim[1]*l,x=a+aim[0]*l,z=.020-.02*Math.sin(Math.PI*t)
      rows.push(Array.from({length:12},(_,i)=>{
        const q=i*Math.PI/6
        return pin.v([x+normal[0]*r*Math.cos(q),y+normal[1]*r*Math.cos(q),z+.010*Math.sin(q)*Math.sin(Math.PI*t)].map((x,k)=>x+bowDelta[k]),[['head',1]])
      }))
    }
    for(let k=1;k<rows.length;k++)for(let i=0;i<12;i++)pin.quad(rows[k-1][i],rows[k][i],rows[k][(i+1)%12],rows[k-1][(i+1)%12])
    const x=a+aim[0]*.046,y=1.542+aim[1]*.046
    headPatch(hairWhite,[[x+normal[0]*.010,y+normal[1]*.010,.002],[x-normal[0]*.010,y-normal[1]*.010,.002],
      [x+aim[0]*.005-normal[0]*.012,y+aim[1]*.005-normal[1]*.012,.003],[x+aim[0]*.005+normal[0]*.012,y+aim[1]*.005+normal[1]*.012,.003]])
  }
  function sinEase(t){return Math.sin(t*Math.PI*.5)}
  headPatch(pin,[[a,1.539,-.014],[a+side*.034,1.496,.009],[a+side*.048,1.448,.016],[a+side*.028,1.464,.016],[a+side*.019,1.458,.012]])
  headPatch(pin,[[a,1.537,-.012],[a-side*.013,1.497,.010],[a+side*.012,1.459,.010],[a+side*.020,1.486,.010]])
  for(const s of [-1,1])headPatch(pin,[
    [a-.018,1.478-.012*s,-.080],[a-.015,1.475-.012*s,-.083],
    [a+.019,1.478+.012*s,-.079],[a+.016,1.482+.012*s,-.077]],'pin')
  headPatch(pin,[[a-.010,1.512,-.020],[a+.013,1.512,-.020],[a+.013,1.542,-.016],[a-.010,1.541,-.016]])
  headPatch(hairGold,[[a+side*.023,1.520,-.041],[a+side*.026,1.520,-.041],[a+side*.042,1.444,-.055],[a+side*.039,1.444,-.055]])
  star(hairGold,[a+side*.040,1.440,-.056],.018)
  }
  if(manufactured){
    const side=usesLongDonor(d.authoredHair)?-1:1,x=side*.073,y=1.475
    const positions=manufactured.mesh.vertices.map(([u,v,z])=>{
      const px=x+u*.95-side*v*.22,py=y+v*.95+side*u*.22
      const p=surface(px,py,-.075)
      return decoration.v([px,py,p[2]+z-.0045],[['head',1]])
    })
    for(const [i,k,l] of manufactured.mesh.triangles)decoration.indices.push(positions[i],positions[k],positions[l])
  }
  if(d.authoredCrownLock===1){
  const tuft=Array.from({length:18},(_,k)=>{
    const t=k/17,rx=.0038*(1-t)+.0006,angle=Math.PI*1.45*t
    const x=-.010+Math.sin(angle)*.023,y=1.600+Math.sin(t*Math.PI*.84)*.049,z=-.011-.026*t
    return Array.from({length:8},(_,i)=>{
      const q=i*Math.PI/4;return wisp.v([x+Math.cos(q)*rx,y+Math.sin(q)*rx,z+Math.sin(q)*rx*.6],[['head',1]])
    })
  })
  for(let k=1;k<tuft.length;k++)for(let i=0;i<8;i++)wisp.quad(tuft[k-1][i],tuft[k][i],tuft[k][(i+1)%8],tuft[k-1][(i+1)%8])
  }
  // Small geometric crest on the chest, not a borrowed school logo.
  const crest=Array.from({length:10},(_,i)=>{
    const a=i*Math.PI/5,r=i%2?.006:.014
    return [.081+Math.sin(a)*r,1.190+Math.cos(a)*r]
  })
  if(!summer)for(let i=0;i<crest.length;i++)panel(bronze,[[.081,1.190],crest[i],crest[(i+1)%crest.length]],.012)
  // Keep shoes, hair springs, skin and expressions; replace the
  // source top/neck and the donor's blue clip with our authored geometry.
  for(const mesh of meshes)mesh.primitives=mesh.primitives.filter(p=>{
    const n=j.materials[p.material].name
    return !(garment&&/_(Tops|AccessoryNeck|Bottoms)_.*_CLOTH/i.test(n))&&!(d.authoredAccessory!==2&&/_HAIR_02$/i.test(n))
  })
  // Cull only triangles wholly inside the opaque waistband/seat region.
  // This avoids the original skin flashing through the new short lining.
  // Keep boundaries intact; do not erase thighs, neck or hands.
  const body=meshes[1],view=new DataView(bin.buffer,bin.byteOffset,bin.length)
  if(garment)body.primitives=body.primitives.map(p=>{
    if(!/_Body_.*_SKIN$/i.test(j.materials[p.material].name))return p
    const a=j.accessors[p.indices],b=j.bufferViews[a.bufferView]
    const v=j.accessors[p.attributes.POSITION],w=j.bufferViews[v.bufferView]
    if(a.count%3||![5123,5125].includes(a.componentType)||v.componentType!==5126)return p
    const stride=a.componentType===5125?4:2,from=(b.byteOffset||0)+(a.byteOffset||0)
    const read=i=>stride===4?view.getUint32(from+i*stride,true):view.getUint16(from+i*stride,true)
    const inside=i=>{
      const at=(w.byteOffset||0)+(v.byteOffset||0)+i*(w.byteStride||12)
      const x=view.getFloat32(at,true)-mid,y=view.getFloat32(at+4,true),z=view.getFloat32(at+8,true)-.005
      const seat=y>=.870&&y<=.982&&(x/.121)**2+(z/.094)**2<.94
      // A hidden strip under the tucked shirt prevents the painted navel
      // on the source skin from poking through when waist and hips narrow.
      const coveredTorso=summer&&y>=.993&&y<=1.242&&Math.abs(x)<.120
      return seat||coveredTorso
    }
    const keep=[]
    for(let i=0;i<a.count;i+=3){
      const tri=[read(i),read(i+1),read(i+2)]
      if(!tri.every(inside))keep.push(...tri)
    }
    return keep.length&&keep.length!==a.count?{...p,indices:arr(Uint16Array.from(keep),'SCALAR',1,34963)}:p
  })
  // Add garnishes to the same rest skin as the torso. That makes exported
  // VRM, animation, body sculpt and live preview use the same deformation.
  const active=pieces.filter(p=>p.indices.length&&(garment||[pin,decoration,hairWhite,hairGold,wisp].includes(p)))
  if(active.length){
    const mesh=meshes.length
    meshes.push({name:garment?(summer?'MW original summer shirt and skort':'MW original blazer, skort lining and star'):'MW original independent hair details',primitives:active.map(p=>p.flush())})
    j.scenes[j.scene||0].nodes.push(j.nodes.length)
    j.nodes.push({name:garment?'MW original heroine outfit':'MW original hair details',mesh,skin:j.nodes[bodyNodeId].skin})
  }
  const out=new Uint8Array(Math.ceil(length/4)*4)
  let offset=0
  for(const bytes of chunked){out.set(bytes,offset);offset+=bytes.byteLength}
  j.buffers[0].byteLength=out.byteLength
  return out
}
