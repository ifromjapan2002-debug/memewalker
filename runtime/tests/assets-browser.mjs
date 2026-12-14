// Chromium WebGL2 integration against the renderer bundle's actual local Ammo module.
// npm run build && node tests/assets-browser.mjs
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
const bundle = await build({
  stdin: { resolveDir:process.cwd(),contents:`
    import * as THREE from 'three';
    import * as fixtures from './tests/assets-fixtures.js';
    import { loadModel } from './src/assets.js';
    import { zipSync } from 'fflate';
    Object.assign(window, {THREE, fixtures, loadModel, zipSync})
  ` }, bundle:true, write:false, format:'iife'
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try {
  const page = await browser.newPage()
  const errors = []
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('pageerror',e => errors.push(e.message))
  await page.route('**/*', r => {
    const url = r.request().url()
    if (url === 'https://fixture.test/') return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Test</title>'})
    if (url === 'https://fixture.test/ammo.wasm.js') return r.fulfill({contentType:'text/javascript',path:'../dist/ammo.wasm.js'})
    errors.push('Unexpected request '+url)
    return r.abort()
  })
  await page.goto('https://fixture.test/')
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  const results = await page.evaluate(async () => {
    const report = []
    const renderer = new THREE.WebGLRenderer({ alpha:true })
    renderer.setSize(100,100)
    const camera = new THREE.OrthographicCamera(-1,1,1.5,-0.5,0.1,20)
    camera.position.z=3
    const scene = new THREE.Scene()
    scene.add(new THREE.HemisphereLight(0xffffff,0xffffff,3))
    const model = (bytes,name) => loadModel(new File([bytes],name))
    const image = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='),c=>c.charCodeAt(0))
    const zip = zipSync({'モデル/衣装.pmx':fixtures.pmx({image:'画像\\布.png'}),'モデル/画像/布.png':image})
    for (let cycle=0;cycle<4;cycle++) {
      const a = cycle===3 ? await model(fixtures.pmd(), 'test.pmd') : cycle===0 ? await model(fixtures.pmx({skin:false}), 'test.pmx') : await model(zip, 'モデル.zip')
      scene.add(a.root)
      await a.setMotion(new File([fixtures.vmd()],'dance.vmd'))
      a.update(1/60,0.5,false,true,true)
      const x = a.mesh.skeleton.bones[0].position.x
      const y = a.mesh.geometry.attributes.position.getY(1)
      let rejected = false
      try { await a.setMotion(new File([fixtures.vmd('')],'camera.vmd')) } catch { rejected = true }
      for(let i=0;i<100 && a.report.includes('準備');i++) await new Promise(resolve=>setTimeout(resolve,20))
      for(let i=0;i<75;i++) {
        a.root.scale.setScalar(i<15?0.25:i<30?4:1)
        a.update(1/60,i/75,true,true,true)
      }
      renderer.render(scene,camera)
      const gl = renderer.getContext()
      const pixel = new Uint8Array(4)
      gl.readPixels(50,50,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      report.push({cycle,verts:[0,1,2].map(i=>a.mesh.getVertexPosition(i,new THREE.Vector3()).toArray().join(',')),x,y,rejected,center:a.mesh.skeleton.bones[0].position.x,info:a.report,pixel:[...pixel]})
      a.dispose()
    }
    // Verify independent actual tracks, not merely different filenames.
    const a=await model(fixtures.pmx({physical:false}),'first.pmx')
    const b=await model(fixtures.pmx({physical:false}),'second.pmx')
    await a.setMotion(new File([fixtures.vmd('root',1)],'left.vmd'))
    await b.setMotion(new File([fixtures.vmd('root',-1)],'right.vmd'))
    a.update(0,.5,false,false,true)
    b.update(0,.5,false,false,true)
    const pair=[a.mesh.skeleton.bones[0].position.x,b.mesh.skeleton.bones[0].position.x]
    a.dispose();b.dispose()
    // Bulky sleeves driven by opposing bones lose area under linear-blend
    // rotation. At 160 degrees QDEF and SDEF must preserve the triangle area.
    const areas=[]
    camera.position.set(0,0,3)
    camera.top=camera.right=1.2
    camera.bottom=camera.left=-1.2
    camera.updateProjectionMatrix()
    for (const twist of [1,3,4]){
      const a=await model(fixtures.pmx({twist,physical:false}),'bend.pmx')
      scene.add(a.root)
      a.mesh.skeleton.bones[1].rotation.z=160*Math.PI/180
      a.root.scale.setScalar(.8)
      const gl=renderer.getContext()
      renderer.render(scene,camera)
      const pixels=new Uint8Array(40000)
      gl.readPixels(0,0,100,100,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      areas.push(pixels.filter((v,i)=>i%4===3&&v).length)
      a.dispose()
    }
    renderer.dispose()
    return {report,areas,pair}
  })
  console.log(results)
  assert.deepEqual(errors,[])
  assert.ok(Math.abs(results.pair[0]-.25)<.01 && Math.abs(results.pair[1]+.25)<.01, String(results.pair))
  const [bdef,sdef,qdef]=results.areas
  assert.ok(bdef<35 && sdef>500 && qdef>500)
  assert.match(results.report[3].info,/PMD .*1関節/)
  for (const r of results.report) {
    assert.ok(r.rejected)
    assert.ok(Math.abs(r.x-0.25)<0.01)
    assert.ok(Math.abs(r.y-(r.cycle===3?1:1.05))<0.001)
    assert.equal(r.center,0)
    assert.equal(r.pixel[3],255)
    assert.doesNotMatch(r.info,/不足|失敗|異常/)
    assert.match(r.info,/物理 [1-9]\d+回/)
  }
} finally { await browser.close() }
