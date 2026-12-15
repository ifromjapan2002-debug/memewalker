// Offline asset conversion; Node 22+, no dependencies.
// Usage: node tools/build-creator-head.mjs base.obj head-oval.target head-round.target
// Writes neutral positions, topology and morph sampling data as JSON to stdout.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
function buildHeadData(obj,ovalText,roundText){
  const vertices=[],faces=[];let group="";
  for(const l of obj.split(/\r?\n/)){
    if(l.startsWith("v "))vertices.push(l.slice(2).trim().split(/\s+/).map(Number));
    if(l.startsWith("g "))group=l.slice(2).trim();
    if(l.startsWith("f ")&&group==="body"){
      const f=l.slice(2).trim().split(/\s+/).map(x=>Number(x.split("/")[0])-1);
      if(f.every(i=>vertices[i][1]>=6.25))for(let j=1;j<f.length-1;j++)faces.push([f[0],f[j],f[j+1]]);
    }
  }
  const readTarget=s=>new Map(s.split(/\r?\n/).filter(l=>/^\d+\s/.test(l)).map(l=>{const [i,...p]=l.trim().split(/\s+/).map(Number);return [i,p]}));
  const oval=readTarget(ovalText),round=readTarget(roundText),zero=[0,0,0];
  const tris=faces.map(ids=>{
    const [a,b,c]=ids.map(i=>vertices[i]);const den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
    return {ids,a,b,c,den,x0:Math.min(a[0],b[0],c[0]),x1:Math.max(a[0],b[0],c[0]),y0:Math.min(a[1],b[1],c[1]),y1:Math.max(a[1],b[1],c[1])};
  }).filter(t=>Math.abs(t.den)>1e-10);
  const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),smooth=x=>{x=clamp(x);return x*x*(3-2*x)};
  const yMap=[[-1,6.36],[-.86,6.49],[-.55,6.73],[-.335,6.94],[-.131,7.29],[.17,7.49],[.57,7.83],[.99,8.48]];
  const sourceY=y=>{let i=yMap.findIndex(p=>p[0]>=y);i=Math.max(1,i<0?yMap.length-1:i);const a=yMap[i-1],b=yMap[i];return a[1]+(b[1]-a[1])*clamp((y-a[0])/(b[0]-a[0]))};
  const sample=(x,y)=>{
    let best=null,depth=-Infinity;
    for(const t of tris){
      if(x<t.x0-1e-8||x>t.x1+1e-8||y<t.y0-1e-8||y>t.y1+1e-8)continue;
      const {a,b,c,den}=t,u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/den,v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/den,w=1-u-v;
      if(Math.min(u,v,w)<-1e-7)continue;
      const z=u*a[2]+v*b[2]+w*c[2];
      if(z>depth){depth=z;best={ids:t.ids,weights:[u,v,w],z};}
    }
    return best;
  };
  const W=49,H=65,field=[];
  for(let j=0;j<H;j++){
    const y=-1+1.99*j/(H-1),sy=sourceY(y),center=sample(0,sy)?.z??1.5;
    for(let i=0;i<W;i++){
      const x=i/(W-1)*.90,sx=x*.84,hit=sample(sx,sy),v=[0,0,0,0,0,0,0];
      const mask=smooth((y+.97)/.19)*(1-smooth((y-.20)/.48))*(1-smooth((x-.73)/.17));
      if(hit&&hit.z>.48&&mask>0){
        const ellipse=.48+(center-.48)*Math.sqrt(Math.max(0,1-(sx/.78)**2));
        v[0]=clamp((hit.z-ellipse)*.56,-.075,.060)*mask;
        for(const [k,target] of [[1,oval],[4,round]])for(let axis=0;axis<3;axis++){
          const n=hit.ids.reduce((sum,id,j)=>sum+(target.get(id)||zero)[axis]*hit.weights[j],0);
          v[k+axis]=clamp(n*[1.13,.9,.75][axis],-.105,.105)*mask;
        }
      }
      field.push(v);
    }
  }
  const filtered=field.map((v,k)=>{const x=k%W,y=Math.floor(k/W);return v.map((n,d)=>{
    let sum=n*4,weight=4;
    for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]])if(x+dx>=0&&x+dx<W&&y+dy>=0&&y+dy<H){sum+=field[(y+dy)*W+x+dx][d];weight++}
    return sum/weight;
  })});
  const quant=v=>Math.round(v*100000)/100000;
  const grid=filtered.flat().map(quant);
  const lookup=(x,y,k)=>{
    const u=clamp(Math.abs(x)/.9)*(W-1),v=clamp((y+1)/1.99)*(H-1),i=Math.min(W-2,Math.floor(u)),j=Math.min(H-2,Math.floor(v)),a=u-i,b=v-j;
    const at=(i,j)=>grid[(j*W+i)*7+k];
    return (1-b)*((1-a)*at(i,j)+a*at(i+1,j))+b*((1-a)*at(i,j+1)+a*at(i+1,j+1));
  };
  const profile=[[-1,.005,.008,.29],[-.982,.145,.146,.285],[-.935,.275,.270,.255],[-.868,.398,.396,.207],[-.790,.505,.515,.151],[-.700,.603,.625,.103],[-.610,.686,.686,.073],[-.530,.745,.726,.062],[-.450,.799,.774,.044],[-.350,.845,.817,.022],[-.235,.881,.846,.004],[-.110,.882,.856,-.008],[0,.871,.856,-.014],[.17,.869,.865,-.01],[.37,.844,.83,-.02],[.57,.773,.734,-.025],[.753,.628,.598,-.016],[.896,.421,.4,0],[.962,.19,.18,0],[.99,.001,.001,0]];
  const slopes=profile.map((row,i)=>[1,2,3].map(k=>{
    const prev=profile[i-1],next=profile[i+1],left=prev?(row[k]-prev[k])/(row[0]-prev[0]):null,right=next?(next[k]-row[k])/(next[0]-row[0]):null;
    if(left===null)return right;if(right===null)return left;if(left*right<=0)return 0;
    const h0=row[0]-prev[0],h1=next[0]-row[0],w0=2*h1+h0,w1=h1+2*h0;return (w0+w1)/(w0/left+w1/right);
  }));
  const rowAt=y=>{let i=profile.findIndex(r=>r[0]>y);if(i<0)i=profile.length-1;i=Math.max(1,i);const a=profile[i-1],b=profile[i],h=b[0]-a[0],t=clamp((y-a[0])/h),t2=t*t,t3=t2*t;
    return [y,...[1,2,3].map(k=>(2*t3-3*t2+1)*a[k]+(t3-2*t2+t)*h*slopes[i-1][k-1]+(-2*t3+3*t2)*b[k]+(t3-t2)*h*slopes[i][k-1])];
  };
  const nose=(x,y)=>.119*Math.exp(-((x/.104)**2)-(((y+.335)/.115)**2))+.043*Math.exp(-((x/.082)**2)-(((y+.19)/.19)**2))+.018*Math.exp(-((x/.126)**2)-(((y+.39)/.047)**2));
  const relief=(x,y)=>-.020*Math.exp(-(((Math.abs(x)-.38)/.23)**2)-(((y+.11)/.17)**2))+.021*Math.exp(-(((Math.abs(x)-.52)/.20)**2)-(((y+.35)/.15)**2))+.039*Math.exp(-((x/.19)**2)-(((y+.53)/.074)**2))-.022*Math.exp(-((x/.20)**2)-(((y+.69)/.075)**2))+.018*Math.exp(-((x/.22)**2)-(((y+.83)/.13)**2));
  const rings=profile.flatMap((a,i)=>i===profile.length-1?[a]:Array.from({length:4},(_,j)=>rowAt(a[0]+(profile[i+1][0]-a[0])*j/4))),N=88,positions=[],indices=[];
  for(let j=0;j<rings.length;j++){
    const [y,w,d,z]=rings[j];
    for(let i=0;i<N;i++){
      const a=2*Math.PI*i/N,x=w*Math.sin(a),c=Math.cos(a);
      const p=[x,y,z+d*c+clamp(c/.6)*nose(x,y)+clamp(c/.55)*(relief(x,y)+lookup(x,y,0))];
      positions.push(...p.map(quant));
      if(j<rings.length-1){const k=j*N+i,l=j*N+(i+1)%N;indices.push(k,l,k+N,l,l+N,k+N);}
    }
  }
  return {width:W,height:H,grid,positions,indices,sourceHeadTriangles:tris.length};
}
const expected=['d26635e9326e3cca30778fd7b9c00062b03cce09','66d8131706f7a95b763171c336801a76710f2971','86cde92780be65f10c267f2bee96ba3a1f1f4542']
const input=process.argv.slice(2)
if(input.length!==3)throw Error('Expected three pinned MakeHuman asset files')
const sources=input.map((path,i)=>{
  const b=readFileSync(path),sha=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')
  if(sha!==expected[i])throw Error('Unverified input: '+path)
  return b.toString('utf8')
})
console.log(JSON.stringify(buildHeadData(...sources)))
