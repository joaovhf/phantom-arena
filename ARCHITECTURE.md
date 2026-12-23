# PHANTOM ARENA — module contract (binding)

Static site, NO bundler. ES modules, importmap: `"three"` -> ./vendor/three/three.module.min.js, `"three/addons/"` -> ./vendor/three/addons/.
All URLs relative (served from a GitHub Pages sub-path, e.g. /phantom-arena/). Everything vendored; no CDN at runtime.
UI text is Brazilian Portuguese. Look: contemporary military, matte, realistic. No toy, cartoon or sci-fi look.
Units: metres, seconds in sim, three.js right-handed, Y up, floor at y=0. -Z is "forward".
Target: mid-range phones, 30+ fps. Runtime assets total < 45 MB, needed at match start < 15 MB. Textures <= 1024.
Only edit files you own. If you need a contract change, make it additive and mention it in your report.

## Arena frame
Shared by all phones. Origin = calibration point A on the floor. Everything in the sim and on the wire is in this frame.
In the scene all virtual content sits under `session.arenaRoot` (THREE.Group); its matrix = trackingFromArena.
Player pose in arena = inverse(arenaRoot.matrixWorld) * camera.matrixWorld.

## Map JSON (shared by host)
{v:1, name, walls:[{id,a:[x,z],b:[x,z],h:2.6,t:0.12,doors:[{s,w,h}]}],   // s = metres from a to door start; w width; h opening height
 boxes:[{id,x,z,yaw,w,d,h,kind:'mesa'|'sofa'|'coluna'|'armario'|'movel'}],  // w along local x, d along local z, bottom at floor
 bounds:[[x,z],...]|null }   // playable polygon; null => bbox of everything + 1.5 m, min 6x6 around origin

## js/sim/  (owner SIM) — pure JS, no DOM, no three. Runs in browser and node.
world.js: `class World{constructor(map); map; solids /*[{cx,cy,cz,w,h,d,yaw,kind,id}] convex boxes, walls already split around doors incl. lintel*/;
  raycast(o[3],d[3],max)->{t,p[3],n[3],id,kind}|null (also hits floor y=0, kind 'floor'); los(a[3],b[3])->bool; isFree(x,z,r)->bool; findPath([x,z],[x,z],r)->[[x,z]..]|null; randomFree(rng,opts) }`
weapons.js: `WEAPONS` table keyed by id: pistol, assault, carbine, smg, sniper, shotgun, lmg:
  {id,name,cat,dmg,headMul,rpm,auto,mag,reserve,reload,range,falloff:[near,far,minMul],spreadHip,spreadAds,recoil:{pitch,yaw,recover},pellets,adsFov,switchTime,unlockLevel}
  plus `ATTACHMENTS` {optic:[..],grip:[..],mag:[..],finish:[..]} each {id,name,unlockLevel,mods:{..}} and `resolveWeapon(id,custom)`.
match.js: `createMatch({map,mode,difficulty,seed,timeLimit,scoreLimit})` ->
  {addPlayer({id,name,team,loadout:{primary,secondary,custom:{[weaponId]:{optic,grip,mag,finish}},gloves,uniform}}), removePlayer(id), setConnected(id,bool),
   input(id,msg), start(), step(dt), snapshot(), drainEvents(), result()}
  modes: 'ffa','team','survival','coop','boss','objective','defense','infection'. teams 'A'|'B'|null. difficulty 0..4.
  input msgs: {t:'pose',p:[x,y,z],q:[x,y,z,w]}  camera pose in arena, ~15 Hz ; {t:'fire',seq,o:[3],d:[3],ads:bool} ; {t:'reload'} ; {t:'switch',slot:0|1} ; {t:'pause',on:bool,why}
  snapshot(): {t,phase:'lobby'|'countdown'|'live'|'ended',countdown,timeLeft,mode,wave,scores:{A,B},
   players:[{id,name,team,p,q,hp,maxHp,alive,weapon,slot,ammo,reserve,reload /*0 or 0..1 progress*/,kills,deaths,assists,score,infected,conn,paused,respawnIn,shield}],
   bots:[{id,cls,p:[x,y,z] /*feet*/,yaw /*facing; 0 = -Z, three rotation.y*/,aimYaw,aimPitch,v:[vx,vz],crouch /*0..1*/,lean /*-1..1*/,state,hp,maxHp,alive,weapon}],
   objective:null|{p:[x,z],r,owner,progress,hp} }
  bot cls: 'scout','assault','defender','marksman','hunter','heavy','commander','boss'
  events: {e:'shot',by,weapon,o,end,hit:null|'world'|'body'|'head',target,n} {e:'hit',by,target,dmg,head,hp,from:[3]} {e:'kill',by,target,head,weapon}
   {e:'reload',id,dur} {e:'empty',id} {e:'switch',id,weapon} {e:'spawn',id,bot:bool} {e:'respawn',id} {e:'wave',n} {e:'xp',id,amount,why} {e:'reject',id,why,seq} {e:'infect',id} {e:'objective',owner} {e:'end',winner}

## js/ar/  (owner AR)
session.js: `probe()` -> Promise<{webxr:bool,slam:bool,gyro:bool,camera:bool,secure:bool}>;
 `createARSession({kind:'auto'|'webxr'|'slam'|'gyro'|'sim', renderer, scene, camera, overlayRoot, videoParent})` (call inside a user tap: requests permissions) ->
 {kind, caps:{sixDof,depth,planes}, arenaRoot, start(onFrame(dtSec)), stop(), state:'init'|'tracking'|'limited'|'lost', onState(cb),
  floorHit(ndc?)->{p:THREE.Vector3 /*tracking space*/}|null, setCameraHeight(m) /*gyro*/, light:{intensity,color},
  setArena(matrix4 trackingFromArena), playerPose()->{p:[3],q:[4]}, setWorldMap(map) /*builds invisible depth occluders + shadow catcher*/, setOccluderDebug(bool), pauseCamera(bool)}
 The session drives the render loop: it calls onFrame(dt), then renders scene.
calibration.js: `class Calibrator{constructor(session)}`: two-point (A then B floor taps -> matrix), marker (ArUco) auto-detect with physical size; returns matrix + quality info. `markerSVG(id,sizeMm)`.
mapper.js: `class RoomMapper{constructor(session)}`: assisted scan: addWallPoint chain, addDoor on wall by two taps, addBox by taps + height, addAutoPlanes (WebXR), undo(), clear(), preview group, toMap(), fromMap(map).
occlusion.js: occluder meshes from World.solids; WebXR depth-sensing occlusion when present.

## js/art/ (owners WEAPONS, SOLDIERS)
weapons3d.js (WEAPONS): `loadWeaponAssets(onProgress)`, `createWeaponMesh(weaponId, custom={optic,grip,mag,finish}, {lod:0|1})` -> Object3D, -Z = barrel direction, +Y up, origin = where the right palm holds the grip;
  userData:{muzzle:Vector3,sight:Vector3 /*eye line point at rear sight*/,rightGrip:Vector3,leftGrip:Vector3,ejector:Vector3,stock:Vector3,magNode}.
viewmodel.js (WEAPONS): `createViewModel()` async -> {object /*add to camera*/, setWeapon(weaponId,custom,{instant}), setGloves(gloveId,{watch}), setUniform(id), fire(recoil), reload(durSec), setADS(bool), adsAmount 0..1, update(dt,{moveSpeed,angVel}), getMuzzleWorld(v3), GLOVES:[{id,name,unlockLevel}]}.
fx.js (WEAPONS): `createFX(arenaRoot,camera)` -> {muzzleFlash(object3D or v3,weaponId), tracer(a,b), impact(p,n,kind), bodyHit(p), shell(p,q), update(dt), setQuality(0..2)}.
audio.js (WEAPONS): `createAudio()` -> {unlock(), shot(weaponId,{pos,self}), reload(weaponId,dur), empty(), hit(), kill(), hurt(), step(pos), ui(name), radio(name), setListener(p,q), volume}.
soldiers.js (SOLDIERS): `loadSoldierAssets(onProgress)`, `createSoldier({cls,weapon,team,uniform,seed})` -> {object,update(dt,s /*interpolated bot snapshot entry*/),hit(dirVec3,head),die(dirVec3),fire(),muzzleWorld(v3),dispose(),dead,setLOD(n)}; feet at origin, faces -Z.

## js/net/, js/ui/, js/app.js, index.html, css — owner DIRECTOR.
