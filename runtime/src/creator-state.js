import {settings,defaults,usesLongDonor} from './creator-parts.js'

// Persist only procedural choices. Version 1 part numbers are append-only.
// A failed write must never change the selected record or remove its siblings.
const key='mw-avatar-library-v1'
const title=name=>typeof name==='string'?name.trim().slice(0,32):''
export function library(storage){
  const parsed=JSON.parse(storage.getItem(key)||'[]')
  if(!Array.isArray(parsed)||parsed.some(a=>!Number.isSafeInteger(a?.id)||a.id<1||!a.style)||
      new Set(parsed.map(a=>a.id)).size!==parsed.length)throw Error('保存データの形式を確認してください。')
  let records=parsed.map(a=>({id:a.id,name:title(a.name),style:settings(a.style)}))
  const commit=next=>{
    storage.setItem(key,JSON.stringify(next))
    records=next
  }
  return {
    get records(){return records},
    save(id,name,style){
      if(id==null)id=records.reduce((n,a)=>Math.max(a.id+1,n),1)
      const next={id,name:title(name)||'キャラ '+id,style:settings(style)}
      commit([next,...records.filter(a=>a.id!==id)])
      return next
    },
    remove(id){commit(records.filter(a=>a.id!==id))}
  }
}

export function editSession(initial){
  const history=[]
  let style=settings(initial||defaults),active=null
  return {
    get style(){return style},
    get canUndo(){return !!history.length},
    edit(patch,dragKey=null){
      const updated=settings({...style,...patch})
      if(!Object.keys(updated).some(k=>updated[k]!==style[k]))return
      if(!active||active!==dragKey){
        if(history.length===80)history.shift()
        history.push(style)
      }
      style=updated
      active=dragKey
    },
    end(){active=null},
    undo(){active=null;style=history.pop()||style},
    load(record){active=null;history.length=0;style=settings(record.style)}
  }
}

// Authored CC0 settings are baked into GLB geometry, not live face morphs.
export function previewGeometryKey(d,features){
  const common=['assetBase','height','authoredShoulders','authoredWaist','authoredHipWidth','authoredLegLength','authoredLegVolume','width','jaw','nose','lips','authoredEyeWidth','authoredEyeHeight','authoredEyeTilt','authoredEyeGap','authoredCheeks','authoredChinLength','authoredMouthHeight','authoredBrowShape','authoredIrisStyle','authoredSkin','authoredBottomMode','authoredBottom','authoredShoes','hair','iris','jacketColor','trim']
  const keys=d.assetBase===1?[...common,'authoredHair','authoredFringe','authoredCrownLock','authoredOutfit','authoredAccessory','fringeLength',...(usesLongDonor(d.authoredHair)?['authoredLongLength']:['sideLength','backLength'])]:d.assetBase===2?[...common,'authoredMaleHair','authoredMaleOutfit']:null
  return JSON.stringify(Object.entries(d).filter(([k])=>keys?keys.includes(k):!features.includes(k)&&k!=='height'&&!['authoredShoulders','authoredWaist','authoredHipWidth','authoredLegLength','authoredLegVolume','authoredEyeWidth','authoredEyeHeight','authoredEyeTilt','authoredEyeGap','authoredCheeks','authoredChinLength','authoredMouthHeight','authoredBrowShape'].includes(k)))
}
