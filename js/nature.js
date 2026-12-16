// Realistic vegetation: procedural trees from ez-tree (MIT, Daniel Greenheck) with real bark and leaf
// textures, instanced so a whole forest stays fast; grass clumps and flower models from the same project.
// Everything is built after the base scene, then swapped in for the simple placeholder plants.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mulberry32 } from './util.js';

const EZ_URL = 'https://cdn.jsdelivr.net/npm/@dgreenheck/ez-tree@1.1.0/build/ez-tree.es.js';
let ezP = null;
const loadEz = () => { if (!ezP) { ezP = import(EZ_URL); ezP.catch(() => { ezP = null; }); } return ezP; };

const variants = {};
// One generated tree, normalised to 1 m tall with its base at the origin.
async function treeVariant(preset, seed) {
  const key = preset + '#' + seed;
  if (variants[key]) return variants[key];
  const { Tree } = await loadEz();
  const t = new Tree();
  t.loadPreset(preset);
  t.options.seed = seed;
  t.generate();
  const bg = t.branchesMesh.geometry, lg = t.leavesMesh.geometry;
  const box = new THREE.Box3();
  bg.computeBoundingBox(); lg.computeBoundingBox();
  box.union(bg.boundingBox).union(lg.boundingBox);
  const s = 1 / Math.max(box.max.y - box.min.y, 1e-3);
  for (const g of [bg, lg]) { g.translate(0, -box.min.y, 0); g.scale(s, s, s); g.computeBoundingSphere(); }
  const pm = t.branchesMesh.material, lm = t.leavesMesh.material;
  // standard materials so the trees take the scene's image-based light like everything else
  const bark = new THREE.MeshStandardMaterial({ color: pm.color, map: pm.map, normalMap: pm.normalMap, roughnessMap: pm.roughnessMap, aoMap: pm.aoMap, roughness: 1 });
  const leaves = new THREE.MeshStandardMaterial({ color: lm.color, map: lm.map, side: THREE.DoubleSide, alphaTest: lm.alphaTest || 0.5, roughness: 0.78 });
  const wind = { uTime: { value: 0 } };
  leaves.onBeforeCompile = (shader) => {
    lm.onBeforeCompile(shader);
    // ez-tree's sway is written for a single mesh: scale it to the normalised tree and keep instancing
    shader.uniforms.uTime = wind.uTime;
    shader.uniforms.uWindStrength.value.set(0.012, 0, 0.012);
    shader.uniforms.uWindScale.value = 70 * s;
    shader.vertexShader = shader.vertexShader.replace('mvPosition = modelViewMatrix * mvPosition;', '#ifdef USE_INSTANCING\n mvPosition = instanceMatrix * mvPosition;\n#endif\n mvPosition = modelViewMatrix * mvPosition;');
  };
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: lm.map, alphaTest: lm.alphaTest || 0.5 });
  t.branchesMesh.material.dispose?.();
  return (variants[key] = { bg, lg, bark, leaves, depth, wind });
}

/**
 * Plant a forest. spots: [{p: Vector3, h: metres, ry}], kinds: [[preset, seed], ...].
 * Returns a Group with an update(t) for the wind.
 */
export async function forest(spots, kinds, seed = 1) {
  const rnd = mulberry32(seed);
  const vs = [];
  for (const [preset, sd] of kinds) vs.push(await treeVariant(preset, sd));
  const groups = vs.map(() => []);
  for (const sp of spots) groups[Math.floor(rnd() * vs.length)].push(sp);
  const g = new THREE.Group(); g.name = 'forest';
  const d = new THREE.Object3D();
  vs.forEach((v, i) => {
    const list = groups[i]; if (!list.length) return;
    const mk = (geo, mat, depth) => {
      const m = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((sp, k) => { d.position.copy(sp.p); d.rotation.set(0, sp.ry ?? rnd() * Math.PI * 2, 0); d.scale.setScalar(sp.h); d.updateMatrix(); m.setMatrixAt(k, d.matrix); });
      m.castShadow = true; m.receiveShadow = true;
      if (depth) m.customDepthMaterial = depth;
      m.computeBoundingSphere();
      g.add(m);
      return m;
    };
    mk(v.bg, v.bark); mk(v.lg, v.leaves, v.depth);
  });
  g.userData.update = (t) => { for (const v of vs) v.wind.uTime.value = t; };
  return g;
}

// ------------------------------------------------------------------ distant trees as impostors
// Each tree variant is rendered once (albedo only) into a texture; far trees are two crossed cards with it.
export async function impostorForest(renderer, spots, kinds, seed = 2) {
  const rnd = mulberry32(seed);
  const cards = [];
  for (const [preset, sd] of kinds) {
    const v = await treeVariant(preset, sd);
    const scene = new THREE.Scene();
    const bark = new THREE.MeshBasicMaterial({ map: v.bark.map, color: v.bark.color });
    const leaf = new THREE.MeshBasicMaterial({ map: v.leaves.map, color: v.leaves.color, alphaTest: 0.5, side: THREE.DoubleSide });
    scene.add(new THREE.Mesh(v.bg, bark), new THREE.Mesh(v.lg, leaf));
    v.bg.computeBoundingBox(); v.lg.computeBoundingBox();
    const box = new THREE.Box3().union(v.bg.boundingBox).union(v.lg.boundingBox);
    const half = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2 * 1.05;
    const cam = new THREE.OrthographicCamera(-half, half, 1.02, -0.01, -10, 10);
    cam.position.set(0, 0, 5); cam.lookAt(0, 0, 0);
    const rt = new THREE.WebGLRenderTarget(256, Math.round(256 * 1.03 / (2 * half)), { type: THREE.HalfFloatType });
    const prev = renderer.getRenderTarget(); const pc = renderer.getClearColor(new THREE.Color()); const pa = renderer.getClearAlpha();
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, cam);
    renderer.setRenderTarget(prev); renderer.setClearColor(pc, pa);
    bark.dispose(); leaf.dispose();
    // two crossed quads, base at y = 0, height 1 (scaled per instance), width in proportion
    const w = 2 * half;
    const q1 = new THREE.PlaneGeometry(w, 1.03); q1.translate(0, 1.03 / 2 - 0.01, 0);
    const q2 = q1.clone().rotateY(Math.PI / 2);
    const geo = new THREE.BufferGeometry();
    const merge = (a, b) => { const pos = [...a.attributes.position.array, ...b.attributes.position.array], uv = [...a.attributes.uv.array, ...b.attributes.uv.array]; const n = a.attributes.position.count; const idx = [...a.index.array, ...b.index.array.map(i => i + n)]; geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); };
    merge(q1, q2);
    // normals point up-and-out so the cards light like a canopy rather than flat boards
    const nrm = new Float32Array(geo.attributes.position.count * 3); for (let i = 0; i < nrm.length; i += 3) { nrm[i + 1] = 1; }
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    cards.push({ geo, tex: rt.texture });
  }
  const g = new THREE.Group(); g.name = 'far-forest';
  const per = cards.map(() => []);
  for (const sp of spots) per[Math.floor(rnd() * cards.length)].push(sp);
  const d = new THREE.Object3D();
  cards.forEach((c, i) => {
    if (!per[i].length) return;
    const mat = new THREE.MeshStandardMaterial({ map: c.tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 });
    const im = new THREE.InstancedMesh(c.geo, mat, per[i].length);
    per[i].forEach((sp, k) => { d.position.copy(sp.p); d.rotation.set(0, rnd() * Math.PI, 0); d.scale.setScalar(sp.h); d.updateMatrix(); im.setMatrixAt(k, d.matrix); });
    im.castShadow = false; im.receiveShadow = true; im.computeBoundingSphere();
    g.add(im);
  });
  return g;
}

// ------------------------------------------------------------------ packed glTF props (grass, flowers)
const glbCache = {};
function packedGLB(url) {
  return (glbCache[url] ||= (async () => {
    const res = await fetch(url + '.json');
    if (!res.ok) throw new Error('không tải được ' + url);
    const { b64 } = await res.json();
    const s = atob(b64); const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return new Promise((ok, fail) => new GLTFLoader().parse(u.buffer, '', ok, fail));
  })());
}
async function firstMesh(url) {
  const gltf = await packedGLB(url);
  let mesh = null; gltf.scene.traverse(o => { if (!mesh && o.isMesh) mesh = o; });
  mesh.updateWorldMatrix(true, false);
  const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  return { geo, mat: mesh.material };
}

/** Grass clumps (cross cards) scattered where place(x, z) returns a ground height, swaying in the wind. */
export async function grassField({ count, area, place, seed = 7, scale = [0.5, 0.9], tint }) {
  const { geo, mat } = await firstMesh('models/nature/grass.glb');
  // normalise the clump to 1 m tall so `scale` is in metres
  geo.computeBoundingBox(); const bb = geo.boundingBox; const gh = Math.max(bb.max.y - bb.min.y, 1e-3);
  geo.translate(0, -bb.min.y, 0); geo.scale(1 / gh, 1 / gh, 1 / gh);
  const m2 = mat.clone(); m2.side = THREE.DoubleSide; m2.alphaTest = 0.4; m2.transparent = false;
  if (tint) m2.color = new THREE.Color(tint);
  const wind = { value: 0 };
  m2.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = wind;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
      #else
      float ph = 0.0;
      #endif
      float bend = max(transformed.y, 0.0);
      transformed.x += bend * bend * 0.12 * sin(uTime * 1.7 + ph);
      transformed.z += bend * bend * 0.08 * sin(uTime * 1.3 + ph * 1.7);`);
  };
  const rnd = mulberry32(seed);
  const d = new THREE.Object3D(); const mats = [];
  for (let i = 0; i < count * 3 && mats.length < count; i++) {
    const x = area.x0 + rnd() * (area.x1 - area.x0), z = area.z0 + rnd() * (area.z1 - area.z0);
    const y = place(x, z, rnd); if (y == null) continue;
    d.position.set(x, y, z); d.rotation.set(0, rnd() * Math.PI * 2, 0); d.scale.setScalar(scale[0] + rnd() * (scale[1] - scale[0])); d.updateMatrix();
    mats.push(d.matrix.clone());
  }
  const im = new THREE.InstancedMesh(geo, m2, mats.length);
  mats.forEach((mm, i) => im.setMatrixAt(i, mm));
  const col = new THREE.Color();
  for (let i = 0; i < mats.length; i++) { col.setHSL(0.22 + rnd() * 0.06, 0.45, 0.42 + rnd() * 0.16); im.setColorAt(i, col); }
  im.receiveShadow = true; im.castShadow = false; im.computeBoundingSphere();
  im.userData.update = (t) => { wind.value = t; };
  return im;
}

/** Flower models instanced in beds. */
export async function flowerBeds(spots, seed = 3) {
  const kinds = await Promise.all(['white', 'yellow', 'blue'].map(c => firstMesh(`models/nature/flower_${c}.glb`)));
  for (const k of kinds) { k.geo.computeBoundingBox(); const bb = k.geo.boundingBox; const h = Math.max(bb.max.y - bb.min.y, 1e-3); k.geo.translate(0, -bb.min.y, 0); k.geo.scale(1 / h, 1 / h, 1 / h); }
  const rnd = mulberry32(seed);
  const g = new THREE.Group(); const d = new THREE.Object3D();
  const per = kinds.map(() => []);
  for (const sp of spots) per[Math.floor(rnd() * kinds.length)].push(sp);
  kinds.forEach((k, i) => {
    if (!per[i].length) return;
    const im = new THREE.InstancedMesh(k.geo, k.mat, per[i].length);
    per[i].forEach((sp, j) => { d.position.copy(sp.p); d.rotation.set(0, rnd() * Math.PI * 2, 0); d.scale.setScalar(sp.s); d.updateMatrix(); im.setMatrixAt(j, d.matrix); });
    im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
    g.add(im);
  });
  return g;
}

// ------------------------------------------------------------------ ground textures
const texLoader = new THREE.TextureLoader();
const texCache = {};
export function groundTex(name, repeat, srgb = true) {
  const key = name + repeat;
  if (texCache[key]) return texCache[key];
  const t = texLoader.load(`models/nature/${name}`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 8;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return (texCache[key] = t);
}
