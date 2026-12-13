// Headless integration test of the *packaged* runtime, never an AR device test.
import {chromium} from 'playwright-core'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {pmx,vmd,vrm,vrma} from './assets-fixtures.js'
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/chromium',args:['--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:390,height:844}})
  const errors=[],external=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')console.warn(m.text().slice(0,250))})
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!=='https://app.test'){external.push(url.origin);return route.abort()}
    if(!/^\/[\w.-]+\.(js|html|css)$/.test(url.pathname))return route.abort()
    await route.fulfill({body:await readFile(new URL('../../dist'+url.pathname,import.meta.url)),
      contentType:({'js':'text/javascript','css':'text/css','html':'text/html'})[url.pathname.split('.').pop()]+';charset=utf-8'})
  })
  page.setDefaultTimeout(30000)
  const click=id=>page.click('#'+id)
  const panel=name=>page.click('[data-panel='+name+']')
  const wait=async()=>{await page.waitForSelector('#busy',{state:'hidden'});await page.waitForTimeout(200)}
  const value=id=>page.textContent('#'+id)
  const file=async(id,name,bytes)=>{
    await panel('cast')
    await page.setInputFiles('#'+id+'File',{name,mimeType:'application/octet-stream',buffer:Buffer.from(bytes)})
    await wait()
    const roster=await value('roster')
    assert.ok(roster.includes(name),roster+' '+await value('toast'))
  }
  await page.goto('https://app.test/index.html')
  await click('begin')
  await page.waitForFunction(()=>document.querySelector('#tracking').textContent.includes('試写'))
  if(process.env.MW_SCREEN)await page.screenshot({path:process.env.MW_SCREEN})
  await panel('moves')
  await page.click('[data-action="dance"]')
  for(const n of [2,3,5,8,1]){
    await panel('cast')
    await page.selectOption('#count',String(n))
    await wait()
    assert.equal((await value('roster')).split('\n').length,n)
  }
  console.log('Demo: playback / 1–8 cast transitions')
  await file('model','衣装.pmx',pmx())
  await file('motion','振付.vmd',vmd())
  await panel('cast')
  await click('save')
  await wait()
  assert.match(await value('toast'),/保存しました/)
  await file('model','one.vrm',vrm())
  await file('motion','test.vrma',vrma())
  await panel('cast')
  await page.setInputFiles('#modelFile',{name:'bad.pmx',mimeType:'application/octet-stream',buffer:Buffer.alloc(10)})
  await wait()
  assert.match(await value('roster'),/one.vrm.*test.vrma/)
  await panel('cast')
  await click('load')
  await wait()
  assert.match(await value('roster'),/衣装.pmx.*振付.vmd/)
  console.log('PMX/VMD + VRM/VRMA, rejected invalid PMX, restored saved set')
  // Assign two roles; a bad camera-only file must roll both assignments back.
  await panel('cast')
  await page.selectOption('#count','2')
  await wait()
  const motionFile=(name,bytes)=>({name,mimeType:'application/octet-stream',buffer:Buffer.from(bytes)})
  const roles=async files=>{
    await panel('cast')
    assert.equal(await page.inputValue('#target'),'all')
    await page.setInputFiles('#motionFile',files)
    await wait()
    console.log(await value('toast'))
    return value('roster')
  }
  const first=motionFile('first.vmd',vmd())
  const successful=await roles([first,motionFile('second.vmd',vmd())])
  assert.match(successful,/first.vmd\n2 .*second.vmd/)
  assert.equal(await roles([motionFile('new.vmd',vmd()),motionFile('camera.vmd',vmd(''))]),successful)
  await panel('moves')
  await page.locator('#seek').evaluate(e=>{e.value=.5;e.dispatchEvent(new Event('input'))})
  assert.equal(await value('play'),'再生')
  await click('done')
  console.log('Two-role atomic assignment and seeking passed')
  await page.addInitScript(()=>{
    window.commands=[]
    window.Android={postMessage:r=>commands.push(JSON.parse(r))}
  })
  await page.reload()
  await page.waitForFunction(()=>window.commands.some(c=>c.type==='ready'))
  await page.evaluate(()=>{
    const unit=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
    window.frame={projection:unit,view:unit,anchor:null,tracking:'normal',placement:0}
    MW.frame(frame)
  })
  await click('place')
  await page.evaluate(()=>MW.frame({...frame,anchor:frame.view,placement:1}))
  await panel('layout')
  await click('seat')
  await page.evaluate(()=>MW.frame({...frame,anchor:frame.view,placement:1}))
  await click('place')
  assert.ok(await page.evaluate(()=>commands.some(c=>c.type==='place'&&c.x===.5&&c.y===.5)))
  await page.evaluate(()=>MW.frame({...frame,anchor:frame.view.with(13,.46),placement:2}))
  assert.equal(await value('now'),'座る')
  assert.equal(await page.inputValue('#seatCm'),'46')
  await click('clean')
  await page.mouse.click(180,250)
  assert.ok(await page.isVisible('#hud'))
  await click('video')
  await click('consentStart')
  await page.evaluate(()=>MW.event({recording:true}))
  await click('rec')
  assert.deepEqual(await page.evaluate(()=>commands.filter(c=>c.type==='video').map(c=>c.enabled)),[true,false])
  await page.evaluate(()=>MW.event({recording:false}))
  await page.setViewportSize({width:844,height:390})
  const startGoggles=async()=>{
    await page.evaluate(()=>MW.frame({...frame,anchor:frame.view,placement:2,goggles:false}))
    await panel('more')
    await click('goggles')
    await click('enter')
  }
  await startGoggles()
  await page.evaluate(()=>{
    MW.event({goggles:true})
    MW.frame({...frame,anchor:frame.view,placement:2,goggles:true})
  })
  assert.ok(!(await page.isVisible('#hud')))
  await page.mouse.click(165,120)
  await page.evaluate(()=>MW.event({goggles:false}))
  assert.ok(await page.isVisible('#hud'))
  await startGoggles()
  await page.evaluate(()=>MW.event({goggles:false,message:'端末を横向きにしてください。'}))
  assert.ok(await page.isVisible('#hud'))
  await startGoggles()
  await page.evaluate(()=>MW.event({goggles:true}))
  await page.setViewportSize({width:390,height:844})
  await page.waitForFunction(()=>commands.filter(c=>c.type==='goggles').at(-1)?.enabled===false)
  assert.ok(await page.isVisible('#hud'))
  assert.deepEqual(await page.evaluate(()=>commands.filter(c=>c.type==='goggles').map(c=>c.enabled)),[true,false,true,true,false])
  console.log('Simulated Android calls: placement, seated state, hide, record, goggles')
  assert.deepEqual(external,[])
  assert.deepEqual(errors,[])
}finally{await browser.close()}
