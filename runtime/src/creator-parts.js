import {manufacturedParts} from '../assets/creator-parts/index.js'
// Original temporary modular avatar. All lengths are fractions of standing
// height until serialization. Part numbers are append-only per category.
export const parts = {
  authoredBrowShape:['元の眉','平行','アーチ','上がり眉'],
  authoredMaleHair:['元のヘア','流し髪（CC0）'],
  authoredMaleOutfit:['元のベスト','パーカー（CC0）'],
  authoredBottomMode:['上衣と同じ','個別指定'],
  authoredHair:['ボブ','ストレートロング','肩丈ミディアム','ウェーブロング','ショートボブ'],
  authoredAccessory:['なし','髪リボンと星','素材の飾り',...manufacturedParts.map(p=>p.title)],
  authoredFringe:['ベーシック','斜め流し','丸みのある前髪','束感のある前髪','短め'],
  authoredIrisStyle:['元の質感','明るい虹彩'],
  authoredCrownLock:['なし','トップの毛束'],
  authoredOutfit:['元の衣装','別衣装（CC0）','ブレザー＋スカパン','半袖シャツ＋スカパン'],
  bodyProfile:['従来','自然な人体','一体型','独立素体'],
  faceBasis:['従来の顔','基準メッシュ'],
  assetBase:['独自生成','CC0 実メッシュ','CC0 男性実メッシュ'],
  fringe:['流し','ラウンド','センター'],
  sides:['ショート','揺れる束','三つ編み'],
  back:['ボブ','ツインテール','お団子','ロング'],
  jacket:['パーカー','ブルゾン','セーラー','テーラード'],
  bottom:['パンツ','プリーツ・スカパン'],
  shoes:['スニーカー','ブーツ','ハイカット','ローファー'],
  ornament:['なし','星のピン','丸めがね','ヘッドホン'],
  makeup:['なし','チーク','そばかす','リップ']
}
export const bounds = {
  authoredCheeks:[-100,100,1],authoredChinLength:[-100,100,1],authoredMouthHeight:[-100,100,1],authoredEyeGap:[-100,100,1],authoredLegVolume:[-100,100,1],authoredShoulders:[-100,100,1],authoredWaist:[-100,100,1],authoredHipWidth:[-100,100,1],authoredLegLength:[-100,100,1],authoredEyeWidth:[-100,100,1],authoredEyeHeight:[-100,100,1],authoredEyeTilt:[-100,100,1],authoredLongLength:[85,115,1],height:[110,210,1], heads:[4,7,.1], shoulders:[80,120,1],
  faceShape:[-100,100,1],fringeLength:[80,120,1],sideLength:[75,130,1],backLength:[70,130,1],backVolume:[85,120,1],skirtLength:[100,125,1],
  arms:[85,115,1], legs:[88,112,1], build:[78,125,1],
  chestFit:[88,112,1],waistFit:[85,115,1],hipFit:[88,115,1],
  width:[-100,100,1], jaw:[-100,100,1], eyeSize:[-100,100,1], eyeSpace:[-100,100,1],
  angle:[-100,100,1], nose:[-100,100,1], lips:[-100,100,1], brows:[-100,100,1], ears:[-100,100,1]
}
export const colors = {
  authoredSkin:['#ffffff','#ffdfce','#e8bd9d','#bb886a','#8b604d','#63463a'],
  authoredBottom:['#ffffff','#b96a6c','#759cb5','#b7a18a','#55456b','#333333'],
  authoredShoes:['#ffffff','#b9a58c','#d3a2a9','#668dba','#454555','#333333'],
  skin:['#ffdcbb','#ecb993','#f8cfaf','#d49369','#ae7657','#885745','#633e35'],
  hair:['#303050','#623453','#ada0c6','#f5b877','#287482','#aa543b','#302520'],
  iris:['#219ea3','#9071c9','#6a9b57','#266abc','#be7b36','#754339','#f35e6f'],
  jacketColor:['#128e96','#ed7954','#454882','#ecb443','#ebccdf','#623459','#3d4c67'],
  trim:['#ffbf5e','#c6faef','#ff876d','#88c4ee','#ffb8c3','#98e49b','#efefea']
}
export const defaults = {
  authoredCheeks:0,authoredChinLength:0,authoredMouthHeight:0,authoredEyeGap:0,authoredFringe:0,authoredIrisStyle:0,authoredCrownLock:0,authoredAccessory:2,authoredLegVolume:0,authoredBrowShape:0,authoredShoulders:0,authoredWaist:0,authoredHipWidth:0,authoredLegLength:0,authoredEyeWidth:0,authoredEyeHeight:0,authoredEyeTilt:0,authoredMaleHair:0,authoredMaleOutfit:0,authoredBottomMode:0,authoredLongLength:100,authoredSkin:'#ffffff',authoredBottom:'#ffffff',authoredShoes:'#ffffff',
  height:158,heads:4.8,shoulders:100,arms:100,legs:100,build:100,
  chestFit:100,waistFit:100,hipFit:100,
  width:0,jaw:0,eyeSize:0,eyeSpace:0,angle:0,nose:0,lips:0,brows:0,ears:0,
  skin:colors.skin[0],hair:colors.hair[0],iris:colors.iris[0],jacketColor:colors.jacketColor[0],trim:colors.trim[0],
  authoredHair:0,authoredOutfit:0,assetBase:0,bodyProfile:0,faceBasis:0,faceShape:0,fringeLength:100,sideLength:100,backLength:100,backVolume:100,skirtLength:100,fringe:0,sides:1,back:0,jacket:0,bottom:0,shoes:0,ornament:1,makeup:1
}
export const presets = [
  ['ミント',defaults],
  ['あんず',{...defaults,hair:'#753f32',iris:'#4b7857',skin:'#d49369',jacketColor:'#e2694d',trim:'#ffcb6e',
    height:165,heads:5.4,legs:108,brows:54,eyeSize:-27,angle:40,width:-35,sides:0,back:2,fringe:2,jacket:1,shoes:2,ornament:3,makeup:2}],
  ['すみれ',{...defaults,hair:'#b2a1ce',iris:'#6462ad',skin:'#f8cfaf',jacketColor:'#454882',trim:'#ff9176',
    height:148,heads:4.3,build:92,eyeSize:22,jaw:-54,angle:-20,sides:2,back:1,fringe:1,jacket:2,shoes:1,ornament:2,makeup:3}],
  ['成人・ロングヘア',{...defaults,bodyProfile:1,height:160,heads:6.5,legs:109,shoulders:100,build:96,
    hair:'#e6b66c',iris:'#487b53',jacketColor:'#29354f',trim:'#a42f47',back:3,sides:1,ornament:0,makeup:1}],
  ['成人・一体型',{...defaults,bodyProfile:2,jacket:3,shoes:3,height:160,heads:6.5,legs:104,shoulders:93,arms:94,build:96,chestFit:102,waistFit:95,hipFit:105,
    hair:'#e6b66c',iris:'#487b53',jacketColor:'#29354f',trim:'#a42f47',back:3,sides:1,ornament:0,makeup:1}],
  ['ヒロイン・試作',{...defaults,bodyProfile:3,jacket:3,bottom:1,shoes:3,height:160,heads:6.6,legs:104,shoulders:93,arms:94,build:96,chestFit:102,waistFit:95,hipFit:105,
    hair:'#e6b66c',iris:'#487b53',jacketColor:'#29354f',trim:'#a42f47',back:3,sides:1,ornament:0,makeup:1,jaw:-24,eyeSize:-9}]
]
// Opt-in asset-based preset; previous preset IDs remain stable.
presets.push(['基準メッシュ・試作',{...presets[5][1],faceBasis:1,faceShape:-35}])
presets.push(['CC0 実メッシュ・試作',{...defaults,assetBase:1,height:162,heads:6.6,width:0,hair:'#192438',iris:'#ffffff',jacketColor:'#ffffff',trim:'#ffffff'}])
presets.push(['CC0 男性・試作',{...defaults,assetBase:2,height:185,heads:7,width:0,hair:'#192438',iris:'#ffffff',jacketColor:'#ffffff',trim:'#ffffff'}])
// The approved concept is the art direction; this is an editable 3D draft
// built on the documented CC0 meshes, not a reconstruction of the image.
export const heroineDraft = Object.freeze({
  ...presets[7][1],height:160,authoredHair:1,authoredFringe:1,authoredAccessory:0,authoredIrisStyle:1,authoredCrownLock:1,authoredLongLength:108,authoredOutfit:2,
  hair:'#f5cf78',iris:'#93d6ab',jacketColor:'#263758',trim:'#802943',
  authoredBottomMode:1,authoredBottom:'#343956',authoredSkin:colors.authoredSkin[1],authoredWaist:-24,authoredEyeWidth:-12,
  authoredEyeHeight:25,authoredEyeTilt:17,authoredLegVolume:52,authoredBrowShape:2,jaw:-13,nose:-16,lips:12
})
export const visiblePresets = [
  ['ヒロイン・3D試作',heroineDraft,'heroine'],...presets.slice(7).map(([name,d],i)=>[name,d,i+7])
]

export const eyeChoices=[
  ['標準',0,0,0],['丸目',-30,72,0],['切れ長',55,-65,0],
  ['つり目',12,-12,85],['たれ目',8,15,-82],['やさしい目',14,30,-25],['涼しげ',38,-35,35]
].map(([name,w,h,t])=>[name,{authoredEyeWidth:w,authoredEyeHeight:h,authoredEyeTilt:t}])

export const isOriginalOutfit=id=>id===2||id===3
export const faceChoices={
  contour:[['標準',{width:0,jaw:0,authoredCheeks:0,authoredChinLength:0}],
    ['丸顔',{width:28,jaw:-23,authoredCheeks:47,authoredChinLength:-35}],
    ['卵型',{width:-26,jaw:-31,authoredCheeks:10,authoredChinLength:17}],
    ['ほっそり',{width:-27,jaw:-8,authoredCheeks:-42,authoredChinLength:18}],
    ['逆三角',{width:24,jaw:-47,authoredCheeks:16,authoredChinLength:22}],
    ['すっきり',{width:-6,jaw:38,authoredCheeks:-18,authoredChinLength:-9}]],
  profile:[['標準',{nose:0}],['控えめ',{nose:-43}],['はっきり',{nose:51}]],
  mouth:[['標準',{lips:0}],['小さめ',{lips:-48}],['広め',{lips:49}]]
}
export const usesLongDonor=id=>id===1||id===2||id===3

export function wardrobeChoices(male){
  const top=male?'authoredMaleOutfit':'authoredOutfit'
  return [
    [male?'ベスト':'制服',{[top]:0,jacketColor:'#ffffff',trim:'#ffffff',authoredBottomMode:0,authoredBottom:'#ffffff'}],
    [male?'パーカー':'リボン制服',{[top]:1,jacketColor:'#ffffff',trim:'#ffffff',authoredBottomMode:0,authoredBottom:'#ffffff'}],
    ['ネイビー配色',{[top]:male?0:1,jacketColor:'#576d9f',trim:'#a8445c',authoredBottomMode:1,authoredBottom:'#637695'}],
    ['セージ配色',{[top]:1,jacketColor:'#8fb59f',trim:'#fff0cf',authoredBottomMode:1,authoredBottom:'#9c8c75'}],
    ...(male?[]:[['紺ブレザー',{[top]:2,jacketColor:heroineDraft.jacketColor,trim:heroineDraft.trim,authoredBottomMode:1,authoredBottom:heroineDraft.authoredBottom}],
      ['チャコール',{[top]:2,jacketColor:'#3b3d48',trim:'#773346',authoredBottomMode:1,authoredBottom:'#333340'}],
      ['深緑ブレザー',{[top]:2,jacketColor:'#294b45',trim:'#604357',authoredBottomMode:1,authoredBottom:'#2c373c'}],
      ['半袖シャツ',{[top]:3,jacketColor:'#e6e9f3',trim:'#802943',authoredBottomMode:1,authoredBottom:'#343956'}]])
  ]
}
export function settings(raw={}) {
  const out={...defaults}
  for(const [k,[min,max,step]] of Object.entries(bounds)){
    const n=raw?.[k]
    if(Number.isFinite(n))out[k]=+Math.max(min,Math.min(max,Math.round(n/step)*step)).toFixed(2)
  }
  for(const [k,list] of Object.entries(parts))if(Number.isInteger(raw?.[k])&&raw[k]>=0&&raw[k]<list.length)out[k]=raw[k]
  // Save migration only: a legacy original costume implied this face
  // and hair finish. Once normalized, outfit edits no longer change them.
  if(raw?.assetBase===1&&isOriginalOutfit(raw?.authoredOutfit)){
    if(raw.authoredIrisStyle===undefined)out.authoredIrisStyle=1
    if(raw.authoredCrownLock===undefined)out.authoredCrownLock=1
    if(raw.authoredAccessory===undefined)out.authoredAccessory=0
    if(raw.authoredFringe===undefined)out.authoredFringe=1
  }
  for(const k of Object.keys(colors))if(typeof raw?.[k]==='string'&&/^#[\da-f]{6}$/i.test(raw[k]))out[k]=raw[k]
  return out
}
export function randomStyle(rng=Math.random){
  const pick=xs=>xs[Math.floor(rng()*xs.length)]
  const result={}
  for(const [k,[lo,hi]] of Object.entries(bounds))result[k]=lo+(hi-lo)*(rng()+rng())/2
  for(const [k,palette] of Object.entries(colors))result[k]=pick(palette)
  for(const [k,list] of Object.entries(parts))result[k]=Math.floor(rng()*list.length)
  // Random procedural presets must not unexpectedly select an authored base.
  result.assetBase=0
  result.authoredLegVolume=0;result.authoredShoulders=0;result.authoredWaist=0;result.authoredHipWidth=0;result.authoredLegLength=0
  result.authoredEyeGap=0;result.authoredEyeWidth=0;result.authoredEyeHeight=0;result.authoredEyeTilt=0
  result.authoredHair=0;result.authoredOutfit=0;result.authoredMaleHair=0;result.authoredMaleOutfit=0
  return settings(result)
}
