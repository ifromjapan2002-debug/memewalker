import {floorHit} from './spatial.js'
import {chooseChair} from './social.js'

const $=id=>document.getElementById(id)
const names={seat:'座面',floor:'床',table:'机',wall:'壁',obstacle:'家具'}
const defaults={floor:[300,300,0],seat:[95,53,45],table:[100,65,72],wall:[140,10,180],obstacle:[60,50,90]}
const limits={w:['幅',5,800],d:['奥行き',5,800],h:['高さ',1,350],yaw:['向き',-180,180]}

export function furniture({room,camera,context,notify,reset,seat}){
  const sheet=$('sheet')
  let marking=false
  for(const [k,[title,min,max]] of Object.entries(limits)){
    const label=document.createElement('label')
    label.textContent=title
    const out=document.createElement('output')
    const input=document.createElement('input')
    input.id='box-'+k
    Object.assign(input,{type:'range',min,max})
    input.oninput=()=>{out.value=input.value+(k==='yaw'?'°':' cm')}
    label.append(out,input)
    $('measurements').append(label)
  }
  function sizes(){
    const type=$('shape').value
    const factor=context().height/1.65
    const values=defaults[type]
    for(const [i,k] of ['w','d','h','yaw'].entries()){
      const input=$('box-'+k)
      input.parentElement.hidden=k==='h'&&type==='floor'
      input.value=i===3?0:Math.round(values[i]*(type==='floor'?Math.max(.45,factor):factor))
      input.oninput()
    }
  }
  $('shape').onchange=sizes
  const chairs=()=>room.manual.filter(b=>b.kind==='seat')
  function sync(){
    const n=room.manual.length
    const selected=$('cushion').value
    $('cushion').replaceChildren(...chairs().map((b,i)=>new Option((i+1)+'番・高さ '+Math.round(b.h*100)+' cm',i)))
    if(!chairs().length)$('cushion').add(new Option('未登録',''))
    else if(selected&&+selected<chairs().length)$('cushion').value=selected
    $('roomInfo').textContent=n?'登録済み '+n+'件　'+room.manual.map(b=>names[b.kind]).join('・'):'床や座面を追加してください'
    $('undoMark').disabled=$('eraseMarks').disabled=!n
    $('place').textContent=marking?'取消':context().preview?'原点':'配置'
  }
  function cancel(){
    marking=false
    sync()
  }
  function ready(){
    const c=context()
    if(!c.valid||c.seatAnchor||c.selfie||c.split||c.recording){
      sheet.close()
      notify('通常のARで床に配置するか、試写でお試しください')
      return false
    }
    return true
  }
  function put(u,v){
    cancel()
    if(!ready())return
    if(room.manual.length>=24)return notify('登録上限です。不要な範囲を消してください')
    const {origin,actors,role,user}=context()
    const kind=$('shape').value
    const cm=k=>+$('box-'+k).value/100
    const h=kind==='floor'?0:cm('h')
    const hit=u==null?actors[role]:floorHit(camera,origin,u,v,h)
    if(!hit)return notify('上面が見えるようにカメラを下に向けて再指定してください')
    const {x,z}=hit
    const yaw=Math.atan2(user.x-x,user.z-z)+(+$('box-yaw').value)*Math.PI/180
    room.manual.push({x,y:0,z,w:cm('w'),d:cm('d'),h,yaw,kind,manual:true})
    if(kind==='seat')$('cushion').value=''
    $('guides').checked=true
    sync()
    if(kind==='seat')$('cushion').value=String(chairs().length-1)
    notify(names[kind]+'を登録しました')
  }
  $('mark').onclick=()=>{
    if(!ready())return
    sheet.close()
    marking=true
    sync()
    notify($('shape').value==='floor'?'床の中央をタップ':'家具の上面の中央をタップ')
  }
  $('atFeet').onclick=()=>{sheet.close();put()}
  function remove(last){
    if(last)room.manual.pop()
    else room.manual.length=0
    reset()
    cancel()
  }
  $('undoMark').onclick=()=>remove(true)
  $('eraseMarks').onclick=()=>remove(false)
  $('sitPartner').onclick=()=>{
    if(!ready())return
    const env=context()
    const point=chooseChair(env.actors[env.role],chairs(),$('side').value,+$('cushion').value,env)
    if(!point){
      $('roomInfo').textContent='空いている座面がありません。高さ・奥行き・向きと周囲の空間を確認してください。'
      return
    }
    sheet.close()
    seat(env.role,point)
  }
  $('unseat').onclick=()=>{
    const {role}=context()
    seat(role,null)
    sheet.close()
  }
  return {sync,cancel,put,sizes,get marking(){return marking}}
}
