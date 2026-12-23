# Créditos e licenças: armas, mãos e áudio

Verificado em 2026-12-23. Todos os arquivos de `assets/weapons`, `assets/hands` e `assets/audio` estão listados. Nenhum contém material CC-BY, SA, NC ou extraído de outro jogo.

## assets/weapons

| Arquivos | Autor | Fonte | Licença | Evidência | Alterações |
|---|---|---|---|---|---|
| `pistol`, `assault`, `carbine`, `smg`, `sniper`, `shotgun`, `lmg`, `attach` (`.glb` e `_mask.jpg`) | Projeto PHANTOM ARENA | Modelagem original, gerada por script em Blender 5.3 (bpy) para este projeto. Sem malha, textura ou foto de terceiros | Do próprio projeto | Scripts em `tools/weapons/lib.py` e `tools/weapons/guns.py` | n/a. Desenhos genéricos, sem marcas ou logotipos |
| `scope.glb` | LonesomeDucky | https://opengameart.org/content/rifle-scope (`https://opengameart.org/sites/default/files/scope.blend`) | CC0 1.0 | Campo "License(s): CC0" da página do autor, consultado na data acima | Convertido para GLB, texturas em 512 px WebP, malha comprimida (meshopt) |

## assets/hands

| Arquivos | Autor | Fonte | Licença | Evidência | Alterações |
|---|---|---|---|---|---|
| `left.glb`, `right.glb` | WebXR Input Profiles (perfil `generic-hand`), Copyright (c) 2019 Amazon | https://www.npmjs.com/package/@webxr-input-profiles/assets versão 1.0.20, `dist/profiles/generic-hand/{left,right}.glb`; https://github.com/immersive-web/webxr-input-profiles/tree/main/packages/assets | MIT | `LICENSE.md` do pacote (texto abaixo) e README: "Assets are available under MIT license" | Malha subdividida (Loop), espessura de luva, novas UVs e cores de vértice |

Mangas, punhos, relógio, protetores e texturas das luvas são gerados por código do projeto (`js/art/viewmodel.js`).

## assets/audio

Tiros: **The Free Firearm Sound Library**, Ben Jaszczak, Brian Nelson, Kevin Heras e Matthew Nanney.
Fonte: https://opengameart.org/content/the-free-firearm-sound-library . Licença: **CC0 1.0**. Evidência: campo de licença "CC0" e o texto da página "Our team holds CC0 NO RIGHTS RESERVED for this library. It may be used without royalty or credit".
Arquivos baixados pelo espelho https://github.com/petroulacl/fps-asset-kit (`sfx/firearm_sfx/Prepared SFX Library/`). Os 7 arquivos usados têm CRC32 idêntico aos do pacote original `Prepared SFX Library.7z` do OpenGameArt (conferido).

| Arquivo | Gravação original |
|---|---|
| `pistol.mp3` | `Walther PPQ/X_31P.wav` |
| `assault.mp3` | `AK-47/C_27P.wav` |
| `carbine.mp3` | `AR-15/D_24P.wav` |
| `smg.mp3` | `PPSh/P_22P.wav` |
| `sniper.mp3` | `Tikka/W_24P.wav` |
| `shotgun.mp3` | `Nova/O_17P.wav` |
| `lmg.mp3` | `SKS/U_19P.wav` |

Passos `step1.mp3` a `step4.mp3`: **Fantozzi's Footsteps**, Fantozzi (enviado por qubodup), `Fantozzi-StoneL1`, `StoneR1`, `StoneL2`, `StoneR2`. Fonte: https://opengameart.org/content/fantozzis-footsteps-grasssand-stone , originais em http://www.freesound.org/people/Fantozzi/packs/10338/ . Licença: **CC0 1.0** (campo de licença e descrição da página). Mesmo espelho; CRC32 idêntico ao do `Fantozzi-footsteps.7z` original (conferido).

Alterações: corte de um disparo, mono, normalização, MP3. Os demais sons (recarga, interface, rádio, impactos) são sintetizados em `js/art/audio.js`.

## Avaliados e recusados

- AK-47 (github.com/mohsenheydari/three-fps): anunciado como CC-BY 4.0, mas a malha se chama `SMDImport` / `SkeletalMeshComponent0`, sinal de extração de outro jogo. Origem incerta, não usado.
- Modelos GPL, LGPL ou CC-BY-SA do OpenGameArt: não usados.

## Licença MIT de assets/hands

```
MIT License

Copyright (c) 2019 Amazon

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is furnished
to do so, subject to the following conditions:

The above copyright notice and this permission notice (including the next
paragraph) shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS
OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF
OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

```
