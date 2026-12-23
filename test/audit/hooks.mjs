import { register } from 'module'; const V = new URL('../../vendor/three/', import.meta.url).href;
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,n){if(s==='three')return{url:'${V}three.module.js',shortCircuit:true};if(s.startsWith('three/addons/'))return{url:'${V}addons/'+s.slice(13),shortCircuit:true};return n(s,c)}`));
