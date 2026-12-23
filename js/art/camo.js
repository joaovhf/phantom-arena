// Fardas: cor lisa ou camuflagem de manchas gerada no próprio shader (nenhuma imagem extra para baixar).
export const CAMO = { // quatro cores, da base para as manchas
  selva: [0x6f7048, 0x47502f, 0x54402b, 0x20221b], deserto: [0xb99b70, 0x9a7750, 0xcdb68c, 0x6d5138], neve: [0xd9dcda, 0xb4bab9, 0x8b9292, 0x4d5355],
};
export const CAMO_GLSL = `uniform vec3 uK[4];uniform float uPat;
float cH(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
float cN(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(cH(i),cH(i+vec2(1,0)),f.x),mix(cH(i+vec2(0,1)),cH(i+vec2(1,1)),f.x),f.y);}
float cF(vec2 p){return cN(p)*.62+cN(p*2.3+7.1)*.27+cN(p*5.1+3.7)*.11;}
vec3 camo(vec2 p){vec3 c=uK[0];float e=.018;c=mix(c,uK[1],smoothstep(.52-e,.52+e,cF(p)));c=mix(c,uK[2],smoothstep(.57-e,.57+e,cF(p*1.1+19.3)));return mix(c,uK[3],smoothstep(.64-e,.64+e,cF(p*1.35+41.7)));}`;
