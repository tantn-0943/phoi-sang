// Five procedurally built locations. Every animation is a pure function of absolute time
// so a long exposure can re-sample the world inside the shutter interval.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { clamp, lerp, smooth, makeNoise2D, fbm, mulberry32, kelvinColor, detailTexture, canvasTexture } from './util.js';
import { forest, grassField, flowerBeds, groundTex, impostorForest } from './nature.js';
import { EL_TOP, EL_BOT } from './photoscene.js';
import { EYE_H } from './recreate.js';

const GLSL_NOISE = /* glsl */`
float hash2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash2(i), hash2(i+vec2(1.0,0.0)), u.x), mix(hash2(i+vec2(0.0,1.0)), hash2(i+vec2(1.0,1.0)), u.x), u.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }`;

const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
function sunVec(azDeg, elDeg) { const a = azDeg * Math.PI / 180, e = elDeg * Math.PI / 180; return v3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).normalize(); }

// ---------------------------------------------------------------- sky
function makeSky(p) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uZenith: { value: p.zenith }, uHorizon: { value: p.horizon }, uGround: { value: p.ground || p.horizon.clone().multiplyScalar(0.3) },
      uSunDir: { value: p.sunDir || v3(0, -1, 0) }, uSunColor: { value: p.sunColor || lin(1, 1, 1) },
      uSunSize: { value: p.sunSize ?? 0.012 }, uSunInt: { value: p.sunInt ?? 30 }, uGlow1: { value: p.glow1 ?? 0.6 }, uGlow2: { value: p.glow2 ?? 1.5 },
      uCloud: { value: p.cloud ?? 0 }, uCloudScale: { value: p.cloudScale ?? 0.9 }, uTime: { value: 0 }, uStars: { value: p.stars ?? 0 }, uHaze: { value: p.haze ?? 0.25 },
      uCloudLit: { value: p.cloudLit || lin(1, 0.8, 0.7) }, uCloudShade: { value: p.cloudShade || lin(0.3, 0.3, 0.4) },
    },
    vertexShader: /* glsl */`varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 uZenith, uHorizon, uGround, uSunDir, uSunColor, uCloudLit, uCloudShade;
      uniform float uSunSize, uSunInt, uGlow1, uGlow2, uCloud, uCloudScale, uTime, uStars, uHaze;
      varying vec3 vDir;
      ${GLSL_NOISE}
      void main(){
        vec3 d = normalize(vDir); float h = d.y;
        vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.5));
        col = mix(col, uGround, smoothstep(0.0, -0.05, h));
        float sd = max(dot(d, uSunDir), 0.0);
        col += uSunColor * (uGlow1 * pow(sd, 5.0) + uGlow2 * pow(sd, 48.0)) * smoothstep(-0.15, 0.02, h);
        col += uHorizon * uHaze * exp(-abs(h) * 14.0);
        float cov = 0.0;
        if (uCloud > 0.0 && h > 0.0) {
          vec2 uv = d.xz / (h + 0.18) * uCloudScale + vec2(uTime * 0.004, uTime * 0.0015);
          float n = fbm(uv * 2.0) * 0.75 + fbm(uv * 7.0) * 0.25;
          cov = smoothstep(1.0 - uCloud, 1.05 - uCloud + 0.25, n) * smoothstep(0.0, 0.14, h);
          vec3 cc = mix(uCloudShade, uCloudLit, clamp(pow(sd, 3.0) * 0.9 + (n - 0.4) * 0.8, 0.0, 1.0));
          col = mix(col, cc, cov * 0.92);
        }
        float disc = smoothstep(cos(uSunSize), cos(uSunSize * 0.7), dot(d, uSunDir));
        col += uSunColor * uSunInt * disc * (1.0 - cov * 0.9) * smoothstep(-0.01, 0.005, h);
        if (uStars > 0.0 && h > 0.02) { vec2 g = floor(d.xz / (h + 0.4) * 420.0); float s = step(0.9972, hash2(g)); col += vec3(s * uStars * (0.5 + hash2(g + 3.0))); }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1800, 48, 24), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  mesh.userData.update = (t, cam) => { mat.uniforms.uTime.value = t; mesh.position.copy(cam.position); };
  return mesh;
}

// ---------------------------------------------------------------- terrain
function makeTerrain({ size, seg, height, color, detail, roughness = 0.95, offsetX = 0, offsetZ = 0, blend }) {
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + offsetX, z = pos.getZ(i) + offsetZ;
    pos.setX(i, x); pos.setZ(i, z); pos.setY(i, height(x, z));
  }
  geo.computeVertexNormals();
  const nor = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const c = color(pos.getX(i), pos.getZ(i), pos.getY(i), 1 - nor.getY(i));
    cols[i * 3] = c[0]; cols[i * 3 + 1] = c[1]; cols[i * 3 + 2] = c[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, map: detail || null });
  if (blend) {
    // photo textures: grass where the mask is 0, earth/rock where it is 1 (the mask lives in a vertex attribute)
    const mask = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) mask[i] = blend.mask(pos.getX(i), pos.getZ(i), pos.getY(i), 1 - nor.getY(i));
    geo.setAttribute('aBlend', new THREE.BufferAttribute(mask, 1));
    mat.map = blend.a; mat.normalMap = blend.normal || null; mat.normalScale = new THREE.Vector2(0.8, 0.8);
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.mapB = { value: blend.b };
      sh.vertexShader = 'attribute float aBlend;\nvarying float vBlend;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvBlend = aBlend;');
      sh.fragmentShader = 'uniform sampler2D mapB;\nvarying float vBlend;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
        vec4 texA = texture2D(map, vMapUv);
        vec4 texB = texture2D(mapB, vMapUv * 0.7);
        texB.rgb = mix(texB.rgb, vec3(dot(texB.rgb, vec3(0.33))), ${(blend.desatB || 0).toFixed(2)});
        // break the tiling with a second, larger-scale lookup
        vec4 texA2 = texture2D(map, vMapUv * 0.13);
        texA.rgb = mix(texA.rgb, texA2.rgb, 0.35);
        diffuseColor *= mix(texA, texB, smoothstep(0.25, 0.75, vBlend));`);
    };
  }
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  m.userData.terrain = true; m.userData.ground = true;
  return m;
}

// ---------------------------------------------------------------- water (planar reflection)
const WaterShader = {
  name: 'Water',
  uniforms: {
    color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
    uTime: { value: 0 }, uWave: { value: 0.15 }, uRipple: { value: 0.5 }, uDistort: { value: 0.02 },
    uShallow: { value: lin(0.1, 0.3, 0.3) }, uDeep: { value: lin(0.01, 0.04, 0.06) }, uAmbient: { value: lin(0.3, 0.35, 0.4) },
    uSunDir: { value: v3(0, 1, 0) }, uSunColor: { value: lin(1, 1, 1) }, uGlint: { value: 4 },
    uFogColor: { value: lin(0.5, 0.5, 0.5) }, uFogDensity: { value: 0.002 },
    uShore: { value: new THREE.Vector4(0, 0, 0, 0) }, // z0, amp, freq, enabled
    uReflect: { value: 1 },
  },
  vertexShader: /* glsl */`
    uniform mat4 textureMatrix; uniform float uTime; uniform float uWave;
    varying vec4 vUv; varying vec3 vWorld;
    void main(){
      vec3 p = position;
      vec4 w0 = modelMatrix * vec4(p, 1.0);
      p.z += uWave * (sin(w0.x * 0.11 + uTime * 0.9) * 0.6 + sin(w0.z * 0.17 + uTime * 1.3) * 0.4 + sin((w0.x + w0.z) * 0.07 + uTime * 0.6) * 0.5);
      vUv = textureMatrix * vec4(p, 1.0);
      vec4 wp = modelMatrix * vec4(p, 1.0); vWorld = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform vec3 color;
    uniform float uTime, uRipple, uDistort, uGlint, uFogDensity, uReflect;
    uniform vec3 uShallow, uDeep, uAmbient, uSunDir, uSunColor, uFogColor; uniform vec4 uShore;
    varying vec4 vUv; varying vec3 vWorld;
    ${GLSL_NOISE}
    float hgt(vec2 p){
      return fbm(p * 0.35 + vec2(uTime * 0.05, uTime * 0.03)) * 0.6 + fbm(p * 1.3 - vec2(uTime * 0.12, -uTime * 0.07)) * 0.4;
    }
    void main(){
      vec2 p = vWorld.xz;
      float dist = length(cameraPosition - vWorld);
      float e = 0.08 + dist * 0.002;
      float h0 = hgt(p);
      vec2 g = vec2(hgt(p + vec2(e, 0.0)) - h0, hgt(p + vec2(0.0, e)) - h0) / e;
      float fade = 1.0 / (1.0 + dist * 0.012);
      vec3 n = normalize(vec3(-g.x * uRipple * fade, 1.0, -g.y * uRipple * fade));
      vec3 V = normalize(cameraPosition - vWorld);
      float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
      vec4 uv = vUv; uv.xy += n.xz * uDistort * uv.w * fade;
      vec3 refl = texture2DProj(tDiffuse, uv).rgb;
      float shoreD = 1e3; float foam = 0.0;
      if (uShore.w > 0.5) {
        shoreD = vWorld.z - (uShore.x + uShore.y * sin(vWorld.x * uShore.z));
        float band = smoothstep(-9.0, 0.0, shoreD);
        float wave = smoothstep(0.55, 1.0, sin(shoreD * 0.9 + uTime * 1.6 + fbm(p * 0.4) * 3.0));
        foam = band * (wave * 0.8 + smoothstep(-1.4, 0.0, shoreD)) * (0.5 + 0.5 * fbm(p * 2.0 + uTime * 0.2));
      }
      float shallow = uShore.w > 0.5 ? smoothstep(-25.0, 0.0, shoreD) : 0.0;
      vec3 body = mix(uDeep, uShallow, shallow) * uAmbient;
      vec3 col = mix(body, refl * uReflect, fres);
      vec3 H = normalize(uSunDir + V);
      col += uSunColor * pow(max(dot(n, H), 0.0), 350.0) * uGlint;
      col = mix(col, uAmbient * 0.9, clamp(foam, 0.0, 1.0));
      float f = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
      col = mix(col, uFogColor, f);
      gl_FragColor = vec4(col, 1.0);
    }`,
};
function makeWater({ w, h, seg = 1, res = 1024, ...u }) {
  const geo = new THREE.PlaneGeometry(w, h, seg, seg);
  const water = new Reflector(geo, { textureWidth: res, textureHeight: res, clipBias: 0.002, multisample: 0, shader: WaterShader });
  water.rotation.x = -Math.PI / 2;
  const U = water.material.uniforms;
  for (const [k, v] of Object.entries(u)) if (U[k]) U[k].value = v;
  water.userData.update = (t) => { U.uTime.value = t; };
  water.userData.ground = true;
  return water;
}

// ---------------------------------------------------------------- props
function mergeGeos(list) {
  const geos = list.map(g => { const c = g.userData.color; const ng = g.index ? g.toNonIndexed() : g; ng.userData.color = c; return ng; });
  let n = 0; for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    const c = g.userData.color || [1, 1, 1];
    for (let i = 0; i < g.attributes.position.count; i++) col.set(c, (o + i) * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
const tinted = (g, c) => { g.userData.color = c; return g; };

function jitterGeo(geo, amt, seed) {
  const n = makeNoise2D(seed); const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + n(x * 1.7 + z, y * 1.7) * amt;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  geo.computeVertexNormals();
  return geo;
}

function instanced(geo, mat, items, { shadow = true, colors } = {}) {
  const m = new THREE.InstancedMesh(geo, mat, items.length);
  const d = new THREE.Object3D();
  items.forEach((it, i) => {
    d.position.copy(it.p); d.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0); d.scale.copy(it.s || v3(1, 1, 1));
    d.updateMatrix(); m.setMatrixAt(i, d.matrix);
    if (colors) m.setColorAt(i, colors[i]);
  });
  m.castShadow = shadow; m.receiveShadow = true;
  m.computeBoundingSphere();
  return m;
}

function deciduousTrees(spots, seed) {
  const rnd = mulberry32(seed);
  const trunkGeo = new THREE.CylinderGeometry(0.11, 0.2, 1, 7); trunkGeo.translate(0, 0.5, 0);
  const blobGeo = jitterGeo(new THREE.IcosahedronGeometry(1, 2), 0.28, seed);
  const trunks = [], blobs = [], cols = [];
  for (const s of spots) {
    const H = s.h || (4 + rnd() * 5);
    trunks.push({ p: s.p, s: v3(1 + H * 0.05, H * 0.62, 1 + H * 0.05), ry: rnd() * 6 });
    const nb = 4 + Math.floor(rnd() * 3);
    const hue = s.hue ?? (0.2 + rnd() * 0.1);
    for (let i = 0; i < nb; i++) {
      const a = rnd() * Math.PI * 2, r = rnd() * H * 0.22;
      const R = H * (0.22 + rnd() * 0.12);
      blobs.push({ p: v3(s.p.x + Math.cos(a) * r, s.p.y + H * (0.62 + rnd() * 0.28), s.p.z + Math.sin(a) * r), s: v3(R, R * (0.75 + rnd() * 0.3), R), ry: rnd() * 6 });
      cols.push(new THREE.Color().setHSL(hue, 0.45 + rnd() * 0.2, 0.17 + rnd() * 0.1));
    }
  }
  const g = new THREE.Group();
  g.add(instanced(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 0.95 }), trunks));
  g.add(instanced(blobGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), blobs, { colors: cols }));
  return g;
}

function pineTrees(spots, seed, base = [0.035, 0.09, 0.05]) {
  const rnd = mulberry32(seed);
  const parts = [tinted(new THREE.CylinderGeometry(0.08, 0.14, 1.2, 6).translate(0, 0.6, 0), [0.14, 0.09, 0.06])];
  for (let i = 0; i < 4; i++) {
    const r = 1.25 - i * 0.26, y = 1.0 + i * 1.15;
    parts.push(tinted(jitterGeo(new THREE.ConeGeometry(r, 2.1, 8), 0.12, seed + i).translate(0, y + 1.05, 0), base));
  }
  const geo = mergeGeos(parts);
  const items = [], cols = [];
  for (const s of spots) {
    const H = s.h || (0.9 + rnd() * 0.9);
    items.push({ p: s.p, s: v3(H * (0.85 + rnd() * 0.3), H * (1 + rnd() * 0.25), H * (0.85 + rnd() * 0.3)), ry: rnd() * 6 });
    const k = 0.75 + rnd() * 0.5; cols.push(new THREE.Color(k, k, k));
  }
  return instanced(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), items, { colors: cols });
}

function rocks(items, seed, color = 0x77736c) {
  const geo = jitterGeo(new THREE.IcosahedronGeometry(1, 3), 0.35, seed);
  return instanced(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.92, map: detailTexture(seed, { scale: 10, contrast: 0.5, speck: 0.25 }) }), items);
}

function palm(seed) {
  const rnd = mulberry32(seed);
  const parts = []; const H = 6 + rnd() * 3; const lean = 0.25 + rnd() * 0.25;
  let x = 0, y = 0;
  const segs = 9;
  for (let i = 0; i < segs; i++) {
    const t = i / segs, h = H / segs;
    const g = new THREE.CylinderGeometry(0.15 - t * 0.04, 0.17 - t * 0.04, h * 1.05, 7);
    const dx = lean * h * (0.4 + t);
    g.rotateZ(-Math.atan2(dx, h)); g.translate(x + dx / 2, y + h / 2, 0);
    parts.push(tinted(g, [0.32, 0.25, 0.17]));
    x += dx; y += h;
  }
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + rnd() * 0.3;
    const L = 2.6 + rnd() * 1.2;
    const verts = [], idx = [];
    const n = 10;
    for (let i = 0; i <= n; i++) {
      const t = i / n, w = Math.sin(t * Math.PI) * 0.32 * (1 - t * 0.3);
      const px = t * L, py = 0.4 * Math.sin(t * Math.PI * 0.8) - t * t * 1.6;
      verts.push(px, py, -w, px, py + 0.04, w);
    }
    for (let i = 0; i < n; i++) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); g.setIndex(idx); g.computeVertexNormals();
    g.rotateY(a); g.translate(x, y, 0);
    parts.push(tinted(g, [0.12, 0.26, 0.07]));
  }
  const m = new THREE.Mesh(mergeGeos(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
  m.castShadow = true;
  return m;
}

function birds(n, seed, { center, radius, height, color = 0x1a1a1a }) {
  const rnd = mulberry32(seed);
  const g = new THREE.Group();
  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.08, 0, 0, 0.12, 0.45, 0, 0], 3));
  wingGeo.computeVertexNormals();
  const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
  const list = [];
  for (let i = 0; i < n; i++) {
    const b = new THREE.Group();
    const l = new THREE.Mesh(wingGeo, mat), r = new THREE.Mesh(wingGeo, mat); r.scale.x = -1;
    b.add(l, r); b.scale.setScalar(0.9 + rnd() * 0.5); g.add(b);
    list.push({ b, l, r, ph: rnd() * 6.28, sp: 0.12 + rnd() * 0.08, rad: radius * (0.6 + rnd() * 0.6), hh: height + rnd() * 10, fl: 7 + rnd() * 3 });
  }
  g.userData.update = (t) => {
    for (const o of list) {
      const a = o.ph + t * o.sp;
      o.b.position.set(center.x + Math.cos(a) * o.rad, o.hh + Math.sin(a * 2.3) * 1.5, center.z + Math.sin(a) * o.rad);
      o.b.rotation.y = -a;
      const f = Math.sin(t * o.fl + o.ph) * 0.6;
      o.l.rotation.z = f; o.r.rotation.z = -f;
    }
  };
  return g;
}

function sunLights(scene, { dir, K, I, sky, ground, hemiI, center = v3(0, 0, 0), extent = 40 }) {
  const sun = new THREE.DirectionalLight(kelvinColor(K), I);
  sun.position.copy(center).addScaledVector(dir, 120);
  sun.target.position.copy(center);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const c = sun.shadow.camera; c.left = -extent; c.right = extent; c.top = extent; c.bottom = -extent; c.near = 10; c.far = 320;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(sky, ground, hemiI);
  scene.add(hemi);
  return { sun, hemi };
}

function bench(color = 0x6b4a2f) {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x222426, roughness: 0.5, metalness: 0.6 });
  for (let i = 0; i < 3; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.04, 0.12), wood); s.position.set(0, 0.45, -0.16 + i * 0.15); g.add(s); }
  for (let i = 0; i < 2; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.1, 0.03), wood); s.position.set(0, 0.62 + i * 0.14, -0.28); s.rotation.x = -0.15; g.add(s); }
  for (const x of [-0.75, 0.75]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.45, 0.5), iron); l.position.set(x, 0.225, -0.05); g.add(l); const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.45, 0.05), iron); b.position.set(x, 0.65, -0.3); g.add(b); }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

function lampPost({ on = false, K = 2200, I = 30, h = 4.2 } = {}) {
  const g = new THREE.Group();
  const iron = new THREE.MeshStandardMaterial({ color: 0x1c1e20, roughness: 0.45, metalness: 0.7 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, h, 8), iron); pole.position.y = h / 2; g.add(pole);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.08, 0.35, 8), iron); head.position.y = h + 0.1; g.add(head);
  const glass = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), on ? new THREE.MeshBasicMaterial({ color: kelvinColor(K, 14) }) : new THREE.MeshStandardMaterial({ color: 0xdedad0, roughness: 0.2 }));
  glass.position.y = h - 0.05; g.add(glass);
  if (on) { const L = new THREE.PointLight(kelvinColor(K), I, 28, 2); L.position.y = h - 0.2; g.add(L); }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  g.userData.pole = h + 0.3; // its height: the AI photographer keeps such thin posts out from in front of the lens
  return g;
}

function textSign(text, { bg = '#7a1010', fg = '#ffe9b0', w = 512, h = 128, font = '700 70px "Be Vietnam Pro", sans-serif' } = {}) {
  return canvasTexture(w, (g) => {
    g.canvas.height = h; g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4);
  });
}

// ---------------------------------------------------------------- scenes
export const SCENES = [
  { id: 'park', name: 'Công viên giờ vàng', sub: 'Nắng xiên 7°, 3600K', tone: ['#f2b25c', '#3d5a3a'] },
  { id: 'beach', name: 'Biển hoàng hôn', sub: 'Mặt trời sát chân trời', tone: ['#f07a4a', '#2d3d63'] },
  { id: 'lake', name: 'Hồ núi buổi sớm', sub: 'Mặt hồ phẳng, thác nước', tone: ['#9fc4d8', '#2f4a44'] },
  { id: 'night', name: 'Phố đêm đèn lồng', sub: 'EV 4.5, đèn natri 2200K', tone: ['#e0573a', '#141826'] },
  { id: 'studio', name: 'Studio chân dung', sub: 'Softbox, nền xám', tone: ['#c9c5bd', '#2a2a2c'] },
];

export function buildScene(id) {
  const photo = photoSets.get(id), map = mapSets.get(id);
  if (map && !rectInit) { RectAreaLightUniformsLib.init(); rectInit = true; }
  const fn = map ? () => buildMap(map) : photo ? () => buildPhoto(photo) : { park: buildPark, beach: buildBeach, lake: buildLake, night: buildNight, studio: buildStudio }[id];
  const S = fn();
  S.id = map ? 'map' : photo ? 'photo' : id; S.meta = map ? map.meta : photo ? photo.meta : SCENES.find(s => s.id === id);
  let updaters = [];
  S.registerUpdates = () => { updaters = []; S.scene.traverse(o => { if (o.userData.update) updaters.push(o); }); };
  S.registerUpdates();
  S.update = (t, cam) => { for (const o of updaters) o.userData.update(t, cam); S.extraUpdate?.(t, cam); };
  S.dispose = () => { S.envRT?.dispose(); S.scene.traverse(o => {
    o.geometry?.dispose();
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) { for (const k of ['map', 'emissiveMap', 'normalMap']) m[k]?.dispose?.(); m.dispose(); }
    o.dispose?.();
  }); };
  return S;
}

// ---- park
function buildPark() {
  const scene = new THREE.Scene();
  const noise = makeNoise2D(11);
  const pathX = (z) => 3.5 * Math.sin(z * 0.07) - 0.5;
  const height = (x, z) => {
    const r = Math.hypot(x, z);
    return fbm(noise, x * 0.012, z * 0.012, 4) * 6 * smooth(18, 70, r) + fbm(noise, x * 0.08, z * 0.08, 2) * 0.25;
  };
  const sunDir = sunVec(-118, 7);
  const sky = makeSky({ zenith: lin(0.16, 0.3, 0.62).multiplyScalar(1.6), horizon: lin(1.15, 0.72, 0.42).multiplyScalar(1.5), ground: lin(0.25, 0.2, 0.14), sunDir, sunColor: lin(1, 0.62, 0.3), sunInt: 60, glow1: 1.2, glow2: 3, cloud: 0.32, cloudLit: lin(2.2, 1.3, 0.75), cloudShade: lin(0.55, 0.5, 0.62), haze: 0.35 });
  scene.add(sky);
  scene.fog = new THREE.FogExp2(lin(0.95, 0.72, 0.5).multiplyScalar(1.1), 0.0042);
  const pathMask = (x, z) => smooth(1.4, 0.9, Math.abs(x - pathX(z))) * (Math.abs(z) < 70 ? 1 : 0);
  const terrain = makeTerrain({
    size: 520, seg: 200, height,
    blend: { a: groundTex('grass.jpg', 160), b: groundTex('dirt_color.jpg', 160), normal: groundTex('dirt_normal.jpg', 160, false), mask: (x, z) => pathMask(x, z) },
    color: (x, z) => {
      const g = 0.78 + fbm(noise, x * 0.05 + 9, z * 0.05, 3) * 0.45;
      const k = pathMask(x, z);
      return [lerp(g * 0.95, 1.05, k), lerp(g, 0.98, k), lerp(g * 0.85, 0.9, k)];
    },
  });
  scene.add(terrain);
  const lights = sunLights(scene, { dir: sunDir, K: 3400, I: 3.4, sky: lin(0.42, 0.52, 0.85), ground: lin(0.3, 0.24, 0.14), hemiI: 1.1, extent: 45 });

  const rnd = mulberry32(5);
  const trees = [];
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2, r = 14 + Math.pow(rnd(), 0.7) * 110;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(x - pathX(z)) < 4) continue;
    trees.push({ p: v3(x, height(x, z) - 0.1, z) });
  }
  for (let z = -60; z > -160; z -= 9) for (const s of [-1, 1]) { const x = pathX(z) + s * (5 + rnd() * 3); trees.push({ p: v3(x, height(x, z), z), h: 6 + rnd() * 3 }); }
  const props = [];
  const treeGroup = deciduousTrees(trees, 21); scene.add(treeGroup); props.push(...treeGroup.children);

  // flower beds for foreground / background bokeh
  const fl = [], fc = [];
  const palette = [[0.9, 0.35, 0.5], [0.95, 0.8, 0.25], [0.95, 0.93, 0.88], [0.85, 0.2, 0.18], [0.65, 0.4, 0.85]];
  for (let i = 0; i < 900; i++) {
    const z = -30 + rnd() * 50, side = rnd() < 0.5 ? -1 : 1;
    const x = pathX(z) + side * (1.6 + rnd() * 2.6);
    const s = 0.05 + rnd() * 0.05;
    fl.push({ p: v3(x, height(x, z) + 0.18 + rnd() * 0.25, z), s: v3(s, s, s) });
    const c = palette[Math.floor(rnd() * palette.length)]; fc.push(new THREE.Color(c[0], c[1], c[2]));
  }
  const flowers = instanced(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.7 }), fl, { colors: fc, shadow: false }); scene.add(flowers); props.push(flowers);
  const leaves = []; const lc = [];
  for (let i = 0; i < 700; i++) {
    const z = -30 + rnd() * 50, side = rnd() < 0.5 ? -1 : 1; const x = pathX(z) + side * (1.5 + rnd() * 3);
    leaves.push({ p: v3(x, height(x, z) + 0.1, z), s: v3(0.25, 0.22 + rnd() * 0.2, 0.25), ry: rnd() * 6 });
    lc.push(new THREE.Color().setHSL(0.26 + rnd() * 0.05, 0.5, 0.12 + rnd() * 0.06));
  }
  const bushes = instanced(jitterGeo(new THREE.IcosahedronGeometry(1, 1), 0.3, 4), new THREE.MeshStandardMaterial({ roughness: 0.9 }), leaves, { colors: lc }); scene.add(bushes); props.push(bushes);

  const b = bench(); b.position.set(pathX(-1) - 2.0, height(-2.5, -1), -1); b.rotation.y = Math.PI / 2; scene.add(b); props.push(b);
  for (let z = 14; z > -60; z -= 13) { const l = lampPost(); const x = pathX(z) + 1.6; l.position.set(x, height(x, z), z); scene.add(l); props.push(l); }
  scene.add(birds(7, 3, { center: v3(0, 0, -40), radius: 40, height: 24 }));

  const walk = (t) => {
    const L = 14, v = 1.25; const u = (t * v) % (2 * L); const fw = u < L; const s = fw ? u : 2 * L - u;
    const z = 6 - s; const x = pathX(z);
    const z2 = z - 0.1; const dx = pathX(z2) - x;
    return { pos: v3(x, height(x, z), z), yaw: fw ? Math.atan2(dx, -0.1) : Math.atan2(-dx, 0.1), speed: v };
  };
  return {
    scene, sky, sceneEV: 12, kelvin: 3600, sunDir, sunLight: lights.sun,
    hdri: { file: 'models/sky/belfast_sunset_puresky.hdr.json', scale: 1.15 },
    groundAt: height, bounds: { minX: -60, maxX: 60, minZ: -80, maxZ: 40 },
    spawn: { pos: v3(pathX(7.5) + 0.3, 0, 7.5), yaw: 0, pitch: -0.02 },
    modelSpot: { pos: v3(pathX(0), height(pathX(0), 0), 0), yaw: 0 },
    seat: { pos: v3(pathX(-1) - 2.0, height(-2.5, -1), -1), yaw: Math.PI / 2, h: 0.46 },
    walk, raycast: [terrain, ...props], horizon: null, poi: [], motion: true,
    lines: [{ name: 'Lối đi', pts: Array.from({ length: 45 }, (_, i) => { const z = 18 - i * 2; const x = pathX(z); return [x, height(x, z) + 0.02, z]; }) }],
    // realistic trees, bushes, flowers and grass replace the placeholders once generated
    enhance: async () => {
      const near = trees.filter(t => Math.hypot(t.p.x, t.p.z) < 150).map(t => ({ p: t.p, h: (t.h || 7) * 1.25 }));
      const wood = await forest(near, [['Ash Medium', 11], ['Oak Medium', 23], ['Ash Large', 5], ['Aspen Medium', 9], ['Oak Large', 2]], 5);
      const bushSpots = leaves.filter((_, i) => i % 4 === 0).map(l => ({ p: l.p, h: 0.9 + l.s.y * 1.8 }));
      const bushGroup = await forest(bushSpots, [['Bush 1', 3], ['Bush 2', 8], ['Bush 3', 5]], 9);
      const fspots = fl.filter((_, i) => i % 2 === 0).map(f => ({ p: new THREE.Vector3(f.p.x, height(f.p.x, f.p.z), f.p.z), s: 0.35 + rnd() * 0.3 }));
      const flowersNew = await flowerBeds(fspots, 4);
      const grass = await grassField({ count: 26000, area: { x0: -45, x1: 45, z0: -55, z1: 25 }, place: (x, z, r) => (pathMask(x, z) > 0.2 || r() < smooth(25, 45, Math.hypot(x, z + 10)) ? null : height(x, z)), scale: [0.2, 0.42] });
      return { add: [wood, bushGroup, flowersNew, grass], proxy: [treeGroup, bushes, flowers] };
    },
  };
}

// ---- beach
function buildBeach() {
  const scene = new THREE.Scene();
  const noise = makeNoise2D(23);
  const shore = (x) => -6 + 2.5 * Math.sin(x * 0.045);
  const height = (x, z) => {
    const d = z - shore(x);
    let h = d * 0.06 + (d > 25 ? (d - 25) * 0.05 : 0);
    h += fbm(noise, x * 0.02, z * 0.02, 4) * 2.2 * smooth(20, 60, d);
    h += fbm(noise, x * 0.3, z * 0.3, 2) * 0.05;
    return d < 0 ? d * 0.12 : h;
  };
  const sunDir = sunVec(-172, 3.2);
  const sky = makeSky({ zenith: lin(0.1, 0.13, 0.34).multiplyScalar(1.7), horizon: lin(1.5, 0.62, 0.3).multiplyScalar(1.6), ground: lin(0.2, 0.12, 0.1), sunDir, sunColor: lin(1, 0.5, 0.2), sunInt: 70, sunSize: 0.014, glow1: 1.6, glow2: 5, cloud: 0.42, cloudScale: 0.7, cloudLit: lin(3.2, 1.3, 0.8), cloudShade: lin(0.42, 0.3, 0.42), haze: 0.5 });
  scene.add(sky);
  scene.fog = new THREE.FogExp2(lin(1.0, 0.62, 0.45).multiplyScalar(1.2), 0.0016);
  const terrain = makeTerrain({
    size: 700, seg: 220, height, offsetZ: 250, detail: detailTexture(8, { scale: 18, contrast: 0.3, speck: 0.35 }),
    color: (x, z, h) => {
      const d = z - shore(x);
      const wet = smooth(3, -0.5, d);
      const base = [0.55, 0.43, 0.3];
      const k = 1 - wet * 0.45;
      const grass = smooth(55, 75, d) * (fbm(noise, x * 0.03, z * 0.03, 2) > -0.05 ? 1 : 0.3);
      return [lerp(base[0] * k, 0.12, grass), lerp(base[1] * k, 0.16, grass), lerp(base[2] * k, 0.07, grass)];
    },
  });
  terrain.material.map.repeat.set(120, 120);
  scene.add(terrain);
  const amb = lin(0.55, 0.42, 0.45);
  const water = makeWater({ w: 3400, h: 3400, seg: 1, res: 1024, uWave: 0, uRipple: 0.85, uDistort: 0.03, uShallow: lin(0.16, 0.42, 0.42), uDeep: lin(0.02, 0.06, 0.1), uAmbient: amb, uSunDir: sunDir, uSunColor: lin(1, 0.5, 0.2), uGlint: 22, uFogColor: lin(1.0, 0.62, 0.45).multiplyScalar(1.2), uFogDensity: 0.0016, uShore: new THREE.Vector4(-6, 2.5, 0.045, 1) });
  water.position.y = 0.02;
  scene.add(water);
  const lights = sunLights(scene, { dir: sunDir, K: 2700, I: 2.6, sky: lin(0.45, 0.4, 0.62), ground: lin(0.45, 0.33, 0.22), hemiI: 1.0, extent: 50 });

  const rnd = mulberry32(9);
  const rk = [];
  for (let i = 0; i < 26; i++) { const x = 14 + rnd() * 18, z = -4 - rnd() * 14; const s = 0.6 + rnd() * 2.2; rk.push({ p: v3(x, height(x, z) - s * 0.3, z), s: v3(s * (1 + rnd()), s * (0.6 + rnd() * 0.6), s), ry: rnd() * 6 }); }
  for (let i = 0; i < 8; i++) { const x = -40 + rnd() * 10, z = -30 - rnd() * 10; const s = 1 + rnd() * 3; rk.push({ p: v3(x, -0.5, z), s: v3(s, s * 0.8, s), ry: rnd() * 6 }); }
  const beachRocks = rocks(rk, 4, 0x4d4640); scene.add(beachRocks);
  for (let i = 0; i < 9; i++) { const x = -34 + i * 9 + rnd() * 4, z = 22 + rnd() * 10; const p = palm(40 + i); p.position.set(x, height(x, z) - 0.1, z); p.rotation.y = rnd() * 6; scene.add(p); }
  // pier: a leading line into the sea
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a4433, roughness: 0.85, map: detailTexture(17, { scale: 30, contrast: 0.4 }) });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.15, 70), wood); deck.position.set(-14, 1.3, -38); deck.castShadow = deck.receiveShadow = true; scene.add(deck);
  const posts = [];
  for (let z = -4; z > -73; z -= 4) for (const x of [-15.1, -12.9]) posts.push({ p: v3(x, -0.6, z), s: v3(1, 1, 1) });
  scene.add(instanced(new THREE.CylinderGeometry(0.1, 0.12, 3.8, 6), wood, posts));
  scene.add(birds(9, 12, { center: v3(-10, 0, -30), radius: 30, height: 14, color: 0x231d1c }));
  return {
    scene, sky, sceneEV: 11.5, kelvin: 3200, sunDir, sunLight: lights.sun, water,
    hdri: { file: 'models/sky/qwantani_sunset_puresky.hdr.json', scale: 1.2 },
    groundAt: (x, z) => {
      const h = height(x, z);
      if (x > -15.2 && x < -12.8 && z < -3 && z > -73) return Math.max(h, 1.38);
      return h;
    },
    bounds: { minX: -70, maxX: 60, minZ: -72, maxZ: 60 },
    walkable: (x, z) => height(x, z) > 0.05 || (x > -15.2 && x < -12.8 && z < -3 && z > -73),
    spawn: { pos: v3(2, 0, 9), yaw: 0.05, pitch: 0.01 },
    modelSpot: { pos: v3(0, height(0, 0.5), 0.5), yaw: 0 },
    raycast: [terrain, water, deck, beachRocks], horizon: { y: 0, far: true },
    lines: [{ name: 'Cầu cảng', pts: Array.from({ length: 36 }, (_, i) => [-14, 1.4, -3 - i * 2]) }], poi: [{ name: 'mặt trời', dir: sunDir }], motion: true,
  };
}

// ---- mountain lake
function buildLake() {
  const scene = new THREE.Scene();
  const noise = makeNoise2D(37), n2 = makeNoise2D(41);
  const LC = v3(0, 0, -150);
  const lakeRA = (a) => 140 + 25 * Math.sin(a * 3 + 1) + 15 * Math.sin(a * 5);
  const lakeR = (x, z) => lakeRA(Math.atan2(z - LC.z, x - LC.x));
  const ridged = (x, z) => { let s = 0, a = 1, f = 1, n = 0; for (let i = 0; i < 6; i++) { s += a * (1 - Math.abs(noise(x * f, z * f) * 1.6)); n += a; a *= 0.5; f *= 2.1; } return s / n; };
  // waterfall cliff on the far-left shore
  const wa = Math.atan2(-0.35, -1), wdir = v3(Math.cos(wa), 0, Math.sin(wa));
  const shoreS = lakeRA(wa) / Math.sqrt(wdir.x * wdir.x + 0.81 * wdir.z * wdir.z);
  const CL = LC.clone().addScaledVector(wdir, shoreS + 30);
  const base = (x, z) => {
    const d = Math.hypot(x - LC.x, (z - LC.z) * 0.9) - lakeR(x, z);
    let h = d < 0 ? d * 0.05 - 0.4 : d * 0.025 + fbm(n2, x * 0.01, z * 0.01, 4) * 10 * smooth(0, 60, d);
    const far = smooth(80, 420, d);
    h += far * (ridged(x * 0.0035, z * 0.0035) * 330 - 90) * (z < 40 ? 1 : 0.5);
    if (d > 0) h = Math.max(h, 0.15 + d * 0.01);
    return { h, d };
  };
  const height = (x, z) => {
    const { h, d } = base(x, z);
    const dx = x - CL.x, dz = z - CL.z;
    return h + 62 * Math.exp(-(dx * dx + dz * dz) / (2 * 26 * 26)) * smooth(-5, 10, d);
  };
  const sunDir = sunVec(28, 15);
  const sky = makeSky({ zenith: lin(0.22, 0.42, 0.85).multiplyScalar(1.5), horizon: lin(0.95, 0.9, 0.88).multiplyScalar(1.6), ground: lin(0.3, 0.32, 0.3), sunDir, sunColor: lin(1, 0.85, 0.65), sunInt: 50, glow1: 0.5, glow2: 1.4, cloud: 0.3, cloudScale: 1.1, cloudLit: lin(2.2, 2.0, 1.85), cloudShade: lin(0.75, 0.8, 0.95), haze: 0.4 });
  scene.add(sky);
  scene.fog = new THREE.FogExp2(lin(0.62, 0.72, 0.86).multiplyScalar(1.1), 0.0008);
  const terrain = makeTerrain({
    size: 1700, seg: 260, height, offsetZ: -300,
    blend: { a: groundTex('grass.jpg', 420), b: groundTex('dirt_color.jpg', 420), normal: groundTex('dirt_normal.jpg', 420, false), desatB: 0.8, mask: (x, z, h, slope) => clamp(smooth(0.25, 0.5, slope) + smooth(60, 120, h) + smooth(1.2, 0.3, h), 0, 1) },
    color: (x, z, h, slope) => {
      const n = fbm(n2, x * 0.02, z * 0.02, 3);
      let c = [0.05 + n * 0.02, 0.1 + n * 0.03, 0.05];
      const rock = [0.24, 0.23, 0.22];
      const k = smooth(0.25, 0.5, slope) + smooth(60, 120, h) * 0.7;
      c = [lerp(c[0], rock[0], Math.min(1, k)), lerp(c[1], rock[1], Math.min(1, k)), lerp(c[2], rock[2], Math.min(1, k))];
      const snow = smooth(150 + n * 40, 185 + n * 40, h) * (1 - smooth(0.55, 0.8, slope));
      c = [lerp(c[0], 0.85, snow), lerp(c[1], 0.87, snow), lerp(c[2], 0.9, snow)];
      const beach = smooth(1.2, 0.2, h);
      c = [lerp(c[0], 0.3, beach), lerp(c[1], 0.27, beach), lerp(c[2], 0.22, beach)];
      // the photo textures carry the colour now; vertex colour only shifts brightness and snow
      const lum = (c[0] + c[1] + c[2]) / 3;
      const bright = 0.5 + lum * 1.1 + snow * 2.1;
      return [bright, bright, bright * (1 + snow * 0.06)];
    },
  });
  scene.add(terrain);
  const water = makeWater({ w: 520, h: 520, seg: 1, res: 1024, uRipple: 0.18, uDistort: 0.006, uShallow: lin(0.12, 0.22, 0.2), uDeep: lin(0.02, 0.05, 0.06), uAmbient: lin(0.45, 0.55, 0.7), uSunDir: sunDir, uSunColor: lin(1, 0.85, 0.65), uGlint: 6, uFogColor: lin(0.62, 0.72, 0.86).multiplyScalar(1.1), uFogDensity: 0.0008 });
  water.position.set(LC.x, 0, LC.z);
  scene.add(water);
  const lights = sunLights(scene, { dir: sunDir, K: 4800, I: 3.2, sky: lin(0.48, 0.62, 0.95), ground: lin(0.22, 0.26, 0.2), hemiI: 1.2, extent: 60 });

  const rnd = mulberry32(77);
  const pines = [];
  for (let i = 0; i < 900; i++) {
    const a = rnd() * Math.PI * 2, r = 150 + rnd() * 330;
    const x = LC.x + Math.cos(a) * r, z = LC.z + Math.sin(a) * r * 1.1;
    const h = height(x, z);
    if (h < 0.8 || h > 95) continue;
    if (Math.abs(x) < 14 && z > -25) continue;
    pines.push({ p: v3(x, h - 0.3, z), h: 2.6 + rnd() * 2.4 });
  }
  for (let i = 0; i < 60; i++) { const x = (rnd() < 0.5 ? -1 : 1) * (16 + rnd() * 40), z = -5 + rnd() * 40; const h = height(x, z); if (h > 0.5) pines.push({ p: v3(x, h - 0.2, z), h: 2.8 + rnd() * 2 }); }
  const pineMesh = pineTrees(pines, 5); scene.add(pineMesh);
  const rk = [];
  for (let i = 0; i < 40; i++) { const x = -30 + rnd() * 60, z = -18 + rnd() * 12; const s = 0.3 + rnd() * 1.2; rk.push({ p: v3(x, height(x, z) - s * 0.4, z), s: v3(s * 1.4, s * 0.7, s), ry: rnd() * 6 }); }
  const lakeRocks = rocks(rk, 9, 0x6f6c66); scene.add(lakeRocks);
  // dock
  const wood = new THREE.MeshStandardMaterial({ color: 0x6a5340, roughness: 0.85, map: detailTexture(19, { scale: 30, contrast: 0.45 }) });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 44), wood); deck.position.set(7, 0.55, -15); deck.castShadow = deck.receiveShadow = true; scene.add(deck);
  const posts = []; for (let z = 5; z > -38; z -= 3) for (const x of [6, 8]) posts.push({ p: v3(x, -0.5, z) });
  scene.add(instanced(new THREE.CylinderGeometry(0.08, 0.1, 2.2, 6), wood, posts));
  // waterfall: streaks fall fast, so a long exposure turns them to silk
  const wfMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: true, fog: false,
    uniforms: { uTime: { value: 0 }, uCol: { value: lin(1.6, 1.7, 1.8) } },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`uniform float uTime; uniform vec3 uCol; varying vec2 vUv; ${GLSL_NOISE}
      void main(){
        float edge = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
        float s = fbm(vec2(vUv.x * 22.0, vUv.y * 2.0 + uTime * 3.2));
        float s2 = fbm(vec2(vUv.x * 60.0 + 4.0, vUv.y * 5.0 + uTime * 5.0));
        float a = clamp(smoothstep(0.35, 0.75, s * 0.7 + s2 * 0.5) * edge * 1.2, 0.0, 1.0);
        a = max(a, edge * 0.25);
        gl_FragColor = vec4(uCol * (0.6 + 0.6 * s2), a * 0.95);
      }`,
  });
  // lay the fall along the cliff face, from the lip down to the lake
  const S0 = LC.clone().addScaledVector(wdir, shoreS - 2); S0.y = -0.5;
  const T0 = CL.clone().addScaledVector(wdir, -10); T0.y = height(T0.x, T0.z) - 2;
  const up = T0.clone().sub(S0); const wfLen = up.length(); up.normalize();
  const toward = LC.clone().sub(S0).setY(0).normalize();
  const nrm = toward.clone().addScaledVector(up, -toward.dot(up)).normalize();
  const right = new THREE.Vector3().crossVectors(up, nrm);
  const wf = new THREE.Mesh(new THREE.PlaneGeometry(15, wfLen, 1, 1), wfMat);
  wf.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, nrm));
  wf.position.copy(S0).add(T0).multiplyScalar(0.5).addScaledVector(nrm, 2.2); scene.add(wf);
  wf.userData.update = (t) => { wfMat.uniforms.uTime.value = t; };
  const mistMat = new THREE.MeshBasicMaterial({ color: lin(1.4, 1.45, 1.5), transparent: true, opacity: 0.12, depthWrite: false, fog: false });
  for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(8 + i * 4, 16, 10), mistMat); m.position.copy(S0).addScaledVector(toward, 4 + i * 4).setY(1.5); m.scale.y = 0.45; scene.add(m); }
  // morning mist over the far lake

  scene.add(birds(5, 19, { center: v3(0, 0, -140), radius: 70, height: 40 }));
  return {
    scene, sky, sceneEV: 12.5, kelvin: 5000, sunDir, sunLight: lights.sun, water,
    hdri: { file: 'models/sky/kloofendal_28d_misty_puresky.hdr.json', scale: 1.3 },
    groundAt: (x, z) => { if (x > 5.9 && x < 8.1 && z < 7 && z > -37) return Math.max(0.62, height(x, z)); return Math.max(height(x, z), -0.3); },
    walkable: (x, z) => height(x, z) > 0.05 || (x > 5.9 && x < 8.1 && z < 7 && z > -37),
    bounds: { minX: -80, maxX: 80, minZ: -40, maxZ: 60 },
    spawn: { pos: v3(0, 0, 16), yaw: 0.12, pitch: 0.04 },
    modelSpot: { pos: v3(7, 0.62, -33), yaw: 0 },
    raycast: [terrain, water, deck, pineMesh, lakeRocks], horizon: { y: 0, far: false }, motion: true,
    lines: [{ name: 'Cầu gỗ', pts: Array.from({ length: 23 }, (_, i) => [7, 0.62, 6 - i * 2]) }],
    enhance: async ({ renderer }) => {
      // near the photographer the pines are full trees; farther ones are cards rendered from the same trees
      const near = pines.filter(p => Math.hypot(p.p.x, p.p.z - 10) < 170).map(p => ({ p: p.p, h: p.h * 3.6 }));
      const wood = await forest(near, [['Pine Medium', 4], ['Pine Large', 12], ['Pine Small', 7], ['Pine Medium', 31]], 8);
      const keepFar = pines.filter(p => Math.hypot(p.p.x, p.p.z - 10) >= 170).map(p => ({ p: p.p, h: p.h * 3.6 }));
      // impostors are cheap, so cover the lower slopes with a real forest
      const rf = mulberry32(91);
      for (let i = 0; i < 9000 && keepFar.length < 4200; i++) {
        const a = rf() * Math.PI * 2, r = 165 + Math.pow(rf(), 0.8) * 480;
        const x = LC.x + Math.cos(a) * r, z = LC.z + Math.sin(a) * r * 1.1;
        if (Math.hypot(x, z - 10) < 170) continue;
        const h = height(x, z); if (h < 1 || h > 88) continue;
        const slope = Math.abs(height(x + 3, z) - h) + Math.abs(height(x, z + 3) - h);
        if (slope > 4.5 || rf() > 1 - h / 140) continue;
        keepFar.push({ p: new THREE.Vector3(x, h - 0.4, z), h: 9 + rf() * 10 });
      }
      const farMesh = await impostorForest(renderer, keepFar, [['Pine Medium', 4], ['Pine Large', 12]], 6);
      const grass = await grassField({ count: 14000, area: { x0: -60, x1: 60, z0: -20, z1: 60 }, place: (x, z) => { const h = height(x, z); return h > 0.6 && h < 12 ? h : null; }, scale: [0.22, 0.5], tint: 0xd8e6b8 });
      return { add: [wood, farMesh, grass], proxy: [pineMesh] };
    },
    poi: [{ name: 'thác nước', pos: S0.clone().add(T0).multiplyScalar(0.5) }, { name: 'đầu cầu gỗ', pos: v3(7, 0.6, -36) }],
    waterfall: S0.clone().add(T0).multiplyScalar(0.5),
    waterfallMesh: wf,
  };
}

// ---- night street
function buildNight() {
  const scene = new THREE.Scene();
  const sky = makeSky({ zenith: lin(0.004, 0.006, 0.016), horizon: lin(0.05, 0.03, 0.03), ground: lin(0.01, 0.01, 0.01), sunDir: v3(0, -1, 0), sunInt: 0, glow1: 0, glow2: 0, stars: 0.03, haze: 0.6 });
  scene.add(sky);
  scene.fog = new THREE.FogExp2(lin(0.035, 0.025, 0.025), 0.011);
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.22, metalness: 0.0, map: detailTexture(31, { scale: 40, contrast: 0.5, speck: 0.4 }) });
  asphalt.map.repeat.set(4, 60);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(9, 320), asphalt); road.rotation.x = -Math.PI / 2; road.position.set(0, 0, -100); road.receiveShadow = true; road.userData.ground = true; scene.add(road);
  const paveMat = new THREE.MeshStandardMaterial({ color: 0x5d5650, roughness: 0.6, map: detailTexture(33, { scale: 60, contrast: 0.35 }) });
  paveMat.map.repeat.set(2, 60);
  const walks = [];
  for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.15, 320), paveMat); w.position.set(s * 6.1, 0.075, -100); w.receiveShadow = true; w.userData.ground = true; scene.add(w); walks.push(w); }
  // lane markings
  const dash = new THREE.MeshStandardMaterial({ color: 0xbbb8a8, roughness: 0.5 });
  for (let z = 50; z > -250; z -= 6) { const d = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 2.4), dash); d.rotation.x = -Math.PI / 2; d.position.set(0, 0.005, z); scene.add(d); }
  const rnd = mulberry32(13);
  const facadeColors = [0xd9a441, 0xc8bb8f, 0x5c8f86, 0xb8665a, 0xe2d6b8, 0x8f6aa0];
  const winTex = (seed) => canvasTexture(256, (g, s) => {
    const r = mulberry32(seed); g.fillStyle = '#000'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) if (r() < 0.55) { g.fillStyle = r() < 0.7 ? '#ffb45a' : '#ffe2a8'; g.fillRect(24 + x * 80, 18 + y * 80, 44, 54); }
  });
  const facadeTex = canvasTexture(256, (g, s) => {
    g.fillStyle = '#ddd'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#333'; for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) g.fillRect(24 + x * 80, 18 + y * 80, 44, 54);
    g.fillStyle = '#aaa'; g.fillRect(0, s - 10, s, 10);
  });
  const shopTex = canvasTexture(128, (g, s) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#6b5a48'; for (let y = 22; y < s; y += 30) g.fillRect(0, y, s, 5);
    const r = mulberry32(3); for (let i = 0; i < 70; i++) { g.fillStyle = ['#c44', '#4a8', '#da4', '#48c', '#a6c'][i % 5]; g.fillRect(r() * s, Math.floor(r() * 4) * 30 + 8, 6 + r() * 8, 12); }
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, s - 26, s, 26);
  });
  const signs = ['PHỞ BÒ', 'CÀ PHÊ', 'BÁNH MÌ', 'TẠP HÓA', 'TRÀ SỮA', 'CƠM GÀ', 'BÚN CHẢ', 'HIỆU SÁCH', 'NEM NƯỚNG', 'CHÈ', 'LẨU', 'HỦ TIẾU'];
  const signBg = ['#7a1010', '#0e3a52', '#5a2a00', '#14402a', '#4a1450'];
  const lanternColors = [[9, 1.6, 0.6], [10, 5, 0.9], [8, 0.9, 2.6], [10, 3, 0.5], [2, 6, 2.2]];
  const buildings = [];
  let si = 0;
  for (const side of [-1, 1]) {
    let z = 40;
    while (z > -230) {
      const w = 4 + rnd() * 3, h = 7 + rnd() * 6, d = 12;
      const mat = new THREE.MeshStandardMaterial({ color: facadeColors[Math.floor(rnd() * facadeColors.length)], roughness: 0.85, map: facadeTex, emissiveMap: winTex(Math.floor(rnd() * 1000)), emissive: kelvinColor(2600), emissiveIntensity: 3.2 });
      const b = new THREE.Mesh(new THREE.BoxGeometry(d, h, w), mat);
      b.position.set(side * (7.7 + d / 2), h / 2, z - w / 2); b.receiveShadow = true; scene.add(b); buildings.push(b);
      // shop sign + awning
      if (rnd() < 0.8) {
        const tex = textSign(signs[si++ % signs.length], { bg: signBg[Math.floor(rnd() * signBg.length)] });
        const sm = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w - 0.6, 3.6), 0.8), new THREE.MeshBasicMaterial({ map: tex, color: lin(4, 4, 4) }));
        sm.position.set(side * 7.68, 3.3, z - w / 2); sm.rotation.y = -side * Math.PI / 2; scene.add(sm);
        const aw = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, w - 0.3), new THREE.MeshStandardMaterial({ color: rnd() < 0.5 ? 0x7d2020 : 0x2a4f3a, roughness: 0.8 }));
        aw.position.set(side * 7.1, 2.7, z - w / 2); aw.rotation.z = side * 0.25; scene.add(aw);
        const shop = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.8, 2.4), new THREE.MeshBasicMaterial({ map: shopTex, color: kelvinColor(2900, 0.35 + rnd() * 0.35) }));
        shop.position.set(side * 7.69, 1.3, z - w / 2); shop.rotation.y = -side * Math.PI / 2; scene.add(shop);
      }
      z -= w;
    }
  }
  // Hoi An lanterns strung across the street
  const lanternGeo = new THREE.LatheGeometry([[0.0, -0.3], [0.14, -0.27], [0.24, -0.14], [0.27, 0], [0.24, 0.14], [0.14, 0.27], [0.0, 0.3]].map(([x, y]) => new THREE.Vector2(x, y)), 14);
  const lan = [], lcol = [];
  for (let z = 30; z > -200; z -= 7) {
    for (let i = 0; i < 6; i++) {
      const x = -7 + (i + 0.5) * (14 / 6) + (rnd() - 0.5) * 0.4;
      const sag = 0.9 * (1 - Math.pow((x / 7), 2));
      lan.push({ p: v3(x, 5.6 - sag + (rnd() - 0.5) * 0.2, z + (rnd() - 0.5)), s: v3(1, 1.1, 1) });
      const c = lanternColors[Math.floor(rnd() * lanternColors.length)]; lcol.push(new THREE.Color(c[0], c[1], c[2]));
    }
  }
  const lanterns = instanced(lanternGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), lan, { colors: lcol, shadow: false });
  scene.add(lanterns);
  // warm practical lights that actually light the street
  for (let i = 0; i < 6; i++) {
    const L = new THREE.PointLight(kelvinColor(2300), 42, 24, 2);
    L.position.set(i % 2 ? 3.5 : -3.5, 5, 8 - i * 14); scene.add(L);
  }
  for (let i = 0; i < 4; i++) { const p = lampPost({ on: true, K: 2050, I: 38, h: 5.2 }); p.position.set(i % 2 ? 4.8 : -4.8, 0.15, 2 - i * 22); scene.add(p); }
  scene.add(new THREE.HemisphereLight(lin(0.05, 0.05, 0.09), lin(0.03, 0.02, 0.015), 1));

  // traffic: away-lane shows tail lights, toward-lane shows headlights
  const vehicles = [];
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.4, metalness: 0.5 });
  // real headlights sit ~10 stops above the lit street; that is what makes long-exposure trails bright
  const headMat = new THREE.MeshBasicMaterial({ color: lin(420, 360, 280) });
  const tailMat = new THREE.MeshBasicMaterial({ color: lin(230, 9, 6) });
  const mk = (car, dir, lane, speed, phase) => {
    const g = new THREE.Group();
    if (car) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.7, 4.2), bodyMat); b.position.y = 0.6; g.add(b);
      const c = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 2.2), bodyMat); c.position.set(0, 1.2, 0.2); g.add(c);
      for (const x of [-0.65, 0.65]) {
        const h = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), headMat); h.position.set(x, 0.65, -2.12); g.add(h);
        const t = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.04), tailMat); t.position.set(x, 0.75, 2.12); g.add(t);
      }
    } else {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.6, 1.8), bodyMat); b.position.y = 0.6; g.add(b);
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.7, 0.35), bodyMat); r.position.set(0, 1.25, 0.15); g.add(r);
      const hd = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), headMat); hd.position.set(0, 0.95, -0.92); g.add(hd);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.04), tailMat); tl.position.set(0, 0.85, 0.92); g.add(tl);
    }
    g.rotation.y = dir > 0 ? Math.PI : 0;
    scene.add(g);
    vehicles.push({ g, dir, lane, speed, phase });
  };
  mk(true, -1, 2.2, 9, 0); mk(false, -1, 1.4, 8, 60); mk(false, -1, 2.6, 10, 130); mk(false, -1, 1.8, 7, 190);
  mk(true, 1, -2.2, 8.5, 40); mk(false, 1, -1.5, 9.5, 100); mk(false, 1, -2.7, 7.5, 170); mk(true, 1, -2.0, 10, 220);
  const loop = 280;
  const vehUpdate = (t) => {
    for (const v of vehicles) {
      const u = ((v.phase + t * v.speed) % loop + loop) % loop;
      const z = v.dir < 0 ? 50 - u : -230 + u;
      v.g.position.set(v.lane, 0, z);
    }
  };
  vehUpdate(0);
  return {
    scene, sky, sceneEV: 4.5, kelvin: 2700, sunDir: null,
    groundAt: (x, z) => (Math.abs(x) > 4.5 && Math.abs(x) < 7.7 ? 0.15 : 0),
    bounds: { minX: -7.4, maxX: 7.4, minZ: -120, maxZ: 40 },
    spawn: { pos: v3(-4.5, 0, 4.5), yaw: 0.02, pitch: 0.03 },
    modelSpot: { pos: v3(-3.9, 0, -1.5), yaw: 0 },
    raycast: [road, ...walks, ...buildings, lanterns], horizon: null, poi: [], motion: true,
    lines: [
      { name: 'Mép vỉa hè', pts: Array.from({ length: 48 }, (_, i) => [-4.5, 0.15, 40 - i * 4]) },
      { name: 'Mép vỉa hè', pts: Array.from({ length: 48 }, (_, i) => [4.5, 0.15, 40 - i * 4]) },
      { name: 'Hàng đèn lồng', pts: Array.from({ length: 48 }, (_, i) => [0, 5, 30 - i * 4]) },
    ],
    vehicles: (t) => vehicles.map(v => { const u = ((v.phase + t * v.speed) % loop + loop) % loop; return { x: v.lane, z: v.dir < 0 ? 50 - u : -230 + u, dir: v.dir }; }),
    extraUpdate: vehUpdate,
  };
}

// ---- a scene built from the player's own photos
// The panorama (photoscene.js) is looked up by direction from a projection centre at eye height, on a dome
// and on a flat floor alike, so the floor shows the photos' own ground and the model stands on it.
const photoSets = new Map();
export function registerPhotoScene(id, data) { photoSets.set(id, data); }
export function hasPhotoScene(id) { return photoSets.has(id); }
const PHOTO_VERT = /* glsl */`varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
// A reference photo (Chụp lại ảnh mẫu) is laid in exactly as its camera saw it: a pinhole projection from the
// photographer's spot, pitched like the original; the panorama only fills what lies outside its frame.
const PHOTO_FRAG = /* glsl */`
uniform sampler2D tPano, tRef, tRefSoft; uniform vec3 uC; uniform float uN, uTop, uBot, uScale, uFloor, uRefOn, uTanH, uTanV, uPitch;
varying vec3 vW;
void main(){
  vec3 d = normalize(vW - uC);
  float u = fract(atan(d.x, -d.z) / 6.2831853 + 0.5 / uN);
  float v = clamp((uTop - asin(clamp(d.y, -1.0, 1.0))) / (uTop - uBot), 0.001, 0.999);
  vec3 col = texture2D(tPano, vec2(u, 1.0 - v)).rgb;
  if (uRefOn > 0.5) {
    float cp = cos(uPitch), sp = sin(uPitch);
    float z = d.y * sp - d.z * cp;
    if (z > 0.0) {
      vec2 uv = vec2(0.5 + d.x / z / (2.0 * uTanH), 0.5 + (d.y * cp + d.z * sp) / z / (2.0 * uTanV));
      // the photo itself at full weight; past its frame its edge colours carry on, blurred, and fade into the fill
      vec2 e = min(uv, 1.0 - uv);
      float m = min(e.x, e.y);
      if (m > -0.35) col = mix(col, texture2D(tRefSoft, clamp(uv, 0.001, 0.999)).rgb, smoothstep(-0.35, -0.03, m));
      if (m > -0.03) col = mix(col, texture2D(tRef, clamp(uv, 0.001, 0.999)).rgb, smoothstep(-0.03, 0.0, m));
    }
  }
  gl_FragColor = vec4(col * uScale + uFloor, 1.0);
}`;
function buildPhoto({ canvas, reading: R, ref }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
  // the photos are already exposed: scale them so their average matches a grey card under this scene's lights,
  // otherwise a dark sunset backdrop would leave the lit model glowing
  const grey = 0.18 / Math.PI * (0.5 * R.sun.I + 2 * R.hemiI);
  const est = ref?.est, camH = est ? EYE_H[est.k] : 1.5;
  let refTex = null;
  let softTex = null;
  if (ref) {
    refTex = new THREE.CanvasTexture(ref.image); refTex.colorSpace = THREE.SRGBColorSpace; refTex.generateMipmaps = false; refTex.minFilter = THREE.LinearFilter;
    const sc = document.createElement('canvas'), k = Math.min(1, 384 / ref.image.width); sc.width = Math.round(ref.image.width * k); sc.height = Math.round(ref.image.height * k);
    const sg = sc.getContext('2d'); sg.filter = 'blur(6px)'; sg.drawImage(ref.image, 0, 0, sc.width, sc.height);
    softTex = new THREE.CanvasTexture(sc); softTex.colorSpace = THREE.SRGBColorSpace; softTex.generateMipmaps = false; softTex.minFilter = THREE.LinearFilter;
  }
  const uniforms = { tPano: { value: tex }, uC: { value: v3(0, camH, 0) }, uN: { value: Math.max(2, R.photos.length) }, uTop: { value: EL_TOP }, uBot: { value: EL_BOT }, uScale: { value: clamp(grey / Math.max(R.lum ?? 0.18, 0.01), 0.3, 12) }, uFloor: { value: grey * 0.03 },
    tRef: { value: refTex }, tRefSoft: { value: softTex }, uRefOn: { value: ref ? 1 : 0 }, uTanH: { value: est?.tanH ?? 1 }, uTanV: { value: est?.tanV ?? 1 }, uPitch: { value: est?.pitch ?? 0 } };
  // crushed blacks in a photo would read as a bottomless hole to the averaging meter: real scenes never reach zero
  const domeMat = new THREE.ShaderMaterial({ uniforms, vertexShader: PHOTO_VERT, fragmentShader: PHOTO_FRAG, side: THREE.BackSide, fog: false });
  const floorMat = new THREE.ShaderMaterial({ uniforms, vertexShader: PHOTO_VERT, fragmentShader: PHOTO_FRAG, fog: false });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(40, 96, 48), domeMat);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 96), floorMat); floor.rotation.x = -Math.PI / 2; floor.userData.ground = true;
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: R.kind === 'overcast' ? 0.18 : 0.34 }));
  shade.rotation.x = -Math.PI / 2; shade.position.y = 0.004; shade.receiveShadow = true;
  scene.add(dome, floor, shade);
  // a reference photo also gets a standing backdrop a little behind the person: the photo's background lands on it
  // instead of being smeared over a floor that runs to the horizon, so a step off the original spot still reads as a set
  let wall = null;
  if (est?.person) {
    const Dh = Math.hypot(est.spot[0], est.spot[1]), Dw = Math.max(Dh + 2.2, 3.5);
    const top = clamp(camH + Dw * Math.tan(Math.min(1.25, est.pitch + Math.atan(est.tanV))) + 1, 3, 40);
    const w = clamp(2 * Dw * est.tanH * 1.5, 4, 70);
    wall = new THREE.Mesh(new THREE.PlaneGeometry(w, top), floorMat);
    wall.position.set(0, top / 2, -Dw);
    scene.add(wall);
  }
  const { az, el } = est ? est.light : R.sun, e = el * Math.PI / 180;
  const sunDir = v3(Math.sin(az) * Math.cos(e), Math.sin(e), -Math.cos(az) * Math.cos(e)).normalize();
  const lights = sunLights(scene, { dir: sunDir, K: R.kelvin, I: R.sun.I, sky: lin(...R.sky), ground: lin(...R.ground), hemiI: R.hemiI, extent: 14 });
  const outdoor = R.kind !== 'indoor' && R.kind !== 'night';
  // the photographer stood at the centre; the model stands where the person in the photo stood
  const spot = est?.person ? v3(est.spot[0], 0, est.spot[1]) : v3(0, 0, -4);
  // the photo is only true from where it was taken: the player starts there, the challenge is lens and settings
  const spawn = est ? { pos: v3(0, 0, 0), yaw: 0, pitch: est.pitch, height: est.k } : { pos: v3(0, 0, 0.6), yaw: 0, pitch: -0.04 };
  return {
    scene, sky: dome, sceneEV: R.sceneEV, kelvin: R.kelvin, sunDir: outdoor ? sunDir : null, sunLight: lights.sun, envGround: R.ground, judgeAs: R.kind === 'night' ? 'night' : null, photoScale: uniforms.uScale.value,
    groundAt: () => 0, bounds: { minX: -11, maxX: 11, minZ: -11, maxZ: 11 }, walkable: (x, z) => x * x + z * z < 121,
    spawn, modelSpot: { pos: spot, yaw: 0 },
    raycast: wall ? [floor, wall, dome] : [floor, dome], horizon: { y: camH, far: true }, poi: [], motion: false, backdropDist: wall ? -wall.position.z : 40,
  };
}

// ---- a map built from a photo
// The AI describes the place in the player's photo (place, time of day, ground, what stands behind and beside the
// person); this lays it out around the guessed camera (origin, looking down −Z) and model spot. Only the circle
// around the model is detailed (real trees, grass, textured steps and walls); beyond it simple shapes fade into fog.
const mapSets = new Map();
export function registerMapScene(id, data) { mapSets.set(id, data); }
export function hasMapScene(id) { return mapSets.has(id); }
const MAP_SKY = {
  day: { zenith: lin(0.16, 0.34, 0.78).multiplyScalar(1.6), horizon: lin(0.78, 0.86, 1.0).multiplyScalar(1.5), sunColor: lin(1, 0.95, 0.86), sunInt: 50, cloud: 0.28, haze: 0.3, hdri: ['models/sky/kloofendal_28d_misty_puresky.hdr.json', 1.25], K: 5600, I: 3.2, hemi: [lin(0.5, 0.62, 0.9), 1.1], fog: [lin(0.75, 0.82, 0.92), 0.0035] },
  golden: { zenith: lin(0.16, 0.3, 0.62).multiplyScalar(1.6), horizon: lin(1.15, 0.72, 0.42).multiplyScalar(1.5), sunColor: lin(1, 0.62, 0.3), sunInt: 60, cloud: 0.32, haze: 0.35, hdri: ['models/sky/belfast_sunset_puresky.hdr.json', 1.15], K: 3600, I: 3.3, hemi: [lin(0.42, 0.52, 0.85), 1.0], fog: [lin(0.95, 0.72, 0.5).multiplyScalar(1.1), 0.004] },
  sunset: { zenith: lin(0.1, 0.13, 0.34).multiplyScalar(1.7), horizon: lin(1.5, 0.62, 0.3).multiplyScalar(1.6), sunColor: lin(1, 0.5, 0.2), sunInt: 70, cloud: 0.42, haze: 0.5, hdri: ['models/sky/qwantani_sunset_puresky.hdr.json', 1.2], K: 2800, I: 2.6, hemi: [lin(0.45, 0.4, 0.62), 1.0], fog: [lin(1.0, 0.62, 0.45).multiplyScalar(1.2), 0.003] },
  overcast: { zenith: lin(0.5, 0.53, 0.58), horizon: lin(0.82, 0.84, 0.87), sunColor: lin(1, 1, 1), sunInt: 1, cloud: 0.95, haze: 0.6, hdri: ['models/sky/kloofendal_28d_misty_puresky.hdr.json', 1.1], K: 6500, I: 0.8, hemi: [lin(0.75, 0.78, 0.82), 2.0], fog: [lin(0.8, 0.82, 0.85), 0.006] },
  night: { zenith: lin(0.004, 0.006, 0.016), horizon: lin(0.05, 0.035, 0.035), sunColor: lin(0.4, 0.5, 0.8), sunInt: 0, cloud: 0, haze: 0.6, stars: 0.03, K: 2400, I: 0.25, hemi: [lin(0.05, 0.05, 0.08), 0.5], fog: [lin(0.035, 0.025, 0.025), 0.012] },
};
const hexLin = (h, k = 1) => new THREE.Color(h).multiplyScalar(k);
// canvas textures for hard ground and walls, tinted by the colour the AI read
function surfaceTex(kind, color, seed = 5) {
  return canvasTexture(512, (g, S) => {
    const r = mulberry32(seed), c = new THREE.Color(color), css = (k, j = 0) => `rgb(${Math.round(clamp(c.r * k + j, 0, 1) * 255)},${Math.round(clamp(c.g * k + j, 0, 1) * 255)},${Math.round(clamp(c.b * k + j, 0, 1) * 255)})`;
    // canvasTexture draws in sRGB: read the colour back out of linear space
    c.convertLinearToSRGB();
    g.fillStyle = css(1); g.fillRect(0, 0, S, S);
    if (kind === 'tiles' || kind === 'stone') {
      const n = kind === 'tiles' ? 8 : 5;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const off = kind === 'stone' && y % 2 ? S / n / 2 : 0;
        g.fillStyle = css(0.85 + r() * 0.3); g.fillRect(x * S / n + off + 2, y * S / n + 2, S / n - 4, S / n - 4);
      }
      g.strokeStyle = css(0.55); g.lineWidth = 3;
      for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(0, i * S / n); g.lineTo(S, i * S / n); g.stroke(); }
    } else if (kind === 'brick') {
      for (let y = 0; y < 16; y++) for (let x = -1; x < 8; x++) { g.fillStyle = css(0.8 + r() * 0.35); g.fillRect(x * 64 + (y % 2) * 32 + 2, y * 32 + 2, 60, 28); }
    } else if (kind === 'granite') {
      // salt-and-pepper granite: dense black, white and rust grains
      for (let i = 0; i < 26000; i++) { const t = r(); g.fillStyle = t < 0.45 ? `rgba(20,20,24,${0.25 + r() * 0.4})` : t < 0.85 ? `rgba(255,255,255,${0.2 + r() * 0.35})` : `rgba(150,90,60,${0.2 + r() * 0.3})`; g.fillRect(r() * S, r() * S, 1 + r() * 2.5, 1 + r() * 2.5); }
    } else if (kind === 'pebble') {
      // đá rửa (washed pebble render): a carpet of small rounded stones, beige, grey and brown, packed close
      for (let i = 0; i < 9000; i++) { const k = 0.7 + r() * 0.55, rr = 1.2 + r() * 2.6; g.fillStyle = r() < 0.12 ? `rgba(90,80,72,${0.5 + r() * 0.4})` : r() < 0.2 ? `rgba(235,228,214,${0.6})` : css(k); g.beginPath(); g.ellipse(r() * S, r() * S, rr, rr * (0.6 + r() * 0.4), r() * 3, 0, 7); g.fill(); }
      for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(0,0,0,${0.1 + r() * 0.15})`; g.fillRect(r() * S, r() * S, 1, 1); }
    } else if (kind === 'redtile') {
      // terracotta tiles in a grid, each a slightly different red, worn at the edges, grey grout
      const n = 4, w = S / n;
      g.fillStyle = '#9b9187'; g.fillRect(0, 0, S, S);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { g.fillStyle = css(0.82 + r() * 0.3); g.fillRect(x * w + 3, y * w + 3, w - 6, w - 6); for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,235,220' : '60,20,10'},${r() * 0.18})`; g.fillRect(x * w + 3 + r() * (w - 8), y * w + 3 + r() * (w - 8), 2 + r() * 8, 1 + r() * 4); } }
    } else if (kind === 'wood') {
      for (let y = 0; y < 8; y++) { g.fillStyle = css(0.82 + r() * 0.3); g.fillRect(0, y * 64 + 2, S, 60); for (let i = 0; i < 40; i++) { g.strokeStyle = css(0.7 + r() * 0.2); g.beginPath(); const yy = y * 64 + 6 + r() * 52; g.moveTo(0, yy); g.bezierCurveTo(S / 3, yy + r() * 6 - 3, S * 2 / 3, yy + r() * 6 - 3, S, yy); g.stroke(); } }
    }
    // speckle and soft blotches so nothing reads as flat colour
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${r() * 0.07})`; g.fillRect(r() * S, r() * S, 1 + r() * 3, 1 + r() * 3); }
  });
}
// face of a mosaic parapet, L × H metres: a red tile frame, a thin white plaster line, then shards of blue-and-white
// porcelain set in cream plaster in swirling cloud and leaf shapes
function mosaicTex(L, H, r) {
  const cv = document.createElement('canvas'), PX = 220; cv.width = Math.round(L * PX); cv.height = Math.round(H * PX);
  const g = cv.getContext('2d'), w = cv.width, h = cv.height, b = 0.34 * PX;
  g.fillStyle = '#a9493a'; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(110,100,95,0.9)'; g.lineWidth = 3;
  for (let x = 0; x < w; x += 0.3 * PX) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  for (let y = 0; y < h; y += 0.3 * PX) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,230,215' : '50,15,10'},${r() * 0.15})`; g.fillRect(r() * w, r() * h, 3 + r() * 14, 2 + r() * 6); }
  g.fillStyle = '#ece6d6'; g.fillRect(b, b, w - 2 * b, h - 2 * b);
  g.fillStyle = '#e2dccb'; g.fillRect(b + 14, b + 14, w - 2 * b - 28, h - 2 * b - 28);
  g.save(); g.beginPath(); g.rect(b + 18, b + 18, w - 2 * b - 36, h - 2 * b - 36); g.clip();
  const blues = ['#1f3f8f', '#2d56a8', '#3b66b5', '#16306e'], shard = (x, y, s) => { g.beginPath(); const n = 5 + Math.floor(r() * 3); for (let k = 0; k < n; k++) { const a = k / n * 7 + r() * 0.6, rr = s * (0.6 + r() * 0.5); g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.closePath(); g.fill(); };
  for (let c = 0; c < 9; c++) {
    const cx = b + r() * (w - 2 * b), cy = b + r() * (h - 2 * b), R = 40 + r() * 60;
    // a round plate: white rim, blue pattern, white centre
    g.fillStyle = '#f7f5ef'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
    for (let k = 0; k < 26; k++) { const a = k / 26 * 7; g.fillStyle = blues[k % 4]; shard(cx + Math.cos(a) * R * 0.72, cy + Math.sin(a) * R * 0.72, R * 0.13); }
    g.fillStyle = '#f7f5ef'; g.beginPath(); g.arc(cx, cy, R * 0.45, 0, 7); g.fill();
    g.fillStyle = blues[c % 4]; for (let k = 0; k < 6; k++) shard(cx + (r() - 0.5) * R * 0.5, cy + (r() - 0.5) * R * 0.5, R * 0.1);
  }
  for (let i = 0; i < 260; i++) { g.fillStyle = r() < 0.6 ? blues[i % 4] : r() < 0.7 ? '#f4f1ea' : '#6f9a72'; shard(b + r() * (w - 2 * b), b + r() * (h - 2 * b), 6 + r() * 12); }
  g.restore();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function buildMap({ spec, est }) {
  const scene = new THREE.Scene();
  const rnd = mulberry32(spec.seed || 7), noise = makeNoise2D(spec.seed || 7);
  const night = spec.time === 'night', indoor = spec.place === 'room' || spec.place === 'cafe' || spec.time === 'indoor';
  const skyKey = night ? 'night' : spec.time === 'overcast' ? 'overcast' : spec.time === 'golden' ? (est.light.el < 5 ? 'sunset' : 'golden') : 'day';
  const P = MAP_SKY[skyKey];
  const camH = EYE_H[est.k];
  const spot = est.person ? v3(est.spot[0], 0, est.spot[1]) : v3(0, 0, -6);
  const fwd = v3(0, 0, -1), Dh = Math.max(1.5, Math.hypot(spot.x, spot.z));
  const el = clamp(est.light.el, 3, 70) * Math.PI / 180;
  const sunDir = v3(Math.sin(est.light.az) * Math.cos(el), Math.sin(el), -Math.cos(est.light.az) * Math.cos(el)).normalize();
  const sky = makeSky({ zenith: P.zenith, horizon: P.horizon, ground: P.horizon.clone().multiplyScalar(0.25), sunDir, sunColor: P.sunColor, sunInt: P.sunInt, glow1: night ? 0 : 1.2, glow2: night ? 0 : 3, cloud: P.cloud, haze: P.haze, stars: P.stars || 0 });
  scene.add(sky);
  scene.fog = new THREE.FogExp2(P.fog[0], P.fog[1]);
  const els = spec.elements || [];
  const has = (k) => els.find(e => e.kind === k);
  const sea = has('sea') || has('lake');
  const shoreZ = sea ? spot.z - (sea.dist || 10) : -1e9;
  // ---------- a person sitting on stone steps against a wall (answers from the chat: layout 'stairs-wall').
  // The flight runs down in the direction the person faces; she sits near the front of step i with her feet two
  // steps lower; the wall stands just behind her.
  const SW = spec.layout === 'stairs-wall' && est.sitting ? (() => {
    const Y = Math.atan2(-spot.x, -spot.z) + (est.facingYaw || 0) * Math.PI / 180;
    return { Y, a: v3(-Math.sin(Y), 0, -Math.cos(Y)), l: v3(Math.cos(Y), 0, -Math.sin(Y)), i: spec.seatStep || 4, rise: 0.16, run: 0.32, n: 11, u0: -1.6, u1: 2.2, wallZ: spot.z - 0.55, wallH: spec.wall?.height || 2.2 };
  })() : null;
  const swStep = (x, z) => {
    const dx = x - spot.x, dz = z - spot.z, s = dx * SW.a.x + dz * SW.a.z, u = dx * SW.l.x + dz * SW.l.z;
    if (u < SW.u0 || u > SW.u1 || z < SW.wallZ) return 0;
    return clamp(Math.floor((s + 0.08) / SW.run) + SW.i, 0, SW.n) * SW.rise;
  };
  // ---------- ground: what the person stands on, out to a soft horizon
  const stairs = SW ? null : has('stairs');
  const steps = stairs ? { n: stairs.steps || 9, rise: 0.16, run: 0.36, w: stairs.width || 5, x: spot.x, z0: spec.subjectOn === 'stairs' ? spot.z + 1.2 : spot.z - (stairs.dist || 1.2) } : null;
  const stepH = (x, z) => {
    if (!steps || Math.abs(x - steps.x) > steps.w / 2 || z > steps.z0) return 0;
    const i = Math.min(steps.n, Math.floor((steps.z0 - z) / steps.run) + 1);
    return i * steps.rise;
  };
  const hills = (x, z) => fbm(noise, x * 0.01, z * 0.01, 3) * 5 * smooth(30, 90, Math.hypot(x - spot.x, z - spot.z));
  const height = (x, z) => {
    if (indoor) return 0;
    if (sea) { const d = z - shoreZ; return d < 0 ? d * 0.1 : Math.min(d * 0.03, 1.5) * smooth(0, 4, d) + hills(x, z) * smooth(20, 60, d); }
    return hills(x, z);
  };
  const groundAt = (x, z) => height(x, z) + (SW ? swStep(x, z) : stepH(x, z));
  const gtype = spec.ground?.type || 'grass', gcol = spec.ground?.color || { grass: '#5b7a3a', sand: '#d8c39a', stone: '#9a948a', tiles: '#b9b2a6', asphalt: '#3c3d40', wood: '#8a6a4a', dirt: '#7d6146' }[gtype] || '#888888';
  const gc = new THREE.Color(gcol);
  let terrain;
  if (gtype === 'grass' || gtype === 'dirt' || gtype === 'sand') {
    terrain = makeTerrain({
      size: 600, seg: 180, height, offsetX: spot.x, offsetZ: spot.z,
      ...(gtype === 'grass' ? { blend: { a: groundTex('grass.jpg', 160), b: groundTex('dirt_color.jpg', 160), normal: groundTex('dirt_normal.jpg', 160, false), mask: () => 0 } } : { detail: detailTexture(8, { scale: 18, contrast: 0.3, speck: 0.35 }) }),
      color: (x, z) => {
        const k = 0.85 + fbm(noise, x * 0.05 + 9, z * 0.05, 3) * 0.3;
        if (sea && z < shoreZ + 3) { const wet = smooth(3, -0.5, z - shoreZ); return [gc.r * k * (1 - wet * 0.4) * 1.6, gc.g * k * (1 - wet * 0.4) * 1.6, gc.b * k * (1 - wet * 0.4) * 1.6]; }
        return gtype === 'grass' ? [k, k, k * 0.95] : [gc.r * k * 1.6, gc.g * k * 1.6, gc.b * k * 1.6];
      },
    });
    if (gtype !== 'grass') terrain.material.map && terrain.material.map.repeat.set(120, 120);
  } else {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: gtype === 'asphalt' ? 0.4 : 0.85, map: surfaceTex(gtype === 'asphalt' ? 'plain' : gtype, gc, 3) });
    mat.map.repeat.set(120, 120);
    terrain = new THREE.Mesh(new THREE.PlaneGeometry(240, 240, 1, 1), mat); terrain.rotation.x = -Math.PI / 2; terrain.position.set(spot.x, 0, spot.z); terrain.receiveShadow = true;
  }
  terrain.userData.ground = true; scene.add(terrain);
  const ray = [terrain], props = [];
  let water = null;
  if (sea) {
    water = makeWater({ w: 3400, h: 3400, seg: 1, res: 1024, uWave: 0, uRipple: 0.8, uDistort: 0.03, uShallow: lin(0.16, 0.42, 0.42), uDeep: lin(0.02, 0.06, 0.1), uAmbient: P.hemi[0], uSunDir: sunDir, uSunColor: P.sunColor, uGlint: 20, uFogColor: P.fog[0], uFogDensity: P.fog[1], uShore: new THREE.Vector4(shoreZ, 0, 0, 1) });
    water.position.y = 0.02; scene.add(water); ray.push(water);
  }
  // ---------- light
  const lights = sunLights(scene, { dir: sunDir, K: est.kelvin || P.K, I: P.I, sky: P.hemi[0], ground: gc.clone().multiplyScalar(0.6), hemiI: P.hemi[1], center: spot.clone(), extent: SW ? 12 : 30 });
  // leaf shadows need a fine shadow map over a small area
  // in a corner of walls and trees little blue sky reaches the shade: warm bounce instead of sky blue
  if (SW) { lights.sun.shadow.mapSize.set(4096, 4096); lights.sun.shadow.radius = 3; lights.hemi.color.setRGB(0.5, 0.47, 0.42); lights.hemi.groundColor.setRGB(0.42, 0.33, 0.26); lights.hemi.intensity = 0.9; }
  // ---------- where things go: bands behind the model and down each side, kept inside the camera's view
  const viewHalf = (d) => d * est.tanH * 1.7 + 4;
  const behind = (dist, depth) => { const z0 = spot.z - dist, z1 = z0 - depth; return () => { const z = z0 + (z1 - z0) * rnd(); return v3(spot.x + (rnd() * 2 - 1) * viewHalf(-z), 0, z); }; };
  const side = (s, dist) => () => v3(spot.x + s * (dist + rnd() * 6), 0, spot.z + 8 - rnd() * 30);
  const placer = (e) => e.where === 'left' ? side(-1, e.dist || 4) : e.where === 'right' ? side(1, e.dist || 4) : e.where === 'around' ? (() => { const a = rnd() * Math.PI * 2, r = (e.dist || 5) + rnd() * 14; return v3(spot.x + Math.cos(a) * r, 0, spot.z + Math.sin(a) * r); }) : behind(e.dist || 6, e.depth || 14);
  const clearOfShot = (p) => Math.abs(p.x - spot.x) > 1.2 || p.z < spot.z - 1.2 || p.z > 1; // nothing on the model or the camera
  const notInSea = (p) => !sea || p.z > shoreZ + 1.5;
  const near = (p) => Math.hypot(p.x - spot.x, p.z - spot.z) < 22;
  const treeSpots = [], bushSpots = [], flowerSpots = [], flowerCols = [], palmSpots = [];
  // stone steps against a wall: trees and a hedge on the terrace above the wall
  if (SW) {
    for (let i = 0; i < 10; i++) treeSpots.push({ p: v3(spot.x - 5 + rnd() * 11, SW.wallH + 0.2, SW.wallZ - 1.8 - rnd() * 4), h: 3.5 + rnd() * 2.5 });
    for (let i = 0; i < 16; i++) bushSpots.push({ p: v3(spot.x - 3 + rnd() * 7.5, SW.wallH + 0.2, SW.wallZ - 0.55 - rnd() * 0.5), s: 0.55 + rnd() * 0.45 });
  }
  for (const e of els) {
    const pl = placer(e), amount = clamp(e.amount ?? 0.6, 0.1, 1), col = e.color ? new THREE.Color(e.color) : null;
    if (e.kind === 'trees') for (let i = 0; i < Math.round(10 + amount * 40); i++) { const p = pl(); if (!clearOfShot(p) || !notInSea(p)) continue; p.y = groundAt(p.x, p.z) - 0.1; (e.style === 'palm' || spec.place === 'beach' ? palmSpots : treeSpots).push({ p, h: 5 + rnd() * 4 }); }
    if (e.kind === 'bushes') for (let i = 0; i < Math.round(15 + amount * 50); i++) { const p = pl(); if (!clearOfShot(p) || !notInSea(p)) continue; p.y = groundAt(p.x, p.z); bushSpots.push({ p, s: 0.5 + rnd() * 0.6 }); }
    if (e.kind === 'flowers' || e.kind === 'pots') {
      const fc = col || new THREE.Color('#e98bb0');
      for (let i = 0; i < Math.round(60 + amount * 300); i++) {
        const p = e.where === 'front' ? v3(spot.x + (rnd() * 2 - 1) * 2.5, 0, spot.z + 0.6 + rnd() * Math.min(2.5, Dh * 0.6)) : pl();
        if (!clearOfShot(p) && e.where !== 'front' || !notInSea(p)) continue;
        if (e.where === 'front' && Math.abs(p.x - spot.x) < 0.5) continue;
        p.y = groundAt(p.x, p.z) + 0.2 + rnd() * 0.25; flowerSpots.push(p); flowerCols.push(fc.clone().offsetHSL((rnd() - 0.5) * 0.04, 0, (rnd() - 0.5) * 0.15));
      }
    }
  }
  // far ring of simple trees so the horizon is not bare (outdoor greenery only)
  if (!indoor && (has('trees') || gtype === 'grass')) for (let i = 0; i < 60; i++) { const a = rnd() * Math.PI * 2, r = 60 + rnd() * 120; const p = v3(spot.x + Math.cos(a) * r, 0, spot.z + Math.sin(a) * r); if (!notInSea(p)) continue; p.y = groundAt(p.x, p.z) - 0.2; treeSpots.push({ p, h: 7 + rnd() * 5, far: true }); }
  let treeGroup = null, bushes = null, flowers = null;
  if (treeSpots.length) { treeGroup = deciduousTrees(treeSpots.map(t => ({ p: t.p, h: t.h })), 21); scene.add(treeGroup); props.push(...treeGroup.children); }
  for (const t of palmSpots) { const p = palm(Math.floor(rnd() * 100)); p.position.copy(t.p); p.rotation.y = rnd() * 6; scene.add(p); }
  if (bushSpots.length) { bushes = instanced(jitterGeo(new THREE.IcosahedronGeometry(1, 1), 0.3, 4), new THREE.MeshStandardMaterial({ roughness: 0.9 }), bushSpots.map(b => ({ p: b.p.clone().setY(b.p.y + b.s * 0.4), s: v3(b.s, b.s * 0.8, b.s), ry: rnd() * 6 })), { colors: bushSpots.map(() => new THREE.Color().setHSL(0.26 + rnd() * 0.05, 0.5, 0.12 + rnd() * 0.06)) }); scene.add(bushes); props.push(bushes); }
  if (flowerSpots.length) {
    // a leafy clump under each few flowers, then the blooms
    const leaves = flowerSpots.filter((_, i) => i % 3 === 0).map(p => ({ p: p.clone().setY(p.y - 0.15), s: v3(0.22, 0.16, 0.22), ry: rnd() * 6 }));
    scene.add(instanced(jitterGeo(new THREE.IcosahedronGeometry(1, 1), 0.3, 6), new THREE.MeshStandardMaterial({ roughness: 0.9 }), leaves, { colors: leaves.map(() => new THREE.Color().setHSL(0.28, 0.45, 0.1 + rnd() * 0.05)), shadow: false }));
    flowers = instanced(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.7 }), flowerSpots.map(p => ({ p, s: v3(0.06, 0.05, 0.06).multiplyScalar(0.8 + rnd() * 0.6) })), { colors: flowerCols, shadow: false }); scene.add(flowers); props.push(flowers);
  }
  // ---------- built things
  const stdMat = (kind, color, rep = [1, 1], rough = 0.85) => { const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: rough, map: surfaceTex(kind, new THREE.Color(color), Math.floor(rnd() * 99)), envMapIntensity: SW ? 0.45 : 1 }); m.map.repeat.set(...rep); return m; };
  const addBox = (w, h, d, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; scene.add(m); props.push(m); ray.push(m); return m; };
  if (steps) {
    const mat = stdMat(stairs.style === 'wood' ? 'wood' : 'stone', stairs.color || '#a49d92', [steps.w / 1.2, 1]);
    for (let i = 1; i <= steps.n; i++) addBox(steps.w, i * steps.rise, steps.run + 0.02, mat, steps.x, i * steps.rise / 2, steps.z0 - (i - 0.5) * steps.run);
    // a landing at the top and low side walls with pots, like garden steps
    const topZ = steps.z0 - steps.n * steps.run;
    addBox(steps.w + 1.6, steps.n * steps.rise, 6, mat, steps.x, steps.n * steps.rise / 2, topZ - 3);
    for (const s of [-1, 1]) addBox(0.35, steps.n * steps.rise + 0.5, steps.n * steps.run, stdMat('stone', stairs.color || '#a49d92', [1, 1]), steps.x + s * (steps.w / 2 + 0.18), (steps.n * steps.rise + 0.5) / 2, steps.z0 - steps.n * steps.run / 2);
  }
  if (SW) {
    const box = (w, h, d, mat, c, y, ry) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(c.x, y, c.z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; scene.add(m); props.push(m); ray.push(m); return m; };
    const at = (s, u) => spot.clone().addScaledVector(SW.a, s).addScaledVector(SW.l, u);
    // the flight: each step a solid block from the ground up to its tread, the top one running on as a landing
    const granite = stdMat('granite', spec.stairsColor || '#8f8d88', [3, 1], 0.6);
    for (let k = 1; k <= SW.n; k++) {
      const s0 = (k - SW.i) * SW.run - 0.08, s1 = s0 + SW.run + (k === SW.n ? 3 : 0.01);
      box(SW.u1 - SW.u0, k * SW.rise, s1 - s0, granite, at((s0 + s1) / 2, (SW.u0 + SW.u1) / 2), k * SW.rise / 2, SW.Y + Math.PI);
    }
    // the wall behind: washed pebble render, red tile coping, and a terrace on top with trees and a balustrade
    const W = 16, wz = SW.wallZ, wh = SW.wallH, wcol = spec.wall?.color || '#c9b394';
    addBox(W, wh, 0.3, stdMat('pebble', wcol, [W / 1.6, wh / 1.6], 0.95), spot.x, wh / 2, wz - 0.15);
    const tile = stdMat('redtile', spec.wall?.coping || '#b4523a', [W / 1.2, 0.25], 0.7);
    addBox(W, 0.24, 0.42, tile, spot.x, wh + 0.12, wz - 0.12);
    addBox(W, wh + 0.2, 8, stdMat('stone', '#8a8378', [6, 3]), spot.x, (wh + 0.2) / 2, wz - 4.35);
    const brown = new THREE.MeshStandardMaterial({ color: '#7a4535', roughness: 0.7 });
    for (let x = 1.4; x < 6; x += 0.24) addBox(0.08, 0.62, 0.08, brown, spot.x + x, wh + 0.51, wz - 1.1);
    addBox(4.8, 0.08, 0.14, brown, spot.x + 3.7, wh + 0.86, wz - 1.1);
    // a parapet sloping down to the left on the wall, faced with a ceramic-shard mosaic in a red tile frame
    if (spec.mosaic) {
      const L = 5.6, H = 1.9, th = 52 * Math.PI / 180, A = v3(spot.x - 0.2, wh + 0.12, 0);
      const dir = v3(Math.cos(th), Math.sin(th), 0), perp = v3(-Math.sin(th), Math.cos(th), 0);
      const c = A.clone().addScaledVector(dir, -L / 2).addScaledVector(perp, H / 2);
      const face = new THREE.MeshStandardMaterial({ map: mosaicTex(L, H, mulberry32(11)), roughness: 0.55 });
      const tileM = stdMat('redtile', spec.wall?.coping || '#b4523a', [L / 1.2, 0.3], 0.7);
      const m = new THREE.Mesh(new THREE.BoxGeometry(L, H, 0.3), [tileM, tileM, tileM, tileM, face, tileM]);
      m.position.set(c.x, c.y, wz + 0.15); m.rotation.z = th; m.castShadow = m.receiveShadow = true; scene.add(m); props.push(m); ray.push(m);
    }
    // the canopy that throws the leaf shadows: clumps of leaves up in the trees between the sun and the wall,
    // drawn only into the shadow map (never seen by the camera)
    if (spec.dapple && !night) {
      const blobs = [], up = Math.max(0.2, sunDir.y);
      for (let k = 0; k < 70; k++) {
        const tgt = v3(spot.x - 3.5 + rnd() * 7.5, rnd() * (wh + 0.3), wz + 0.1 + rnd() * 0.8), hc = 5 + rnd() * 1.5;
        const c = tgt.clone().addScaledVector(sunDir, (hc - tgt.y) / up);
        for (let j = 0, nb = 6 + Math.floor(rnd() * 8); j < nb; j++) { const r = 0.035 + rnd() * 0.08; blobs.push({ p: c.clone().add(v3((rnd() - 0.5) * 0.55, (rnd() - 0.5) * 0.25, (rnd() - 0.5) * 0.55)), s: v3(r, r * 0.3, r * (0.5 + rnd() * 0.7)), ry: rnd() * 6 }); }
      }
      const gobo = instanced(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), blobs, { shadow: true });
      gobo.userData.gobo = true; gobo.receiveShadow = false; scene.add(gobo);
    }
  }
  for (const e of els) {
    const col = e.color || '#d8d2c4';
    if (e.kind === 'wall') {
      const z = spot.z - (e.dist || 2.5), w = Math.max(10, viewHalf(-z) * 2.2), h = e.height || 2.6;
      addBox(w, h, 0.3, stdMat(e.style === 'brick' ? 'brick' : e.style === 'stone' ? 'stone' : 'plain', col, [w / 3, h / 3]), spot.x, h / 2 + groundAt(spot.x, z), z);
    }
    if (e.kind === 'buildings') {
      const n = Math.round(4 + (e.amount ?? 0.6) * 8), pl = placer({ ...e, dist: e.dist || 12, depth: 4 });
      const win = canvasTexture(256, (g, s) => { g.fillStyle = '#fff'; g.fillRect(0, 0, s, s); for (let y = 0; y < 4; y++) for (let x = 0; x < 3; x++) { g.fillStyle = night && rnd() < 0.6 ? '#ffcf8a' : '#2c3440'; g.fillRect(28 + x * 76, 20 + y * 60, 40, 38); } });
      for (let i = 0; i < n; i++) {
        const p = pl(); if (!notInSea(p)) continue;
        const w = 6 + rnd() * 6, h = 7 + rnd() * 14, m = new THREE.MeshStandardMaterial({ color: new THREE.Color(col).offsetHSL((rnd() - 0.5) * 0.08, 0, (rnd() - 0.5) * 0.2), map: win, roughness: 0.8, emissive: night ? 0xffffff : 0x000000, emissiveMap: night ? win : null, emissiveIntensity: night ? 0.6 : 0 });
        m.map = win.clone(); m.map.needsUpdate = true; m.map.wrapS = m.map.wrapT = THREE.RepeatWrapping; m.map.repeat.set(w / 4, h / 3.2);
        addBox(w, h, 6, m, p.x, h / 2 + groundAt(p.x, p.z) - 0.1, p.z, (e.where === 'left' || e.where === 'right') ? Math.PI / 2 : 0);
      }
    }
    if (e.kind === 'fence' || e.kind === 'railing') {
      const z = spot.z - (e.dist || 2), w = Math.max(8, viewHalf(-z) * 2), mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(e.color || (e.kind === 'railing' ? '#2b2b2b' : '#8a6a4a')), roughness: 0.6, metalness: e.kind === 'railing' ? 0.5 : 0 });
      for (let x = -w / 2; x <= w / 2; x += 1.2) addBox(0.07, 1.05, 0.07, mat, spot.x + x, 0.52 + groundAt(spot.x + x, z), z);
      for (const y of [0.45, 1.0]) addBox(w, 0.05, 0.05, mat, spot.x, y + groundAt(spot.x, z), z);
    }
    if (e.kind === 'columns') {
      const z = spot.z - (e.dist || 3), mat = stdMat('plain', col, [1, 2], 0.6);
      for (let i = -3; i <= 3; i++) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, e.height || 4, 20), mat); c.position.set(spot.x + i * 2.6, (e.height || 4) / 2, z); c.castShadow = c.receiveShadow = true; scene.add(c); props.push(c); ray.push(c); }
    }
    if (e.kind === 'bench') { const b = bench(); const x = spec.subjectOn === 'bench' ? spot.x : spot.x + 1.6; b.position.set(x, groundAt(x, spot.z), spot.z - 0.35); scene.add(b); props.push(b); }
    if (e.kind === 'lamp-posts' || e.kind === 'lanterns') for (let i = 0; i < 6; i++) { const s = i % 2 ? 1 : -1, z = spot.z + 4 - Math.floor(i / 2) * 9, x = spot.x + s * 4.5; const l = lampPost({ on: night }); l.position.set(x, groundAt(x, z), z); scene.add(l); }
    if (e.kind === 'lanterns') {
      const lm = new THREE.MeshStandardMaterial({ color: 0xc8202a, emissive: 0xff3a20, emissiveIntensity: night ? 2.5 : 0.3, roughness: 0.6 });
      for (let i = 0; i < 24; i++) { const x = spot.x - 6 + (i % 8) * 1.7, z = spot.z - 2 - Math.floor(i / 8) * 4; const m = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), lm); m.scale.y = 1.25; m.position.set(x, 3.4 + Math.sin(i) * 0.15, z); scene.add(m); }
    }
  }
  // ---------- far: a low ridge for mountains, haze does the rest
  if (has('mountains')) {
    const ridge = makeTerrain({ size: 1600, seg: 90, offsetZ: spot.z - 700, height: (x, z) => Math.max(0, fbm(noise, x * 0.004, z * 0.004, 4) * 140 + 60) * smooth(-300, -500, z - spot.z), color: () => [0.36, 0.42, 0.4] });
    scene.add(ridge);
  }
  // ---------- indoors: a room around the model with a bright window on the light's side
  if (indoor) {
    const wallMat = stdMat('plain', has('wall')?.color || '#e6ddd0', [4, 2], 0.9), back = spot.z - 3, side = Math.max(4, Dh * 0.9);
    addBox(side * 2 + 4, 3.2, 0.2, wallMat, spot.x, 1.6, back);
    for (const s of [-1, 1]) addBox(0.2, 3.2, Math.abs(back) + 6, wallMat, spot.x + s * (side + 2), 1.6, back / 2 + 3);
    addBox(side * 2 + 4, 0.2, Math.abs(back) + 6, wallMat, spot.x, 3.3, back / 2 + 3);
    const ws = Math.sin(est.light.az) >= 0 ? 1 : -1;
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.8), new THREE.MeshBasicMaterial({ color: lin(6, 6, 5.6) }));
    glass.position.set(spot.x + ws * (side + 1.88), 1.7, spot.z); glass.rotation.y = -ws * Math.PI / 2; scene.add(glass);
    const win = new THREE.RectAreaLight(kelvinColor(5600), 8, 2.4, 1.8); win.position.copy(glass.position); win.lookAt(spot.x, 1.2, spot.z); scene.add(win);
    lights.sun.intensity *= 0.3;
  }
  return {
    scene, sky, sceneEV: est.sceneEV, kelvin: est.kelvin, sunDir: night || indoor ? null : sunDir, sunLight: lights.sun, water, envGround: [gc.r * 0.5, gc.g * 0.5, gc.b * 0.5],
    hdri: !night && !indoor && P.hdri ? { file: P.hdri[0], scale: P.hdri[1] } : null, judgeAs: night ? 'night' : null,
    groundAt, bounds: { minX: spot.x - 40, maxX: spot.x + 40, minZ: spot.z - 40, maxZ: 30 },
    walkable: (x, z) => !sea || z > shoreZ + 0.5, sunElFixed: !!SW,
    // solid ground cloth and props cannot pass into (the wall behind the steps)
    solidAt: SW ? (x, z) => z < SW.wallZ + 0.02 && Math.abs(x - spot.x) < 8 : null,
    spawn: { pos: v3(0, 0, 0), yaw: 0, pitch: est.pitch, height: est.k },
    modelSpot: { pos: spot.clone().setY(SW ? (SW.i - 2) * SW.rise : groundAt(spot.x, spot.z)), yaw: 0 },
    // on the stone steps the model stands on the step her feet reach and sits two steps up; a bench has its height
    seat: est.sitting ? (SW ? { pos: spot.clone().setY((SW.i - 2) * SW.rise), yaw: Math.atan2(-spot.x, -spot.z), h: 2 * SW.rise }
      : { pos: spot.clone().setY(groundAt(spot.x, spot.z)), yaw: Math.atan2(-spot.x, -spot.z), h: spec.subjectOn === 'bench' ? 0.46 : 0.42 }) : null,
    raycast: ray, horizon: sea ? { y: 0, far: true } : null, poi: [], motion: !!water,
    // the circle around the model gets real trees, bushes and grass once they are generated; far stays simple
    enhance: async () => {
      const add = [], proxy = [];
      const nearTrees = treeSpots.filter(t => !t.far && near(t.p)).map(t => ({ p: t.p, h: t.h * 1.25 }));
      if (nearTrees.length) add.push(await forest(nearTrees, [['Ash Medium', 11], ['Oak Medium', 23], ['Aspen Medium', 9]], 5));
      const nb = bushSpots.filter(b => near(b.p)).map(b => ({ p: b.p, h: 0.9 + b.s * 1.6 }));
      if (nb.length) { add.push(await forest(nb, [['Bush 1', 3], ['Bush 2', 8], ['Bush 3', 5]], 9)); }
      if (gtype === 'grass') add.push(await grassField({ count: 16000, area: { x0: spot.x - 18, x1: spot.x + 18, z0: spot.z - 18, z1: Math.min(6, spot.z + 14) }, place: (x, z) => (stepH(x, z) > 0 || Math.hypot(x - spot.x, z - spot.z) < 0.6 ? null : height(x, z)), scale: [0.18, 0.38] }));
      if (treeGroup) proxy.push(treeGroup); if (bushes) proxy.push(bushes);
      return { add, proxy };
    },
  };
}

// ---- studio
let rectInit = false;
export const STUDIO_LIGHTS = {
  rembrandt: { name: 'Rembrandt', key: [-1.6, 2.3, 1.2], keyI: 9, fill: [1.8, 1.4, 2.0], fillI: 1.6, rim: 0.9, bg: 0.9 },
  // butterfly: the key hangs high above the camera axis and tilts down onto the face, out of the frame
  butterfly: { name: 'Butterfly', key: [0, 2.8, 1.25], keyI: 10, fill: [0, 0.55, 1.1], fillI: 2.2, rim: 0.6, bg: 1.1 },
  split: { name: 'Split', key: [-2.0, 1.6, 0.05], keyI: 8, fill: [2, 1.4, 1.5], fillI: 0.35, rim: 0.4, bg: 0.6 },
  rim: { name: 'Viền sáng', key: [-1.2, 1.9, 2.2], keyI: 3, fill: [1.4, 1.4, 2.2], fillI: 1.2, rim: 3.2, bg: 0.4 },
  lowkey: { name: 'Low-key', key: [-1.5, 2.1, 1.1], keyI: 9, fill: [1.8, 1.4, 2.0], fillI: 0.15, rim: 1.4, bg: 0.0 },
};
function buildStudio() {
  if (!rectInit) { RectAreaLightUniformsLib.init(); rectInit = true; }
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const paper = new THREE.MeshStandardMaterial({ color: 0x7a7874, roughness: 0.95, side: THREE.DoubleSide });
  // seamless paper: floor (z -1.5..4.5), a 1.5m cove, then the back wall at z = -3
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 6), paper); floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 1.5); floor.receiveShadow = true; floor.userData.ground = true; scene.add(floor);
  const cove = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 9, 24, 1, true, Math.PI, Math.PI / 2), paper);
  cove.rotation.z = Math.PI / 2; cove.position.set(0, 1.5, -1.5); scene.add(cove);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(9, 6), paper); back.position.set(0, 4.5, -3); scene.add(back);
  const dark = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 1 });
  const room = new THREE.Mesh(new THREE.BoxGeometry(14, 8, 14), dark); room.material.side = THREE.BackSide; room.position.set(0, 3.98, 0); scene.add(room); // bottom sits just below the paper floor (no z-fighting)
  const stool = new THREE.Group();
  const sm = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.5, metalness: 0.4 });
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 20), sm); seat.position.y = 0.62; stool.add(seat);
  for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.64, 6), sm); const a = i * 2.09; l.position.set(Math.cos(a) * 0.14, 0.31, Math.sin(a) * 0.14); l.rotation.set(Math.sin(a) * 0.2, 0, -Math.cos(a) * 0.2); stool.add(l); }
  stool.position.set(0, 0, -0.15); stool.visible = false; scene.add(stool);
  const key = new THREE.RectAreaLight(kelvinColor(5500), 9, 1.0, 1.4);
  const fill = new THREE.RectAreaLight(kelvinColor(5500), 1.6, 1.2, 1.2);
  const rimL = new THREE.SpotLight(kelvinColor(5600), 30, 10, 0.35, 0.6, 2); rimL.position.set(1.2, 3.0, -2.2);
  const bgL = new THREE.SpotLight(kelvinColor(5500), 40, 12, 0.6, 0.9, 2); bgL.position.set(0, 0.4, -1.0); bgL.target.position.set(0, 1.5, -3);
  scene.add(key, fill, rimL, bgL, bgL.target, rimL.target);
  const boxMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
  const faceMat = new THREE.MeshBasicMaterial({ color: lin(14, 14, 13.5) });
  const mkBox = (w, h) => { const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, h + 0.06, 0.4), boxMat); b.position.z = -0.22; const f = new THREE.Mesh(new THREE.PlaneGeometry(w, h), faceMat); g.add(b, f); return g; };
  const keyBox = mkBox(1.0, 1.4), fillBox = mkBox(1.2, 1.2); scene.add(keyBox, fillBox);
  scene.add(new THREE.HemisphereLight(lin(0.04, 0.04, 0.045), lin(0.02, 0.02, 0.02), 1));
  const target = v3(0, 1.45, 0);
  const applyLight = (id) => {
    const L = STUDIO_LIGHTS[id] || STUDIO_LIGHTS.rembrandt;
    key.position.set(...L.key); key.intensity = L.keyI; key.lookAt(target);
    fill.position.set(...L.fill); fill.intensity = L.fillI; fill.lookAt(target);
    keyBox.position.copy(key.position); keyBox.lookAt(target);
    fillBox.position.copy(fill.position); fillBox.lookAt(target); fillBox.visible = L.fillI > 0.2;
    rimL.intensity = 30 * L.rim; rimL.target.position.copy(target);
    bgL.intensity = 40 * L.bg;
    paper.color.set(id === 'lowkey' ? 0x1c1c1e : 0x7a7874);
  };
  applyLight('rembrandt');
  return {
    scene, sky: null, sceneEV: 9, kelvin: 5500, sunDir: null,
    groundAt: () => 0, bounds: { minX: -3.5, maxX: 3.5, minZ: 0.3, maxZ: 5.5 },
    spawn: { pos: v3(0, 0, 3.3), yaw: 0, pitch: -0.02 },
    modelSpot: { pos: v3(0, 0, 0), yaw: 0 },
    seat: { pos: v3(0, 0, -0.15), yaw: 0, h: 0.64, stool },
    raycast: [floor, cove, back, room, keyBox, fillBox], horizon: null, poi: [], motion: false,
    applyLight, lights: STUDIO_LIGHTS,
    envLights: () => [
      { pos: key.position.clone(), w: 1.0, h: 1.4, i: 4 * key.intensity / 9 },
      ...(fill.intensity > 0.2 ? [{ pos: fill.position.clone(), w: 1.2, h: 1.2, i: 4 * fill.intensity / 9 }] : []),
      { pos: rimL.position.clone(), w: 0.3, h: 0.3, i: 6 * rimL.intensity / 30 },
    ],
  };
}

// ---------------------------------------------------------------- image-based lighting
// The environment map is rendered from each scene's own sky (or softboxes), so reflections,
// catchlights in the eyes and the soft fill on skin always agree with the sun or lamps in view.
const ENV_GROUND = { park: [0.05, 0.08, 0.035], beach: [0.32, 0.24, 0.16], lake: [0.06, 0.08, 0.06], night: [0.012, 0.01, 0.01], studio: [0.02, 0.02, 0.02] };
export function applyEnvironment(renderer, S) {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x000000);
  if (S.sky) { const sky = S.sky.clone(); sky.position.set(0, 0, 0); env.add(sky); }
  const gc = S.envGround || ENV_GROUND[S.id] || [0.05, 0.05, 0.05];
  const ground = new THREE.Mesh(new THREE.CircleGeometry(1500, 32), new THREE.MeshBasicMaterial({ color: lin(...gc) }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -1.6; env.add(ground);
  if (S.id === 'night') {
    const cols = [[9, 1.6, 0.6], [10, 5, 0.9], [8, 0.9, 2.6], [10, 3, 0.5]];
    for (let i = 0; i < 40; i++) {
      const z = 8 - i * 7, x = (i % 6 - 2.5) * 2.3;
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), new THREE.MeshBasicMaterial({ color: lin(...cols[i % 4]) }));
      m.position.set(x, 4, z); env.add(m);
    }
    const shop = new THREE.Mesh(new THREE.PlaneGeometry(300, 2.4), new THREE.MeshBasicMaterial({ color: lin(0.5, 0.36, 0.2), side: THREE.DoubleSide }));
    shop.position.set(-7.7, 1.3, -100); shop.rotation.y = Math.PI / 2; env.add(shop);
    const shop2 = shop.clone(); shop2.position.x = 7.7; env.add(shop2);
  }
  if (S.id === 'studio' && S.envLights) for (const L of S.envLights()) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(L.w, L.h), new THREE.MeshBasicMaterial({ color: lin(L.i, L.i, L.i * 0.97), side: THREE.DoubleSide }));
    m.position.copy(L.pos); m.lookAt(0, 1.45, 0); env.add(m);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(env, 0.02, 0.1, 2600);
  pm.dispose();
  env.traverse(o => { if (o.geometry && o.geometry !== S.sky?.geometry) o.geometry.dispose(); });
  S.envRT?.dispose();
  S.envRT = rt;
  S.scene.environment = rt.texture;
  if (!S.envTuned) {
    // the environment now supplies the sky fill, so the old hemisphere fill is mostly redundant
    S.scene.traverse(o => { if (o.isHemisphereLight) o.intensity *= 0.4; });
    S.envTuned = true;
  }
}


// ---------------------------------------------------------------- photographed skies
// A cropped 4K Poly Haven sky (CC0) replaces the procedural dome. The photo is turned so its sun sits at the
// scene's sun azimuth; the sun's elevation and colour, the haze colour and the sky brightness come from it.
const SKY_FRAG = /* glsl */`
uniform sampler2D tSky; uniform float uRot, uScale, uClamp, uVmax; uniform vec3 uBelow;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float az = atan(d.x, -d.z) + uRot;
  float u = fract(az / 6.2831853 + 0.5);
  float el = asin(clamp(d.y, -1.0, 1.0));
  float v = (1.5707963 - el) / (3.1415927 * uVmax);
  vec3 c = texture2D(tSky, vec2(u, 1.0 - clamp(v, 0.0, 0.999))).rgb;
  c = mix(c, uBelow, smoothstep(0.97, 1.05, v));
  gl_FragColor = vec4(min(c * uScale, vec3(uClamp)), 1.0);
}`;
const skyCache = {};
function loadSkyData(file) {
  return (skyCache[file] ||= (async () => {
    const res = await fetch(file); if (!res.ok) throw new Error('không tải được bầu trời');
    const j = await res.json();
    const s = atob(j.b64); const u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
    const ld = new RGBELoader(); ld.setDataType(THREE.HalfFloatType);
    const td = ld.parse(u8.buffer);
    const tex = new THREE.DataTexture(td.data, td.width, td.height, THREE.RGBAFormat, td.type);
    tex.colorSpace = THREE.LinearSRGBColorSpace; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false; tex.flipY = true; tex.wrapS = THREE.RepeatWrapping; tex.needsUpdate = true;
    delete j.b64;
    return { tex, meta: j };
  })());
}
export async function applySky(renderer, S) {
  if (!S.hdri || !S.sky) return false;
  const { tex, meta } = await loadSkyData(S.hdri.file);
  const scale = S.hdri.scale / Math.max(meta.skyMedian, 1e-3);
  // keep the scene's sun azimuth, take the photo's elevation (unless the scene was told how high the sun is)
  const az = Math.atan2(S.sunDir.x, -S.sunDir.z);
  const el = S.sunElFixed ? Math.asin(THREE.MathUtils.clamp(S.sunDir.y, -1, 1)) : meta.sun.elevation * Math.PI / 180;
  S.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
  const rot = (meta.sun.u - 0.5) * Math.PI * 2 - az;
  const below = new THREE.Color().setRGB(...meta.horizon.map(v => v * 0.6), THREE.LinearSRGBColorSpace);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { tSky: { value: tex }, uRot: { value: rot }, uScale: { value: scale }, uClamp: { value: 500 }, uVmax: { value: meta.vmax }, uBelow: { value: below } },
    vertexShader: /* glsl */`varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: SKY_FRAG,
  });
  S.sky.material.dispose(); S.sky.material = mat;
  if (S.sunLight) {
    const c = meta.sun.color; const m = Math.max(...c, 1e-4);
    S.sunLight.color.setRGB(c[0] / m, c[1] / m, c[2] / m, THREE.LinearSRGBColorSpace);
    S.sunLight.position.copy(S.sunLight.target.position).addScaledVector(S.sunDir, 120);
  }
  const hz = meta.horizon.map(v => v * scale * 0.9);
  if (S.scene.fog) S.scene.fog.color.setRGB(hz[0], hz[1], hz[2], THREE.LinearSRGBColorSpace);
  if (S.water) S.water.material.uniforms.uFogColor.value.setRGB(hz[0], hz[1], hz[2], THREE.LinearSRGBColorSpace);
  // the environment light comes from the photographed sky, with the sun spike clamped (the sun lamp does that job)
  mat.uniforms.uClamp.value = S.hdri.scale * 6;
  applyEnvironment(renderer, S);
  mat.uniforms.uClamp.value = 500;
  return true;
}
