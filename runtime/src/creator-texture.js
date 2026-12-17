import {zlibSync} from 'fflate'

// Self-contained RGB PNG: no canvas, network, or external assets. Input is
// linear RGB; PNG texels are encoded in sRGB as required for glTF base color.
const byte=x=>Math.round(255*Math.max(0,Math.min(1,x<=.0031308?12.92*x:1.055*Math.pow(x,1/2.4)-.055)))
function chunk(type,data){
  const out=new Uint8Array(data.length+12),view=new DataView(out.buffer)
  view.setUint32(0,data.length);out.set(new TextEncoder().encode(type),4);out.set(data,8)
  let crc=0xffffffff
  for(let i=4;i<out.length-4;i++){
    crc^=out[i]
    for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
  }
  view.setUint32(out.length-4,(crc^0xffffffff)>>>0)
  return out
}
export const rgbPng=(w,h,rgb)=>colorPng(w,h,rgb,3)
export const rgbaPng=(w,h,rgba)=>colorPng(w,h,rgba,4)
function colorPng(w,h,rgb,channels){
  const header=new Uint8Array(13),view=new DataView(header.buffer)
  view.setUint32(0,w);view.setUint32(4,h);header[8]=8;header[9]=channels===4?6:2
  const raw=new Uint8Array(h*(1+w*channels))
  for(let y=0;y<h;y++)raw.set(rgb.subarray(y*w*channels,(y+1)*w*channels),y*(1+w*channels)+1)
  const parts=[Uint8Array.of(137,80,78,71,13,10,26,10),chunk('IHDR',header),
    chunk('IDAT',zlibSync(raw,{level:6})),chunk('IEND',new Uint8Array())]
  const out=new Uint8Array(parts.reduce((a,p)=>a+p.length,0));let at=0
  for(const p of parts){out.set(p,at);at+=p.length}
  return out
}

// Each authored part has its own padded chart: skin, iris, eyelids and hair
// never share a texel. Orthographic charts use original, pre-morph coordinates
// so edits and expressions do not slide the texture. Where surfaces overlap,
// the frontmost sample wins. This is a first-pass bake, not a production unwrap.
export function bakeCreatorAtlas(raw,colors,indices,charts,kind){
  const tile=kind==='Hair'?160:128,pad=4,span=tile-2*pad-1
  const cols=Math.min(8,Math.max(1,Math.ceil(Math.sqrt(charts.length))))
  const rows=Math.ceil(charts.length/cols),w=cols*tile,h=rows*tile
  if(!charts.length||w>2048||h>2048)throw Error('Creator atlas budget exceeded')
  const rgb=new Uint8Array(w*h*3),uv=new Float32Array(raw.length/3*2)
  for(let ci=0;ci<charts.length;ci++){
    const {first,last,from,to}=charts[ci],ox=(ci%cols)*tile,oy=Math.floor(ci/cols)*tile
    const lo=[Infinity,Infinity],hi=[-Infinity,-Infinity]
    for(let i=first;i<last;i++)for(let k=0;k<2;k++){
      lo[k]=Math.min(lo[k],raw[i*3+k]);hi[k]=Math.max(hi[k],raw[i*3+k])
    }
    const range=hi.map((v,k)=>Math.max(1e-7,v-lo[k]))
    const pts=[],pixels=new Float32Array(tile*tile*3),depth=new Float32Array(tile*tile).fill(-Infinity)
    const queue=new Int32Array(tile*tile);let read=0,write=0
    const mark=(x,y,z,c)=>{
      const at=y*tile+x
      if(z<depth[at])return
      if(depth[at]===-Infinity)queue[write++]=at
      depth[at]=z
      for(let k=0;k<3;k++)pixels[at*3+k]=c[k]
    }
    for(let i=first;i<last;i++){
      const x=pad+span*(raw[3*i]-lo[0])/range[0],y=pad+span*(hi[1]-raw[3*i+1])/range[1]
      pts.push([x,y,raw[3*i+2]])
      uv[2*i]=(ox+x+.5)/w;uv[2*i+1]=(oy+y+.5)/h
      mark(Math.round(x),Math.round(y),raw[3*i+2],colors.slice(i*3,i*3+3))
    }
    for(let i=from;i<to;i+=3){
      const ids=indices.slice(i,i+3),a=pts[ids[0]-first],b=pts[ids[1]-first],c=pts[ids[2]-first]
      const den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1])
      if(Math.abs(den)<1e-8)continue
      const xmin=Math.max(pad,Math.ceil(Math.min(a[0],b[0],c[0]))),xmax=Math.min(tile-pad-1,Math.floor(Math.max(a[0],b[0],c[0])))
      const ymin=Math.max(pad,Math.ceil(Math.min(a[1],b[1],c[1]))),ymax=Math.min(tile-pad-1,Math.floor(Math.max(a[1],b[1],c[1])))
      for(let y=ymin;y<=ymax;y++)for(let x=xmin;x<=xmax;x++){
        const u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/den
        const v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/den,t=1-u-v
        if(Math.min(u,v,t)<-1e-6)continue
        const z=u*a[2]+v*b[2]+t*c[2]
        mark(x,y,z,[0,1,2].map(k=>u*colors[ids[0]*3+k]+v*colors[ids[1]*3+k]+t*colors[ids[2]*3+k]))
      }
    }
    // Dilate edge colors into unused texels to prevent seams or black bleed.
    while(read<write){
      const at=queue[read++],x=at%tile,y=Math.floor(at/tile)
      for(const q of [x>0?at-1:-1,x<tile-1?at+1:-1,y>0?at-tile:-1,y<tile-1?at+tile:-1]){
        if(q<0||depth[q]!==-Infinity)continue
        depth[q]=depth[at];queue[write++]=q
        for(let k=0;k<3;k++)pixels[q*3+k]=pixels[at*3+k]
      }
    }
    // A subtle fine strand pattern on colored hair parts only, never on
    // accessory charts whose original color is constant.
    let varied=false
    for(let i=first+1;i<last&&!varied;i++)varied=[0,1,2].some(k=>Math.abs(colors[3*i+k]-colors[3*first+k])>.015)
    for(let y=0;y<tile;y++)for(let x=0;x<tile;x++){
      const at=(y*tile+x)*3,out=((oy+y)*w+ox+x)*3
      const strand=kind==='Hair'&&varied?1+.018*Math.sin(x*1.65+.28*Math.sin(y*.04))+.009*Math.cos(x*.78+y*.016):1
      for(let k=0;k<3;k++)rgb[out+k]=byte(pixels[at+k]*strand)
    }
  }
  return {uv,png:rgbPng(w,h,rgb),width:w,height:h}
}
