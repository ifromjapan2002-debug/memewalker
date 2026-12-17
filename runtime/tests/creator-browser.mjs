// Standalone editor lifecycle test. Render with the same host styles as the AR app.
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {authoredBytes,authoredDonorBytes} from '../creator-asset-build.mjs'

const code=(await build({stdin:{contents:`
  import {openCreator} from './src/creator.js'
  import {presets} from './src/creator-parts.js'
  localStorage.setItem('mw-avatar-library-v1',JSON.stringify([{id:1,name:'旧保存',style:presets[6][1]}]))
  import {setAuthoredBase} from './src/creator-authored.js'
  import {loadModel} from './src/assets.js'
  import {createDriver} from './src/motion.js'
  window.MW={native:true,send:x=>window.sent=x}
  window.edit=()=>{
    window.done=false
    openCreator({count:2,target:1}).then(async r=>{
      if(r){
        const actor=await loadModel(r.file)
        const driver=createDriver(actor)
        const face=actor.root.getObjectByName('Face')
        window.applied={height:r.height,target:r.target,legs:driver.legs,arms:driver.arms,
          jaw:face.morphTargetInfluences[face.morphTargetDictionary.jaw]}
        actor.dispose()
      }
      window.done=true
    })
  }
  Promise.all([1,3].map(async i=>setAuthoredBase(new Uint8Array(await (await fetch("/"+i+".bin")).arrayBuffer()),i))).then(()=>edit())
`,resolveDir:fileURLToPath(new URL('..',import.meta.url))},bundle:true,format:'iife',write:false})).outputFiles[0].text
const css=await readFile(new URL('../src/app.css',import.meta.url),'utf8')
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/chromium',args:['--enable-unsafe-swiftshader']})
try{
  const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,240))})
  const assets={'/1.bin':authoredBytes(),'/3.bin':authoredDonorBytes()}
  await p.route('**/*',r=>{
    const path=new URL(r.request().url()).pathname
    if(assets[path])return r.fulfill({contentType:'application/octet-stream',body:assets[path]})
    if(path==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width"><style>'+css+'</style><body></body>'})
    return r.abort()
  })
  await p.goto('https://app.test/')
  await p.addScriptTag({content:code})
  const field=id=>p.locator('#avatar-creator #'+id)
  // Keep pointer-level checks for primary controls. Use DOM activation
  // for repeated edits on slower software WebGL runners.
  const click=id=>['record-1','save','export','apply'].includes(id)?
    field(id).click():field(id).evaluate(e=>e.click())
  const ready=()=>p.waitForFunction(()=>document.querySelector('#avatar-creator div')?.shadowRoot?.querySelector('#apply')?.disabled===false)
  async function shot(name){
    await ready()
    await p.waitForTimeout(220)
    if(process.env.CREATOR_SCREEN)await p.screenshot({path:process.env.CREATOR_SCREEN+'/'+name+'.png'})
    assert.ok(await field('layout').evaluate(e=>e.scrollHeight<=e.clientHeight+1&&e.scrollWidth<=e.clientWidth+1))
    assert.ok(await field('edit').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
  }
  const change=async(id,n)=>field(id).evaluate((e,n)=>{
    e.value=n
    e.dispatchEvent(new Event('input'))
    e.dispatchEvent(new Event('change'))
  },n)
  await shot('base')
  assert.equal(await field('preset-heroine').getAttribute('aria-pressed'),'true')
  assert.equal(await field('preset-0').count(),0)
  await click('tab-face')
  await click('eyes-1')
  await click('brows-3')
  await change('edit-authoredEyeGap','53')
  await shot('heroine-face')
  assert.equal(await field('edit-authoredEyeGap').inputValue(),'53')
  assert.equal(await field('eyes-1').getAttribute('aria-pressed'),'true')
  assert.equal(await field('brows-3').getAttribute('aria-pressed'),'true')
  await click('tab-hair')
  await click('authoredFringe-4')
  await ready()
  for(const id of [2,3,4,1]){
    await click('authoredHair-'+id)
    await ready()
    assert.equal(await field('authoredHair-'+id).getAttribute('aria-pressed'),'true')
    assert.equal(await field('authoredFringe-4').getAttribute('aria-pressed'),'true')
  }
  await click('tab-outfit')
  await click('wardrobe-3')
  await shot('heroine-wardrobe')
  assert.equal(await field('wardrobe-3').getAttribute('aria-pressed'),'true')
  await click('tab-base')
  assert.equal(await field('preset-6').count(),0)
  await click('tab-records')
  await click('record-1')
  await ready()
  await click('tab-face')
  await change('edit-jaw','76')
  await click('undo')
  assert.equal(await field('edit-jaw').inputValue(),'-24')
  await change('edit-jaw','42')
  await field('emotion').selectOption('happy')
  await shot('features')
  await click('tab-hair')
  await click('sides-0')
  await click('back-2')
  await change('edit-hair','#693460')
  await click('tab-color')
  await click('makeup-2')
  await click('tab-figure')
  await change('edit-height','176')
  await change('edit-build','118')
  await click('bodyProfile-2')
  await shot('body')
  await click('tab-outfit')
  await click('shoes-0')
  await field('pose').selectOption('dance')
  await field('lighting').selectOption('2')
  await p.setViewportSize({width:844,height:390})
  await shot('landscape')
  assert.ok(await field('ornament-3').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
  await click('keep')
  await field('name').fill('ミント <img src=x>')
  await click('save')
  await click('copy')
  assert.ok(await field('record-2').isVisible())
  await click('remove')
  await click('remove')
  assert.ok(!await field('record-2').count())
  await click('leave')
  await p.waitForFunction(()=>window.done)
  await p.evaluate(()=>edit())
  await ready()
  await click('random')
  await click('reset')
  await ready()
  await click('tab-records')
  await click('record-1')
  assert.equal(await field('name').inputValue(),'ミント <img src=x>')
  assert.equal(await field('measure').textContent(),'176 cm')
  await p.setViewportSize({width:320,height:568})
  await shot('save')
  await click('export')
  await p.waitForFunction(()=>window.sent)
  assert.deepEqual(await p.evaluate(()=>[sent.type,sent.name,atob(sent.base64).slice(0,4)]),['export','avatar.vrm','glTF'])
  await click('apply')
  await p.waitForFunction(()=>window.done)
  assert.deepEqual(await p.evaluate(()=>window.applied),{height:176,target:1,legs:2,arms:2,jaw:.42})
  assert.equal(await p.locator('#avatar-creator').count(),0)
  assert.deepEqual(errors,[])
  console.log('Creator editor: preview / shapes / undo / wardrobe / local save and reopen / duplicate / export / apply')
}finally{await browser.close()}
