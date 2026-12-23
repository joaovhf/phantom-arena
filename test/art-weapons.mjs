// node test/art-weapons.mjs <outdir> "<query>|<w>x<h>|<name>" ...
import {serve} from './serve.mjs';import {createRequire} from 'module';import fs from 'fs';
const {chromium}=createRequire(import.meta.url)('playwright');const [out,...L]=process.argv.slice(2);fs.mkdirSync(out,{recursive:true});
const srv=await serve(0),port=srv.address().port,b=await chromium.launch();
for(const a of L){const [q,sz,n]=a.split('|'),[w,h]=sz.split('x').map(Number);const p=await b.newPage({viewport:{width:w,height:h}});p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>(/log=/.test(q)||['error','warning'].includes(m.type()))&&!/GPU stall|favicon/.test(m.text())&&console.log(n,m.text().slice(0,600)));
await p.goto(`http://localhost:${port}/test/art-weapons.html?${q}`);await p.waitForFunction('window.done',null,{timeout:90000}).catch(e=>console.log(n,'TIMEOUT'));console.log(n,(await p.evaluate('window.info')||[]).join(' '));await p.screenshot({path:`${out}/${n}.png`});await p.close()}
await b.close();srv.close();
