import {manufacturedParts} from '../assets/creator-parts/index.js'
import {bounds,colors,eyeChoices,faceChoices,heroineDraft,parts,visiblePresets,wardrobeChoices,isOriginalOutfit,usesLongDonor,randomStyle} from './creator-parts.js'
import {avatarFile} from './creator-model.js'
import {preview} from './creator-preview.js'
import {editSession,library} from './creator-state.js'
import {style} from './creator-style.js'

const groups={
  base:['ベース',[]],
  face:['顔',['faceBasis','faceShape','width','jaw','eyeSize','eyeSpace','angle','nose','lips','brows','ears']],
  color:['肌・瞳',['skin','iris','makeup']],
  hair:['髪',['fringe','fringeLength','sides','sideLength','back','backLength','backVolume','hair']],
  figure:['体型',['bodyProfile','height','heads','shoulders','arms','legs','build','chestFit','waistFit','hipFit']],
  outfit:['服装',['jacket','bottom','skirtLength','shoes','ornament','jacketColor','trim']],
  records:['保存',[]]
}
const names={
  authoredLegVolume:'脚の太さ',authoredShoulders:'肩幅',authoredWaist:'ウエスト',authoredHipWidth:'ヒップ幅',authoredLegLength:'脚の長さ',
  authoredBrowShape:'眉の形',authoredEyeWidth:'目の横幅',authoredEyeHeight:'目の縦幅',authoredEyeTilt:'目尻の角度',authoredEyeGap:'目と目の間隔',authoredAccessory:'髪飾り',authoredIrisStyle:'虹彩の質感',authoredCheeks:'頬の丸み',authoredChinLength:'あごの長さ',authoredMouthHeight:'口の位置',authoredFringe:'前髪',authoredCrownLock:'頭頂の毛束',
  authoredLongLength:'後ろ髪の長さ',authoredSkin:'肌の色調',authoredBottomMode:'ボトムスの色',authoredBottom:'ボトムスの色調',authoredShoes:'靴の色調',
  authoredMaleHair:'男性の髪型',authoredMaleOutfit:'男性の衣装',
  authoredHair:'後ろ髪・横髪',authoredOutfit:'実メッシュ衣装',
  faceBasis:'基準形状（独立素体）',faceShape:'卵型 ↔ 丸型（基準メッシュ）',
  fringeLength:'前髪の長さ（独立素体）',sideLength:'横髪の長さ（独立素体・ショート/毛束）',backLength:'後ろ髪の長さ（独立素体・ロング）',backVolume:'後ろ髪の広がり（独立素体・ロング）',skirtLength:'スカート丈（独立素体）',
  width:'輪郭の幅',jaw:'あごの幅',eyeSize:'目の大きさ',eyeSpace:'目の間隔',angle:'目尻の角度',
  nose:'鼻の大きさ',lips:'口の幅',brows:'眉の高さ',ears:'耳の大きさ',
  skin:'肌の色',iris:'瞳の色',makeup:'メイク',fringe:'前髪',sides:'横髪',back:'後ろ髪',hair:'髪色',
  bodyProfile:'人体の造形',height:'身長',heads:'頭身',shoulders:'肩幅',arms:'腕の長さ',legs:'脚の長さ',build:'体格',chestFit:'胸郭（一体型）',waistFit:'ウエスト（一体型）',hipFit:'腰幅（一体型）',
  jacket:'衣装',bottom:'ボトムス（独立素体）',shoes:'靴',ornament:'アクセサリー',jacketColor:'衣装の色',trim:'差し色'
}
const controls=`
<header>
  <button id="leave">戻る</button><b>キャラ作成</b>
  <select id="target" aria-label="交代するキャラ"></select>
  <button id="apply" disabled>適用</button>
</header>
<div id="stage">
  <canvas id="portrait" aria-label="3Dプレビュー。ドラッグで回転、ピンチで拡大"></canvas>
  <div id="views"><button id="full">全身</button><button id="closeup">顔</button></div>
  <output id="measure"></output>
  <input type="range" id="zoom" aria-label="拡大" min="0.72" max="4.1" step="0.01" value="1">
  <div id="playback">
    <select id="lighting" aria-label="照明">
      <option value="0">自然光</option><option value="1">夕暮れ</option><option value="2">夜</option>
    </select>
    <select id="emotion" aria-label="表情">
      <option value="">ふつう</option><option value="happy">笑顔</option><option value="angry">怒り</option>
      <option value="sad">悲しみ</option><option value="surprised">驚き</option><option value="aa">口を開く</option>
      <option value="blink">目を閉じる</option>
    </select>
    <select id="pose" aria-label="動作">
      <option value="idle">待機</option><option value="walk">歩く</option><option value="run">走る</option>
      <option value="sit">座る</option><option value="wave">手を振る</option><option value="clap">拍手</option>
      <option value="dance">ダンス</option>
    </select>
  </div>
  <span id="progress">更新中…</span><span id="status" role="status" hidden></span>
</div>
<section>
  <nav aria-label="編集項目"></nav>
  <div id="edit"></div>
  <footer><button id="undo">元に戻す</button><button id="random">ランダム</button>
    <button id="reset">初期化</button><button id="keep">保存一覧</button></footer>
</section>`

function exportFile(file){
  const name='avatar.vrm'
  if(window.MW?.native){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader()
      reader.onerror=()=>reject(reader.error)
      reader.onload=()=>{
        try{
          window.MW.send({type:'export',name,base64:reader.result.split(',')[1]})
          resolve()
        }catch(error){reject(error)}
      }
      reader.readAsDataURL(file)
    })
  }
  const link=document.createElement('a')
  link.download=name
  link.href=URL.createObjectURL(file)
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}

// A fresh dialog and WebGL context per editing session. The AR cast is only
// replaced by the caller, after the user selects a target and chooses Apply.
export async function openCreator({count=1,target=0}={}){
  const modal=document.createElement('dialog')
  modal.id='avatar-creator'
  modal.setAttribute('aria-label','キャラクター作成')
  modal.style.cssText='inset:0;width:100%;height:100%;max-width:none;max-height:none;overflow:hidden;padding:0;margin:0;border:0;border-radius:0;background:#112032'
  const host=document.createElement('div')
  modal.append(host)
  const root=host.attachShadow({mode:'open'})
  root.innerHTML='<style>'+style+'</style><main id="layout">'+controls+'</main>'
  const el=id=>root.getElementById(id)
  const editor=el('edit'),tabs=root.querySelector('nav')
  for(let i=0;i<count;i++)el('target').add(new Option((i+1)+'人目',i))
  if(Number.isInteger(target)&&target>=0&&target<count)el('target').value=target
  function button(parent,label,action,id){
    const b=document.createElement('button')
    b.textContent=label
    if(id)b.id=id
    b.onclick=action
    parent.append(b)
    return b
  }
  function card(column,record,action,id){
    const b=button(column,'',action,id)
    const icon=document.createElement('i'),name=document.createElement('span')
    const {hair,skin,jacketColor,trim,height,heads}=record.style
    icon.style.background='linear-gradient(150deg,'+hair+' 35%,'+skin+' 35% 56%,'+jacketColor+' 56% 83%,'+trim+' 83%)'
    name.textContent=record.name
    const note=document.createElement('small')
    note.textContent=height+' cm・'+heads+' 頭身'
    b.className='card'
    b.append(icon,name,note)
    return b
  }
  let timer,viewer,records,id=null,title='',tab,result=null
  function report(message){
    clearTimeout(timer)
    el('status').textContent=message
    el('status').hidden=false
    timer=setTimeout(()=>el('status').hidden=true,3600)
  }
  const session=editSession(heroineDraft)
  let updateTiles=[]
  const readers=new Map()
  function update(){
    const current=session.style
    el('undo').disabled=!session.canUndo
    el('measure').textContent=current.height+' cm'
    for(const [key,refresh] of readers)refresh(current[key])
    for(const k of ['sideLength','backLength']){
      const input=el('edit-'+k)
      if(input)input.disabled=current.assetBase===1&&usesLongDonor(current.authoredHair)
    }
    const long=el('edit-authoredLongLength')
    if(long)long.disabled=!usesLongDonor(current.authoredHair)
    const trim=el('edit-trim')
    if(trim)for(const element of trim.parentElement.querySelectorAll('button,input'))element.disabled=current.assetBase===2&&current.authoredMaleOutfit===1
    for(const sync of updateTiles)sync(current)
    viewer.update(current)
    el('random').disabled=current.assetBase!==0
    if(tab==='base')for(const [,preset,i] of visiblePresets){
      const chosen=Object.keys(preset).every(k=>preset[k]===current[k])
      el('preset-'+i).setAttribute('aria-pressed',chosen)
    }
  }
  function change(patch,gesture){
    session.edit(patch,gesture)
    update()
  }
  function tileChoices(id,label,entries,paths){
    const row=document.createElement('div')
    const title=document.createElement('strong')
    title.textContent=label
    const grid=document.createElement('div')
    grid.className='tiles'
    grid.setAttribute('role','group')
    grid.setAttribute('aria-label',label)
    row.append(title,grid)
    editor.append(row)
    const bs=entries.map(([name,patch],i)=>{
      const b=button(grid,name,()=>change(patch),id+'-'+i)
      if(paths){
        const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path')
        svg.setAttribute('viewBox','0 0 40 22')
        svg.setAttribute('aria-hidden','true')
        p.setAttribute('d',paths[i])
        svg.append(p);b.prepend(svg)
      }
      return b
    })
    updateTiles.push(current=>bs.forEach((b,i)=>b.setAttribute('aria-pressed',
      Object.entries(entries[i][1]).every(([k,value])=>current[k]===value))))
  }
  function field(key){
    const row=document.createElement('div')
    const label=document.createElement('label')
    label.textContent=session.style.assetBase!==0&&['fringeLength','sideLength','backLength'].includes(key)?names[key].split('（')[0]:names[key]
    row.append(label)
    editor.append(row)
    if(key in parts){
      const choices=document.createElement('div')
      choices.className=['authoredHair','authoredFringe'].includes(key)?'tiles':parts[key].length===4?'group pair':'group options'
      choices.setAttribute('role','group')
      choices.setAttribute('aria-label',names[key])
      row.append(choices)
      const buttons=parts[key].map((name,i)=>button(choices,name,()=>change({[key]:i}),key+'-'+i))
      readers.set(key,value=>buttons.forEach((b,i)=>{
        b.classList.toggle('active',i===value)
        b.setAttribute('aria-pressed',i===value)
      }))
      return
    }
    const input=document.createElement('input')
    input.id='edit-'+key
    label.htmlFor=input.id
    if(key in bounds){
      const [min,max,step]=bounds[key]
      row.className='row'
      const output=document.createElement('output')
      input.type='range'
      input.min=min
      input.max=max
      input.step=step
      row.append(input,output)
      const unit=key==='height'?' cm':key==='heads'?'':min>0?'%':''
      readers.set(key,value=>{
        input.value=value
        output.value=value+unit
      })
    }else{
      input.type='color'
      const line=document.createElement('div')
      line.className='group'
      row.append(line)
      const buttons=colors[key].map(color=>{
        const b=button(line,'',()=>change({[key]:color}))
        b.style.setProperty('--tone',color)
        b.className='swatch'
        b.setAttribute('aria-label',names[key]+' '+color)
        return b
      })
      line.append(input)
      readers.set(key,value=>{
        input.value=value
        buttons.forEach((b,i)=>b.setAttribute('aria-pressed',colors[key][i]===value))
      })
    }
    input.oninput=()=>change({[key]:key in bounds?+input.value:input.value},key)
    input.onblur=input.onchange=input.onpointercancel=()=>session.end()
  }

  function showLibrary(){
    editor.innerHTML=`
      <div><label for="name">キャラクター名</label>
        <input type="text" id="name" autocomplete="off" maxlength="32" placeholder="名前をつける">
        <div class="group"><button id="save">端末に保存</button><button id="copy">複製</button>
         <button id="remove">削除</button></div>
      </div>
      <div class="line"><button id="export">VRM 書き出し</button><small>試験機能</small></div>
      <p>再編集には端末に保存したデータを使います。VRMは試作用です。互換性はアプリによって異なります。公開・再配布の前に利用条件を確認してください。</p>
      <strong>保存したキャラ</strong><div id="library"></div>`
    el('name').value=title
    el('name').oninput=e=>{title=e.target.value}
    if(!records){
      el('library').textContent='保存領域を開けません。VRMの書き出しは利用できます。'
      el('save').disabled=true
    }else if(!records.records.length)el('library').textContent='まだ保存されていません。'
    if(id!=null)el('save').textContent='上書き保存'
    el('copy').hidden=el('remove').hidden=id==null
    function save(duplicate){
      try{
        const name=duplicate?title.trim().slice(0,26)+' のコピー':title
        const record=records.save(duplicate?null:id,name,session.style)
        id=record.id
        title=record.name
        showLibrary()
        report(duplicate?'複製を開きました':'端末に保存しました')
      }catch{report('端末に保存できませんでした。空き容量を確認してください。')}
    }
    el('save').onclick=()=>save(false)
    el('copy').onclick=()=>save(true)
    el('remove').onclick=()=>{
      const b=el('remove')
      b.textContent='削除を確定'
      b.onclick=()=>{
        try{
          records.remove(id)
          id=null
          showLibrary()
          report('保存一覧から削除しました')
        }catch{report('削除できませんでした')}
      }
    }
    el('export').onclick=async()=>{
      const b=el('export')
      b.disabled=true
      try{await exportFile(avatarFile(session.style))}
      catch{report('VRMの書き出しに失敗しました')}
      finally{b.disabled=false}
    }
    for(const record of records?.records||[]){
      const b=card(el('library'),record,()=>{
        title=record.name
        id=record.id
        session.load(record)
        render('records')
        report('編集する項目を選んでください')
      },'record-'+record.id)
      b.setAttribute('aria-pressed',record.id===id)
    }
  }
  function render(key){
    session.end()
    tab=key
    readers.clear()
    updateTiles=[]
    editor.replaceChildren()
    for(const b of tabs.children)b.setAttribute('aria-current',b.id==='tab-'+tab)
    if(key==='base'){
      editor.innerHTML='<div><strong>プリセット</strong><div id="presets"></div></div><p>CC0 実メッシュは旧ベータ版サンプル由来の試作です（VRM 0.x）。独自生成プリセットは VRM 1.0。ドラッグで回転、ピンチで拡大します。「適用」で選んだ相手を交代し、選んだキャラの身長を変更します。再編集する場合は先に「保存一覧」で保存してください。</p><details><summary>同梱モデルの素材と利用条件</summary><p>旧ベータ版で個別にCC0公開された Sendagaya Shibu、Sendagaya Shino、Sakurada Fumiriya、HairSample_Male（pixiv Inc.）を使用。CC0の範囲で改変・商用利用・再配布が可能です。VRoid公式アプリや提携製品ではありません。</p><p>自作ブレザー・スカパン内側・星飾りはCC0素材ではありません。元のCC0素材の利用条件は変わりません。外部素材は個別の利用条件を確認してください。</p></details>'
      const info=editor.querySelector('details')
      for(const p of manufacturedParts){
        const line=document.createElement('p')
        line.textContent=p.title+'：'+p.credit.credit+'（'+p.credit.license+'）'+(p.credit.modifications?' '+p.credit.modifications:'')
        const link=document.createElement('a')
        link.href=p.credit.licenseUrl;link.target='_blank';link.rel='noopener noreferrer';link.textContent='　利用条件'
        line.append(link);info.append(line)
      }
      visiblePresets.forEach(([name,d,i])=>card(el('presets'),{name,style:d},()=>change(d),'preset-'+i))
    }else if(key==='records')showLibrary()
    else if(session.style.assetBase!==0){
      const male=session.style.assetBase===2
      const available={face:['width','jaw','authoredEyeWidth','authoredEyeHeight','authoredEyeTilt','authoredEyeGap','authoredCheeks','authoredChinLength','nose','lips','authoredMouthHeight'],color:male?['authoredSkin','iris']:['authoredSkin','authoredIrisStyle','iris'],hair:male?['authoredMaleHair','hair']:['authoredFringe','fringeLength','authoredHair','sideLength','backLength','authoredLongLength','hair','authoredAccessory','authoredCrownLock'],figure:['height','authoredShoulders','authoredWaist','authoredHipWidth','authoredLegLength','authoredLegVolume'],outfit:male?['authoredMaleOutfit','jacketColor','authoredBottomMode','authoredBottom','trim','authoredShoes']:['authoredOutfit','jacketColor','authoredBottomMode','authoredBottom','trim','authoredShoes']}
      const note=document.createElement('p')
      note.textContent=male?'CC0 男性実メッシュ試作：男性専用のメッシュと骨格を保持します。流し髪・パーカーにそれぞれ独立交換できます。差し色は元のベストのネクタイ専用です。別パーツは試験的なフィットで、貫通する場合があります。色は元のテクスチャへの色調調整です。肌・衣装・靴の白は元の色を保ちます。':'前髪と後ろ髪は別々に選択できます。服を替えても、顔や髪は変わりません。衣装は動きによって貫通することがあります。'
      editor.append(note)
      if(key==='face'){
        tileChoices('eyes','目の形',eyeChoices,[
          'M4 13Q19 1 36 12Q20 21 4 13Z','M6 12Q20-2 34 12Q21 25 6 12Z',
          'M3 13Q20 5 37 11Q20 18 3 13Z','M4 16Q17 5 35 5Q24 19 4 16Z','M4 7Q21 6 36 16Q17 22 4 7Z',
          'M4 9Q17 3 36 13Q22 23 4 9Z','M3 14Q20 3 37 9Q22 18 3 14Z'])
        tileChoices('brows','眉の形',parts.authoredBrowShape.map((label,i)=>[label,{authoredBrowShape:i}]),[
          'M6 15Q20 6 34 12','M6 12L34 12','M6 16Q22 1 34 14','M6 17L34 7'])
      }
      if(key==='face'){
        tileChoices('contour','輪郭の形',faceChoices.contour)
        tileChoices('nose-preset','鼻の形',faceChoices.profile)
        tileChoices('mouth-preset','口の形',faceChoices.mouth)
      }
      if(key==='outfit')tileChoices('wardrobe','着こなし',wardrobeChoices(male))
      for(const k of available[key]||[])field(k)
    }else for(const k of groups[key][1])field(k)
    editor.scrollTop=0
    update()
  }
  for(const [key,[label]] of Object.entries(groups)){
    button(tabs,label,()=>{
      render(key)
      if(key!=='records')viewer.frameView(['face','color','hair'].includes(key),key==='figure')
    },'tab-'+key)
  }
  el('keep').onclick=()=>render('records')
  el('undo').onclick=()=>{
    const before=session.style.assetBase
    session.undo()
    if(session.style.assetBase!==before)render(tab)
    else update()
  }
  el('reset').onclick=()=>{change(heroineDraft);render('base');viewer.frameView(false)}
  el('random').onclick=()=>change(randomStyle())
  el('leave').onclick=()=>modal.close()
  el('apply').onclick=()=>{
    try{
      const file=avatarFile(session.style)
      result={file,height:session.style.height,target:+el('target').value}
      modal.close()
    }catch(error){report(error.message)}
  }
  document.body.append(modal)
  try{
    modal.showModal()
    try{records=library(window.localStorage)}catch{report('端末の保存領域を開けませんでした。')}
    viewer=preview(root,report)
    render('base')
    await new Promise(resolve=>modal.onclose=resolve)
    return result
  }finally{
    clearTimeout(timer)
    viewer?.dispose()
    modal.remove()
  }
}
