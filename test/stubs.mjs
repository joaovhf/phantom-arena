// módulos de arte provisórios, usados apenas se o real ainda não existir
import fs from 'fs';
const S = {
  'weapons3d.js': `import*as T from'three';export const loadWeaponAssets=async f=>f?.(1);export const createWeaponMesh=()=>{const g=new T.Group();g.add(new T.Mesh(new T.BoxGeometry(.05,.1,.8),new T.MeshStandardMaterial({color:0x333333})));return g}`,
  'viewmodel.js': `import*as T from'three';export const createViewModel=async()=>({object:new T.Group(),GLOVES:[{id:'black',name:'Tática preta',unlockLevel:1}],setWeapon(){},setGloves(){},setUniform(){},fire(){},reload(){},setADS(){},update(){},getMuzzleWorld(v){return this.object.getWorldPosition(v)}})`,
  'fx.js': `const n=()=>{};export const createFX=()=>({muzzleFlash:n,tracer:n,impact:n,bodyHit:n,shell:n,update:n,setQuality:n})`,
  'audio.js': `const n=()=>{};export const createAudio=()=>({unlock:n,shot:n,reload:n,empty:n,hit:n,kill:n,hurt:n,step:n,ui:n,radio:n,setListener:n,volume:1})`,
  'soldiers.js': `import*as T from'three';export const loadSoldierAssets=async f=>f?.(1);export const loadChar=async()=>{};export const hasModel=()=>true;export const createSoldier=()=>{const o=new T.Group(),m=new T.Mesh(new T.CapsuleGeometry(.25,1.3).translate(0,.9,0),new T.MeshStandardMaterial({color:0x556644}));o.add(m);return{object:o,update(){},hit(){},die(){this.dead=true;m.rotation.x=1.5},fire(){},muzzleWorld(v){return o.getWorldPosition(v)},dispose(){},dead:false,setLOD(){}}};export const createRemotePlayer=()=>({object:new T.Group(),update(d,s){this.object.position.set(...s.p)}})`,
};
export async function stub(page) { const used = []; for (const [f, b] of Object.entries(S)) if (process.env.STUB === 'all' || !fs.existsSync(new URL('../js/art/' + f, import.meta.url))) { used.push(f); await page.route('**/js/art/' + f, r => r.fulfill({ contentType: 'text/javascript', body: b })); } if (used.length) console.log('  provisórios:', used.join(', ')); }
