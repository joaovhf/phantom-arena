import {NodeIO} from '@gltf-transform/core';import fs from 'fs';
const S=process.env.HANDS_SRC; // unpacked @webxr-input-profiles/assets/dist/profiles/generic-hand/
const io=new NodeIO();
for(const side of ['right','left']){const d=await io.read(S+side+'.glb');const p=d.getRoot().listMeshes()[0].listPrimitives()[0];
 const g=(n)=>p.getAttribute(n);const P=g('POSITION'),J=g('JOINTS_0'),W=g('WEIGHTS_0'),I=p.getIndices();const joints=d.getRoot().listSkins()[0].listJoints();const nm=joints.map(j=>j.getName()),jp=joints.map(j=>j.getTranslation());
 // weld by position
 let V=[],S2=[],map=[];const h={};for(let i=0;i<P.getCount();i++){const v=P.getElement(i,[]),k=v.map(x=>Math.round(x*1e5)).join();if(h[k]===undefined){h[k]=V.length;V.push(v);const w=new Float64Array(25),j=J.getElement(i,[]),ww=W.getElement(i,[]);for(let q=0;q<4;q++)w[j[q]]+=ww[q];S2.push(w)}map.push(h[k])}
 let F=[];for(let i=0;i<I.getCount();i+=3){const t=[0,1,2].map(k=>map[I.getScalar(i+k)]);if(t[0]!=t[1]&&t[1]!=t[2]&&t[0]!=t[2])F.push(t)}
 const loop=()=>{const E={},nb=V.map(()=>new Set());for(const t of F)for(let k=0;k<3;k++){const a=t[k],b=t[(k+1)%3],c=t[(k+2)%3];nb[a].add(b);nb[b].add(a);const key=a<b?a+','+b:b+','+a;(E[key]??={a:Math.min(a,b),b:Math.max(a,b),o:[]}).o.push(c)}
  const mix=(L)=>{const v=[0,0,0],w=new Float64Array(25);for(const [i,k] of L){for(let q=0;q<3;q++)v[q]+=V[i][q]*k;for(let q=0;q<25;q++)w[q]+=S2[i][q]*k}return[v,w]};
  const bd=V.map(()=>[]);for(const e of Object.values(E))if(e.o.length<2){bd[e.a].push(e.b);bd[e.b].push(e.a)}
  const NV=[],NS=[];V.forEach((_,i)=>{let L;if(bd[i].length==2)L=[[i,.75],[bd[i][0],.125],[bd[i][1],.125]];else{const n=nb[i].size,be=n==3?3/16:3/(8*n);L=[[i,1-n*be],...[...nb[i]].map(j=>[j,be])]}const[v,w]=mix(L);NV.push(v);NS.push(w)});
  for(const e of Object.values(E)){const[v,w]=mix(e.o.length==2?[[e.a,.375],[e.b,.375],[e.o[0],.125],[e.o[1],.125]]:[[e.a,.5],[e.b,.5]]);e.i=NV.length;NV.push(v);NS.push(w)}
  const k=(a,b)=>E[a<b?a+','+b:b+','+a].i;F=F.flatMap(([a,b,c])=>{const x=k(a,b),y=k(b,c),z=k(c,a);return[[a,x,z],[x,b,y],[z,y,c],[x,y,z]]});V=NV;S2=NS};
 loop();
 const N=V.map(()=>[0,0,0]);const nrm=()=>{N.forEach(n=>n.fill(0));for(const[a,b,c]of F){const u=V[b].map((x,i)=>x-V[a][i]),v=V[c].map((x,i)=>x-V[a][i]);const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];for(const q of[a,b,c])for(let i=0;i<3;i++)N[q][i]+=n[i]}for(const n of N){const l=Math.hypot(...n)||1;n[0]/=l;n[1]/=l;n[2]/=l}};nrm();
 const sx=side=='right'?1:-1;V.forEach((v,i)=>{const k=.0010+.0012*Math.min(1,Math.max(0,(v[1]-.0)/.05));for(let q=0;q<3;q++)v[q]+=N[i][q]*k}); // glove thickness
 const chains={thumb:[1,2,3,4],i:[6,7,8,9],m:[11,12,13,14],r:[16,17,18,19],p:[21,22,23,24]};
 const col=V.map((v,i)=>{let best=1e9,t=0;for(const[k,c]of Object.entries(chains)){const L=c.slice(1).map((b,q)=>Math.hypot(...jp[b].map((x,z)=>x-jp[c[q]][z])));const T=L.reduce((a,b)=>a+b);let acc=0;for(let q=0;q<3;q++){const a=jp[c[q]],b=jp[c[q+1]],ab=b.map((x,z)=>x-a[z]),av=v.map((x,z)=>x-a[z]);const l2=ab.reduce((s,x)=>s+x*x,0);let u=ab.reduce((s,x,z)=>s+x*av[z],0)/l2;const uc=Math.min(q==2?1.6:1,Math.max(q==0?-1.2:0,u));const dd=Math.hypot(...av.map((x,z)=>x-ab[z]*uc));if(dd<best-1e-6){best=dd;t=(acc+uc*L[q])/T}acc+=L[q]}}
  return[.5+.5*N[i][0]*sx,Math.min(1,Math.max(0,.3+.6*t)),.5+.5*N[i][2],Math.min(1,Math.max(0,(v[1]+.14)/.24))]});
 console.log(side,V.length,F.length,'wrist slice',[.03,.045,.06,.07].map(y=>{const s=V.filter(v=>Math.abs(v[1]-y)<.006);return[y,...[0,2].flatMap(a=>[Math.min(...s.map(v=>v[a])),Math.max(...s.map(v=>v[a]))]).map(x=>+x.toFixed(4))]}).join(' | '));
 const b=d.getRoot().listBuffers()[0],acc=(a,t)=>d.createAccessor().setArray(a).setType(t).setBuffer(b);
 const j4=[],w4=[];S2.forEach(w=>{const o=[...w.keys()].sort((a,b)=>w[b]-w[a]).slice(0,4);const s=o.reduce((a,q)=>a+w[q],0);j4.push(...o);w4.push(...o.map(q=>w[q]/s))});
 p.setAttribute('POSITION',acc(new Float32Array(V.flat()),'VEC3')).setAttribute('NORMAL',acc(new Float32Array(N.flat()),'VEC3')).setAttribute('JOINTS_0',acc(new Uint8Array(j4),'VEC4')).setAttribute('WEIGHTS_0',acc(new Float32Array(w4),'VEC4')).setAttribute('COLOR_0',acc(new Float32Array(col.flat()),'VEC4'))
  .setAttribute('TEXCOORD_0',acc(new Float32Array(V.flatMap((v,i)=>{const n=N[i].map(Math.abs);return n[0]>=n[1]&&n[0]>=n[2]*.8?[v[2]*40,v[1]*40]:n[2]>n[1]?[v[0]*40,v[1]*40]:[v[2]*40,v[0]*40]})),'VEC2')).setIndices(acc(new Uint16Array(F.flat()),'SCALAR'));
 for(const a of d.getRoot().listAccessors())if(!a.listParents().some(q=>q.propertyType!='Root'))a.dispose();
 fs.writeFileSync('/home/user/phantom-arena/assets/hands/'+side+'.glb',await io.writeBinary(d));}
