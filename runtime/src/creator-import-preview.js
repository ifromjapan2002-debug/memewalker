// Preview a locally exported GLB/VRM without an upload or provider account.
// The shared asset loader rejects external URLs in the model.
import * as T from 'three'
import {loadModel} from './assets.js'
import {createDriver} from './motion.js'
import {guardCast,modelBytes} from './memory.js'

export async function openLocalModelPreview(file,{onClose}={}){
  if(!/\.(glb|vrm)$/i.test(file?.name||'')||file.size>80*1024**2)throw Error('80 MB以下のGLBまたはVRMを選んでください。')
  const actor=await loadModel(file)
  let renderer,dialog,observe,tick
  try{
    guardCast(modelBytes(actor.root))
    dialog=document.createElement('dialog')
    dialog.className='local-model-preview'
    dialog.setAttribute('aria-label','外部3Dモデルの試写')
    dialog.innerHTML='<form method="dialog"><button>閉じる</button><strong>外部モデルの試写</strong></form><canvas aria-label="3Dモデル。回転は下のスライダーで調整できます"></canvas><div class="import-controls"><label>回転 <input type="range" min="-180" max="180" value="0" data-yaw></label><label>拡大 <input type="range" min="75" max="240" value="100" data-zoom></label><label>動作 <select><option value="idle">待機</option><option value="walk">歩く</option><option value="sit">座る</option><option value="dance">ダンス</option></select></label></div><p role="status"></p>'
    document.body.append(dialog)
    const canvas=dialog.querySelector('canvas'),status=dialog.querySelector('[role=status]')
    const pose=dialog.querySelector('select'),yaw=dialog.querySelector('[data-yaw]'),zoom=dialog.querySelector('[data-zoom]')
    const driver=actor.vrm?createDriver(actor):null
    pose.disabled=!driver
    status.textContent=driver?'VRM：対応する骨格で動作を試せます。':'GLB：形・素材の確認用。歩行や着せ替えには、別途対応した骨格とパーツが必要です。'
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(31,1,.01,45)
    scene.background=new T.Color('#dcecf1')
    scene.add(actor.root,new T.HemisphereLight(0xfffcf5,0x7a8ca5,2.05))
    const key=new T.DirectionalLight(0xfff5ed,2);key.position.set(-2,4,3);scene.add(key)
    const bbox=new T.Box3().setFromObject(actor.root),span=bbox.getSize(new T.Vector3())
    const extent=Math.max(1,span.x,span.z)
    renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'low-power'})
    renderer.setPixelRatio(Math.min(2,devicePixelRatio||1))
    const resize=()=>{
      const w=canvas.clientWidth,h=canvas.clientHeight
      if(!w||!h)return
      camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h,false)
    }
    dialog.showModal()
    resize()
    observe=new ResizeObserver(resize);observe.observe(canvas)
    let start,prev
    const frame=now=>{
      start??=now;prev??=now
      const time=(now-start)/1000,dt=Math.min(.05,(now-prev)/1000)
      prev=now
      if(driver){
        driver.pose({action:pose.value,time,dt,distance:time*.7})
        actor.update(dt,time,false,true,false)
      }
      const angle=Number(yaw.value)*Math.PI/180
      const d=extent*2.43/(Number(zoom.value)/100)*Math.max(1,.74/camera.aspect)
      camera.position.set(d*Math.sin(angle),.63,d*Math.cos(angle));camera.lookAt(0,.5,0)
      renderer.render(scene,camera);tick=requestAnimationFrame(frame)
    }
    tick=requestAnimationFrame(frame)
    return await new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}))
  }finally{
    cancelAnimationFrame(tick)
    observe?.disconnect()
    actor.dispose()
    renderer?.dispose()
    renderer?.forceContextLoss()
    dialog?.remove()
    onClose?.()
  }
}
