// Physically-motivated photo pipeline: HDR scene render -> depth of field from real optics ->
// lens glare -> exposure / sensor clip / noise -> white balance -> tone curve -> picture style.
import * as THREE from 'three';

const VERT = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COC_FN = /* glsl */`
uniform float uNear, uFar, uFocus, uFocal, uFnum, uSensorW, uResX, uSynthetic;
float viewDist(float d){ return -(uNear*uFar)/((uFar-uNear)*d - uFar); }
// signed circle of confusion in pixels at the given resolution (thin lens)
float cocPx(float D){
  float f = uFocal; float S = max(uFocus*1000.0, f*1.05); float Dm = max(D*1000.0, f*1.05);
  float A = f / uFnum;
  float c = A * f * (Dm - S) / (Dm * (S - f));
  return c / uSensorW * uResX;
}`;

const DOF_FRAG = /* glsl */`
uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 uTexel; uniform float uMaxBlur; uniform float uRadScale; uniform float uScale;
varying vec2 vUv;
${COC_FN}
void main(){
  float D0 = viewDist(texture2D(tDepth, vUv).x);
  float s0 = min(abs(cocPx(D0)) * uScale, uMaxBlur);
  vec3 col = texture2D(tColor, vUv).rgb;
  float tot = 1.0;
  float radius = uRadScale;
  for (int i = 0; i < 600; i++) {
    if (radius >= uMaxBlur) break;
    float ang = float(i) * 2.39996323;
    vec2 tc = vUv + vec2(cos(ang), sin(ang)) * radius * uTexel;
    vec3 sc = texture2D(tColor, tc).rgb;
    float D = viewDist(texture2D(tDepth, tc).x);
    float s = min(abs(cocPx(D)) * uScale, uMaxBlur);
    if (D > D0) s = clamp(s, 0.0, s0 * 2.0);
    float m = smoothstep(radius - 0.5, radius + 0.5, s);
    col += mix(col / tot, sc, m);
    tot += 1.0;
    radius += uRadScale / radius;
  }
  gl_FragColor = vec4(col / tot, abs(cocPx(D0)));
}`;

const BRIGHT_FRAG = /* glsl */`
uniform sampler2D tColor; uniform float uExposure; uniform float uThreshold; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tColor, vUv).rgb * uExposure;
  float l = max(c.r, max(c.g, c.b));
  float k = max(l - uThreshold, 0.0) / max(l, 1e-4);
  gl_FragColor = vec4(min(c * k, vec3(60.0)), 1.0);
}`;

const BLUR_FRAG = /* glsl */`
uniform sampler2D tColor; uniform vec2 uDir; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tColor, vUv).rgb * 0.2270270270;
  c += texture2D(tColor, vUv + uDir * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tColor, vUv - uDir * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tColor, vUv + uDir * 3.2307692308).rgb * 0.0702702703;
  c += texture2D(tColor, vUv - uDir * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}`;

const FINAL_FRAG = /* glsl */`
uniform sampler2D tSharp; uniform sampler2D tDof; uniform sampler2D tBloom; uniform sampler2D tDepth;
uniform float uMix; uniform vec2 uTexel;
${COC_FN}
uniform float uExposure; uniform vec3 uWB; uniform float uClip; uniform float uHDR;
uniform float uContrast, uSat, uWarm, uMono, uSharpen, uVignette, uBloom;
uniform float uNoise, uChroma, uSeed, uSoft;
varying vec2 vUv;
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float gauss(vec2 p){ float u1 = max(hash(p), 1e-4), u2 = hash(p + 17.31); return sqrt(-2.0 * log(u1)) * cos(6.2831853 * u2); }
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
void main(){
  vec3 sharp = texture2D(tSharp, vUv).rgb;
  vec4 dof = texture2D(tDof, vUv);
  float k = uMix > 0.5 ? smoothstep(0.7, 2.2, abs(cocPx(viewDist(texture2D(tDepth, vUv).x)))) : 1.0;
  vec3 c = mix(sharp, dof.rgb, k);
  if (uSharpen > 0.0 && k < 0.5) {
    vec3 n = texture2D(tSharp, vUv + vec2(uTexel.x, 0.0)).rgb + texture2D(tSharp, vUv - vec2(uTexel.x, 0.0)).rgb
           + texture2D(tSharp, vUv + vec2(0.0, uTexel.y)).rgb + texture2D(tSharp, vUv - vec2(0.0, uTexel.y)).rgb;
    c += (c - n * 0.25) * uSharpen * (1.0 - k * 2.0) * (1.0 - uSoft);
  }
  c = max(c, vec3(0.0)) * uExposure;
  c += texture2D(tBloom, vUv).rgb * uBloom;
  // sensor: white balance gains are applied to the raw signal, then each channel saturates
  c *= uWB;
  vec2 q = vUv - 0.5; float r2 = dot(q, q) * 2.0;
  c *= 1.0 - uVignette * r2 * (0.6 + 0.4 * r2);
  if (uNoise > 0.0) {
    vec2 p = gl_FragCoord.xy + floor(uSeed * 977.0);
    float sd = uNoise * sqrt(c.g + 0.012);
    c += vec3(gauss(p)) * sd;
    c += vec3(gauss(p + 3.1), gauss(p + 7.7), gauss(p + 11.3)) * sd * uChroma;
    c = max(c, vec3(0.0));
  }
  c = min(c, vec3(uClip));
  // Smart HDR style local-ish compression: lift shadows, roll highlights before the curve
  if (uHDR > 0.0) {
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float lt = l / (1.0 + l * 0.32);
    lt = pow(lt / 0.18, 0.82) * 0.18;
    c *= mix(1.0, lt / max(l, 1e-5), uHDR);
  }
  vec3 t = aces(c * 0.82);
  vec3 s = toSRGB(t);
  s = (s - 0.5) * (1.0 + uContrast) + 0.5;
  float luma = dot(s, vec3(0.2126, 0.7152, 0.0722));
  s = mix(vec3(luma), s, 1.0 + uSat);
  s.r += uWarm; s.b -= uWarm;
  if (uMono > 0.5) { float m = dot(s, vec3(0.3, 0.59, 0.11)); s = vec3(m); }
  gl_FragColor = vec4(clamp(s, 0.0, 1.0), 1.0);
}`;

const METER_FRAG = /* glsl */`
uniform sampler2D tColor; uniform vec2 uSrcTexel; varying vec2 vUv;
void main(){
  vec3 c = vec3(0.0);
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) c += texture2D(tColor, vUv + vec2(float(x), float(y)) * uSrcTexel * 3.0).rgb;
  gl_FragColor = vec4(c / 25.0, 1.0);
}`;

const ACCUM_FRAG = /* glsl */`uniform sampler2D tColor; uniform float uWeight; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(tColor, vUv).rgb * uWeight, 1.0); }`;

function rt(w, h, opts = {}) {
  return new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    depthBuffer: false, ...opts,
  });
}

export class PhotoPipeline {
  constructor(renderer) {
    this.r = renderer;
    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    const cocU = () => ({ uNear: { value: 0.05 }, uFar: { value: 4000 }, uFocus: { value: 3 }, uFocal: { value: 50 }, uFnum: { value: 2.8 }, uSensorW: { value: 22.3 }, uResX: { value: 1000 }, uSynthetic: { value: 0 } });
    this.dofMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: DOF_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tColor: { value: null }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2() }, uMaxBlur: { value: 20 }, uRadScale: { value: 0.9 }, uScale: { value: 1 }, ...cocU() },
    });
    this.brightMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: BRIGHT_FRAG, depthTest: false, depthWrite: false, uniforms: { tColor: { value: null }, uExposure: { value: 1 }, uThreshold: { value: 1.5 } } });
    this.blurMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: BLUR_FRAG, depthTest: false, depthWrite: false, uniforms: { tColor: { value: null }, uDir: { value: new THREE.Vector2() } } });
    this.finalMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FINAL_FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        tSharp: { value: null }, tDof: { value: null }, tBloom: { value: null }, tDepth: { value: null }, uMix: { value: 1 }, uTexel: { value: new THREE.Vector2() }, ...cocU(),
        uExposure: { value: 1 }, uWB: { value: new THREE.Vector3(1, 1, 1) }, uClip: { value: 2 }, uHDR: { value: 0 },
        uContrast: { value: 0 }, uSat: { value: 0 }, uWarm: { value: 0 }, uMono: { value: 0 }, uSharpen: { value: 0.3 }, uVignette: { value: 0.2 }, uBloom: { value: 0.06 },
        uNoise: { value: 0 }, uChroma: { value: 0.3 }, uSeed: { value: 0 }, uSoft: { value: 0 },
      },
    });
    this.meterMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: METER_FRAG, depthTest: false, depthWrite: false, uniforms: { tColor: { value: null }, uSrcTexel: { value: new THREE.Vector2() } } });
    this.accumMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: ACCUM_FRAG, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      uniforms: { tColor: { value: null }, uWeight: { value: 1 } },
    });
    this.meterRT = new THREE.WebGLRenderTarget(48, 32, { type: THREE.FloatType, depthBuffer: false });
    this.meterBuf = new Float32Array(48 * 32 * 4);
    this.live = null; this.cap = null;
    this.samples = 4;
  }

  makeSet(w, h, full) {
    const depthTexture = new THREE.DepthTexture(w, h);
    depthTexture.type = THREE.UnsignedIntType;
    const hdr = rt(w, h, { depthBuffer: true, depthTexture, samples: this.samples });
    const dw = full ? w : Math.ceil(w / 2), dh = full ? h : Math.ceil(h / 2);
    const set = {
      w, h, hdr, dof: rt(dw, dh), dw, dh,
      bloomA: rt(Math.ceil(w / 4), Math.ceil(h / 4)), bloomB: rt(Math.ceil(w / 4), Math.ceil(h / 4)),
    };
    if (full) set.accum = rt(w, h, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    return set;
  }
  disposeSet(s) { if (!s) return; for (const k of ['hdr', 'dof', 'bloomA', 'bloomB', 'accum']) s[k]?.dispose(); s.hdr?.depthTexture?.dispose(); }

  ensureLive(w, h) {
    if (this.live && this.live.w === w && this.live.h === h) return this.live;
    this.disposeSet(this.live); this.live = this.makeSet(w, h, false); return this.live;
  }
  ensureCapture(w, h) {
    if (this.cap && this.cap.w === w && this.cap.h === h) return this.cap;
    this.disposeSet(this.cap); this.cap = this.makeSet(w, h, true); return this.cap;
  }

  pass(mat, target, additive = false) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    const ac = this.r.autoClear;
    if (additive) this.r.autoClear = false;
    this.r.render(this.quadScene, this.quadCam);
    this.r.autoClear = ac;
  }

  setOptics(u, cam, P, resX, scale) {
    u.uNear.value = cam.near; u.uFar.value = cam.far;
    u.uFocus.value = P.focusDist; u.uFocal.value = P.dofFocal; u.uFnum.value = P.dofN; u.uSensorW.value = P.dofSensorW;
    u.uResX.value = resX; if (u.uScale) u.uScale.value = scale ?? 1;
  }

  // HDR scene -> set.hdr (colour + depth)
  renderScene(scene, cam, set) {
    this.r.setRenderTarget(set.hdr);
    this.r.clear();
    this.r.render(scene, cam);
  }

  dof(set, colorTex, cam, P, full) {
    const u = this.dofMat.uniforms;
    u.tColor.value = colorTex; u.tDepth.value = set.hdr.depthTexture;
    u.uTexel.value.set(1 / set.dw, 1 / set.dh);
    // CoC is computed at the full output width, then scaled to the DOF buffer
    const scale = set.dw / set.w;
    this.setOptics(u, cam, P, set.w, scale);
    const maxBlur = full ? Math.round(set.w / 1500 * 42) : Math.min(22, Math.round(set.dw / 500 * 22));
    u.uMaxBlur.value = maxBlur;
    u.uRadScale.value = full ? Math.max(0.8, maxBlur * maxBlur / (2 * 520)) : Math.max(0.7, maxBlur * maxBlur / (2 * 170));
    this.pass(this.dofMat, set.dof);
  }

  bloom(set, colorTex, exposure, clip) {
    this.brightMat.uniforms.tColor.value = colorTex;
    this.brightMat.uniforms.uExposure.value = exposure;
    this.brightMat.uniforms.uThreshold.value = clip * 0.7;
    this.pass(this.brightMat, set.bloomA);
    const bw = set.bloomA.width, bh = set.bloomA.height;
    for (let i = 0; i < 3; i++) {
      this.blurMat.uniforms.tColor.value = set.bloomA.texture; this.blurMat.uniforms.uDir.value.set((1 + i) / bw, 0);
      this.pass(this.blurMat, set.bloomB);
      this.blurMat.uniforms.tColor.value = set.bloomB.texture; this.blurMat.uniforms.uDir.value.set(0, (1 + i) / bh);
      this.pass(this.blurMat, set.bloomA);
    }
  }

  finalUniforms(P, set, sharpTex, mix, target, cam) {
    const u = this.finalMat.uniforms;
    u.tSharp.value = sharpTex; u.tDof.value = set.dof.texture; u.tBloom.value = set.bloomA.texture; u.tDepth.value = set.hdr.depthTexture;
    this.setOptics(u, cam, P, set.w);
    u.uMix.value = mix; u.uTexel.value.set(1 / set.w, 1 / set.h);
    u.uExposure.value = P.exposure; u.uWB.value.set(...P.wb); u.uClip.value = P.clip; u.uHDR.value = P.hdr;
    u.uContrast.value = P.style.contrast; u.uSat.value = P.style.sat; u.uWarm.value = P.style.warm; u.uMono.value = P.style.mono || 0;
    u.uSharpen.value = P.style.sharp; u.uVignette.value = P.vignette; u.uBloom.value = P.bloom;
    u.uNoise.value = P.noise; u.uChroma.value = P.chroma; u.uSeed.value = Math.random() * 100; u.uSoft.value = P.soft || 0;
    this.pass(this.finalMat, target);
  }

  // One live frame straight to the canvas
  renderLive(scene, cam, P, w, h) {
    const set = this.ensureLive(w, h);
    this.renderScene(scene, cam, set);
    this.dof(set, set.hdr.texture, cam, P, false);
    this.bloom(set, set.hdr.texture, P.exposure, P.clip);
    this.finalUniforms(P, set, set.hdr.texture, 1, null, cam);
  }

  // Average linear radiance on a coarse grid for metering and auto white balance
  readMeter() {
    const set = this.live; if (!set) return null;
    this.meterMat.uniforms.tColor.value = set.hdr.texture;
    this.meterMat.uniforms.uSrcTexel.value.set(1 / set.w, 1 / set.h);
    this.pass(this.meterMat, this.meterRT);
    this.r.readRenderTargetPixels(this.meterRT, 0, 0, 48, 32, this.meterBuf);
    return { w: 48, h: 32, data: this.meterBuf };
  }

  /**
   * Full capture. frames: array of callbacks that pose the world for sub-frame i (time, camera jitter).
   * Returns a canvas with the developed image.
   */
  async capture(scene, cam, P, w, h, nFrames, poseFrame, onProgress) {
    const set = this.ensureCapture(w, h);
    const r = this.r;
    r.setRenderTarget(set.accum); r.setClearColor(0x000000, 1); r.clear();
    this.accumMat.uniforms.uWeight.value = 1 / nFrames;
    const proj = cam.projectionMatrix.clone();
    for (let i = 0; i < nFrames; i++) {
      poseFrame(i, nFrames);
      // sub-pixel jitter doubles as anti-aliasing
      const jx = (halton(i + 1, 2) - 0.5) * 2 / w, jy = (halton(i + 1, 3) - 0.5) * 2 / h;
      cam.projectionMatrix.copy(proj); cam.projectionMatrix.elements[8] += jx; cam.projectionMatrix.elements[9] += jy;
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      this.renderScene(scene, cam, set);
      this.accumMat.uniforms.tColor.value = set.hdr.texture;
      this.pass(this.accumMat, set.accum, true);
      if (onProgress && (i % 6 === 5)) { onProgress((i + 1) / nFrames); await new Promise(requestAnimationFrame); }
    }
    // depth for the DOF comes from the mid-exposure frame
    poseFrame(-1, nFrames);
    cam.projectionMatrix.copy(proj); cam.projectionMatrixInverse.copy(proj).invert();
    this.renderScene(scene, cam, set);
    this.dof(set, set.accum.texture, cam, P, true);
    this.bloom(set, set.accum.texture, P.exposure, P.clip);
    // develop into an offscreen target, then copy to a 2D canvas
    const out = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, depthBuffer: false });
    this.finalUniforms(P, set, set.accum.texture, 1, out, cam);
    const px = new Uint8Array(w * h * 4);
    r.readRenderTargetPixels(out, 0, 0, w, h, px);
    out.dispose();
    r.setRenderTarget(null);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    const img = g.createImageData(w, h);
    // flip vertically
    for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    g.putImageData(img, 0, 0);
    return c;
  }
}

function halton(i, b) { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; }
