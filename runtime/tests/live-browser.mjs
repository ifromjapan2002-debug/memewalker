// After npm run build: node tests/live-browser.mjs /path/to/your/full-body.mp4
// The file stays in the disposable browser. No camera, network, or saved poses.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'

const video=process.argv[2]
if(!video)throw Error('Provide a permitted local full-body video.')
const fixture=await build({bundle:true,write:false,format:'iife',stdin:{
  resolveDir:fileURLToPath(new URL('../src/',import.meta.url)),
  contents:`import {livePose} from './selfie.js'
    import {createDemo,createDriver} from './motion.js'
    window.fixture={livePose,createDemo,createDriver}`
}})
const browser=await chromium.launch({
  executablePath:process.env.CHROME_PATH||'/usr/bin/chromium',
  args:['--enable-unsafe-swiftshader']
})
const watchdog=setTimeout(()=>browser.close(),120000)
try{
  const page=await browser.newPage()
  if(process.env.MW_TEST_DEBUG){
    page.on('console',m=>console.log(m.type(),m.text().slice(0,160)))
    page.on('pageerror',e=>console.log(e.message))
  }
  const errors=[],requests=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',async route=>{
    const {origin,pathname}=new URL(route.request().url())
    if(origin==='https://app.test'){
      if(pathname==='/')return route.fulfill({contentType:'text/html',
        body:'<input type="file"><script src="fixture.js"></script>'})
      if(pathname==='/fixture.js')return route.fulfill({contentType:'application/javascript',body:fixture.outputFiles[0].text})
      if(/^\/studio\/[\w.-]+\.js$/.test(pathname)){
        // Cold starts on a phone can exceed the live pose freshness budget.
        if(!requests.length)await new Promise(r=>setTimeout(r,700))
        requests.push(pathname)
        if(process.env.MW_TEST_DEBUG)console.log(pathname)
        const body=await readFile(new URL('../../dist'+pathname,import.meta.url))
        return route.fulfill({contentType:'application/javascript',body})
      }
    }
    errors.push('Unexpected request to '+origin)
    return route.abort()
  })
  await page.goto('https://app.test/')
  await page.setInputFiles('input',video)
  await page.evaluate(async()=>{
    const {livePose}=window.fixture
    window.failures=[]
    window.live=livePose(error=>failures.push(error.name))
    await live.push('ignored')
    if(live.sample('mirror')||failures.length)throw Error('Inference was active before opt-in')
  })
  assert.deepEqual(requests,[])
  const result=await page.evaluate(async()=>{
    const {createDemo,createDriver}=window.fixture
    const actor=createDemo(),driver=createDriver(actor)
    const video=document.createElement('video')
    const source=URL.createObjectURL(document.querySelector('input').files[0])
    try{
      await new Promise((resolve,reject)=>{
        video.muted=true
        video.onloadeddata=resolve
        video.onerror=()=>reject(Error('Unable to decode the selected video.'))
        video.src=source
      })
      const c=document.createElement('canvas')
      const scale=Math.min(1,480/Math.max(video.videoWidth,video.videoHeight))
      c.width=Math.round(video.videoWidth*scale)
      c.height=Math.round(video.videoHeight*scale)
      const ctx=c.getContext('2d')
      ctx.setTransform(-1,0,0,1,c.width,0)
      const jpeg=()=>{
        ctx.drawImage(video,0,0,c.width,c.height)
        return c.toDataURL('image/jpeg',.72).split(',')[1]
      }
      // An image arriving while the local model loads must be dropped, never queued.
      live.start()
      // A malformed frame that expires during startup must never be decoded.
      // The same payload on a warm detector is tested as a failure below.
      const loading=live.push(btoa('broken jpeg'))
      await live.push('invalid-while-busy')
      await loading
      if(failures.length||live.sample('mirror'))throw Error('Expired frame reached the decoder after a slow startup')
      let detected=0,animated=false,previous
      driver.pose({action:'idle',dt:.3})
      const initial=driver.rig.ordered.map(({b})=>b.quaternion.clone())
      for(let i=0;i<8;i++){
        if(i){
          await new Promise(resolve=>{
            video.onseeked=resolve
            video.currentTime=video.duration*i/8
          })
        }
        await live.push(jpeg())
        if(failures.length)throw Error('Live inference failed: '+failures[0])
        const sample=live.sample('mirror')
        if(!sample||sample.ai===previous)continue
        previous=sample.ai
        if(sample.action!=='ai'||sample.ai.landmarks.length!==33||
           !sample.ai.landmarks.every(p=>[p.x,p.y,p.z,p.visibility].every(Number.isFinite)))throw Error('Invalid pose')
        if(live.sample('off')||live.sample('mirror',performance.now()+700))throw Error('Stale pose was visible')
        if(!['idle','wave','cheer','clap'].includes(live.sample('react')?.action))throw Error('Missing reaction')
        driver.pose({...sample,dt:.3})
        actor.root.updateMatrixWorld(true)
        if(driver.rig.ordered.some(({b})=>!b.matrixWorld.elements.every(Number.isFinite)))throw Error('Invalid rig')
        if(driver.rig.ordered.some(({b},j)=>initial[j].angleTo(b.quaternion)>.05))animated=true
        detected++
      }
      const late=live.push(jpeg())
      live.stop()
      await late
      await live.push('ignored-after-stop')
      if(failures.length||live.sample('mirror'))throw Error('A cancelled frame crossed sessions')
      live.start()
      await live.push(jpeg())
      if(failures.length)throw Error('Restart failed')
      await live.push(btoa('broken jpeg'))
      await live.push(jpeg())
      if(failures.length!==1||live.sample('mirror'))throw Error('Decode failure did not stop the session')
      return {detected,animated}
    } finally {
      live.stop()
      actor.dispose()
      URL.revokeObjectURL(source)
    }
  })
  assert.deepEqual(errors,[])
  assert.ok(requests.includes('/studio/pose.bytes.js'))
  assert.ok(result.detected>0,'No full body detected in the test clip')
  assert.ok(result.animated,'The rig did not respond to the pose')
  console.log('Live pose passed opt-in, mirrored JPEG, rig, expiry, interruption, restart and error checks.')
}finally{
  clearTimeout(watchdog)
  await browser.close()
}
