// Continuous rear hair shell. Coordinates are head-local. Root follows head;
// lower lengths follow the upper torso rather than nine independent spikes.
export function rearHair(head,chest,base,shade,mix){
  const n=56,m=36,vertices=[],triangles=[]
  const rows=[[.47,.83,.70],[.09,1.00,.88],[-.55,1.02,.94],[-1.15,1.09,.97],[-2,1.23,1.10],[-3,1.30,1.19],[-4.05,1.27,1.12]]
  const smooth=t=>t*t*(3-2*t)
  for(let j=0;j<=m;j++){
    const q=j/m*(rows.length-1),k=Math.min(rows.length-2,Math.floor(q)),t=q-k
    const [y,w,z]=rows[k].map((v,i)=>v+(rows[k+1][i]-v)*t)
    for(let i=0;i<=n;i++){
      const u=i/n*2-1,a=u*1.38,flow=.022*Math.sin(u*36+y*.7)+.012*Math.sin(u*71-y)
      const tip=smooth(Math.max(0,(j/m-.82)/.18))
      const p=[Math.sin(a)*w,y+tip*(.10*Math.cos(u*25)+.11*Math.abs(u)), -Math.cos(a)*(z+flow)-.30*(1-Math.cos(a))-.09]
      const f=smooth(Math.max(0,Math.min(1,(-y-.48)/2.2)))
      const light=.23*Math.exp(-(((y+.45)/.27)**2))+.18*Math.exp(-(((y+2.1)/.45)**2))
      const tone=mix(shade(base,.73+.17*Math.cos(u*36+y*.7)), '#fff4dd',light)
      vertices.push({p,bone:[head,chest,f*.88],color:tone})
      if(j<m&&i<n){const v=j*(n+1)+i;triangles.push([v,v+1,v+n+1],[v+1,v+n+2,v+n+1])}
    }
  }
  // Both faces of the thin shell must render in external VRM viewers.
  const count=vertices.length
  for(let i=0;i<count;i++){const v=vertices[i];vertices.push({...v,p:[v.p[0],v.p[1],v.p[2]+.027],color:shade(base,.61)})}
  const front=triangles.slice()
  for(const [a,b,c] of front)triangles.push([a+count,c+count,b+count])
  const edge=(a,b)=>triangles.push([a,a+count,b],[b,a+count,b+count])
  for(let i=0;i<n;i++){edge(i,i+1);const k=m*(n+1)+i;edge(k+1,k)}
  for(let j=0;j<m;j++){const k=j*(n+1);edge(k+n,k+n+n+1);edge(k+n+1,k)}
  return {vertices,triangles}
}
