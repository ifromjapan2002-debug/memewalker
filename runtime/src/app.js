import {modelBytes,guardCast} from './memory.js'
import * as T from 'three'
import {loadModel} from './assets.js'
import {createDemo,createDriver} from './motion.js'
import {openStudio,sampleStudio} from './studio.js'
import {saveSet,loadSet,forgetSet} from './library.js'
import {advance,lane,prepare,stride,validFrame} from './stage.js'
import {members,extension} from './archive.js'

const $=id=>document.getElementById(id)
const on=(id,fn)=>$(id).onclick=fn
const canvas=$('stage'), hud=$('hud'), sheet=$('sheet')
const apple=window.webkit?.messageHandlers?.mw, android=window.Android
const native=!!(apple||android)
function send(obj){
  if(apple)apple.postMessage(obj)
  else if(android)android.postMessage(JSON.stringify(obj))
}
let timeout,archiveChoice=null
function notify(message,ms=3400){
  clearTimeout(timeout)
  $('toast').textContent=message
  $('toast').hidden=false
  timeout=setTimeout(()=>$('toast').hidden=true,ms)
}
const titles={consent:'画面を録画',cast:'キャストと素材',layout:'配置とサイズ',moves:'動作とダンス',more:'設定・診断',help:'Meme Walker',article:'アプリ情報',safety:'ゴーグル表示',motionRoles:'振付の割り当て'}
function show(panel){
  document.querySelectorAll('#sheet section').forEach(el=>el.hidden=el.id!==panel)
  $('title').textContent=titles[panel]
  if(!sheet.open)sheet.showModal()
  sheet.scrollTop=0
}
document.querySelectorAll('[data-panel]').forEach(b=>b.onclick=()=>show(b.dataset.panel))
document.querySelectorAll('[data-doc]').forEach(b=>b.onclick=()=>{
  $('text').textContent=MW_DOCS[b.dataset.doc]
  show('article')
  $('title').textContent=b.textContent
})
on('done',()=>sheet.close())
on('guide',()=>show('help'))
on('begin',()=>sheet.close())
sheet.onclick=e=>{if(e.target===sheet&&e.clientY<sheet.getBoundingClientRect().top)sheet.close()}
sheet.onclose=()=>{if(!sheet.open)archiveChoice=null;try{localStorage.setItem('mw-help','1')}catch{}}
try{if(!localStorage.getItem('mw-help')) show('help')}catch{show('help')}

const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
renderer.autoClear=false
const scene=new T.Scene(),world=new T.Group(),group=new T.Group()
const camera=new T.PerspectiveCamera(42,1,.01,150)
scene.add(world)
world.add(group)
scene.add(new T.HemisphereLight(0xfffaff,0xc5def9,1.7))
const key=new T.DirectionalLight(0xfff5df,1.65)
key.position.set(1,3,2)
scene.add(key)
const ring=new T.Mesh(new T.RingGeometry(.205,.218,48),new T.MeshBasicMaterial({
  color:0x6ef9d5,side:T.DoubleSide,transparent:true,opacity:.68,depthWrite:false
}))
ring.rotation.x=-Math.PI/2
ring.position.y=.001
group.add(ring)
const actions={idle:'待機',wave:'手を振る',bow:'お辞儀',clap:'拍手',cheer:'バンザイ',squat:'しゃがむ',sit:'座る',sleep:'寝る',dance:'ダンス',external:'読込モーション',ai:'生成した動作',kiss:'キスの仕草',pat:'頭をなでる仕草'}
let cast=[],action='idle',time=0,playing=true,travel=0,run=false,clip=null
let frame=null,preview=!native,split=false,busy=false,recording=false
let companion='off',lookAtUser=false,gesture='kiss',approachFor=null
const pad={x:0,y:0,at:0,connected:false}
let height=.25,heading=0,baseYaw=0,seatAnchor=false,requestSeat=false,pending=null
let previous=0,perfStart=0,frames=0,fps=0,elapsed=0,lastFrameAt=0
const stick={x:0,y:0}
const specs=()=>cast.map(a=>a.spec)
const duration=()=>action==='external'?Math.max(0,...cast.map(a=>a.duration||0)):action==='ai'?clip?.duration:0
function setPlay(state){
  playing=state
  $('play').textContent=playing?'一時停止':'再生'
}
function change(name){
  if(name==='external'&&!cast.some(a=>a.spec.motion))return notify('「素材」でモーションを選んでください')
  if(name==='ai'&&!clip)return notify('先に動画から生成・選択してください')
  if(!['idle','walk','run'].includes(name)){companion='off';approachFor=null;syncCompanion()}
  if(name==='external'||action==='external')for(const a of cast)a.driver.reset()
  time=0
  action=name
  $('seekRow').hidden=!duration()
  $('seek').max=duration()||1
  setPlay(true)
  for (const b of $('actions').children)b.classList.toggle('active',b.dataset.action===name)
  $('now').textContent=actions[name]||({walk:'歩く',run:'走る',jump:'ジャンプ'})[name]
}
for(const [id,title] of Object.entries(actions)){
  const b=document.createElement('button')
  b.dataset.action=id
  b.textContent=title
  b.onclick=()=>{sheet.close();if(id==='idle')stopCompanion();change(id)}
  $('actions').append(b)
}
$('seek').oninput=()=>{time=+$('seek').value;setPlay(false);showTime()}
function showTime(){
  $('seek').value=time
  $('clock').value=time.toFixed(1)+' / '+(duration()||0).toFixed(1)+' 秒'
}
on('rewind',()=>change(action))
on('play',()=>{if(!playing&&duration()&&time>=duration())time=0; setPlay(!playing)})
on('jump',()=>change('jump'))
on('run',()=>{
  run=!run
  $('run').textContent=run?'走る':'歩く'
  $('run').classList.toggle('active',run)
})
function updateStick(e){
  const r=$('stick').getBoundingClientRect()
  const x=e.clientX-r.x-r.width/2,y=e.clientY-r.y-r.height/2
  const radius=Math.max(30,Math.hypot(x,y))
  stick.x=x/radius;stick.y=y/radius
  $('stick').firstElementChild.style.transform='translate('+stick.x*30+'px,'+stick.y*30+'px)'
}
$('stick').onpointerdown=e=>{$('stick').setPointerCapture(e.pointerId);updateStick(e)}
$('stick').onpointermove=e=>{if($('stick').hasPointerCapture(e.pointerId))updateStick(e)}
function releaseStick(){stick.x=stick.y=0;$('stick').firstElementChild.style.transform=''}
$('stick').onlostpointercapture=releaseStick
function clearInput(){releaseStick();pad.x=pad.y=pad.at=0}
window.addEventListener('blur',clearInput)
document.addEventListener('visibilitychange',()=>{clearInput();lastFrameAt=previous=0})

function pauseAR(value){
  send({type:value||preview?'pause':'resume'})
}
async function task(fn,studio=false){
  if(busy)return
  sheet.close()
  if(recording){$('count').value=cast.length;return notify('録画を先に停止してください')}
  busy=true
  releaseStick()
  pauseAR(true)
  $('busy').hidden=studio
  try{
    await new Promise(r=>setTimeout(r,60))
    await fn()
  }catch(error){
    console.warn(error)
    notify(error?.message||'読み込めませんでした。前のデータを保持します。',6500)
  }finally{
    $('busy').hidden=true
    busy=false
    $('count').value=cast.length
    previous=lastFrameAt=0
    pauseAR(false)
  }
}
on('studio',()=>task(async()=>{
  const result=await openStudio()
  if(result){clip=result;change('ai');setPreview(true);notify('生成結果を試写中です')}
},true))

async function buildActor(spec){
  if(spec.motion&&!spec.model)throw Error('先にMMDまたはVRMモデルを読み込んでください')
  const actor=spec.model?await loadModel(spec.model):createDemo()
  try{
    actor.spec=spec
    actor.bytes=modelBytes(actor.root)
    actor.driver=createDriver(actor)
    if(spec.motion)await actor.setMotion(spec.motion)
    return actor
  }catch(e){actor.dispose();throw e}
}
async function replace(next){
  const additions=next.filter((s,i)=>s!==cast[i]?.spec)
  const costs=new Map(cast.map(a=>[a.spec.model,a.bytes]))
  let total=0
  for(const s of next)total+=costs.get(s.model)||0
  guardCast(total)
  const staged=additions.length?await prepare(additions,async spec=>{
    const a=await buildActor(spec)
    if(!costs.has(spec.model)){
      costs.set(spec.model,a.bytes)
      total+=a.bytes*next.filter(item=>item.model===spec.model).length
      try{guardCast(total)}catch(error){a.dispose();throw error}
    }
    return a
  }):[]
  const updated=next.map((s,i)=>s===cast[i]?.spec?cast[i]:staged.shift())
  for(const a of cast)if(!updated.includes(a)){group.remove(a.root);a.dispose()}
  cast=updated
  for(const a of cast)if(!a.root.parent)group.add(a.root)
  refreshCast()
}
function refreshCast(){
  companion='off';approachFor=null;syncCompanion()
  $('count').value=cast.length
  const target=$('target').value
  $('target').replaceChildren(new Option('全員','all'))
  cast.forEach((a,i)=>$('target').add(new Option((i+1)+'人目',i)))
  $('target').value=/^[0-7]$/.test(target)&&+target<cast.length?target:'all'
  $('roster').textContent=cast.map((a,i)=>(i+1)+'  '+(a.spec.model?.name||'標準キャラ')+'   /   '+(a.spec.motion?.name||'—')).join('\n')
  renderRoles()
  change(cast.some(a=>a.spec.motion)?'external':'idle')
  if(cast.some(a=>a.spec.model)) notify('準備完了。「設定」で素材の診断を確認できます。')
}
for(let i=1;i<=8;i++)$('count').add(new Option(i+'人',i))
$('count').onchange=()=>task(async()=>{
  const next=specs().slice(0,+$('count').value)
  while(next.length<+$('count').value)next.push({model:next[0]?.model})
  await replace(next)
})
let pickTarget=null
function pick(kind,target){
  if(busy||recording)return notify('準備中または録画中です')
  pickTarget={kind,target:String(target)}
  $('target').value=String(target)
  const input=$(kind+'File')
  input.multiple=target==='all'
  input.value=''
  input.click()
}
function renderRoles(){
  $('roleList').replaceChildren()
  cast.forEach((a,i)=>{
    const role=document.createElement('div')
    role.className='castRole'
    const title=document.createElement('h3')
    title.textContent=(i+1)+'人目'
    role.append(title)
    for(const [kind,label] of [['model','モデル'],['motion','振付']]){
      const line=document.createElement('div')
      line.className='roleLine'
      const name=document.createElement('span')
      name.textContent=label+'：'+(a.spec[kind]?.name||(kind==='model'?'標準キャラ':'未設定'))
      const b=document.createElement('button')
      b.type='button'
      b.id='role-'+kind+'-'+i
      b.textContent=label+'を選ぶ'
      b.onclick=()=>pick(kind,String(i))
      line.append(name,b)
      role.append(line)
    }
    const clear=document.createElement('button')
    clear.type='button'
    clear.id='role-clear-'+i
    clear.textContent='この人の振付を外す'
    clear.disabled=!a.spec.motion
    clear.onclick=()=>detach(String(i))
    role.append(clear)
    $('roleList').append(role)
  })
}
async function commitMotions(next){
  const commits=[]
  for(const [i,spec] of next.entries()){
    const actor=cast[i]
    if(actor.spec===spec)continue
    if(!actor.prepareMotion)throw Error((i+1)+'人目のモデルを先に読み込んでください')
    try{
      const commit=await actor.prepareMotion(spec.motion)
      commits.push(()=>{commit();actor.spec=spec})
    }catch(e){throw Error((i+1)+'人目：'+(e?.message||'振付を読み込めませんでした'))}
  }
  for(const commit of commits)commit()
  refreshCast()
}
function showArchiveRoles(entries,target){
  const actors=target==='all'?cast.map((_,i)=>i):[+target]
  archiveChoice={entries,actors,original:specs()}
  $('archiveRoles').replaceChildren()
  actors.forEach((i,j)=>{
    const label=document.createElement('label')
    label.textContent=(i+1)+'人目：'+(cast[i].spec.model?.name||'標準キャラ')
    const select=document.createElement('select')
    select.id='archive-role-'+i
    select.add(new Option('変更しない',''))
    entries.forEach((entry,k)=>select.add(new Option(entry.name,String(k))))
    select.value=actors.length>1&&actors.length===entries.length?String(j):''
    label.append(select)
    $('archiveRoles').append(label)
  })
  show('motionRoles')
}
on('applyArchive',()=>{
  const choice=archiveChoice
  if(!choice)return
  const selections=choice.actors.map(i=>[i,$('archive-role-'+i).value]).filter(([,v])=>v!=='')
  if(!selections.length)return notify('振付を選んでください')
  archiveChoice=null
  task(async()=>{
    if(choice.original.length!==cast.length||choice.original.some((s,i)=>s!==cast[i].spec))throw Error('キャストが変わりました。もう一度選んでください')
    const cache=new Map(),next=specs()
    for(const [i,k] of selections){
      const entry=choice.entries[+k]
      if(!cache.has(k))cache.set(k,new File([entry.read()],entry.name.split('/').pop()))
      next[i]={...next[i],motion:cache.get(k)}
    }
    await commitMotions(next)
  })
})
on('cancelArchive',()=>{archiveChoice=null;show('cast')})
function applyFiles(kind,files,target=$('target').value){
  if(!files.length)return
  task(async()=>{
    if(target!=='all'&&(!/^\d+$/.test(target)||+target>=cast.length))throw Error('対象のキャラクターがいません')
    if(files.length!==1&&(target!=='all'||files.length!==cast.length))throw Error('ファイルは1本または人数分を指定してください')
    if(kind==='motion'&&files.length===1&&extension(files[0].name)==='zip'){
      const entries=(await members(files[0])).filter(f=>['vmd','vrma','glb'].includes(extension(f.name)))
      if(entries.length>1){showArchiveRoles(entries,target);return}
    }
    const next=specs().map((s,i)=>{
      if(target!=='all'&&+target!==i)return s
      const file=files[i]||files[0]
      return kind==='model'?{model:file}:{...s,motion:file}
    })
    if(kind==='motion')await commitMotions(next)
    else await replace(next)
  })
}
for(const kind of ['model','motion']){
  const input=$(kind+'File')
  on(kind,()=>pick(kind,$('target').value))
  input.onchange=()=>{
    const target=pickTarget?.kind===kind?pickTarget.target:$('target').value
    pickTarget=null
    applyFiles(kind,Array.from(input.files),target)
  }
}
function detach(target){
  if(recording||busy)return notify('準備中または録画中です')
  cast.forEach((a,i)=>{
    if(a.spec.motion&&(target==='all'||+target===i)){
      a.clearMotion()
      a.spec={model:a.spec.model}
    }
  })
  refreshCast()
}
on('detach',()=>detach($('target').value))
on('demo',()=>applyFiles('model',[null]))
on('save',()=>task(async()=>{await saveSet(specs());notify('端末に保存しました')}))
on('load',()=>task(async()=>replace(await loadSet())))
on('forget',()=>task(async()=>{await forgetSet();notify('保存セットを削除しました')}))

function labels(){
  height=+$('height').value/100
  $('seatLabel').value=+$('seatCm').value?$('seatCm').value+' cm':'体格に合わせる'
  for(const [key,unit] of Object.entries({height:' cm',yaw:'°',lift:' cm',speed:' 倍',gap:' 身長分'}))
    $(key+'Label').value=$(key).value+unit
}
for(const id of ['height','yaw','speed','lift','gap','seatCm']) $(id).oninput=labels
document.querySelectorAll('[data-size]').forEach(b=>b.onclick=()=>{$('height').value=b.dataset.size;labels()})
labels()
function home(){
  companion='off';approachFor=null;syncCompanion()
  heading=baseYaw
  group.position.set(0,0,0)
  $('yaw').value=0
  $('lift').value=0
  travel=0
  labels()
}
on('home',home)
on('sitHere',()=>{sheet.close();requestSeat=false;change('sit')})
on('stand',()=>{sheet.close();stopCompanion();change('idle')})
on('seat',()=>{
  sheet.close()
  setPreview(false)
  requestSeat=true
  notify('座面の中央をタップしてください')
})
function setPreview(value){
  companion='off';approachFor=null;syncCompanion()
  if(preview&&!value){lastFrameAt=0;frame=null}
  preview=value||!native
  canvas.classList.toggle('preview',preview)
  $('preview').textContent=preview?'ARに戻る':'試写'
  $('reticle').hidden=preview
  $('place').textContent=preview?'原点':'配置'
  pauseAR(false)
}
function place(x,y){
  if(preview){home();return}
  if(frame?.tracking!=='normal'||!lastFrameAt||performance.now()-lastFrameAt>1800)return notify('床や机を映し、追跡が正常になるまでお待ちください')
  pending={seat:requestSeat,started:performance.now(),prior:frame.placement,floor:!seatAnchor?frame.anchor?.[13]:undefined}
  send({type:'place',x,y,estimated:$('estimated').checked})
}
on('place',()=>place(.5,.5))
on('preview',()=>{if(!recording)setPreview(!preview)})
on('reset',()=>{
  sheet.close()
  frame=pending=null
  baseYaw=0
  seatAnchor=false
  $('seatCm').value=0
  requestSeat=false
  home()
  setPreview(false)
  send({type:'reset'})
})
function onFrame(data){
  if(preview||busy)return
  if(!validFrame(data)){lastFrameAt=0;clearInput();return}
  lastFrameAt=performance.now()
  frame=data
  if(pending&&lastFrameAt-pending.started>1800)pending=null
  if(frame.anchor&&pending&&frame.placement!==pending.prior){
    const inv=new T.Matrix4().fromArray(frame.view).invert().elements
    baseYaw=Math.atan2(inv[12]-frame.anchor[12],inv[14]-frame.anchor[14])
    home()
    seatAnchor=pending.seat
    const measured=Math.round((frame.anchor[13]-pending.floor)*100)
    if(seatAnchor&&measured>4&&measured<=120){
      $('seatCm').value=measured
      notify('床から座面まで約'+measured+' cm。「調整」で変更できます')
    }
    labels()
    if(pending.seat)change('sit')
    else if(requestSeat||action==='sit')change('idle')
    pending=null
    requestSeat=false
  }
}
function onEvent(data){
  if(data.message&&!data.recording&&!data.goggles)notify(data.message)
  if(data.preview!=null)setPreview(data.preview)
  if(data.goggles!=null){
    split=!!data.goggles
    if(split&&companion==='follow')stopCompanion()
    hud.hidden=split||recording
    if(!split&&data.message)notify(data.message)
  }
  if(data.recording!=null){
    recording=data.recording
    $('rec').hidden=!recording
    $('video').textContent=recording?'停止':'録画'
    $('video').classList.toggle('record',recording)
    hud.hidden=recording||split
  }
}
function syncCompanion(){
  $('companionStatus').textContent=companion==='off'?'停止':companion==='approach'?'近づく':'並んで歩く'
  $('gaze').checked=lookAtUser
}
function stopCompanion(){
  companion='off';approachFor=null
  if(['walk','run','kiss','pat'].includes(action))change('idle')
  syncCompanion()
}
function startCompanion(mode,after=null){
  if(cast.length!==1||preview||!frame?.anchor||!lastFrameAt||frame.tracking!=='normal'||performance.now()-lastFrameAt>1800||seatAnchor){
    return notify('ARで1人を床に配置し、追跡が正常な状態でお試しください')
  }
  if(mode==='follow'&&split)return notify('ゴーグル中は着席して使用してください')
  companion=mode;approachFor=after;lookAtUser=true;change('idle');syncCompanion()
}
$('gaze').onchange=()=>{lookAtUser=$('gaze').checked}
on('approach',()=>{sheet.close();startCompanion('approach')})
on('follow',()=>{sheet.close();startCompanion('follow')})
on('companionStop',()=>{sheet.close();stopCompanion()})
$('gesture').onchange=()=>gesture=$('gesture').value
on('nearGesture',()=>{sheet.close();startCompanion('approach',gesture)})
function controller(data){
  if(data.connected===false){pad.x=pad.y=0;pad.connected=false;return}
  pad.connected=true
  if(busy||document.hidden||recording||sheet.open)return clearInput()
  if(Number.isFinite(data.x)&&Number.isFinite(data.y)){
    pad.at=performance.now()
    pad.x=T.MathUtils.clamp(data.x,-1,1);pad.y=T.MathUtils.clamp(data.y,-1,1)
  }
  switch(data.button){
    case 'south':change('jump');break
    case 'east':stopCompanion();change('idle');break
    case 'west':gesture=gesture==='kiss'?'pat':'kiss';$('gesture').value=gesture;notify(actions[gesture]);break
    case 'north':startCompanion('approach',gesture);break
    case 'left':lookAtUser=!lookAtUser;syncCompanion();break
    case 'right':startCompanion('approach');break
    case 'menu':if(split)goggles(false);else hud.hidden=!hud.hidden;break
  }
}
window.MW={frame:onFrame,event:onEvent,native,send,controller}
on('clean',()=>{hud.hidden=true;notify('タップで操作を再表示',1400)})
on('goggles',()=>show('safety'))
function goggles(enabled){
  if(companion==='follow')stopCompanion()
  split=enabled
  stick.x=stick.y=0
  hud.hidden=enabled||recording
  $('toast').hidden=true
  send({type:'goggles',enabled})
}
on('enter',()=>{
  sheet.close()
  if(innerWidth<innerHeight)return notify('端末を横向きにしてください')
  if(preview&&native||recording)return notify('AR表示で録画を停止してからお試しください')
  if(native&&(!frame?.anchor||!lastFrameAt||frame.tracking!=='normal'||performance.now()-lastFrameAt>1800))
    return notify('先にARでキャラクターを配置し、追跡が正常になってから開始してください')
  goggles(true)
})
canvas.onclick=e=>{
  if(split){goggles(false);return}
  if(hud.hidden){hud.hidden=false;return}
  if(!recording&&!preview)place(e.clientX/innerWidth,e.clientY/innerHeight)
}
on('video',()=>{
  if(preview)return notify('AR表示に戻ってください')
  if(!recording)return show('consent')
  send({type:'video',enabled:false})
})
on('consentStart',()=>{
  sheet.close()
  $('toast').hidden=true
  send({type:'video',enabled:true})
})
on('rec',()=>send({type:'video',enabled:false}))
on('photo',()=>{
  if(preview||recording)return notify('AR表示で録画停止中に撮影できます')
  hud.hidden=$('toast').hidden=true
  try{
    draw()
    send({type:'photo',...(apple?{overlay:canvas.toDataURL('image/png')}:{})})
  }catch{notify('撮影できませんでした')}
  setTimeout(()=>hud.hidden=false,600)
})

let width=0,heightPx=0,dpr=0
function resize(){
  const target=$('lite').checked ? 0.8 : Math.min(2,devicePixelRatio)
  if(width===innerWidth&&heightPx===innerHeight&&dpr===target)return
  width=innerWidth;heightPx=innerHeight;dpr=target
  renderer.setPixelRatio(dpr)
  renderer.setSize(width,heightPx,false)
  camera.aspect=(split?width/2:width)/heightPx
}
function positionCamera(){
  camera.matrixAutoUpdate=preview
  camera.aspect=(split?width/2:width)/heightPx
  // Do not overlay a full-screen projection on a half-screen camera (or vice versa).
  world.visible=preview||!!(frame?.anchor&&lastFrameAt&&performance.now()-lastFrameAt<1800&&!!frame.goggles===split)
  if(preview){
    camera.updateProjectionMatrix()
    const span=($('formation').value==='rows'?Math.ceil(cast.length/2):cast.length)
    const distance=height*Math.max(2.45,(1.15+(span-1)*+$('gap').value)*1.55/camera.aspect)
    camera.position.set(0,height*.81,distance)
    camera.lookAt(0,height*.5,0)
    world.position.set(0,0,0)
  }else if(frame){
    camera.projectionMatrix.fromArray(frame.projection)
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    camera.matrix.fromArray(frame.view).invert()
    camera.matrixWorldNeedsUpdate=true
    if(frame.anchor)world.position.fromArray(frame.anchor,12)
  }
  camera.updateMatrixWorld(true)
}
function update(dt){
  const view=camera.matrixWorld.elements
  const yaw=T.MathUtils.degToRad(+$('yaw').value)
  if(sheet.open||recording)clearInput()
  const activePad=pad.connected&&pad.at>0&&performance.now()-pad.at<800&&!sheet.open
  const touch=Math.hypot(stick.x,stick.y)>.12
  const x=touch?stick.x:activePad?pad.x:0,y=touch?stick.y:activePad?pad.y:0
  const valid=preview||!!(lastFrameAt&&frame?.anchor&&!!frame.goggles===split&&frame.tracking==='normal'&&performance.now()-lastFrameAt<900)
  if(!valid)clearInput()
  const walk=valid?stride(x,y,Math.atan2(view[8],view[10])+yaw,run,height,dt):null
  if(walk&&companion!=='off'){companion='off';approachFor=null;syncCompanion()}
  if(!valid&&companion!=='off')stopCompanion()
  if(companion==='follow'&&split)stopCompanion()
  if(companion!=='off'&&valid&&!preview&&!walk&&cast.length===1){
    const px=view[12]-world.position.x,pz=view[14]-world.position.z
    const dx=px-group.position.x,dz=pz-group.position.z
    const gap=Math.max(.7,Math.min(1.6,height*.65))
    const dist=Math.hypot(dx,dz)
    const tx=companion==='follow'?px+view[0]*gap+view[8]*gap*.35:px
    const tz=companion==='follow'?pz+view[2]*gap+view[10]*gap*.35:pz
    const vx=tx-group.position.x,vz=tz-group.position.z,len=Math.hypot(vx,vz)
    const step=Math.min(Math.max(0,len-(companion==='approach'?gap:.18)),dt*Math.min(.8,height*.52))
    if(step>.00001&&dist>gap*.8){
      if(action!=='walk')change('walk')
      heading=Math.atan2(vx,vz)-yaw
      travel+=step/height;group.position.x+=vx/len*step;group.position.z+=vz/len*step
    }else{
      if(action==='walk')change('idle')
      if(dist>.02)heading=Math.atan2(dx,dz)-yaw
      if(companion==='approach'){
        const next=approachFor;companion='off';approachFor=null;syncCompanion()
        if(next)change(next)
      }
    }
  }
  if(walk&&action!=='jump'){
    const desired=run?'run':'walk'
    if(action!==desired||!playing)change(desired)
    heading=walk.heading-yaw
    travel+=walk.distance
    group.position.x+=walk.x
    group.position.z+=walk.z
  }else if((companion==='off'&&(action==='walk'||action==='run'))||(action==='jump'&&time>=.94)||(['kiss','pat'].includes(action)&&time>=2.6))change('idle')
  if(sheet.open&&duration()&&!$('moves').hidden)showTime()
  if(playing){
    const state=advance(time,dt,1,duration(),$('loop').checked)
    time=state.time
    if(!state.playing)setPlay(false)
  }
  group.rotation.y=heading+T.MathUtils.degToRad(+$('yaw').value)
  const seat=+$('seatCm').value/100
  const floorOffset=seatAnchor?(seat||height*cast[0].driver.seatHeight):0
  group.position.y=+$('lift').value/100-floorOffset
  ring.scale.setScalar(height)
  const ai=action==='ai'?sampleStudio(clip,time,$('translate').checked):null
  const formation=$('formation').value
  const physics=$('physics').checked
  group.updateWorldMatrix(true,false)
  for(const [i,a] of cast.entries()){
    const [x,z]=lane(i,cast.length,formation,+$('gap').value)
    a.root.scale.setScalar(height)
    a.root.position.set(x*height,0,z*height)
    const external=action==='external'&&!!a.spec.motion
    const preset=$('idleStyle').value
    const style=preset==='auto'?i%6:+preset
    const gaze=lookAtUser&&valid&&['idle','kiss','pat','walk','sit'].includes(action)?a.root.worldToLocal(new T.Vector3(view[12],view[13],view[14])):null
    if(!external)a.driver.pose({action:action==='external'?'idle':action,time:action==='idle'?time+i*.83:time,dt,distance:travel,ai,style,gaze,seat:(seat||floorOffset)/height})
    a.update(dt,external?Math.min(time,a.duration):time,formation!=='original',physics,external)
  }
}
function draw(){
  ring.visible=!hud.hidden&&!recording&&!seatAnchor
  renderer.clear()
  if(split){
    for(let i=0;i<2;i++){
      const eye=Math.floor(width/2)
      renderer.setViewport(i===0?0:width-eye,0,eye,heightPx)
      renderer.render(scene,camera)
    }
  }else{
    renderer.setViewport(0,0,width,heightPx)
    renderer.render(scene,camera)
  }
}
function diagnostics(now){
  const tracking=!frame||!lastFrameAt?'準備中':now-lastFrameAt>1800?'追跡中断':frame.tracking==='normal'?'正常':frame.tracking
  $('tracking').textContent=preview?'試写 · '+cast.length+'人':tracking+' · '+(frame?.anchor?'固定済み':'未配置')
  $('stats').textContent=[
    preview?'試写中':frame?.info,
    pad.connected&&performance.now()-pad.at<800?'コントローラー接続中':'コントローラー未入力',
    fps+' fps  動作 '+(elapsed/frames).toFixed(1)+' ms / フレーム',
    '頂点・画像の概算 '+Math.ceil(cast.reduce((n,a)=>n+a.bytes,0)/1048576)+' MiB\n描画 '+renderer.info.memory.geometries+' 形状 / '+renderer.info.memory.textures+' 画像',
    ...cast.map((a,i)=>(i+1)+'  '+(a.report||'標準キャラ')+'  脚 '+a.driver.legs+' / 腕 '+a.driver.arms)
  ].join('\n')
}
function tick(now){
  requestAnimationFrame(tick)
  if(busy||document.hidden||!cast.length)return
  if(split&&(innerWidth<=innerHeight||preview&&native||recording))goggles(false)
  if($('lite').checked&&now-previous<31)return
  const dt=previous&&playing?Math.min(.1,(now-previous)/1000)*+$('speed').value:0
  previous=now
  resize()
  positionCamera()
  const t=performance.now()
  try{update(dt)}catch(error){
    console.error(error)
    $('physics').checked=false
    change('idle')
    notify('再生を中止しました。'+error.message)
  }
  elapsed+=performance.now()-t
  draw()
  frames++
  if(now-perfStart>500){
    fps=Math.round(1000*frames/(now-perfStart))
    diagnostics(now)
    elapsed=frames=0;perfStart=now
  }
}
canvas.addEventListener('webglcontextlost',e=>{
  e.preventDefault()
  $('lite').checked=true
  $('physics').checked=false
  notify('描画メモリ不足。人数を減らしてください。',7000)
})
async function start(){
  await replace([{}])
  $('preview').hidden=!native
  setPreview(!native)
  send({type:'ready'})
  requestAnimationFrame(tick)
}
start().catch(e=>{notify(e.message,30000);console.error(e)})
