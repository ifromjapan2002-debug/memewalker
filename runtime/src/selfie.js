import {detector} from './studio-video.js'
import {measurePose} from './studio-pose.js'

export function gestureOf(points){
  if(!points)return null
  const raised=(w,s)=>points[w]?.visibility>.6&&points[s]?.visibility>.6&&points[w].y>points[s].y+.06
  const left=raised(15,11),right=raised(16,12)
  if(left&&right)return 'cheer'
  if(left||right)return 'wave'
  const a=points[15],b=points[16]
  if(a?.visibility>.6&&b?.visibility>.6&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<.13&&
      a.y>points[11].y-.26)return 'clap'
  return null
}

// Native provides small JPEG samples of the mirrored preview only on opt-in.
// Keep one image in flight and never feed a late result to a new session.
export function livePose(failure){
  let session,latest,react,lastGesture=0,lastSeen=0,pending,count
  function stop(){
    if(session){
      session.control.abort()
      session.model?.close()
      session=null
    }
    latest=react=pending=null
    count=lastSeen=lastGesture=0
  }
  function start(){
    stop()
    session={control:new AbortController(),working:false}
  }
  async function push(jpeg){
    const s=session
    if(!s||s.working||typeof jpeg!=='string'||jpeg.length>800000||document.hidden)return
    s.working=true
    try{
      if(!s.model){
        const model=await detector(s.control.signal)
        if(s!==session){model.close();return}
        s.model=model
      }
      const input=new Image()
      input.src='data:image/jpeg;base64,'+jpeg
      await input.decode()
      if(s!==session||document.hidden)return
      const now=performance.now()
      const result=s.model.detectForVideo(input,now)
      const pose=measurePose(result,input.width/input.height)
      if(!pose){count=0;return}
      if(latest&&now-lastSeen<500)for(const [i,p] of pose.landmarks.entries()){
        const old=latest.landmarks[i]
        if(p.visibility>.55&&old.visibility>.55)for(const k of ['x','y','z'])p[k]=p[k]*.6+old[k]*.4
      }
      latest={landmarks:pose.landmarks,root:{x:0,y:0,z:0}}
      lastSeen=now
      const next=gestureOf(pose.landmarks)
      count=next===pending?count+1:1
      pending=next
      if(next&&count>=2&&(!lastGesture||now-lastGesture>3000)){
        lastGesture=now
        react=next
      }
    }catch(error){
      if(session===s){stop();failure(error)}
    }finally{s.working=false}
  }
  function sample(mode,now=performance.now()){
    if(mode==='off'||!session||!latest||now-lastSeen>650)return null
    if(mode==='mirror')return {action:'ai',ai:latest}
    if(react&&now-lastGesture<1900)return {action:react,time:(now-lastGesture)/1000,expression:'happy'}
    return {action:'idle'}
  }
  return {start,stop,push,sample}
}
