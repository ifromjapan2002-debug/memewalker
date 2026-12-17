import {openCreator} from './creator.js'
import {setAuthoredBase} from './creator-authored.js'
const start=document.querySelector('#start'), message=document.querySelector('#state')
let ready
start.onclick=async()=>{
  start.disabled=true
  try{
    if(!ready){
      message.textContent='3D素材を読み込んでいます…'
      ready=Promise.all([1,2,3,4].map(async id=>{
        const r=await fetch('./models/'+id+'.bin')
        if(!r.ok)throw Error('3D素材を取得できませんでした')
        setAuthoredBase(new Uint8Array(await r.arrayBuffer()),id)
      }))
      try{await ready}catch(error){ready=null;throw error}
    }else await ready
    message.textContent='前髪・後ろ髪・顔・服装を別々に選べます。'
    await openCreator()
  }catch(error){message.textContent='開けませんでした。'+error.message}
  finally{start.disabled=false}
}

import {openLocalModelPreview} from './creator-import-preview.js'
const local=document.querySelector('#local-model'),pick=document.querySelector('#pick-model')
pick.onclick=()=>local.click()
local.onchange=async()=>{
  const file=local.files?.[0]
  if(!file)return
  pick.disabled=true;start.disabled=true
  try{
    message.textContent='端末内で3Dファイルを読み込んでいます…'
    await openLocalModelPreview(file)
    message.textContent='試写を閉じました。外部モデルはアップロード・保存していません。'
  }catch(e){message.textContent='開けませんでした。'+e.message}
  finally{pick.disabled=false;start.disabled=false;local.value=''}
}
