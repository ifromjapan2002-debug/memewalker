import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import { measurePose, compilePose, studioFPS, maxSeconds } from './studio-pose.js'

// Both WKWebView and Android WebView can serve local script tags. This also
// works when a custom scheme forbids fetch() or streaming wasm compilation.
async function loadBytes(name) {
  let result, offset=0
  self.__mwBinary = value => {
    if (typeof value === 'number') { result = new Uint8Array(value); return }
    const raw = atob(value)
    for (let i=0; i<raw.length; ++i) result[offset++] = raw.charCodeAt(i)
  }
  const script = document.createElement('script')
  try {
    await new Promise((resolve,reject)=>{
      script.onload = resolve
      script.onerror = ()=>reject(Error('同梱のAIデータを開けません。アプリを再インストールしてください。'))
      script.src = new URL('./studio/'+name+'.bytes.js',document.baseURI).href
      document.head.append(script)
    })
    if (!result || result.length!==offset) throw Error('AIデータが破損しています。')
    return result
  } finally {
    script.remove()
    delete self.__mwBinary
  }
}

// Local binary boot uses globals. Serialise startup if a front-camera
// session is being closed while the video editor starts.
let startup=Promise.resolve()
export function detector(signal){
  const job=startup.then(()=>startDetector(signal))
  startup=job.then(()=>{},()=>{})
  return job
}
async function startDetector(signal){
  signal.throwIfAborted()
  const files = await FilesetResolver.forVisionTasks(new URL('./studio',document.baseURI).href)
  const name = files.wasmBinaryPath.split('/').pop().replace('.wasm','')
  const modelAssetBuffer = await loadBytes('pose')
  signal.throwIfAborted()
  const wasmBinary = await loadBytes(name)
  signal.throwIfAborted()
  // Emscripten Module is an input to the pinned loader only during startup.
  const previous = self.Module
  self.Module = {wasmBinary}
  try {
    return await PoseLandmarker.createFromOptions(files, {
      baseOptions:{modelAssetBuffer, delegate:'CPU'},
      runningMode:'VIDEO', numPoses:1, outputSegmentationMasks:false
    })
  } finally { self.Module = previous }
}

function mediaEvent(video,event,signal) {
  return new Promise((resolve,reject)=>{
    const success=()=>finish(resolve)
    const cancel=()=>finish(reject,signal.reason)
    const failure=()=>finish(reject,Error('動画をデコードできません。短いH.264のMP4で再試行してください。'))
    const timeout=setTimeout(failure,15000)
    function finish(done,arg) {
      clearTimeout(timeout)
      video.removeEventListener(event,success)
      video.removeEventListener('error',failure)
      signal.removeEventListener('abort',cancel)
      done(arg)
    }
    video.addEventListener(event,success)
    video.addEventListener('error',failure)
    signal.addEventListener('abort',cancel,{once:true})
  })
}

export async function extractVideo(file, signal, progress) {
  if (!file || !file.size || file.size > 300*1024*1024) throw Error('300 MB以内の動画を選択してください。')
  const video = document.createElement('video')
  video.muted=true
  video.playsInline=true
  video.preload='auto'
  const url = URL.createObjectURL(file)
  let landmarker
  try {
    const ready = mediaEvent(video, 'loadeddata', signal)
    video.src=url
    video.load()
    await ready
    const {duration,videoWidth:w,videoHeight:h} = video
    if (!Number.isFinite(duration) || duration<.5 || duration>maxSeconds || !w || !h) throw Error('0.5〜60秒の動画を選択してください。')
    const input = document.createElement('canvas')
    const scale = Math.min(1,720/Math.max(w,h))
    input.width = Math.round(w*scale)
    input.height = Math.round(h*scale)
    const ctx = input.getContext('2d',{alpha:false})
    const frames = []
    const count = Math.ceil(duration*studioFPS)
    progress(0,count,null)
    landmarker = await detector(signal)
    for(let i=0; i<count; ++i) {
      signal.throwIfAborted()
      if(i>0) {
        const ready = mediaEvent(video,'seeked',signal)
        video.currentTime = i/studioFPS
        await ready
      }
      ctx.drawImage(video,0,0,input.width,input.height)
      const result = landmarker.detectForVideo(input,Math.round(i*1000/studioFPS))
      const estimate = measurePose(result,w/h)
      frames.push(estimate)
      progress(i+1,count,estimate)
      if(i%4===0) await new Promise(resolve=>setTimeout(resolve,0))
    }
    return compilePose(frames,duration)
  } finally {
    URL.revokeObjectURL(url)
    video.removeAttribute('src')
    video.load()
    landmarker?.close()
  }
}
