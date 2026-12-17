import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {auditCreatorParts,validateDecoration,validateRelease} from '../creator-production.mjs'
import {authoredBytes,authoredDonorBytes} from '../creator-asset-build.mjs'
import {parseAuthored,setAuthoredBase} from '../src/creator-authored.js'
import {avatarBytes} from '../src/creator-model.js'
import {heroineDraft,settings} from '../src/creator-parts.js'

const catalog=new URL('../assets/creator-parts/catalog.json',import.meta.url)
const parts=JSON.parse(readFileSync(catalog)).parts
test('release audit verifies actual locally manufactured meshes and rejects altered geometry and unchecked rights',()=>{
  assert.deepEqual(auditCreatorParts().map(p=>p.id),['barrette','petal'])
  const p=parts[0],asset=readFileSync(new URL(p.file,catalog)),mesh=JSON.parse(asset)
  assert.throws(()=>validateRelease({...p,permission:{...p.permission,export:false}},asset),/approval/)
  assert.throws(()=>validateRelease({...p,review:{...p.review,state:'draft'}},asset),/review/)
  assert.throws(()=>validateRelease({...p,origin:{...p.origin,license:'unknown'}},asset),/licence/)
  assert.throws(()=>validateRelease(p,Buffer.concat([asset,Buffer.of(32)])),/hash/)
  mesh.triangles[1][0]=999999
  assert.throws(()=>validateDecoration(mesh),/triangle/)
})

test('new audited pieces export on canonical head and survive outfit changes, without changing the face',()=>{
  setAuthoredBase(authoredBytes(),1);setAuthoredBase(authoredDonorBytes(),3)
  function result(accessory,outfit){
    const {doc,bin}=parseAuthored(avatarBytes({...heroineDraft,authoredAccessory:accessory,authoredOutfit:outfit}),true)
    const piece=doc.meshes.flatMap(m=>m.primitives).find(p=>doc.materials[p.material].name==='MW original • '+parts[accessory-3].id)
    assert.ok(piece)
    const node=doc.nodes.find(n=>doc.meshes[n.mesh]?.primitives.includes(piece)),skin=doc.skins[node.skin]
    const head=doc.extensions.VRM.humanoid.humanBones.find(b=>b.bone==='head').node
    const a=doc.accessors[piece.attributes.JOINTS_0],b=doc.bufferViews[a.bufferView]
    const joints=new Uint16Array(bin.buffer,bin.byteOffset+(b.byteOffset||0),a.count*4)
    for(let i=0;i<a.count;i++)assert.equal(skin.joints[joints[4*i]],head)
    const iris=doc.images.find(i=>i.name==='MW original mint iris'),v=doc.bufferViews[iris.bufferView]
    return bin.slice(v.byteOffset,v.byteOffset+v.byteLength)
  }
  for(const i of [3,4])assert.deepEqual(result(i,0),result(i,3))
  assert.equal(settings({}).authoredCheeks,0)
  for(const x of [-100,100])assert.doesNotThrow(()=>avatarBytes({...heroineDraft,authoredCheeks:x,authoredChinLength:x,authoredMouthHeight:x}))
})

test('optional local AI adapter records only draft output and never grants release approval',()=>{
  const tmp=mkdtempSync(join(tmpdir(),'mw-draft-'))
  try{
    mkdirSync(join(tmp,'weights'));writeFileSync(join(tmp,'weights','config.yaml'),'');writeFileSync(join(tmp,'weights','model.ckpt'),'')
    writeFileSync(join(tmp,'owned.png'),'local test image')
    // Runner double: exercise the exact CLI / offline workflow without
    // downloading weights or claiming the model was run.
    writeFileSync(join(tmp,'run.py'),`
      const fs=require('node:fs'),p=require('node:path');
      if(process.env.HF_HUB_OFFLINE!=='1' || !process.argv.includes('--no-remove-bg'))process.exit(2);
      const out=process.argv[process.argv.indexOf('--output-dir')+1];
      fs.mkdirSync(p.join(out,'0'));const b=Buffer.alloc(28);
      b.writeUInt32LE(0x46546c67,0);b.writeUInt32LE(2,4);b.writeUInt32LE(28,8);
      fs.writeFileSync(p.join(out,'0','mesh.glb'),b);
    `)
    const script=fileURLToPath(new URL('../../tools/creator-ai-draft.mjs',import.meta.url))
    const args=[script,'--checkout',tmp,'--weights',join(tmp,'weights'),'--image',join(tmp,'owned.png'),'--output',join(tmp,'draft'),'--python',process.execPath]
    assert.throws(()=>execFileSync(process.execPath,args,{stdio:'ignore'}))
    execFileSync(process.execPath,[...args,'--confirm-input-rights'])
    const d=JSON.parse(readFileSync(join(tmp,'draft','provenance.json')))
    assert.equal(d.rightToRelease,'unverified')
    assert.equal(d.status,'draft-only')
    assert.throws(()=>execFileSync(process.execPath,[...args,'--confirm-input-rights'],{stdio:'ignore'}))
  }finally{rmSync(tmp,{recursive:true,force:true})}
})
