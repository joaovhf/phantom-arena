// Luz da arma e dos braços em primeira pessoa. O ambiente refletido é calculado no próprio shader, sem textura de ponto
// flutuante: em alguns celulares Android ela dava valores inválidos e tudo saía preto. Há ainda duas proteções: ponto a ponto
// (valor inválido vira luz simples) e geral (selfTest lê a imagem e liga a luz simples se a arma sair preta).
import * as THREE from 'three';
export const VML = { uVm: { value: 0 }, uSafe: { value: 0 }, uLvl: { value: new THREE.Color(1, 1, 1) } };
const HEAD = `
uniform float uVm,uSafe;uniform vec3 uLvl;
float paBox(vec3 d,vec3 l,float e){return pow(clamp(dot(d,l),0.,1.),e);}
vec3 paRoom(vec3 d,float r){ // sala com teto claro, duas janelas e chão escuro; r = rugosidade
  float k=mix(.18,.75,r),e=mix(90.,2.2,sqrt(clamp(r,0.,1.)));vec3 c=mix(vec3(.10,.092,.082),vec3(.62,.64,.67),smoothstep(-k,k+.25,d.y));
  float a=mix(5.5,.55,sqrt(clamp(r,0.,1.)));
  c+=vec3(1.,.95,.86)*a*paBox(d,vec3(-.46,.80,.38),e);c+=vec3(.80,.90,1.)*a*.7*paBox(d,vec3(.74,.45,.50),e);c+=vec3(1.,.92,.80)*a*.45*paBox(d,vec3(.10,.55,-.83),e);return c;}
vec3 paAmb(vec3 n){return mix(vec3(.20,.185,.165),vec3(.86,.89,.94),n.y*.5+.5)+vec3(1.,.95,.86)*.55*max(0.,dot(n,vec3(-.46,.80,.38)));}
vec3 paW(vec3 v){return normalize((vec4(v,0.)*viewMatrix).xyz);}
bool paOk(vec3 c){return c.r>=0.&&c.g>=0.&&c.b>=0.&&c.r<1e4&&c.g<1e4&&c.b<1e4;}
`;
const SAFE = `
  bool paUse=uSafe>.5||!paOk(outgoingLight);vec3 paC=vec3(0.);
  if(paUse){ // sem luzes da cena, sem relevo por textura: só a normal da malha
    vec3 pN=normalize(vNormal)*(gl_FrontFacing?1.:-1.),pV=normalize(vViewPosition);if(!(dot(pN,pN)>.5))pN=pV;
    float pm1=clamp(metalnessFactor,0.,1.),pr=clamp(roughnessFactor,.15,1.),fr=pow(1.-clamp(dot(pN,pV),0.,1.),5.);vec3 pd=max(diffuseColor.rgb,vec3(.004)),f0=mix(vec3(.04),pd,pm1);
    vec3 wn=paW(pN);paC=(pd*(1.-pm1)*paAmb(wn)*1.15+(f0+(1.-pr)*fr*.35)*paRoom(paW(reflect(-pV,pN)),pr))*uLvl;outgoingLight=paC;
  }
`;
const done = new WeakSet();
/** prepara um material padrão (MeshStandardMaterial) para a luz em primeira pessoa */
export function vmLight(m) {
  if (!m?.isMeshStandardMaterial || done.has(m)) return m; done.add(m); const old = Object.hasOwn(m, 'onBeforeCompile') ? m.onBeforeCompile : null, key = Object.hasOwn(m, 'customProgramCacheKey') ? m.customProgramCacheKey() : 'std';
  m.onBeforeCompile = (s, r) => {
    old?.call(m, s, r); Object.assign(s.uniforms, VML);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\nif(uVm>.5){irradiance+=paAmb(paW(geometryNormal))*1.9*uLvl;radiance+=paRoom(paW(reflect(-geometryViewDir,geometryNormal)),material.roughness)*uLvl;}')
      .replace('#include <opaque_fragment>', SAFE + '\n#include <opaque_fragment>')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif(uSafe>1.5)gl_FragColor=vec4(pow(clamp(paC*1.05,0.,1.),vec3(.4545)),diffuseColor.a);');
  };
  m.customProgramCacheKey = () => 'vml1:' + key; m.needsUpdate = true; return m;
}
/** acompanha a luz medida na câmera, sem deixar a arma sumir no escuro nem estourar */
export function vmLevel(light, on) { const k = THREE.MathUtils.clamp(light?.intensity ?? 1, .62, 1.15); VML.uVm.value = on ? 1 : 0; VML.uLvl.value.setRGB(1, 1, 1); if (light?.color) VML.uLvl.value.lerp(light.color, .5); VML.uLvl.value.multiplyScalar(Number.isFinite(k) ? k : 1); }

let frames = 0, buf = null;
/** chamar logo depois de desenhar a cena: lê um pedaço da arma e, se estiver todo preto, troca para a luz simples */
export function vmSelfTest(renderer, force = false) {
  frames++; if (!force && frames !== 12 && frames !== 45 && frames % 420) return null; if (VML.uSafe.value > 1.5) return null;
  const g = renderer.getContext(), W = g.drawingBufferWidth, H = g.drawingBufferHeight, w = Math.min(96, W >> 3), h = Math.min(56, H >> 3); if (renderer.getRenderTarget() || w < 8 || h < 8) return null;
  if (!buf || buf.length !== w * h * 4) buf = new Uint8Array(w * h * 4); g.readPixels(Math.round(W * .60 - w / 2), Math.round(H * .10), w, h, g.RGBA, g.UNSIGNED_BYTE, buf);
  let n = 0, dark = 0; for (let i = 0; i < buf.length; i += 4) if (buf[i + 3] > 250) { n++; if (buf[i] + buf[i + 1] + buf[i + 2] <= 3) dark++; }
  if (n < w * h * .25) return { n, dark }; if (dark > n * .97) { VML.uSafe.value++; frames = 0; console.warn('arma preta: luz simples', VML.uSafe.value); } return { n, dark, safe: VML.uSafe.value };
}
export const vmSafe = () => VML.uSafe.value;
export const vmReset = () => { frames = 0; };
