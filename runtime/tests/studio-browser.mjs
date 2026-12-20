// npm run build, then node tests/studio-browser.mjs /path/to/your/full-body.mp4
// Uses a disposable browser profile, without logging or persisting pose data.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {extname} from 'node:path'
import {once} from 'node:events'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {validatePose} from '../src/studio-pose.js'

const video=process.argv[2]
if (!video) throw Error('Provide the path to a permitted 0.5–60 second video.')
const serve=createServer(async(req,res)=>{
  const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css'}
  if (!/^\/(studio\/)?[\w.-]+\.(js|html|css)$/.test(req.url)) return res.writeHead(404).end()
  try {
    const file=await readFile(new URL('../../dist'+req.url,import.meta.url))
    res.writeHead(200,{'Content-Type':mime[extname(req.url)]+'; charset=utf-8'}).end(file)
  } catch { res.writeHead(404).end() }
})
serve.listen(0,'127.0.0.1')
await once(serve,'listening')
const origin='http://127.0.0.1:'+serve.address().port
let browser
try {
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/chromium',args:['--enable-unsafe-swiftshader']})
  const page=await browser.newPage({viewport:{width:390,height:844}})
  page.setDefaultTimeout(15000)
  const errors=[]
  if(process.env.MW_TEST_DEBUG) {
    page.on('console',m=>console.log(m.type(),m.text().slice(0,200)))
    page.on('pageerror',e=>console.error(e))
    page.on('requestfailed',r=>console.log(r.url(),r.failure()))
  }
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if (url.origin===origin) return route.continue()
    errors.push('Unexpected request: '+url.origin)
    return route.abort()
  })
  await page.goto(origin+'/index.html')
  await page.click('#begin')
  async function studio(){
    await page.click('[data-panel=moves]')
    await page.click('#studio')
    await page.waitForSelector('#ai-choose')
  }
  await studio()
  await page.setInputFiles('#ai-video',video)
  if(process.env.MW_TEST_DEBUG) {
    const timer=setInterval(()=>page.textContent('#ai-info').then(console.log).catch(()=>clearInterval(timer)),3000)
    timer.unref()
  }
  await page.waitForSelector('#ai-bar',{state:'hidden',timeout:300000})
  const info=await page.textContent('#ai-info')
  console.log(info)
  assert.match(info,/検出/)
  await page.click('#ai-play')
  await page.click('#ai-keep')
  await page.waitForSelector('#ai-library')
  const download=page.waitForEvent('download')
  await page.click('#ai-export')
  const path=await (await download).path()
  const clip=validatePose(JSON.parse(await readFile(path,'utf8')))
  assert.ok(clip.detected>0)
  assert.equal(clip.fps,15)
  assert.equal(clip.quality.jointGaps.length,33)
  const binary=page.waitForEvent('download')
  await page.click('#ai-vrma')
  const bytes=await readFile(await (await binary).path())
  assert.equal(bytes.readUInt32LE(0),0x46546c67)
  assert.equal(bytes.readUInt32LE(8),bytes.length)
  await page.click('#ai-use')
  await page.waitForSelector('[data-action=ai].active',{state:'attached'})
  await page.waitForTimeout(500)
  await page.reload()
  await studio()
  await page.click('#ai-recall')
  await page.waitForSelector('#ai-review')
  await page.click('#ai-remove')
  await page.click('#ai-remove')
  await page.waitForSelector('#ai-library',{state:'hidden'})
  await page.setInputFiles('#ai-pose',{name:'take.mwpose.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(clip))})
  await page.waitForFunction(()=>document.querySelector('#ai-info').textContent.includes('JSONから'))
  await page.click('#ai-use')
  await page.waitForSelector('[data-action=ai].active',{state:'attached'})
  assert.deepEqual(errors,[])
  console.log('AI Studio passed inference, apply, save, reload, delete, export and import checks.')
} finally {
  await browser?.close()
  serve.close()
}
