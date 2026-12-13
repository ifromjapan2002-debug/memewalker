import test from 'node:test'
import assert from 'node:assert/strict'
import { zipSync } from 'fflate'
import { MMDLoader } from 'three/addons/loaders/MMDLoader.js'
import { pmx,pmd } from './assets-fixtures.js'
import { readArchive,textureFor,members,MB } from '../src/archive.js'
import { readPmx,validateRig } from '../src/pmx.js'
import { readPmd } from '../src/pmd.js'

test('PMX 2.1 UTF-8 / UTF-16LE retains Unicode names, SDEF and QDEF metadata',()=>{
  for (const utf8 of [true,false]) {
    const data=readPmx(pmx({utf8,image:'画像/裙子.png'}))
    validateRig(data)
    assert.equal(data.bones[1].name,'揺れ')
    assert.deepEqual(data.textures,['画像/裙子.png'])
    assert.equal(data.vertices[0].sdef.length,3)
    assert.equal(data.vertices[1].type,4)
    assert.equal(data.constraints.length,1)
  }
})

test('PMD earlier layouts and physical spring joints both work; reject oversized/truncated sections',()=>{
  const parse=bytes=>readPmd(bytes,new MMDLoader()._getParser())
  for (const physics of [true,false]) {
    const data=parse(pmd(physics))
    validateRig(data)
    assert.equal(data.constraints.length,physics?1:0)
  }
  const invalid=pmd()
  new DataView(invalid.buffer).setUint32(283,999999999,true)
  assert.throws(()=>parse(invalid))
  assert.throws(()=>parse(pmd().slice(0,-5)))
})

test('reject truncated PMX, invalid header, cyclic bones and out-of-bound skin weights',()=>{
  assert.throws(()=>readPmx(pmx().slice(0,-20)))
  assert.throws(()=>readPmx(pmx().fill(0,0,4)))
  const data=readPmx(pmx())
  data.bones[0].parentIndex=1
  assert.throws(()=>validateRig(data))
  data.bones[0].parentIndex=-1
  data.vertices[0].skinIndices[0]=200
  assert.throws(()=>validateRig(data))
})

test('ZIP texture lookup unifies Unicode, case and separators without guessing duplicates',()=>{
  const files=readArchive(zipSync({'図/服.pmx':pmx(),'図/画像/が.PNG':Uint8Array.of(1),'図/が.PNG':Uint8Array.of(2)}))
  assert.deepEqual(textureFor(files,files[0],'画像\\か\u3099.png').read(),Uint8Array.of(1))
  assert.equal(textureFor(files,files[0],'不明/が.png'),undefined)
  assert.throws(()=>textureFor(files,files[0],'../../outside.png'))
  assert.throws(()=>textureFor(files,files[0],'/outside.png'))
})

test('ZIP rejects traversal, encrypted, over-budget, truncated and corrupt files',async()=>{
  await assert.rejects(members({size:100*MB+1}))
  for(const name of ['../file','X:/file','/abs/file','a\\..\\b']){
    assert.throws(()=>readArchive(zipSync({[name]:pmx()})))
  }
  const bytes=zipSync({'a.pmx':pmx()},{level:0})
  assert.throws(()=>readArchive(bytes.slice(0,-1)))
  const view=new DataView(bytes.buffer)
  const index=view.getUint32(bytes.length-6,true)
  const size=view.getUint32(index+24,true)
  view.setUint32(index+24,101*MB,true)
  assert.throws(()=>readArchive(bytes))
  view.setUint32(index+24,size,true)
  view.setUint16(index+8,1,true)
  assert.throws(()=>readArchive(bytes))
  view.setUint16(index+8,0,true)
  bytes[40]^=1
  assert.throws(()=>readArchive(bytes)[0].read())
})
