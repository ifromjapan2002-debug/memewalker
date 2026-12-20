import {extractVideo} from './studio-video.js'
import {sampleStudio,validatePose,qualityWarning} from './studio-pose.js'
import {encodeVRMA} from './studio-vrma.js'
export {sampleStudio}

const maxBytes = 5_000_000
const edges = [[0,11],[0,12],[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],
  [23,25],[25,27],[27,31],[24,26],[26,28],[28,32]]

function draw(canvas,pose) {
  const ctx = canvas.getContext('2d')
  ctx.fillStyle='#091827'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  if (!pose) return
  const joints=pose.landmarks
  const x = p=>canvas.width/2 + p.x*128
  const y = p=>canvas.height/2 - p.y*128
  ctx.lineCap='round'
  ctx.lineWidth=5
  for (const [a,b] of edges) {
    ctx.strokeStyle = Math.min(joints[a].visibility,joints[b].visibility)<.4 ? '#b7794c' : b%2 ? '#70f5d4' : '#a7c5ff'
    ctx.beginPath()
    ctx.moveTo(x(joints[a]),y(joints[a]))
    ctx.lineTo(x(joints[b]),y(joints[b]))
    ctx.stroke()
  }
  ctx.fillStyle='white'
  ctx.beginPath()
  ctx.arc(x(joints[0]),y(joints[0]),11,0,Math.PI*2)
  ctx.fill()
}

// A clip is a local recording of body landmarks. Store only on explicit
// request, never persist the original video or its audio, path or filename.
async function library(method,...args) {
  const db = await new Promise((resolve,reject)=>{
    const req=indexedDB.open('mw-motion-studio',1)
    req.onupgradeneeded = ()=>req.result.createObjectStore('takes')
    req.onsuccess = ()=>resolve(req.result)
    req.onerror = ()=>reject(req.error)
  })
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('takes',method.startsWith('get')?'readonly':'readwrite')
      const req=tx.objectStore('takes')[method](...args)
      tx.oncomplete = ()=>resolve(req.result)
      tx.onabort = ()=>reject(tx.error)
    })
  } finally { db.close() }
}

function exportClip(clip,vrma=false) {
  if (vrma) {
    const name='motion.vrma'
    const bytes=encodeVRMA(clip,document.getElementById('translate')?.checked ?? true)
    if (window.MW?.native) {
      let binary=''
      for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
      return window.MW.send({type:'export',name,base64:btoa(binary)})
    }
    return download(name,new Blob([bytes],{type:'application/octet-stream'}))
  }
  const name='motion.mwpose.json'
  const data=JSON.stringify(clip,(k,n)=>typeof n==='number' && k!=='duration' ? +n.toFixed(6) : n)
  const blob=new Blob([data],{type:'application/json'})
  if(blob.size>maxBytes) throw Error('書き出し上限は5 MBです。')
  if(window.MW?.native) return window.MW.send({type:'export',name,data})
  download(name,blob)
}

function download(name,blob) {
  const anchor=document.createElement('a')
  anchor.download=name
  anchor.href=URL.createObjectURL(blob)
  anchor.click()
  setTimeout(()=>URL.revokeObjectURL(anchor.href),30000)
}

export async function openStudio() {
  const modal=document.createElement('dialog')
  modal.id='motion-studio'
  modal.innerHTML=`
    <div class="tab"><strong>AI モーション</strong><button id="ai-leave">閉じる</button></div>
    <section style="grid-template-columns:minmax(0,1fr)">
      <small>ご自身が利用できる、固定カメラで撮った1人の全身動画を選んでください。0.5〜60秒、300 MBまで。端末内で解析します。</small>
      <input hidden id="ai-video" type="file" accept="video/*,.mp4,.mov">
      <input hidden id="ai-pose" type="file" accept=".json,application/json">
      <div class="row"><button id="ai-choose" class="primary">動画を選ぶ</button><button id="ai-read">動作を開く</button></div>
      <small id="ai-info" role="status" style="color:var(--mint)">動画を保存せず、体の33点から動作を推定します。横向きや遮蔽、奥行きの精度には限界があります。</small>
      <progress hidden id="ai-bar" style="width:100%"></progress>
      <canvas hidden id="ai-preview" width="480" height="320" style="width:100%;max-height:27vh;object-fit:contain;background:#091827;border-radius:12px"></canvas>
      <div hidden id="ai-review" class="col">
        <input id="ai-scrub" aria-label="動作の位置" type="range" min="0" step="0.001" value="0">
        <div class="row"><button id="ai-play">一時停止</button><button id="ai-use" class="primary">動作を適用</button></div>
        <div class="row"><button id="ai-keep">端末に保存</button><button id="ai-export">JSON書き出し</button></div>
        <button id="ai-vrma">VRMA書き出し</button>
        <small>JSONはこの画面の「動作を開く」で再利用できます。VRMAには「AI の移動を反映」の設定が適用されます。</small>
      </div>
      <div class="col" id="ai-library">
        <h3>保存した動作</h3>
        <select aria-label="保存した動作" id="ai-list" style="width:100%"></select>
        <div class="row"><button id="ai-recall">読み込む</button><button id="ai-remove">削除</button></div>
      </div>
    </section>`
  const $=id=>modal.querySelector('#ai-'+id)
  const status=msg=>{const warning=qualityWarning(clip);$('info').textContent=warning?msg+' ・ '+warning:msg}
  let clip=null, current=null, playing=false, tick=0, start=0, chosen=null
  function paint() {
    const t=playing ? (performance.now()-start)/1000%clip.duration : Number($('scrub').value)
    $('scrub').value=t
    draw($('preview'),sampleStudio(clip,t))
    if (playing) tick = requestAnimationFrame(paint)
  }
  function playback(run) {
    cancelAnimationFrame(tick)
    playing=run
    $('play').textContent=run?'一時停止':'再生'
    start=performance.now()-Number($('scrub').value)*1000
    if (clip) paint()
  }
  function show(value) {
    clip=value
    $('preview').hidden=!clip
    $('review').hidden=!clip
    $('scrub').value=0
    $('scrub').max=clip?.duration || 0
    playback(!!clip)
  }
  async function refresh() {
    try {
      const keys=await library('getAllKeys')
      $('list').replaceChildren(...keys.reverse().map(k=>new Option(new Date(k).toLocaleString('ja-JP'),String(k))))
      $('library').hidden=!keys.length
    } catch {
      $('library').hidden=true
      $('keep').disabled=true
      $('keep').textContent='端末保存不可'
    }
  }
  function close() {
    if (current) {
      current.abort()
      status('中止しています…')
    } else { modal.close() }
  }
  modal.oncancel=e=>{e.preventDefault();close()}
  $('leave').onclick=close
  $('play').onclick=()=>playback(!playing)
  $('scrub').oninput=()=>playback(false)
  $('use').onclick=()=>{chosen=clip;modal.close()}
  $('choose').onclick=()=>$('video').click()
  $('read').onclick=()=>$('pose').click()
  $('vrma').onclick=()=>{try{exportClip(clip,true)}catch(error){status(error.message)}}
  $('export').onclick=()=>{try{exportClip(clip)}catch(error){status(error.message)}}
  $('keep').onclick=async()=>{
    try {
      await library('put',clip,Date.now())
      await refresh()
      status('端末に保存しました。')
    } catch { status('端末の保存領域を使えません。JSONで書き出してください。') }
  }
  $('remove').onclick=async()=>{
    if ($('remove').textContent==='削除') {
      $('remove').textContent='削除を確定'
      setTimeout(()=>{$('remove').textContent='削除'},3500)
      return
    }
    $('remove').textContent='削除'
    try {
      await library('delete',Number($('list').value))
      await refresh()
      status('保存した動作を削除しました。')
    } catch { status('削除できませんでした。') }
  }
  $('list').onchange=()=>{$('remove').textContent='削除'}
  $('recall').onclick=async()=>{
    try {
      show(validatePose(await library('get',Number($('list').value))))
      status('保存した動作を読み込みました。')
    } catch {status('読み込みに失敗しました。')}
  }
  $('pose').onchange=async e=>{
    const file=e.target.files[0]
    e.target.value=''
    if (!file) return
    try {
      if (file.size>maxBytes) throw Error()
      show(validatePose(JSON.parse(await file.text())))
      status('JSONから動作を読み込みました。')
    } catch {status('5 MB以内のMeme Walker動作JSONを選択してください。')}
  }
  $('video').onchange=async e=>{
    const file=e.target.files[0]
    e.target.value=''
    if (!file || current) return
    const previous=clip
    show(null)
    current=new AbortController()
    $('leave').textContent='解析を中止'
    $('library').hidden=true
    $('choose').disabled=$('read').disabled=true
    $('bar').hidden=false
    $('bar').value=0
    status('動画を確認しています…')
    const begin=performance.now()
    try {
      const next=await extractVideo(file,current.signal,(i,n,estimate)=>{
        status(i ? '全身を解析中  '+i+' / '+n : '端末内のAIを起動しています…')
        $('bar').value=i/n
        $('preview').hidden=false
        draw($('preview'),estimate)
      })
      show(next)
      status('検出 '+next.detected+' / '+next.frames.length+'コマ ・ 低信頼の関節 '+next.lowConfidence+'% ・ 解析 '+((performance.now()-begin)/1000).toFixed(1)+'秒')
    } catch(error) {
      show(previous)
      status(current.signal.aborted ? '解析を中止しました。' : '解析失敗  '+error.message)
    } finally {
      current=null
      $('bar').hidden=true
      $('leave').textContent='閉じる'
      $('choose').disabled=$('read').disabled=false
      refresh()
    }
  }
  document.body.append(modal)
  modal.showModal()
  refresh()
  return new Promise(resolve=>{
    modal.onclose=()=>{
      cancelAnimationFrame(tick)
      modal.remove()
      resolve(chosen)
    }
  })
}
