// ADS check: sight line of every weapon + optic must pass the screen centre. node test/art-weapons-ads.mjs
import {serve} from './serve.mjs';import {createRequire} from 'module';const {chromium}=createRequire(import.meta.url)('playwright');
const srv=await serve(0),b=await chromium.launch(),p=await b.newPage({viewport:{width:844,height:390}});p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto(`http://localhost:${srv.address().port}/test/art-weapons.html?vm=pistol`);await p.waitForFunction('window.done');
const r=await p.evaluate(async()=>{const T=await import('three');const cam=vm.object.parent,out=[];let bad=0;
for(const w of ['pistol','assault','carbine','smg','sniper','shotgun','lmg'])for(const optic of ['iron','reddot','holo','scope'])for(const zoom of [1,1.6]){vm.setWeapon(w,{optic,grip:'angled',mag:'ext'},{instant:true});
 cam.fov=50;cam.zoom=zoom;cam.updateProjectionMatrix();cam.userData.zoom=zoom;vm.object.scale.set(1/zoom,1/zoom,1);vm.setADS(true);let m=[0,0],n=0;for(let i=0;i<240;i++){vm.update(1/60,{});if(i<90)continue;cam.updateMatrixWorld(true);const g=vm.weapon,s=g.userData.sight;
 const a=s.clone().applyMatrix4(g.matrixWorld).project(cam),c=s.clone().add(new T.Vector3(0,0,-20)).applyMatrix4(g.matrixWorld).project(cam);m[0]=Math.max(m[0],Math.hypot(a.x*422,a.y*195));m[1]=Math.max(m[1],Math.hypot(c.x*422,c.y*195));}
 if(m[0]>4||m[1]>4)bad++;out.push(`${w}/${optic}/z${zoom} sight ${m[0].toFixed(1)}px far ${m[1].toFixed(1)}px`)}
return{out,bad}});console.log(r.out.join('\n'));console.log(r.bad?'FAIL '+r.bad:'OK');process.exitCode=r.bad?1:0;await b.close();srv.close();
