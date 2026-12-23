# Credits — soldiers (assets/soldiers)

Checked 2026-12-23. No file comes from a ripped game, an NC licence or an unknown origin.

## 1. Microsoft Rocketbox Avatar Library — MIT
- Copyright (c) 2020 Microsoft. Original avatars: Rocketbox Studios (Markus Wojcik). Library: M. Gonzalez-Franco, E. Ofek et al., Microsoft Research.
- Repository: https://github.com/microsoft/Microsoft-Rocketbox
- Licence: https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/LICENSE.md — copy shipped as `assets/soldiers/LICENSE-microsoft-rocketbox.txt` (the MIT notice must stay with the files).
- Evidence: LICENSE.md is the MIT text; the README says "The library of avatars is now released under MIT License" (November 2020 licence update).
- Permits use, modification, redistribution and commercial use.

Sources, all below `https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/Assets/Avatars/Professions/`:

| source avatar | model SHA-256 | our files |
|---|---|---|
| Military_Male_01/Export/Military_Male_01.fbx, Textures/sm002_* | b041e9a605a9bead434a9d1ec51fec42e4118f1a991f373de945d69c87de0c59 | body_a_*, kit_a_*, mesh "a" |
| Military_Male_02/Export/Military_Male_02.fbx, Textures/sm024_* | 0f20df55226028524122fc70383aa8fab5d5e9da797436e07d3606245893efc5 | head part of kit_e_*, mesh "e" |
| Military_Male_03/Export/Military_Male_03.fbx, Textures/sm004_* | 682e9645cab9b50c8583af23085b61963b723014ab4af00e2d65e66b859639e5 | body_b_*, kit_b_*, rest of kit_e_*, meshes "b", "e" |
| Military_Male_04/Export/Military_Male_04.fbx, Textures/sm005_* | 483b5c1d9c1cfd89db620832a66a3bffe4451524bb3f3362bda40f6345519276 | body_c_*, kit_c_*, rest of kit_d_*, meshes "c", "d" |
| Military_Male_05/Export/Military_Male_05.fbx, Textures/sm022_* | 3359ca2820da8a85e06417f63dbaca21ddc5607b2194f857f07a1b640d2e45c3 | head part of kit_d_*, mesh "d" |
| Fire_Female_01/Export/Fire_Female_01.fbx and its Textures | 9b8ad324a1b3e42c366e32d72da952026d085c2b607d207cb84f2850884c4920 | x/bf.json, x/bf.bin, x/body_bf_*, x/kit_bf_* |
| Military_Female_01/Export/Military_Female_01.fbx and its Textures | f4601e48c9a6725fecdb092caa37d5dff85bd22df2744d2de21af0c6bf06b563 | x/mf.json, x/mf.bin, x/body_mf_*, x/kit_mf_* |
| Military_Female_02/Export/Military_Female_02.fbx and its Textures | 30145abff958e64669e30060a05a563045db21c4fa62ee416d856f7b438f52e8 | x/nf.json, x/nf.bin, x/body_nf_*, x/kit_nf_* |
| Police_Female_01/Export/Police_Female_01.fbx and its Textures | d9f65c4864d96ffb5afbf383f2e35f2b48ce8a1b2604b18f8bd9923b619fddf6 | x/cf.json, x/cf.bin, x/body_cf_*, x/kit_cf_* |
| Police_Male_02/Export/Police_Male_02.fbx and its Textures | 4eaef4f8a4043cc72f20c68e0515fb1616ec07a6ef11cd74916b9b7d7eb6cdf4 | x/sm.json, x/sm.bin, x/body_sm_*, x/kit_sm_* |
| Police_Male_04/Export/Police_Male_04.fbx and its Textures | f215e18328a317df7915c2cd01f0f2fdce36602412c450744a090010156ec58d | x/pm.json, x/pm.bin, x/body_pm_*, x/kit_pm_* |
| Police_Male_06/Export/Police_Male_06.fbx and its Textures | 837625355da7ba11479f54ace81877443c7c214358004c5a9f5679ee8491eb63 | x/vm.json, x/vm.bin, x/body_vm_*, x/kit_vm_* |
| Security_Female_01/Export/Security_Female_01.fbx and its Textures | a2376f6b17680b717f67ddc836125efc5f1a5525208166428d6bf6680c8c3743 | x/sf.json, x/sf.bin, x/body_sf_*, x/kit_sf_* |
| Sports_Female_02/Export/Sports_Female_02.fbx and its Textures | b96d9952e6e5d232ddd12e0ec844e371623d9922d03c73814299fd4dbc0a9710 | x/rf.json, x/rf.bin, x/body_rf_*, x/kit_rf_* |

Changes: resized and packed into atlases, US flag and arm name tapes painted over, boots darkened, recolour mask stored in the blue channel of the normal maps, facial bones merged into the head, simplified LOD, conversion to `soldiers.bin` / `soldiers.json`. The files in `x/` were made the same way with `tools/characters/` (lettering and badges painted over); `x/t_*.webp` are renders of our own scene.

## 2. Mixamo (Adobe) — motion only, NOT an open-source licence
- What: walk, run and idle motion, resampled at 30 fps and reduced to joint rotations plus hip/ankle paths, stored in the `clips` part of `soldiers.bin`. No Mixamo mesh or texture is shipped.
- Obtained from: https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/Soldier.glb (SHA-256 dfb230fc1f942f259dd00281a1186953ad602fc5d69067ce63e24b2aa439736b). The three.js example that uses it credits "model from mixamo.com": https://github.com/mrdoob/three.js/blob/r170/examples/webgl_animation_skinning_blending.html
- Terms: https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html — "You can use both characters and animations royalty free for personal, commercial, and non-profit projects including: … Create video games."
- Limits: this allows use inside the game. It is not a grant to relicense the motion or offer it as a standalone asset, so do not describe `soldiers.bin` as wholly MIT. Only the FAQ was checked, not Adobe's full terms of use.

## 3. Original work of this project
Backpacks, radios, armour plates, ghillie net, neck wrap, armbands, face masks (drawn in `js/art/masks.js`) (geometry generated in `js/art/soldier-kit.js`, textured from the MIT textures above); IK, foot locking and ragdoll code.
