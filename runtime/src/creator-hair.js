// Original continuous scalp-to-hem topology. The crown and rear drape
// share the same boundary vertices, with no separately overlaid rear cap.
export function rearHair(head,chest,base,shade,mix,style={}){
  const n=96, crown=24, length=40, start=21, end=75
  const vertices=[],triangles=[],rings=[]
  const clamp=t=>Math.max(0,Math.min(1,t))
  const smooth=t=>{t=clamp(t);return t*t*(3-2*t)}
  const tau=Math.PI*2
  const add=(p,bone,color,uv)=>{vertices.push({p,bone,color,uv});return vertices.length-1}
  const quad=(a,b,c,d)=>triangles.push([a,c,b],[b,c,d])
  const contour=(a,y,t)=>{
    const flow=.013*Math.cos(a*21+y*.75)+.008*Math.sin(a*43-y*.9)
    const shine=.20*Math.exp(-(((y-.62-.08*Math.cos(a*3))/.20)**2))
      +.13*Math.exp(-(((y+1.65+.19*Math.sin(a*2))/.37)**2))
    return mix(shade(base,.79+.12*Math.cos(a*21+y*.75)+.045*Math.sin(a*43-y)), '#fff2d3',shine*(1-.28*t))
  }
  // Rounded crown: the forehead edge is high, sides and nape descend.
  for(let j=0;j<=crown;j++){
    const ring=[],t=j/crown
    for(let i=0;i<n;i++){
      const a=i*tau/n,s=Math.sin(a),c=Math.cos(a)
      const rear=smooth((.20-c)/1.2)
      const edge=.24-.80*rear
      const angle=t*Math.acos(edge/1.08)
      const radial=Math.max(.003,Math.sin(angle))
      const y=1.10*Math.cos(angle)
      const relief=(.012*Math.cos(a*21+y*.7)+.007*Math.sin(a*43-y))*smooth(t*2)
      ring.push(add([s*radial*(.98+relief),y,-.055+c*radial*(.96+relief)],head,contour(a,y,0),[i/n,1-.32*t,1]))
    }
    rings.push(ring)
    if(j)for(let i=0;i<n;i++)quad(rings[j-1][i],rings[j-1][(i+1)%n],ring[i],ring[(i+1)%n])
  }
  const pole=add([0,1.103,-.055],head,shade(base,.96),[.5,1,1])
  for(let i=0;i<n;i++)triangles.push([pole,rings[0][i],rings[0][(i+1)%n]])
  // Continue exactly from the rear sector of the final scalp ring.
  let previous=rings.at(-1).slice(start,end+1)
  const roots=previous.map(i=>vertices[i].p)
  for(let j=1;j<=length;j++){
    const t=j/length,ring=[]
    for(let i=start;i<=end;i++){
      const a=i*tau/n,u=(i-start)/(end-start)*2-1,s=Math.sin(a),c=Math.cos(a)
      const root=roots[i-start],f=smooth(t/.30)
      const hem=(-4.24+.42*Math.abs(u)+.19*Math.sin(u*5.1+.6)+.12*Math.sin(u*19+.8))*(style.backLength??100)/100
      const y=root[1]+(hem-root[1])*t
      const wave=.034*Math.sin(a*15+y*.54)+.012*Math.sin(a*31-y*.45)
      const tx=s*(1.24+.09*Math.sin(Math.PI*t)+wave)*((style.backVolume??100)/100)+.04*Math.sin(t*4)
      const tz=-.81-.48*Math.max(0,-c)-wave+.07*Math.sin(t*4+u*2)
      const p=[root[0]+(tx-root[0])*f,y,root[2]+(tz-root[2])*f]
      ring.push(add(p,[head,chest,.88*smooth((-y-.45)/2.25)],contour(a,y,t),[i/n,.68*(1-t),1]))
    }
    for(let i=0;i<ring.length-1;i++)quad(previous[i],previous[i+1],ring[i],ring[i+1])
    previous=ring
  }
  // Add the inner wall and close all boundary edges. Every edge has
  // exactly two incident triangles; the crown-to-drape seam is welded.
  const count=vertices.length,outer=triangles.slice(),edges=new Map()
  for(const f of outer)for(let i=0;i<3;i++){
    const a=f[i],b=f[(i+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(':')
    if(edges.has(key))edges.get(key).n++;else edges.set(key,{a,b,n:1})
  }
  for(let i=0;i<count;i++){
    const v=vertices[i],p=v.p
    vertices.push({...v,p:[p[0]*.974,p[1]-.009*smooth((p[1]+.5)/1.6),p[2]*.974],color:shade(base,.66),uv:[v.uv[0],v.uv[1],0]})
  }
  for(const [a,b,c] of outer)triangles.push([a+count,c+count,b+count])
  for(const {a,b,n} of edges.values())if(n===1)triangles.push([b,a,a+count],[b,a+count,b+count])
  return {vertices,triangles}
}

export function frontFringe(head,base,shade,mix,style){
  // A single curved, closed fringe shell. Angular coordinates follow the
  // forehead; relief and the scalloped hem define the individual locks.
  const columns=84,levels=24,vertices=[],triangles=[];
  const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t)};
  const kind=style.fringe;
  // Broad, deliberately unequal locks rather than a corrugated fringe.
  const edges=kind===0?[-1,-.78,-.49,-.10,.24,.58,.80,1]:
    kind===1?[-1,-.74,-.43,-.14,.18,.45,.73,1]:[-1,-.70,-.32,0,.32,.70,1];
  const tips=kind===0?[.20,.13,.075,.045,.12,.18,.20]:
    kind===1?[.15,.12,.16,.13,.14,.12,.17]:[.13,.19,.43,.43,.19,.13];
  const add=(p,color,uv)=>{vertices.push({p,bone:head,color,uv});return vertices.length-1};
  for(const inner of [false,true])for(let j=0;j<=levels;j++){
    const t=j/levels;
    for(let i=0;i<=columns;i++){
      const u=2*i/columns-1, a=Math.abs(u);
      const k=Math.min(tips.length-1,Math.max(0,edges.findIndex((e,i)=>i>0&&u<=e)-1));
      const f=(u-edges[k])/(edges[k+1]-edges[k]);
      const ridge=Math.pow(Math.max(0,Math.sin(Math.PI*f)),.82);
      // Interpolate a shared hem height at every lock boundary. The central
      // tip is longer and gently rounded; adjacent locks never form cracks.
      const left=k===0?tips[k]+.075:Math.max(tips[k-1],tips[k])+.078;
      const right=k===tips.length-1?tips[k]+.075:Math.max(tips[k],tips[k+1])+.078;
      const baseHem=f<.62?left+(tips[k]-left)*Math.pow(f/.62,.84):tips[k]+(right-tips[k])*Math.pow((f-.62)/.38,.72);
      const hem=Math.max(.015,baseHem-((style.fringeLength??100)-100)*.0025);
      const root=.29+.07*a;
      const polar=root+(Math.acos(hem/1.105)-root)*t;
      const sweep=kind===0?-.13*(1-t)+.22*Math.sin(Math.PI*t)*(1-.55*a):
        kind===2?.16*u*Math.sin(Math.PI*t):.035*Math.sin(u*4)*Math.sin(Math.PI*t);
      const theta=u*(.70+.35*smooth(t))+sweep;
      const relief=(.015+.047*ridge)*smooth(t*3)*(1-.53*smooth((t-.82)/.18));
      const radius=1.018+relief-(inner?.023:0);
      const y=1.105*Math.cos(polar)-(inner?.002:0);
      const p=[radius*Math.sin(polar)*Math.sin(theta),y,-.035+radius*Math.sin(polar)*Math.cos(theta)];
      const highlight=.24*Math.exp(-(((t-.46-.065*Math.sin(u*4))/.15)**2));
      const tone=inner?shade(base,.68):mix(shade(base,.86+.14*ridge*smooth(t*3)), '#fff2da',highlight*(.84+.16*ridge));
      add(p,tone,[i/columns,1-t,inner?0:1]);
    }
  }
  const stride=columns+1,count=(levels+1)*stride;
  for(let j=0;j<levels;j++)for(let i=0;i<columns;i++){
    const a=j*stride+i,b=a+stride,c=a+1,d=b+1;
    triangles.push([a,b,c],[c,b,d],[a+count,c+count,b+count],[c+count,d+count,b+count]);
  }
  // Follow the oriented exterior boundary, then close it against the inner wall.
  const boundary=[];
  for(let j=0;j<levels;j++)boundary.push([j*stride,(j+1)*stride]);
  for(let i=0;i<columns;i++)boundary.push([levels*stride+i,levels*stride+i+1]);
  for(let j=levels;j>0;j--)boundary.push([j*stride+columns,(j-1)*stride+columns]);
  for(let i=columns;i>0;i--)boundary.push([i,i-1]);
  for(const [a,b] of boundary)triangles.push([b,a,a+count],[b,a+count,b+count]);
  return {vertices,triangles};
}
