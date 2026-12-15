import {settings} from './creator-parts.js'
import {editAuthoredBase} from './creator-authored.js'
import {meshBuilder,faceParts,shade,mix} from './creator-mesh.js'
import {encodeModel} from './creator-glb.js'
import {fittedTorso,adultTorso} from './creator-anatomy.js'
import {connectedWardrobe} from './creator-connected.js'
import {bodyLayers,pleatedSkort} from './creator-layers.js'
import {Color} from 'three'
import {rearHair,frontFringe} from './creator-hair.js'

export const features=['width','jaw','eyeSize','eyeSpace','angle','nose','lips','brows','ears']
export const expressions=['blink','happy','aa','angry','sad','surprised']
const clamp=x=>Math.max(0,Math.min(x,1))
const navy='#272845',ivory='#fff6e7'
function rig(scale){
  const nodes=[],bones=[],humanBones={},colliders=[],springs=[]
  function joint(name,parent,pos,human=true){
    const id=nodes.length
    const origin=bones[parent]?.pos||[0,0,0]
    nodes.push({name,translation:pos.map((v,i)=>(v-origin[i])*scale)})
    bones.push({pos})
    if(parent!==null)(nodes[parent].children??=[]).push(id)
    if(human)humanBones[name]={node:id}
    return id
  }
  function sphere(node,center,radius){
    const offset=center.map((v,i)=>(v-bones[node].pos[i])*scale)
    colliders.push({node,shape:{sphere:{offset,radius:radius*scale}}})
  }
  // Local chains, with consecutive joints in the same skin as the body.
  function spring(name,base,points,radius,stiffness){
    let parent=base
    const joints=points.map((point,i)=>{
      parent=joint(name+i,parent,point,false)
      return {node:parent,hitRadius:radius*scale,gravityPower:.07,dragForce:.38,stiffness}
    })
    springs.push({name,center:base,joints,colliderGroups:[0]})
    return joints.map(j=>j.node)
  }
  return {nodes,bones,humanBones,colliders,springs,joint,sphere,spring}
}

function hairstyle(g,head,local,r,s,d,chest){
  g.map(local)
  const {loft,ball,stroke}=g
  const base=d.hair,shadow=shade(base,.65),light=mix(base,'#b5ccf7',.12)
  const bob=d.back===0
  // The cap is open in front so the eyes remain visible over all head widths.
  if(!(d.back===3&&d.bodyProfile===3))loft(head,([x,y])=>mix(shadow,base,clamp(y+1.19)),[
    [bob?-1.12:-.83,.01,.01,-.46],[bob?-1.05:-.75,bob?.8:.53,.38,-.44],
    [bob?-.87:-.62,bob?.975:.78,.57,-.39],[-.37,1,.8,-.316],
    [.05,1.005,.971,-.199],[.37,.973,.938,-.117],[.62,.858,.853,-.089],
    [.834,.687,.684,-.043],[.969,.512,.52,-.037],[1.075,.251,.26,-.038],[1.112,.003,.003,-.035]
  ],36)
  // Long hair is an append-only option. The layered locks cover the rear
  // of the cap without placing flat sheets over the face. Each lock shares
  // the normal humanoid skin and has its own short spring chain.
  if(d.back===3&&d.bodyProfile===3){
    const hair=rearHair(head,chest,base,shade,mix,d)
    g.indexed(hair.vertices,hair.triangles,true)
  }else if(d.back===3){
    const layered=false, count=2
    for(let k=-count;k<=count;k++){
      const t=k/count, a=Math.abs(t), length=(layered?4.25:3.32)-.28*a+(layered?.12*Math.cos(k*2):0)
      const path=[[t*.37,.49,-.63],[t*.67,.05,-.92],
        [t*.78,-.72,-1.04],[t*.91,-1.72,layered?-.85:-1.15],
        [t*1.01,layered?-3.24:-2.65,layered?-.68:-1.27],[t*.91+.045,-length,layered?-.58:-1.19]]
      const [root,mid]=r.spring('longBack'+(k+count)+'_',head,
        [path[2],path[3],path[5]].map(local),s*(layered?.035:.10),layered?.55:1.08)
      const weight=([,y])=>y>-.72
        ?[head,root,clamp((.05-y)/.77)]
        :[root,mid,clamp((-.72-y)/1.65)]
      // Shade the actual curved surface rather than attaching highlight strips.
      const tone=([x,y,z])=>mix(shade(base,.72+.07*(k%2===0?1:0)),base,
        clamp(.42+.32*Math.sin((x-t*.85)*8)+.19*Math.cos(y*1.4)+.12*(z+1)))
      stroke(weight,layered?([x,y,z])=>mix(tone([x,y,z]),light,.30*Math.exp(-(((y+1.23)/.32)**2))):tone,path,layered?[.12,.24,.26,.25,.18,.004]:[.11,.24,.29,.29,.21,.004],20,34,layered?.58:.78)
    }
  }
  // Tapered curved locks and thin highlights. The three fringe patterns are
  // separate from the side and back sections.
  if(d.bodyProfile===3){
    const fringe=frontFringe(head,base,shade,mix,d)
    g.indexed(fringe.vertices,fringe.triangles)
  }else for(let k=-3;k<=3;k++){
    const t=k/3,x=t*.773
    const bottom=d.fringe===0?.084+.248*Math.abs(t+.36)-.37*t**4:
      d.fringe===1?.207+Math.sin(8*t)*.052-.233*t**4:.503-.56*Math.abs(t)
    const f=d.fringe===0?.26:d.fringe===1?0:Math.sign(t)*-.21
    const depth=y=>Math.sqrt(Math.max(.04,1-x*x-y*y))
    const path=[[x*.29+f*.48,.985,.26],[x*.69+f*.57,.779,.524-.16*t*t],
      [x*.88+f*.31,.547,depth(.55)*.83+.114],[x,bottom+.11,depth(bottom+.11)*.98],[x-f*.4,bottom,depth(bottom)*.971]]
    stroke(head,d.bodyProfile===3?([x,y])=>mix(shade(base,.87),light,.57*Math.exp(-(((y-.64)/.17)**2))):k%2===0?base:shade(base,.92),path,d.bodyProfile===3?[.10,.15,.145,.09,.003]:[.114,.18,.17,.116,.005],16,20,d.bodyProfile===3?.65:.78)
    if(d.bodyProfile!==3)stroke(head,light,[1,2,3].map(i=>{
      const [a,b,c]=path[i];return [a-.034,b+.027,c+[0,.111,.135,.081][i]]
    }),[.003,.021,.002],6,9)
  }
  for(const sign of [-1,1]){
    const a=sign,name=a===1?'L':'R'
    const length=((d.bodyProfile===3&&d.sides===1)?2.10:[.73,1.18,1.49][d.sides])*(d.bodyProfile===3&&d.sides!==2?d.sideLength/100:1),x=.865*a
    const path=[[x*.73,.685,.39],[x,.367,.406],[x*1.01,-.039,.421],
      [x*1.02,-length*.61,.45],[x*.952,-length,.472]]
    let weight=head
    if(d.sides){
      const [start,mid]=r.spring('lock'+name,head,[path[2],path[3],path[4]].map(local),s*.08,1.32)
      weight=([,y])=>y>0?[head,start,clamp(1-y/.29)]:[start,mid,clamp((-y/length-.36)*3)]
    }
    if(d.bodyProfile===3){
      // Three overlapping ribbons, broad at the root and pointed at the hem.
      for(let k=-1;k<=1;k++){
        const lock=path.map(([u,v,w],i)=>[u+a*k*(.047+.018*i),v+(i>1?.10*Math.abs(k)*(i/4):0),w+.031*(1-Math.abs(k))+.009*k*i])
        stroke(weight,([x,y])=>mix(shade(base,.86+.055*(1-Math.abs(k))),light,.34*Math.exp(-(((y+.13+.08*k)/.26)**2))),lock,[.085,.103,.081,.045,.0025],14,24,.62)
      }
    }else stroke(weight,base,path,[.204,.22,.17,.124,.005],16,24,.64)
    if(d.bodyProfile!==3)stroke(weight,light,path.map(([u,v,w],i)=>[u+.066*a,v,w+[.096,.142,.122,.076,0][i]]),
      [.003,.023,.014,.005,.001],6,16)
    if(d.sides===2){
      for(let j=0;j<8;j++){
        const dy=.22-.207*j
        ball(weight,j%2?base:shadow,[x+(-1)**j*.053,dy,.478],[.119,.167,.114],10,6)
      }
      ball(weight,d.trim,[x,-1.28,.478],[.125,.073,.125])
    }
    if(d.back===1){
      const knots=[[a*.765,.45,-.494],[a*1.11,.154,-.64],[a*1.166,-.508,-.709],[a*1.309,-1.285,-.69],[a*1.59,-1.774,-.572]]
      const [t,m]=r.spring('tail'+name,head,[knots[0],knots[2],knots[4]].map(local),s*.145,.83)
      const bind=([,y])=>[t,m,clamp((.064-y)/.935)]
      stroke(bind,base,knots,[.125,.267,.29,.223,.004],16,24)
      stroke(bind,light,knots.map(([u,v,w],i)=>[u+.086*a,v,w+[0,.241,.276,.202,0][i]]),
        [.003,.046,.024,.016,.003],7,17)
      ball(head,d.trim,[a*.899,.357,-.551],[.205,.235,.26])
    }else if(d.back===2){
      ball(head,d.trim,[a*.66,.65,-.346],[.3,.32,.329])
      ball(head,base,[a*.78,.749,-.47],[.379,.361,.379],20,12)
      stroke(head,light,[[a*.683,1.061,-.299],[a*.896,1.028,-.256],[a*1.044,.883,-.243]],[.002,.023,.002])
    }
    if(d.ornament===2){
      const ring=Array.from({length:17},(_,i)=>[a*.374+.282*Math.sin(i*Math.PI/8),-.125+.26*Math.cos(i*Math.PI/8),1.009])
      stroke(head,navy,ring,.022,8,32)
      stroke(head,navy,[[.646*a,-.09,1.01],[a*.814,-.089,.73],[a*.92,-.08,.217]],.021)
    }else if(d.ornament===3){
      ball(head,navy,[a*.97,-.182,.092],[.208,.342,.339])
      ball(head,d.trim,[a*1.079,-.182,.097],[.153,.286,.294])
      ball(head,ivory,[a*1.187,-.182,.097],[.062,.156,.152])
    }
  }
  if(d.ornament===1){
    for(let i=0;i<5;i++){
      const angle=i*Math.PI*.4-.24
      stroke(head,d.trim,[[.772,.31,.758],[.772+.224*Math.sin(angle),.31+.224*Math.cos(angle),.763]],
        [.109,.005],10,4)
    }
    ball(head,ivory,[.772,.31,.851],[.045,.045,.033])
  }else if(d.ornament===2)stroke(head,navy,[[-.104,-.12,1.011],[0,-.068,1.026],[.104,-.12,1.011]],.023)
  else if(d.ornament===3){
    const arch=Array.from({length:13},(_,i)=>[1.054*Math.sin(i*Math.PI/12-Math.PI/2),1.082*Math.sin(i*Math.PI/12),.095])
    stroke(head,d.trim,arch,.056,10,30)
  }
  g.map(p=>p)
}

function outfit(g,r,d,neck,hip,spine,chest,h,y,headY,layer){
  const {ball,loft,stroke,rings}=g
  const modern=d.bodyProfile>=1, connected=d.bodyProfile>=2, separate=d.bodyProfile===3
  const flesh=separate?layer.body:g
  const limbs=[]
  const b=d.build*.01,build=.5+b*.5,width=d.shoulders*.01
  const a=.103*width*build,w=.097*build,u=.094*width*build
  const floor=h-.035,waist=h+.047
  const coat=d.jacketColor,trim=d.trim,dark=shade(coat,.68)
  const puff=d.jacket===1, sailor=d.jacket===2
  const skin=([,v])=>v<waist?[hip,spine,clamp((v-h+.013)/.06)]:[spine,chest,clamp((v-waist)/(y-waist))]
  if(!connected)ball(hip,navy,[0,h-.005,0],[w,.058,.061])
  if(connected){ /* built after limb joints are registered */ }
  else if(modern)rings(skin,([x,v,z])=>mix(shade(coat,.83),coat,clamp(.6+z*3)),fittedTorso(floor,y,build,width,puff))
  else loft(skin,coat,[
    [floor,.004,.003],[floor+.002,w,.064],[h,w*1.063,.069],[waist,w*(puff?1.13:.967),puff?.071:.062],
    [(waist+y)/2,u*(puff?1.16:1),.066],[y-.013,u*1.145,.067],
    [y+.012,u*1.146,.061],[y+.03,u*.81,.046],[y+.039,.028,.034]
  ],32)
  if(!modern){
    loft(skin,dark,[[floor,w*.96,.064],[floor+.004,w*1.03,.067],[floor+.022,w*1.064,.07]],32)
    loft(skin,trim,[[floor+.011,w*1.06,.07],[floor+.015,w*1.075,.071]],32)
  }
  if(connected){
    const chin=headY-.38*(headY-y)/1.22
    if(separate){
      const top=Math.max(y+.045,headY)
      const span=top-y-.020
      flesh.loft(([x,v])=>[chest,neck,clamp((v-y-.020)/.028)],d.skin,
        [[y+.020,.033,.032,-.003],[y+.020+span*.24,.026,.027,-.002],
          [y+.020+span*.55,.0215,.024,-.001],[y+.020+span*.78,.022,.024,.001],
          [top,.027,.029,.004]],36)
    }else flesh.loft(neck,d.skin,[[y+.021,.028,.027],[y+.035,.024,.025],[Math.max(y+.038,chin),.025,.026],[headY,.029,.029]],28)
  }else if(modern)loft(neck,d.skin,[[y+.016,.031,.031],[y+.036,.027,.029],[headY-.005,.027,.029],[headY,.032,.031]],24)
  else stroke(neck,d.skin,[[0,y+.007,0],[0,headY,0]],.033,18)
  if(!connected){
  if(!puff&&!sailor)ball(chest,dark,[0,y+.008,-.055],[u*.96,.052,.051])
  loft(chest,sailor?ivory:dark,[[y+.015,.069,.054],[y+.035,.06,.045],[y+.052,.045,.039]],24)
  if(puff){
    stroke(skin,ivory,[[0,floor,.068],[0,waist,.072],[0,(waist+y)/2,.068],[0,y,.065],[0,y+.04,.046]],.0025)
    ball(chest,trim,[0,y-.014,.068],[.005,.01,.004])
  }else{
    for(const a of [-1,1]){
      const end=sailor?y-.044:y-.047
      stroke(skin,ivory,[[a*(sailor?.069:.023),y+.03,.036],[a*(sailor?.043:.021),y,.062],
        [a*(sailor?.008:.024),end,.068]],sailor?.013:.0027)
      if(!sailor)ball(chest,trim,[a*.024,end,.068],[.004,.006,.004])
    }
    if(sailor){
      ball(chest,trim,[0,y-.036,.078],[.014,.013,.008])
      stroke(skin,trim,[[0,y-.032,.076],[.007,y-.063,.08],[0,y-.092,.075]],[.006,.013,.002])
    }
  }
  for(const sign of [-1,1]){
    stroke(skin,dark,[[sign*w*.33,waist-.017,.067],[sign*w*.63,h+.004,.058],
      [sign*w*.813,h-.006,.047]],.005)
  }
  // Embroidered compass sits on the chest with a contrasting inset.
  if(!sailor){
    const x=u*.58,v=y-.033
    ball(chest,dark,[x,v,.057],[.024,.024,.008],16,7)
    ball(chest,ivory,[x,v,.062],[.022,.022,.006],16,7)
    for(let j=0;j<4;j++){
      const t=j*Math.PI/2+.23
      stroke(chest,j%2?coat:trim,[[x,v,.069],[x+Math.sin(t)*.018,v+Math.cos(t)*.018,.069]],
        [.007,.0001],8,4)
    }
  }
  // Two short hanging fabric tabs use separate spring chains. Their roots
  // follow the upper torso and their tips can move independently.
  for(const a of [-1,1]){
    const name=a===1?'left':'right'
    const knots=[[a*.027,y+.011,-.05],[a*.047,y-.063,-.098],[a*.05,y-.127,-.104]]
    const [start,mid]=r.spring('ribbon'+name,chest,knots,.005,1.4)
    const tie=([,v])=>[start,mid,clamp((y-v-.043)*24)]
    stroke(tie,a===1?trim:ivory,knots,[.009,.012,.012],10,10,.32)
    ball(tie,dark,knots[2],[.013,.007,.006],10,5)
  }
  }
  for(const sign of [-1,1]){
    const name=sign===1?'left':'right'
    const joint=(part,parent,pos)=>r.joint(name+part,parent,pos)
    const p=(x,v=y,z=0)=>[sign*x,v,z]
    const elbow=a+d.arms*.00151, wrist=elbow+d.arms*.00136
    const arm=joint('UpperArm',chest,p(a)),lower=joint('LowerArm',arm,p(elbow)),hand=joint('Hand',lower,p(wrist))
    const armWeight=([x])=>[arm,lower,clamp((Math.abs(x)-elbow+.034)/.068)]
    const sleeve=(start,end,size,color,weight=armWeight)=>stroke(weight,color,[p(start),p(end)],size,18,10)
    if(connected){ /* sleeves are part of the continuous mesh */ }
    else if(modern){
      const b=build
      const xs=[a-.014,a+.018,a+.058,elbow-.035,elbow,elbow+.034,wrist-.045,wrist-.014]
      stroke(armWeight,coat,xs.map(x=>p(x)),[.032*b,.043*b,.038*b,.028*b,.026*b,.029*b,.022*b,.021*b],24,36,.86)
    }else{
      ball(arm,coat,p(a),[.043*build,.039*build,.042*build],16,10)
      sleeve(a,wrist-.014,[.043*build,.041*build,.034*build,puff?.042:.034,.029],coat)
      sleeve(a+.047,a+.071,.043*build,sailor?ivory:trim,arm)
      sleeve(a+.079,a+.086,.042*build,ivory,arm)
    }
    if(modern){
      sleeve(wrist-.028,wrist+.002,[.024,.022,.020],dark,lower)
      if(separate&&d.jacket===3){
        sleeve(wrist-.016,wrist-.012,.025*build,ivory,lower)
        sleeve(wrist-.025,wrist-.023,.026*build,ivory,lower)
      }
      // Palm and tapered digits follow the humanoid hand. Finger names
      // use the VRM 1.0 standard, with distinct distal joints.
      const skinTone=d.skin,hs=connected?.84:1
      const hp=(x,v=y,z=0)=>p(wrist+(x-wrist)*hs,y+(v-y)*hs,z*hs)
      flesh.stroke(hand,skinTone,[hp(wrist-.006),hp(wrist+.009),hp(wrist+.029),hp(wrist+.048)],
        [.018,.021,.025,.020].map(r=>r*hs),20,16,1.38)
      const names=['Index','Middle','Ring','Little'],lens=[.040,.046,.042,.033]
      for(let i=0;i<4;i++){
        const z=(1.5-i)*.013, len=lens[i]
        const q=[hp(wrist+.043,y,z),hp(wrist+.043+len*.43,y-.002,z*1.10),
          hp(wrist+.043+len*.76,y-.005,z*1.14),hp(wrist+.043+len,y-.009,z*1.15)]
        const a=joint(names[i]+'Proximal',hand,q[0]),b=joint(names[i]+'Intermediate',a,q[1]),c=joint(names[i]+'Distal',b,q[2])
        const bind=([x])=>{
          const t=((Math.abs(x)-wrist)/hs-.043)/len
          return t<.43?[a,b,clamp((t-.26)/.17)]:[b,c,clamp((t-.58)/.18)]
        }
        flesh.stroke(bind,skinTone,q,[.008,.0074,.0064,.002].map(r=>r*hs),12,18,.85)
      }
      const q=[hp(wrist+.012,y-.004,.019),hp(wrist+.024,y-.009,.031),hp(wrist+.038,y-.015,.039),hp(wrist+.052,y-.019,.04)]
      const t0=joint('ThumbMetacarpal',hand,q[0]),t1=joint('ThumbProximal',t0,q[1]),t2=joint('ThumbDistal',t1,q[2])
      flesh.stroke(([x])=>{const u=(Math.abs(x)-wrist)/hs;return u<.030?[t0,t1,clamp((u-.018)/.012)]:[t1,t2,clamp((u-.030)/.010)]},skinTone,q,[.012,.010,.008,.003].map(r=>r*hs),12,18,.86)
    }else{
      sleeve(wrist-.035,wrist+.002,[.033,.029,.025],dark,lower)
      sleeve(wrist-.016,wrist-.009,.03,trim,lower)
      ball(hand,d.skin,p(wrist+.023),[.041,.02,.028])
      ball(hand,d.skin,p(wrist+.029,y-.008,.022),[.024,.012,.014])
      for(let i=0;i<4;i++)ball(hand,d.skin,p(wrist+.053-(i-1.5)**2*.003,y+.002,(i-1.5)*.0125),[.018,.012,.007],8,6)
    }
    const x=.048*build*(connected?d.hipFit/100:1),ankle=.052,knee=connected?ankle+(h-ankle)*.49:(h+ankle)*.486
    const leg=joint('UpperLeg',hip,p(x,h)),shin=joint('LowerLeg',leg,p(x,knee,.006)),foot=joint('Foot',shin,p(x,ankle))
    joint('Toes',foot,p(x,.021,.086))
    // Keep the top of the trousers under the jacket at large build and on
    // taking a step. Blend through the hip before the knee/ankle weights.
    const limb=([,v])=>v>h-.053?[hip,leg,clamp((h-v)/.053)]:[leg,shin,clamp((knee-v+.039)/.078)]
    const legPath=[p(x,h+.013),p(x,h-.09),p(x,knee,.006),p(x,(knee+ankle)*.5),p(x,ankle)]
    if(connected)limbs.push({sign,arm,lower,leg,shin,elbow,wrist,x,knee,ankle})
    else if(modern){
      const path=[p(x,h+.014),p(x,h-.045),p(x,h-.105),p(x,knee+.042,.004),p(x,knee,.006),p(x,knee-.044,.005),p(x,(knee+ankle)*.5),p(x,ankle)]
      stroke(limb,navy,path,[.039,.049,.043,.031,.028,.032,.030,.020].map(v=>v*build),24,40,1.08)
    }else stroke(limb,navy,legPath,[.041*build,.045*build,.036*build,(puff?.04:.032)*build,.024],20,24,1.06)
    if(d.shoes===3){
      const sock=navy,brown='#513b32',sole='#302723'
      loft(shin,sock,[[.036,.025,.026,0,sign*x],[.058,.026,.027,0,sign*x],[.084,.026,.027,0,sign*x],[.111,.027,.029,0,sign*x]],24)
      loft(foot,sole,[[0,.001,.001,.030,sign*x],[0,.030,.057,.030,sign*x],[.008,.032,.060,.030,sign*x],[.013,.031,.059,.030,sign*x]],32)
      loft(foot,brown,[[.012,.031,.059,.030,sign*x],[.024,.031,.058,.030,sign*x],[.037,.029,.049,.023,sign*x],[.049,.025,.033,.011,sign*x],[.056,.024,.027,.001,sign*x]],32)
      stroke(foot,shade(brown,.77),[p(x-.025,.034,.052),p(x,.040,.053),p(x+.025,.034,.052)],.004,10,14)
    }else{
    const top=[.078,.16,.106][d.shoes]
    const shoe=d.shoes===1?navy:ivory
    loft(shin,d.shoes===1?dark:ivory,[[.034,.031,.033,0,sign*x],[top*.9,.039*build,.041,0,sign*x],
      [top,.04*build,.042,0,sign*x],[top+.002,.021,.024,0,sign*x]],20)
    loft(shin,trim,[[top-.014,.04*build,.042,0,sign*x],[top-.006,.041*build,.043,0,sign*x]],20)
    loft(foot,shoe,[[.008,.04,.079,.035,sign*x],[.022,.043,.082,.035,sign*x],[.043,.04,.075,.03,sign*x],
      [.063,.035,.053,.014,sign*x],[.071,.031,.039,.004,sign*x],[.072,.014,.014,.002,sign*x]],24)
    loft(foot,d.shoes===1?navy:dark,[[0,.001,.001,.035,sign*x],[0,.042,.078,.035,sign*x],
      [.006,.044,.082,.035,sign*x],[.017,.044,.082,.035,sign*x]],24)
    for(let j=0;j<2;j++){
      const v=.061-j*.005,z=.066+j*.013
      stroke(foot,j===0?coat:trim,[p(x-.027,v-.011,z),p(x,v,z),p(x+.027,v-.011,z)],.004)
    }
    }
  }
  if(connected){
    // Start at the actual hip contour, not the tiny legacy closing cap.
    const rows=adultTorso(h-.027,y,build,width,puff,d)
    const surface=connectedWardrobe(rows,{hip,spine,chest,limbs},{h,y,a,build,width},d)
    if(separate){
      const fit=bodyLayers(surface,h,limbs[0].knee,d)
      for(const key of ['body','jacket','shorts','socks'])if(fit[key])layer[key].indexed(fit[key].vertices,fit[key].triangles)
      if(d.bottom===1){
        const skirt=pleatedSkort(rows,h,hip,limbs,d)
        const offsets=new Map(skirt.vertices.map(v=>[v.p,v.sitDrape]))
        layer.skirt.morph(p=>({sitDrape:offsets.get(p)}))
        layer.skirt.indexed(skirt.vertices,skirt.triangles)
        layer.skirt.morph(null)
      }
    }else g.indexed(surface.vertices,surface.triangles)
    // Project the garment trim onto the actual ring surface and reuse its
    // skin weights. No fixed-depth decorations floating above the chest.
    const frontZ=(row,x)=>{
      const sign=x<0?-1:1
      for(let i=0;i<8;i++){
        const a=row[(32+sign*i)%32],b=row[(32+sign*(i+1))%32]
        if(Math.abs(x)<=Math.abs(b[0])){
          const t=clamp((x-a[0])/(b[0]-a[0]||.00001))
          return a[2]+(b[2]-a[2])*t
        }
      }
      return row[(32+sign*8)%32][2]
    }
    const project=(x,v,offset=.0018)=>{
      let j=rows.findIndex(row=>row[0][1]>=v)
      if(j<0)j=rows.length-1
      j=Math.max(1,j)
      const a=rows[j-1],b=rows[j],t=clamp((v-a[0][1])/(b[0][1]-a[0][1]))
      return [x,v,frontZ(a,x)*(1-t)+frontZ(b,x)*t+offset]
    }
    // Tessellate across and along the opening: a single flat quad between
    // left/right edges cuts through a convex chest and disappears in the render.
    const panel=(sections,color,offset=.0035,fold=0)=>{
      const samples=[],columns=12
      for(let i=0;i<sections.length-1;i++){
        const a=sections[i],b=sections[i+1],n=Math.max(1,Math.ceil((b[0]-a[0])/.0035))
        for(let j=0;j<n;j++)samples.push(a.map((v,k)=>v+(b[k]-v)*j/n))
      }
      samples.push(sections.at(-1))
      const vertices=samples.flatMap(([v,left,right])=>Array.from({length:columns+1},(_,i)=>{
        const u=i/columns
        const p=project(left+(right-left)*u,v,offset+fold*Math.sin(Math.PI*u))
        return {p,bone:surface.weightAt(p),color}
      }))
      const triangles=[]
      for(let j=0;j<samples.length-1;j++)for(let i=0;i<columns;i++){
        const a=j*(columns+1)+i,b=a+columns+1
        triangles.push([a,a+1,b],[a+1,b+1,b])
      }
      if(fold){
        // Folded fabric has a back face and sewn edge, not just a decal.
        const count=vertices.length,front=triangles.slice()
        for(let i=0;i<count;i++){
          const v=vertices[i];vertices.push({...v,p:[v.p[0],v.p[1],v.p[2]-.0017],color:shade(color,.70)})
        }
        for(const [a,b,c] of front)triangles.push([a+count,c+count,b+count])
        const edges=new Map()
        for(const f of front)for(let i=0;i<3;i++){
          const a=f[i],b=f[(i+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(':')
          if(edges.has(key))edges.delete(key);else edges.set(key,[a,b])
        }
        for(const [a,b] of edges.values())triangles.push([b,a,a+count],[b,a+count,b+count])
      }
      g.indexed(vertices,triangles)
    }
    if(d.jacket===3){
      // Fitted blazer opening and separate lapels. The white shirt narrows
      // toward the waist; lapel outlines follow the body morph.
      const top=y+.019,mid=y-.012,bottom=y-.105
      panel([[bottom,-.002,.002],[y-.064,-.017,.017],[mid,-.034,.034],[top,-.023,.023]],ivory)
      if(separate){
        panel([[bottom,-.009,-.002],[y-.067,-.041,-.017],[y-.033,-.060,-.028],[mid,-.045,-.032],[top,-.033,-.021]],shade(coat,.78),.0046,.0042)
        panel([[bottom,.002,.009],[y-.067,.017,.041],[y-.033,.028,.060],[mid,.032,.045],[top,.021,.033]],shade(coat,.78),.0046,.0042)
        // Fold-down shirt collar, with two pointed ends.
        panel([[y-.025,-.026,-.023],[y-.008,-.029,-.007],[top,-.023,-.006]],'#fffaf0',.006,.0023)
        panel([[y-.025,.023,.026],[y-.008,.007,.029],[top,.006,.023]],'#fffaf0',.006,.0023)
      }else{
        panel([[bottom,-.004,-.001],[y-.064,-.037,-.016],[mid,-.052,-.032],[top,-.035,-.022]],shade(coat,.62),.0044)
        panel([[bottom,.001,.004],[y-.064,.016,.037],[mid,.032,.052],[top,.022,.035]],shade(coat,.62),.0044)
      }
      const center=project(0,y-.028,.007)
      panel([[y-.043,-.032,-.029],[y-.034,-.031,-.008],[y-.021,-.031,-.008],[y-.015,-.032,-.030]],d.trim,.006)
      panel([[y-.043,.029,.032],[y-.034,.008,.031],[y-.021,.008,.031],[y-.015,.030,.032]],d.trim,.006)
      ball(surface.weightAt(center),d.trim,center,[.008,.008,.004],16,10)
      if(separate){
        // Two pointed fabric ends below the ribbon knot, fitted to the chest.
        panel([[y-.079,-.023,-.013],[y-.051,-.021,-.003],[y-.033,-.011,-.002]],d.trim,.0065)
        panel([[y-.079,.013,.023],[y-.051,.003,.021],[y-.033,.002,.011]],d.trim,.0065)
        // Raised lapel edges and welt pockets follow the torso surface.
        for(const sign of [-1,1]){
          const edgePath=[[.023,top],[.045,mid],[.060,y-.033],[.041,y-.067],[.009,bottom]].map(([x,v])=>project(sign*x,v,.007))
          stroke(surface.weightAt,ivory,edgePath,.0014,8,24)
          const crease=[[.057,y-.034],[.059,y-.071],[.047,y-.104]].map(([x,v])=>project(sign*x,v,.0023))
          stroke(surface.weightAt,shade(coat,.72),crease,[.0006,.0014,.0004],7,18)
          const pocket=[[.041,y-.141],[.068,y-.135],[.071,y-.137]].map(([x,v])=>project(sign*x,v,.0037))
          stroke(surface.weightAt,shade(coat,1.22),pocket,.0022,8,18)
        }
      }
      for(const v of [y-.135,y-.17]){
        const p=project(0,v,.003)
        ball(surface.weightAt(p),separate?'#c9a86a':d.trim,p,[.0034,.0034,.002],10,6)
      }
    }
    const path=rows.slice(1,-2).filter(row=>d.jacket!==3||row[0][1]<y-.107)
      .map(row=>[0,row[0][1],row[0][2]+.0018])
    if(path.length>1)stroke(surface.weightAt,puff?ivory:shade(coat,.78),path,.0013,6,24)
    // The torso already ends at the collar; avoid an extra bulky ring over it. 
  }
}

export function avatarBytes(input){
  const d=settings(input)
  if(d.assetBase===1||d.assetBase===2)return editAuthoredBase(d)
  const scale=d.height/100, r=rig(scale)
  const size=.46/d.heads, center=1-1.13*size, shoulder=center-(d.bodyProfile>=2?1.84:1.465)*size, h=.00451*d.legs
  const local=([x,y,z])=>[x*size,y*size+center,z*size]
  const hip=r.joint('hips',null,[0,h,0])
  const spine=r.joint('spine',hip,[0,h+(shoulder-h)*.34,0])
  const chest=r.joint('chest',spine,[0,h+(shoulder-h)*.72,0])
  const neck=r.joint('neck',chest,[0,shoulder+.031,0])
  const head=r.joint('head',neck,local([0,-.62,0]))
  r.sphere(head,local([0,0,0]),size*.806)
  r.sphere(chest,[0,shoulder-.044,0],.071)
  const body=meshBuilder('Wardrobe',scale)
  const separate=d.bodyProfile===3
  const layer=separate?Object.fromEntries(Object.entries({body:'Body',jacket:'Jacket',shorts:'Bottom',socks:'Socks',skirt:'Skort',hair:'Hair'}).map(([k,v])=>[k,meshBuilder(v,scale,k==='skirt'?['sitDrape']:[],k==='skirt'?[0]:[],k==='hair')])):null
  outfit(body,r,d,neck,hip,spine,chest,h,shoulder,center-.62*size,layer)
  hairstyle(separate?layer.hair:body,head,local,r,size,d,chest)
  const face=meshBuilder('Face',scale,[...features,...expressions],
    [...features.map(k=>d[k]/100),...expressions.map(()=>0)],separate)
  face.faceMap=local
  face.map(local)
  faceParts(face,head,d,size)
  const faceSurface=face.finish()
  // Balance textured MToon against the existing PBR body under the shared
  // studio/AR lighting. The first visual check showed clipped skin highlights.
  if(separate)faceSurface.toon={base:[.57,.55,.54],shade:.72,shadeColor:[.39,.34,.35],shift:-.09,toony:.58,gi:.23,rim:.012}
  const surfaces=[body.finish(),faceSurface]
  if(separate){
    const tone=(surface,color,shadeFactor,shift)=>({...surface,toon:{base:new Color(color).toArray(),shade:shadeFactor,shift}})
    // Match the existing vertex-colored face under both AR and studio lighting.
    surfaces.push(layer.body.finish(),tone(layer.jacket.finish(),d.jacketColor,.62,-.08),
      tone(layer.shorts.finish(),navy,.60,-.08),{...layer.hair.finish(),toon:{base:[.64,.61,.58],shade:.72,shadeColor:[.42,.36,.31],shift:-.08,toony:.56,gi:.20,rim:.022}})
    if(d.bottom===1)surfaces.push(tone(layer.socks.finish(),navy,.61,-.08),{...tone(layer.skirt.finish(),d.jacketColor,.52,-.10),clothFit:{version:1,scale,build:d.build/100}})
  }
  return encodeModel({...r,scale,surfaces,expressions})
}

export function avatarFile(input){
  return new File([avatarBytes(input)],'my-avatar.vrm',{type:'model/gltf-binary'})
}
