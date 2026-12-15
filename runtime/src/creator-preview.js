import * as T from 'three'
import {avatarFile,features,expressions} from './creator-model.js'
import {loadModel} from './assets.js'
import {createDriver} from './motion.js'

// Use the same loader, normalised humanoid, procedural driver and VRM spring
// simulation as the AR cast. Only the camera, lights and playback are local.
export function preview(root,report){
  const el=id=>root.getElementById(id)
  const canvas=el('portrait')
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power'})
  const scene=new T.Scene()
  const camera=new T.OrthographicCamera(-.5,.5,.5,-.5,.01,9)
  const key=new T.DirectionalLight(0xfffaed,2.2),rim=new T.DirectionalLight(0xe3ebff,2.4)
  const fill=new T.HemisphereLight(0xfffaff,0xffe3d0,1.7)
  key.position.set(-2,4,5)
  rim.position.set(2.2,2,-3)
  scene.add(key,rim,fill)
  const ground=new T.Mesh(new T.CircleGeometry(.235,48),new T.MeshBasicMaterial({
    color:0x315a65,transparent:true,opacity:.13,depthWrite:false
  }))
  ground.rotation.x=-Math.PI/2
  ground.position.y=-.002
  scene.add(ground)
  let yaw=-.14,pitch=.056,zoom=1,focus=.505,showScale=false
  const points=new Map()
  const span=()=>{
    const [a,b]=[...points.values()]
    return b?Math.hypot(a.x-b.x,a.y-b.y):0
  }
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId)
    points.set(e.pointerId,{x:e.clientX,y:e.clientY})
  }
  canvas.onpointermove=e=>{
    const point=points.get(e.pointerId)
    if(!point)return
    const old=span()
    if(points.size===1){
      yaw-=(e.clientX-point.x)*.012
      pitch=T.MathUtils.clamp(pitch+(e.clientY-point.y)*.006,-.53,.65)
    }
    point.x=e.clientX;point.y=e.clientY
    if(old)changeZoom(zoom*span()/old)
  }
  canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=e=>points.delete(e.pointerId)
  function changeZoom(value){
    zoom=T.MathUtils.clamp(value,.72,4.1)
    el('zoom').value=zoom
  }
  const frameView=(close,scale=false)=>{
    showScale=scale
    changeZoom(close?Math.min(3.7,(current?.heads||4.8)*.67):1)
    focus=close?.88:.505
    pitch=close?.01:.056
    yaw=0
  }
  el('full').onclick=()=>frameView(false)
  el('closeup').onclick=()=>frameView(true)
  el('zoom').oninput=e=>changeZoom(+e.target.value)
  canvas.onwheel=e=>{e.preventDefault();changeZoom(zoom*Math.exp(-e.deltaY*.0013))}
  el('lighting').onchange=e=>{
    const [color,ambient,back]=[[0xfffaed,0xfffaff,0xe3ebff],[0xffd2aa,0xffebe1,0xffbb77],
      [0xc1ccff,0xa4caff,0xffb6e4]][+e.target.value]
    key.color.setHex(color);fill.color.setHex(ambient);rim.color.setHex(back)
    el('stage').dataset.light=e.target.value
  }

  let frame=0,last=0,elapsed=0,actor,driver,face,current,mountedKey,distance=0
  let pending,timer=0,loading=false,closed=false,layout
  const geometryKey=d=>JSON.stringify(Object.entries(d).filter(([k])=>d.assetBase===1?['assetBase','height','width','hair','iris','jacketColor','trim'].includes(k):!features.includes(k)&&k!=='height'))
  function shape(){
    if(current.assetBase===1||!face?.morphTargetDictionary)return
    for(const key of features){const i=face.morphTargetDictionary[key];if(i!==undefined)face.morphTargetInfluences[i]=current[key]/100}
  }
  async function rebuild(){
    timer=0
    if(closed||loading||!pending)return
    const {key,d}=pending
    loading=true
    let next
    try{
      next=await loadModel(avatarFile(d))
      if(closed||pending?.key!==key)return
      const motion=createDriver(next)
      const surface=next.root.getObjectByName('Face')
      actor?.dispose()
      actor=next;driver=motion;face=surface
      mountedKey=key
      scene.add(actor.root)
      shape()
      next=null
      el('apply').disabled=false
    }catch(error){if(!closed&&pending?.key===key)report('プレビューを更新できません。'+error.message)}
    finally{
      next?.dispose()
      loading=false
      if(pending?.key===key)pending=null
      if(!closed&&pending)timer=setTimeout(rebuild,20)
      else el('progress').hidden=true
    }
  }
  function update(style){
    current=style
    const key=geometryKey(style)
    clearTimeout(timer)
    if(mountedKey===key){
      pending=null
      shape()
      el('apply').disabled=false
      el('progress').hidden=true
      return
    }
    el('apply').disabled=true
    el('progress').hidden=false
    pending={key,d:style}
    // Rebuild only once per burst of body changes. Facial edits above
    // modify live morph weights and never require reloading the meshes.
    if(!loading)timer=setTimeout(rebuild,actor?65:0)
  }
  function tick(now){
    if(closed)return
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(w&&h&&actor){
      const dt=Math.max(0,Math.min((now-last)*.001,.045))
      last=now;elapsed+=dt
      const rect=w+'x'+h
      if(rect!==layout){
        renderer.setPixelRatio(Math.min(2,devicePixelRatio||1))
        renderer.setSize(w,h,false)
        layout=rect
      }
      const action=el('pose').value,expression=el('emotion').value
      if(action==='walk'||action==='run')distance+=dt*(action==='run'?1.65:.70)
      driver.pose({action,time:elapsed,dt,distance})
      for(const k of expressions){
        if(k==='blink'&&expression!==k)continue
        actor.vrm.expressionManager.setValue(k,expression===k?1:0)
      }
      actor.update(dt,elapsed,false,true,false)
      const aspect=w/h
      // In the body panel, fix the visible floor-to-ceiling distance so that
      // height changes visibly while the feet stay planted.
      const fit=showScale?210/current.height:1
      const half=Math.max(.568,.32/aspect)*fit/zoom
      camera.left=-half*aspect;camera.right=half*aspect
      camera.top=half;camera.bottom=-half
      camera.updateProjectionMatrix()
      const center=focus>.7?1-.53/current.heads+actor.body.position.y:focus*fit
      camera.position.set(3*Math.sin(yaw)*Math.cos(pitch),center+3*Math.sin(pitch),3*Math.cos(yaw)*Math.cos(pitch))
      camera.lookAt(0,center,0)
      renderer.render(scene,camera)
    }
    frame=requestAnimationFrame(tick)
  }
  frame=requestAnimationFrame(tick)
  return {
    update,frameView,
    dispose(){
      closed=true
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      actor?.dispose()
      ground.geometry.dispose();ground.material.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }
}
