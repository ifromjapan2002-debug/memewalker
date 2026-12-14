// GPU pixel regression on synthetic depth. No camera, native bridge or network.
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'

const bundle=await build({bundle:true,write:false,format:'iife',stdin:{
  resolveDir:fileURLToPath(new URL('../src/',import.meta.url)),
  contents:`import * as T from 'three'
    import {makeOccluder} from './spatial.js'
    window.fixture={T,makeOccluder}`
}})
const browser=await chromium.launch({
  executablePath:process.env.CHROME_PATH||'/usr/bin/chromium',
  args:['--enable-unsafe-swiftshader']
})
try {
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  const result=await page.evaluate(()=>{
    const {T,makeOccluder}=window.fixture
    const renderer=new T.WebGLRenderer({alpha:true,antialias:false})
    renderer.autoClear=false
    renderer.setSize(64,32)
    const camera=new T.PerspectiveCamera(60,2,.07,25)
    const scene=new T.Scene()
    const plane=new T.Mesh(new T.PlaneGeometry(20,20),new T.MeshBasicMaterial())
    scene.add(plane)
    const occlusion=makeOccluder()
    function frame(depths){
      const bytes=depths.flatMap(d=>[d&255,d>>8])
      return {projection:camera.projectionMatrix.toArray(),
        depth:{w:2,h:2,mm:btoa(String.fromCharCode(...bytes))}}
    }
    const current=frame([900,2200,0,990])
    occlusion.set(current,0)
    const gl=renderer.getContext()
    function draw({distance=1,now=100,eyes=1,data=current}={}){
      plane.position.z=-distance
      const w=64/eyes
      camera.aspect=w/32
      camera.updateProjectionMatrix()
      renderer.clear()
      const samples=[],drawn=[]
      for(let i=0;i<eyes;i++){
        renderer.setViewport(i*w,0,w,32)
        drawn.push(occlusion.draw(renderer,camera,data,now))
        renderer.render(scene,camera)
      }
      const pixel=new Uint8Array(4)
      for(let i=0;i<eyes;i++)for(const y of [23,7])for(const x of [w*.25,w*.75]){
        gl.readPixels(i*w+x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
        samples.push(pixel[3])
      }
      return {drawn,samples}
    }
    const outputs={front:draw({distance:.5}),normal:draw(),far:draw({distance:3}),
      split:draw({eyes:2}),stale:draw({now:201}),superseded:draw({data:{...current}})}
    const second=frame([0,500,500,0])
    occlusion.set(second,100)
    outputs.updated=draw({data:second})
    occlusion.clear()
    outputs.disabled=draw({data:second})
    occlusion.set(current,100)
    const missing={projection:current.projection}
    occlusion.set(missing,100)
    outputs.missing=draw({data:missing})
    outputs.glError=gl.getError()
    renderer.dispose()
    return outputs
  })
  assert.deepEqual(errors,[])
  assert.equal(result.glError,0)
  const visible=[255,255,255,255],mask=[0,255,255,255]
  assert.deepEqual(result.front,{drawn:[true],samples:visible})
  // Only top-left is nearer. Zero depth is invalid, 990 mm is contact-biased.
  assert.deepEqual(result.normal,{drawn:[true],samples:mask})
  assert.deepEqual(result.far,{drawn:[true],samples:[0,0,255,0]})
  assert.deepEqual(result.split,{drawn:[true,true],samples:[...mask,...mask]})
  assert.deepEqual(result.updated,{drawn:[true],samples:[255,0,0,255]})
  for(const name of ['disabled','missing','stale','superseded'])
    assert.deepEqual(result[name],{drawn:[false],samples:visible},name)
  console.log('WebGL pixel readback passed: near/far, top-left UV, bias, split, update, stale, disabled and missing depth')
} finally {
  await browser.close()
}
