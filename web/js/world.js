// The Home world: one misty 3-D scene that the visitor scrolls through, in the style of igloo.inc.
// Every number shown comes from the project data (web/data/world.json and graph.json).
//   0.00 the cell        a frosted cell whose surface is the 1,031 PathDSP features (point at it)
//   0.13 inside          the 196-pathway graph, 3,342 links, pulses = message passing
//   0.27 features        the surface splits into the five feature blocks
//   0.40 drug            a drug's SMILES becomes its atom graph, a GNN reads it (click for the next drug)
//   0.58 one model       five ring pieces join into one ring around a glowing core
//   0.76 stage           a particle sculpture that re-forms for each page; click to open
//   0.88 back            the cell rebuilds and the story loops
import * as THREE from "../vendor/three.module.min.js";
import { EffectComposer } from "../vendor/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "../vendor/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "../vendor/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "../vendor/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "../vendor/jsm/postprocessing/ShaderPass.js";
import { RoomEnvironment } from "../vendor/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "../vendor/jsm/geometries/RoundedBoxGeometry.js";
import { mergeVertices } from "../vendor/jsm/utils/BufferGeometryUtils.js";

// ------------------------------------------------------------------ helpers
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const seg = (p, a, b) => clamp01((p - a) / (b - a));
const sstep = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const bump = (p, a, b, c, d) => (p < a || p > d ? 0 : p < b ? sstep((p - a) / (b - a)) : p <= c ? 1 : 1 - sstep((p - c) / (d - c)));
const lerp = (a, b, t) => a + (b - a) * t;
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hash2(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}
function fbm(x, y, oct = 5) { let v = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { v += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return v; }

// Scene timeline (scroll progress 0..1)
export const SCENES = [
  { at: 0.0, key: "cell", title: "The cell", text: "This sphere is a cancer cell line. Its surface is made of the 1,031 numbers PathDSP-X reads to predict how a drug will act on it. Point at the surface to see what each part means." },
  { at: 0.13, key: "inside", title: "196 pathways inside", text: "Inside are 196 cancer pathways, which are groups of genes that work together. Two pathways are joined when they share at least 5 % of their genes, which gives 3,342 links. The enhanced model passes information along these links twice." },
  { at: 0.27, key: "blocks", title: "1,031 features", text: "The model uses the same 1,031 inputs as the original PathDSP, in five groups. Two describe the drug: its chemical structure and the pathways it targets. Three describe the cell: its gene activity, its mutations and its gene copy numbers, each summed up per pathway." },
  { at: 0.4, key: "drug", title: "The drug", text: "Each drug is described in two ways: a fixed 256-bit chemical fingerprint, and 64 numbers that a graph neural network learns from its molecule. Together they become a 32-number summary of the drug, which tells the model which of the 196 pathways matter most." },
  { at: 0.598, key: "model", title: "One model", text: "The enhanced model learns from all five drug studies at once. When it is tested on a study it has never seen, the real measured value falls inside its 90 % range 89.6 % of the time." },
  { at: 0.752, key: "views", title: "Try it", text: "There are three ways to use it: predict one drug on one cell line, see one drug across every cell line, or check how well the models did, study by study. Click a block to open it." },
  { at: 0.8, key: "stage", title: "Explore", text: "" },
  { at: 0.88, key: "cell", title: "The cell", text: "" },
];

// Camera keyframes: progress, position, target. Two cuts are hidden by a white flash (portal and loop).
const K = [
  [0.0, [0, 3.9, 11.4], [0, 3.6, 0]],
  [0.11, [0.5, 3.8, 10.2], [0, 3.55, 0]],
  [0.19, [5.6, 6.0, 8.0], [0, 3.3, 0]],
  [0.26, [2.8, 5.0, 11.5], [0, 3.5, 0]],
  [0.34, [0, 5.2, 19.5], [0, 2.9, 0]],
  [0.4, [0, 5.0, 18.5], [0, 3.2, 0]],
  [0.44, [0, 4.8, 9], [0, 4.6, -20]],
  [0.58, [0, 4.8, -50], [0, 4.9, -80]],
  [0.665, [0, 5.0, -58], [0, 5.0, -80]],
  [0.685, [0, 5.0, -60], [0, 5.0, -80]],
  [0.705, [0, 5.0, -79.5], [0, 5.0, -99]],
  [0.722, [0, 5.0, -81.5], [0, 5.0, -99]],
  [0.736, [0, 5.0, -92], [0, 5.0, -107]],
  [0.748, [0, 5.0, -101], [0, 5.0, -108]],
  [0.752, [70, 5.4, -85], [70, 5.0, -100]],
  [0.776, [70, 5.2, -85.8], [70, 5.0, -100]],
  [0.798, [70, 5.0, -86.6], [70, 5.0, -100]],
  [0.802, [0, 19, -119.2], [0, 1.4, -122]],
  [0.825, [0, 11.5, -113.5], [0, 2.1, -122]],
  [0.845, [0, 5.8, -109.2], [0, 2.6, -122]],
  [0.86, [0, 5.0, -109.5], [0, 2.6, -122]],
  [0.879, [0, 5.0, -110], [0, 2.6, -122]],
  [0.881, [0, 4.1, 12.6], [0, 3.5, 0]],
  [1.0, [0, 3.9, 11.4], [0, 3.6, 0]],
];
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const CUTS = [0.75, 0.8, 0.88];                                  // hidden by the white flash
const CHAINS = [];
{
  let cur = [];
  K.forEach((k, i) => {
    cur.push(k);
    const next = K[i + 1];
    if (!next || CUTS.some((c) => k[0] < c && next[0] > c)) { CHAINS.push(cur); cur = []; }
  });
  CHAINS.forEach((c, i) => {
    c.p = c.map((k) => k[0]);
    c.pos = c.length > 1 ? new THREE.CatmullRomCurve3(c.map((k) => V(k[1])), false, "centripetal") : null;
    c.tgt = c.length > 1 ? new THREE.CatmullRomCurve3(c.map((k) => V(k[2])), false, "centripetal") : null;
  });
}
function cameraAt(p, pos, tgt) {
  const c = CHAINS.find((ch) => p <= ch.p[ch.p.length - 1]) || CHAINS[CHAINS.length - 1];
  if (!c.pos) { pos.copy(V(c[0][1])); tgt.copy(V(c[0][2])); return; }
  let i = 0;
  while (i < c.p.length - 2 && p > c.p[i + 1]) i++;
  const local = sstep(seg(p, c.p[i], c.p[i + 1])) * 0.35 + seg(p, c.p[i], c.p[i + 1]) * 0.65;
  const u = Math.min(1, Math.max(0, (i + local) / (c.p.length - 1)));
  c.pos.getPoint(u, pos); c.tgt.getPoint(u, tgt);
}

// ------------------------------------------------------------------ the world
export function createWorld(host, data, ui) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" }); }
  catch (e) { return null; }
  if (!renderer.getContext()) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;            // (7 Dec) a light world
  const canvas = renderer.domElement;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "A misty 3-D world: a cancer cell made of 1,031 features, its 196-pathway graph, a drug read from its SMILES into an atom graph, a ring and a stage");
  host.append(canvas);

  const FOG = new THREE.Color("#dde0e7");                 // (7 Dec) light greys, like light mode
  const scene = new THREE.Scene();
  scene.background = FOG.clone();
  scene.fog = new THREE.FogExp2(FOG, 0.0085);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.4;

  const hemi = new THREE.HemisphereLight("#f1f3f8", "#8e94a4", 0.95); scene.add(hemi);
  const hemiA = [new THREE.Color("#f1f3f8"), new THREE.Color("#8e94a4")], hemiB = [new THREE.Color("#e4e7f1"), new THREE.Color("#4b4f60")];   // (7 Dec) light world; scenes 05-07 keep their earlier mid-grey look
  const key = new THREE.DirectionalLight("#f3f5ff", 1.45); key.position.set(-8, 14, 9); scene.add(key);
  const rim = new THREE.DirectionalLight("#d6dcee", 0.9); rim.position.set(9, 6, -12); scene.add(rim);

  const disposables = [];
  const keep = (o) => { disposables.push(o); return o; };
  const R = rng(1589);

  // ---------------- snow texture, made here (no image files): tileable value noise in octaves plus fine grain
  // opt: oct [[cells, amplitude]...], lo (darkest colour-map value), pits (dark pores), cracks (hairline cracks)
  function snowTexture(size, seed, grain, contrast, opt = {}) {
    const r = rng(seed), lat = (n) => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = r(); return a; };
    const v = new Float32Array(size * size), lo = opt.lo === undefined ? 0.74 : opt.lo;
    const oct = opt.oct || [[4, 0.32], [8, 0.24], [16, 0.17], [32, 0.12], [64, 0.08], [128, 0.05]];
    const norm = oct.reduce((t, o) => t + o[1], 0);
    oct.forEach(([n, amp]) => { amp /= norm;
      const L = lat(n), c = size / n;
      for (let y = 0; y < size; y++) {
        const gy = y / c, y0 = Math.floor(gy), ty = gy - y0, sy = ty * ty * (3 - 2 * ty), y1 = (y0 + 1) % n;
        for (let x = 0; x < size; x++) {
          const gx = x / c, x0 = Math.floor(gx), tx = gx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % n;
          const a = L[y0 * n + x0] + (L[y0 * n + x1] - L[y0 * n + x0]) * sx, b = L[y1 * n + x0] + (L[y1 * n + x1] - L[y1 * n + x0]) * sx;
          let q = a + (b - a) * sy; if (opt.ridged) q = 1 - Math.abs(q * 2 - 1);   // ridged: sharp crests, like broken rock
          v[y * size + x] += q * amp;
        }
      }
    });
    // two images from the same noise: a full-range bump map, and a colour map that only shades between 74 % and 100 %
    const mk = () => { const cv = document.createElement("canvas"); cv.width = cv.height = size; return cv; };
    const cb = mk(), cm = mk(), xb = cb.getContext("2d"), xm = cm.getContext("2d"), ib = xb.createImageData(size, size), im = xm.createImageData(size, size);
    for (let i = 0; i < v.length; i++) {
      const g = (r() + r() + r()) / 3 - 0.5;                     // fine grain: the granular look of packed snow
      const t = Math.max(0, Math.min(1, 0.5 + (v[i] - 0.5) * contrast + g * grain));
      const b8 = Math.round(t * 255), m8 = Math.round((lo + (1 - lo) * t) * 255);
      ib.data[i * 4] = ib.data[i * 4 + 1] = ib.data[i * 4 + 2] = b8; ib.data[i * 4 + 3] = 255;
      im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = m8; im.data[i * 4 + 3] = 255;
    }
    xb.putImageData(ib, 0, 0); xm.putImageData(im, 0, 0);
    for (let k = 0; k < (opt.pits || 0); k++) {                  // pores: small dark pits, a little darker in colour too
      const x = r() * size, y = r() * size, rad = 0.6 + r() * r() * 2.4;
      xb.fillStyle = "rgba(0,0,0,0.55)"; xb.beginPath(); xb.arc(x, y, rad, 0, 7); xb.fill();
      xm.fillStyle = "rgba(20,24,36,0.18)"; xm.beginPath(); xm.arc(x, y, rad, 0, 7); xm.fill();
    }
    for (let k = 0; k < (opt.cracks || 0); k++) {                // hairline cracks: a groove in the bump, a pale line in colour
      let x = r() * size, y = r() * size, a = r() * Math.PI * 2;
      const pts = [[x, y]];
      for (let q = 0, n = 6 + ((r() * 10) | 0); q < n; q++) { a += (r() - 0.5) * 1.1; x += Math.cos(a) * (4 + r() * 9); y += Math.sin(a) * (4 + r() * 9); pts.push([x, y]); }
      [[xb, "rgba(0,0,0,0.5)", 1.2], [xm, "rgba(255,255,255,0.32)", 1]].forEach(([c, col, w]) => {
        c.strokeStyle = col; c.lineWidth = w; c.beginPath(); pts.forEach(([px, py], q) => (q ? c.lineTo(px, py) : c.moveTo(px, py))); c.stroke();
      });
    }
    const an = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    const bump = keep(new THREE.CanvasTexture(cb)), map = keep(new THREE.CanvasTexture(cm));
    [bump, map].forEach((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = an; });
    map.colorSpace = THREE.SRGBColorSpace;
    return { bump, map };
  }
  // three different surfaces, as on igloo.inc: granular snow (ground), porous dark ice-stone (the cell's blocks),
  // smooth glazed ice (the ring), pale plaster with hairline cracks (the stage)
  const snowBump = snowTexture(512, 77, 0.55, 2.2);
  const blockBump = snowTexture(512, 91, 0.9, 2.4, { oct: [[8, 0.16], [16, 0.2], [32, 0.22], [64, 0.2], [128, 0.14], [256, 0.08]], lo: 0.6, pits: 900 });
  const iceBump = snowTexture(512, 57, 0.06, 1.3, { oct: [[2, 0.4], [4, 0.3], [8, 0.18], [32, 0.08], [128, 0.04]], lo: 0.88, pits: 60, cracks: 14 });
  const rockTex = snowTexture(512, 141, 0.35, 2.4, { oct: [[4, 0.2], [8, 0.25], [16, 0.25], [32, 0.18], [64, 0.12]], ridged: true, lo: 0.4, cracks: 70 });
  const plasterBump = snowTexture(512, 23, 0.1, 1.5, { oct: [[4, 0.3], [8, 0.28], [16, 0.2], [64, 0.1]], lo: 0.86, pits: 90, cracks: 26 });

  // ---------------- sky gradient (a big sphere, not fogged)
  const sky = new THREE.Mesh(keep(new THREE.SphereGeometry(300, 32, 16)), keep(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color("#eceef3") }, bottom: { value: new THREE.Color("#dadde4") } },
    vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: `uniform vec3 top; uniform vec3 bottom; varying vec3 vP;
      float hs(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hs(i), hs(i + vec3(1,0,0)), f.x), mix(hs(i + vec3(0,1,0)), hs(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hs(i + vec3(0,0,1)), hs(i + vec3(1,0,1)), f.x), mix(hs(i + vec3(0,1,1)), hs(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main(){
        float h = smoothstep(-0.15, 0.55, vP.y);
        vec3 c = mix(bottom, top, h);
        float cl = vn(vP * vec3(2.2, 5.0, 2.2)) * 0.55 + vn(vP * vec3(5.0, 11.0, 5.0)) * 0.3 + vn(vP * 13.0) * 0.15;   // soft streaks of cloud
        c += (cl - 0.5) * 0.045 * smoothstep(-0.05, 0.25, vP.y);
        c += (hs(gl_FragCoord.xyz) - 0.5) / 255.0;                                                                  // dither
        gl_FragColor = vec4(c, 1.0);
      }`,
  })));
  scene.add(sky);
  // the ring and stage scenes float in a plain, lighter mist (no ground): the models stand out from the background
  const skyA = [new THREE.Color("#eceef3"), new THREE.Color("#dadde4")], skyB = [new THREE.Color("#a1a5b5"), new THREE.Color("#81869a")];
  const fogA = FOG.clone(), fogB = new THREE.Color("#8c91a3");   // scenes 05-07: the earlier mid blue-grey, the pale models stand out
  const clouds = (() => {
    const cv = document.createElement("canvas"); cv.width = cv.height = 128;
    const x = cv.getContext("2d"), rr = rng(808);
    for (let k = 0; k < 40; k++) {
      const cx = 64 + (rr() - 0.5) * 64, cy = 64 + (rr() - 0.5) * 30, rad = 12 + rr() * 26, gr = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
      gr.addColorStop(0, "rgba(255,255,255,0.16)"); gr.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    }
    const tex = keep(new THREE.CanvasTexture(cv)); tex.colorSpace = THREE.SRGBColorSpace;
    return Array.from({ length: 9 }, () => {
      const m = keep(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false }));
      const sp = new THREE.Sprite(m), sc = 12 + rr() * 16, side = rr() < 0.5 ? -1 : 1;
      sp.scale.set(sc * 1.9, sc, 1); sp.position.set(side * (16 + rr() * 24), 2 + rr() * 12, -100 - rr() * 60); sp.visible = false; scene.add(sp);
      return { sp, m, base: sp.position.clone(), ph: rr() * 6.28, v: 0.4 + rr() * 0.6, o: 0.12 + rr() * 0.12 };
    });
  })();

  // ---------------- terrain: snowy dunes, a clear valley along the path, mountains at the sides
  const terrainFade = { value: 0 };                 // 1 in the ring and stage scenes: plain, light, floating
  const terrain = (() => {
    const g = keep(new THREE.PlaneGeometry(560, 560, 400, 400));        // larger: a full range of far mountains
    g.rotateX(-Math.PI / 2);
    const pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), z = pa.getZ(i);
      const side = sstep((Math.abs(x) - 11) / 42), far = sstep((-z - 150) / 70) + sstep((z - 34) / 50);
      const hills = fbm(x * 0.045 + 3, z * 0.045 + 7) * 2.6 - 1.2;
      const mask = Math.min(1, side + far), base = Math.pow(fbm(x * 0.012 + 11, z * 0.012 + 2, 6), 1.5);
      const ridge = 1 - Math.abs(fbm(x * 0.028 + 4, z * 0.028 + 1, 5) * 2 - 1);                // sharp crests
      const gully = 1 - Math.abs(fbm(x * 0.09 + 8, z * 0.05 + 3, 3) * 2 - 1);                   // erosion lines down the slopes
      const mountains = (base * 92 + ridge * ridge * 16 * (0.4 + base) + gully * gully * 3.5 * base + fbm(x * 0.06 + 5, z * 0.06 + 9, 4) * 6) * mask;
      const stage = Math.exp(-((x * x + (z + 122) * (z + 122)) / 260));        // flat ground under the stage
      const cell = Math.exp(-((x * x + z * z) / 30));                            // a soft mound under the cell
      pa.setY(i, (hills * (1 - stage) + mountains) - 0.4 + cell * 0.8);
    }
    g.computeVertexNormals();
    // colour: packed snow on the flat, darker blue-grey rock where it is steep (igloo's mountains)
    const nm = g.attributes.normal, col = new Float32Array(pa.count * 3), snowC = new THREE.Color("#eef0f5"), rockC = new THREE.Color("#a3a8b6"), cc = new THREE.Color();
    for (let i = 0; i < pa.count; i++) {
      const steep = sstep((0.93 - nm.getY(i)) / 0.35), hi = sstep((pa.getY(i) - 18) / 40) * 0.35;
      cc.copy(rockC).lerp(snowC, Math.max(0, 1 - steep) * (1 - hi * 0.4) + hi * 0.5); col.set([cc.r, cc.g, cc.b], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const stp = new Float32Array(pa.count); for (let i = 0; i < pa.count; i++) stp[i] = sstep((0.9 - nm.getY(i)) / 0.3);
    g.setAttribute("aSteep", new THREE.BufferAttribute(stp, 1));
    snowBump.bump.repeat.set(200, 200); snowBump.map.repeat.set(200, 200);
    const mat = keep(new THREE.MeshStandardMaterial({ color: "#ffffff", vertexColors: true, map: snowBump.map, bumpMap: snowBump.bump, bumpScale: 2.2, roughness: 0.96, metalness: 0 }));
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uRock = { value: rockTex.map }; sh.uniforms.uFade = terrainFade;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aSteep;\nvarying float vSteep;\nvarying vec3 vWP;\nvarying vec3 vWN;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSteep = aSteep; vWP = (modelMatrix * vec4(position, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * normal);");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vSteep;\nvarying vec3 vWP;\nvarying vec3 vWN;\nuniform sampler2D uRock;\nuniform float uFade;")
        .replace("#include <map_fragment>", "vec4 snC = texture2D(map, vMapUv) * (0.62 + 0.45 * texture2D(map, vMapUv * 0.137 + vec2(0.21, 0.63)).r) * (0.8 + 0.25 * texture2D(map, vMapUv * 3.71 + vec2(0.5, 0.2)).r);\nvec3 bw = pow(abs(normalize(vWN)), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);\nvec4 rkC = (texture2D(uRock, vWP.zy * 0.085) * bw.x + texture2D(uRock, vWP.xz * 0.085) * bw.y + texture2D(uRock, vWP.xy * 0.085) * bw.z) * (0.8 + 0.28 * (texture2D(uRock, vWP.zy * 0.31).r * bw.x + texture2D(uRock, vWP.xz * 0.31).r * bw.y + texture2D(uRock, vWP.xy * 0.31).r * bw.z));\ndiffuseColor *= mix(snC, rkC, vSteep);")
        // high ground keeps more of its shape through the haze, so the far peaks read against the sky
        .replace("#include <fog_fragment>", "#ifdef USE_FOG\n#ifdef FOG_EXP2\nfloat fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);\n#else\nfloat fogFactor = smoothstep(fogNear, fogFar, vFogDepth);\n#endif\nfogFactor *= 1.0 - 0.5 * smoothstep(10.0, 70.0, vWP.y);\ngl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);\n#endif\ngl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, uFade);")
        // the snow bump is projected from above: soften it on steep faces, where it would stretch into streaks
        .replace("#include <bumpmap_pars_fragment>", THREE.ShaderChunk.bumpmap_pars_fragment.split("bumpScale *").join("(bumpScale * (1.0 - 0.9 * vSteep)) *"));
    };
    const m = new THREE.Mesh(g, mat);
    scene.add(m);
    return m;
  })();

  // ---------------- snow drifting near the camera
  const snow = (() => {
    const N = 1600, pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) { pos[i * 3] = (R() - 0.5) * 40; pos[i * 3 + 1] = R() * 18; pos[i * 3 + 2] = (R() - 0.5) * 40; seed[i] = R(); }
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    const mat = keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uScale: { value: 1 } },
      vertexShader: `attribute float aSeed; uniform float uTime; uniform vec3 uCam; uniform float uScale; varying float vA;
        void main(){ vec3 p = position; p.y = mod(p.y - uTime*(0.35+aSeed*0.5), 18.0);
          p.x += sin(uTime*0.6 + aSeed*30.0)*0.6 + uTime*0.9; p.z += cos(uTime*0.5 + aSeed*20.0)*0.5;
          p.x = mod(p.x - uCam.x + 20.0, 40.0) - 20.0 + uCam.x; p.z = mod(p.z - uCam.z + 20.0, 40.0) - 20.0 + uCam.z; p.y += uCam.y - 7.0;
          vec4 mv = modelViewMatrix * vec4(p,1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = min((0.6 + aSeed*1.4) * uScale / -mv.z, 9.0); vA = 0.35 + aSeed*0.45; }`,
      fragmentShader: "varying float vA; void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; gl_FragColor = vec4(1.0,1.0,1.0, vA*smoothstep(0.5,0.0,d)); }",
    }));
    const pts = new THREE.Points(g, mat); pts.frustumCulled = false; scene.add(pts);
    return mat;
  })();

  // ---------------- the cell: 1,031 tiles on a sphere around a glowing nucleus
  const CELL = new THREE.Vector3(0, 3.4, 0), RAD = 3.0, NF = data.world.features.length;
  const cellGroup = new THREE.Group(); cellGroup.position.copy(CELL); scene.add(cellGroup);
  const nucleus = new THREE.Mesh(keep(new THREE.SphereGeometry(RAD - 0.32, 64, 32)), keep(new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: "#e9efff", emissiveIntensity: 1.55, roughness: 1 })));
  cellGroup.add(nucleus);
  const spotU = { value: new THREE.Vector3(0, 0, 1) };
  const fullU = { value: 0 };   // (7 Dec) 1 behind the dashboard: the whole inside of the cell glows, evenly and steadily
  nucleus.material.onBeforeCompile = (sh) => {
    sh.uniforms.uSpot = spotU; sh.uniforms.uFull = fullU;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vON;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvON = normal;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vON;\nuniform vec3 uSpot;\nuniform float uFull;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mix(0.42 + 1.3 * pow(max(dot(normalize(vON), uSpot), 0.0), 2.2), 1.7, uFull);");
  };
  const coreLight = new THREE.PointLight("#eef4ff", 1.4, 9, 1.8); cellGroup.add(coreLight);

  const tileGeo = keep(new RoundedBoxGeometry(0.27, 0.27, 0.16, 2, 0.045));
  const glowAttr = new THREE.InstancedBufferAttribute(new Float32Array(NF), 1);    // how far a tile is lifted (0..1)
  const sparkAttr = new THREE.InstancedBufferAttribute(new Float32Array(NF), 1);   // the odd lit tile in the slabs
  tileGeo.setAttribute("aGlow", glowAttr); tileGeo.setAttribute("aSpark", sparkAttr);
  const tileMat = keep(new THREE.MeshStandardMaterial({ color: "#b7bdcc", map: blockBump.map, bumpMap: blockBump.bump, bumpScale: 2.2, roughness: 0.9, metalness: 0 }));
  const focusU = { value: 0 };                       // 0..1 while a tile is hovered: the rest of the cell steps back
  tileMat.onBeforeCompile = (sh) => {
    sh.uniforms.uFocus = focusU;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aGlow;\nattribute float aSpark;\nvarying float vGlow;\nvarying float vSpark;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = aGlow; vSpark = aSpark;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vGlow;\nvarying float vSpark;\nuniform float uFocus;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= 1.0 - uFocus * 0.3 * (1.0 - clamp(vGlow * 2.0, 0.0, 1.0));")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.93,0.96,1.0) * vSpark * 3.2;");
  };
  const tiles = new THREE.InstancedMesh(tileGeo, tileMat, NF);
  const backGlow = (() => {
    const N = 12, pos = new Float32Array(N * 3), a = new Float32Array(N);
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aA", new THREE.BufferAttribute(a, 1));
    const m = keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,                // normal blending: overlapping glows never stack into a glare
      uniforms: { uScale: { value: 1 } },
      vertexShader: "attribute float aA; uniform float uScale; varying float vA; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = 0.5*uScale / -mv.z; vA = aA; }",
      fragmentShader: "varying float vA; void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; float f = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(0.93,0.95,1.0, vA*f*0.75); }",
    }));
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 2;
    return { pos, a, g, m, N, pts };
  })();
  tiles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  tiles.frustumCulled = false;
  cellGroup.add(tiles); cellGroup.add(backGlow.pts);

  const G = data.graph;
  // links between tiles: a pathway tile is linked to the pathways it shares genes with (graph edges) in its own block,
  // and to the same pathway in the other blocks. CHEM bits have no pathway, so no links.
  const nodeOf = new Map(G.nodes.map((n, j) => [n.name, j])), featOf = new Map();
  const fNode = new Int16Array(NF).fill(-1), fBlk = [];
  data.world.features.forEach((name, i) => {
    const cut = name.indexOf(" · "), blk = name.slice(0, cut), pw = name.slice(cut + 3);
    fBlk[i] = blk;
    if (blk !== "CHEM" && nodeOf.has(pw)) { fNode[i] = nodeOf.get(pw); featOf.set(blk + "|" + fNode[i], i); }
  });
  const adj = G.nodes.map(() => []);
  G.edges.forEach((e) => { adj[e[0]].push([e[1], e[2]]); adj[e[1]].push([e[0], e[2]]); });
  adj.forEach((l) => l.sort((a, b) => b[1] - a[1]));
  function linksOf(i) {
    const j = fNode[i], out = [];
    if (j < 0) return out;
    for (const [nb] of adj[j]) { const f = featOf.get(fBlk[i] + "|" + nb); if (f !== undefined) out.push(f); }
    ["DG", "EXP", "MUT", "CNV"].forEach((b) => { if (b !== fBlk[i]) { const f = featOf.get(b + "|" + j); if (f !== undefined) out.unshift(f); } });
    return out;
  }
  let linked = [], linkTotal = 0;
  const lift = new Float32Array(NF);

  // positions: sphere (Fibonacci slots, arranged as below), slab (five blocks in an arc), scatter (for the rebuild)
  const sph = [], nrm = [], sq = [], slab = [], slq = [], scat = [], blockOf = new Int16Array(NF);
  const up = new THREE.Vector3(0, 0, 1), m4 = new THREE.Matrix4(), tmpQ = new THREE.Quaternion();
  const golden = Math.PI * (3 - Math.sqrt(5));
  // where each feature sits on the cell: the four tiles of one pathway (DG, EXP, MUT, CNV) side by side, pathways placed
  // in the direction the pathway graph layout gives them (gene-sharing pathways end up near each other), the 256 drug
  // fingerprint bits as the bottom cap. Greedy: busiest pathways first, each takes the free slots nearest its direction.
  const slotOf = (() => {
    const groups = G.nodes.map(() => []), chem = [];
    for (let i = 0; i < NF; i++) (fNode[i] >= 0 ? groups[fNode[i]] : chem).push(i);
    const nPw = NF - chem.length, out = new Int16Array(NF), free = new Uint8Array(nPw).fill(1), dir = new THREE.Vector3();
    const slotDir = (k) => { const y = 1 - (k + 0.5) / NF * 2, r = Math.sqrt(1 - y * y), th = golden * k; return [Math.cos(th) * r, y, Math.sin(th) * r]; };
    const SD = Array.from({ length: nPw }, (_, k) => slotDir(k));
    const order = G.nodes.map((_, j) => j).sort((a, b) => G.nodes[b].degree - G.nodes[a].degree || a - b);
    const cand = [];
    for (const j of order) {
      const g = groups[j]; if (!g.length) continue;
      dir.set(G.nodes[j].p[0], G.nodes[j].p[1], G.nodes[j].p[2]); if (dir.lengthSq() < 1e-12) dir.set(0, 1, 0); dir.normalize();
      cand.length = 0;
      for (let k = 0; k < nPw; k++) if (free[k]) cand.push([k, SD[k][0] * dir.x + SD[k][1] * dir.y + SD[k][2] * dir.z]);
      cand.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
      g.forEach((f, q) => { out[f] = cand[q][0]; free[cand[q][0]] = 0; });
    }
    chem.forEach((f, q) => { out[f] = nPw + q; });
    return out;
  })();
  for (let i = 0; i < NF; i++) {
    const k = slotOf[i], y = 1 - (k + 0.5) / NF * 2, r = Math.sqrt(1 - y * y), th = golden * k;
    const n = new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r);
    nrm.push(n); sph.push(n.clone().multiplyScalar(RAD));
    sq.push(new THREE.Quaternion().setFromUnitVectors(up, n));
    const s = new THREE.Vector3((R() - 0.5) * 2, (R() - 0.3) * 1.6, (R() - 0.5) * 2).normalize().multiplyScalar(7 + R() * 9);
    scat.push(s);
  }
  // five blocks: CHEM 16x16, others 14 columns
  const blocks = data.world.blocks;
  const SP = 0.235, centers = [];
  let start = 0;
  const widths = blocks.map((b) => (b.key === "CHEM" ? 16 : 14) * SP);
  const totalW = widths.reduce((a, b) => a + b, 0) + 0.75 * (blocks.length - 1);
  let x0 = -totalW / 2;
  blocks.forEach((b, bi) => {
    const cols = b.key === "CHEM" ? 16 : 14, w = widths[bi], cx = x0 + w / 2;
    const cz = -0.035 * cx * cx, ry = Math.atan2(-cx, 19 - cz) * 0.9;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0));
    const rows = Math.ceil(b.n / cols), h = rows * SP, baseY = 0.75 + h / 2;
    centers.push({ key: b.key, n: b.n, desc: b.desc, pos: new THREE.Vector3(cx, baseY, cz), top: new THREE.Vector3(cx, baseY + h / 2 + 0.12, cz).add(new THREE.Vector3(-w / 2 + 0.1, 0, 0).applyQuaternion(q)) });
    for (let k = 0; k < b.n; k++) {
      const c = k % cols, rr = Math.floor(k / cols);
      const local = new THREE.Vector3((c - (cols - 1) / 2) * SP, (rows - 1) / 2 * SP - rr * SP, 0).applyQuaternion(q);
      slab[start + k] = new THREE.Vector3(cx, baseY, cz).add(local);
      slq[start + k] = q;
      blockOf[start + k] = bi;
    }
    start += b.n; x0 += w + 0.75;
  });
  const pop = new Float32Array(NF), popT = new Float32Array(NF), delay = new Float32Array(NF);
  for (let i = 0; i < NF; i++) delay[i] = (slotOf[i] / NF) * 0.45 + R() * 0.12;
  const tPos = new THREE.Vector3(), tScale = new THREE.Vector3(), tQ = new THREE.Quaternion(), tLocal = new THREE.Vector3(), qInv = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);

  // wire cage and the pathway graph inside the cell
  const cage = new THREE.LineSegments(keep(new THREE.WireframeGeometry(keep(new THREE.IcosahedronGeometry(RAD * 1.04, 3)))),
    keep(new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false })));
  cellGroup.add(cage);
  let gmax = 0; G.nodes.forEach((n) => { gmax = Math.max(gmax, Math.hypot(n.p[0], n.p[1], n.p[2])); });
  // most pathways sit near the middle: radius through a square root spreads them evenly inside the cell
  const gpos = G.nodes.map((n) => { const v = new THREE.Vector3(n.p[0], n.p[1], n.p[2]); const r = v.length() || 1e-6; return v.multiplyScalar((RAD * 0.86 * Math.sqrt(r / gmax)) / r); });
  const graphNodes = (() => {
    const pos = new Float32Array(G.nodes.length * 3), size = new Float32Array(G.nodes.length);
    gpos.forEach((v, i) => { pos.set([v.x, v.y, v.z], i * 3); size[i] = 0.6 + Math.min(1, G.nodes[i].degree / 80) * 1.4; });
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    const m = keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uOp: { value: 0 }, uScale: { value: 1 } },
      vertexShader: "attribute float aSize; uniform float uScale; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = aSize*uScale*5.0/ -mv.z; }",
      fragmentShader: "uniform float uOp; void main(){ float d=length(gl_PointCoord-0.5); if(d>0.5) discard; gl_FragColor=vec4(vec3(1.0), uOp*smoothstep(0.5,0.3,d)); }",
    }));
    const p = new THREE.Points(g, m); cellGroup.add(p); return m;
  })();
  const graphEdges = (() => {
    const pos = new Float32Array(G.edges.length * 6);
    G.edges.forEach((e, i) => { const a = gpos[e[0]], b = gpos[e[1]]; pos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6); });
    const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const m = keep(new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false }));
    cellGroup.add(new THREE.LineSegments(g, m)); return m;
  })();
  const pulses = (() => {
    const N = 260, pos = new Float32Array(N * 3), info = [];
    for (let i = 0; i < N; i++) info.push({ e: (R() * G.edges.length) | 0, t: R(), v: 0.25 + R() * 0.5 });
    const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const m = keep(new THREE.PointsMaterial({ color: new THREE.Color(1.8, 1.8, 1.8), size: 0.11, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; cellGroup.add(pts);
    return { m, g, info, pos, N };
  })();
  // a faint network across the whole sky while the graph is shown
  const field = (() => {
    const N = 150, P = [];
    for (let i = 0; i < N; i++) P.push(new THREE.Vector3((R() - 0.5) * 70, 1 + R() * 20, -25 + (R() - 0.5) * 50));
    const segs = [];
    P.forEach((a, i) => { const near = P.map((b, j) => [j, a.distanceToSquared(b)]).filter((x) => x[0] !== i).sort((x, y) => x[1] - y[1]).slice(0, 2); near.forEach(([j]) => segs.push(a.x, a.y, a.z, P[j].x, P[j].y, P[j].z)); });
    const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(segs), 3));
    const m = keep(new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false }));
    scene.add(new THREE.LineSegments(g, m));
    const pg = keep(new THREE.BufferGeometry()); pg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(P.flatMap((v) => [v.x, v.y, v.z])), 3));
    const pm = keep(new THREE.PointsMaterial({ color: "#ffffff", size: 0.16, transparent: true, opacity: 0, depthWrite: false }));
    scene.add(new THREE.Points(pg, pm));
    return { m, pm };
  })();

  // ---------------- study crystals
  const studies = data.world.studies;
  function textTexture(lines, w = 512, h = 256) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d");
    x.fillStyle = "rgba(255,255,255,0)"; x.fillRect(0, 0, w, h);
    x.textAlign = "center"; x.textBaseline = "middle";
    lines.forEach((l, i) => { x.font = l.font; x.fillStyle = l.color || "#ffffff"; x.fillText(l.text, w / 2, h / 2 + (i - (lines.length - 1) / 2) * l.gap); });
    const t = keep(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }
  const crystals = [];                               // (the study crystals were replaced by the drug scene below)

  // ---------------- the drug (Model B's drug inputs, from its diagram): the SMILES gives two things,
  // the fixed CHEM fingerprint (256 bits) and the atom graph; the molecule GNN (3 rounds) pools the graph into e (64 numbers);
  // CHEM + e make the 32-number drug query that steers attention over the 196 pathways (the next scene).
  // Everything floats in a fixed frame in front of the camera; a click on the molecule switches to the next drug.
  const DRUGS = data.drugs || [];
  const drugGroup = new THREE.Group(); drugGroup.visible = false; scene.add(drugGroup);
  const molGroup = new THREE.Group(); drugGroup.add(molGroup);
  const MAXA = Math.max(1, ...DRUGS.map((d) => d.atoms.length)), MAXB = Math.max(1, ...DRUGS.map((d) => d.bonds.length));
  const MOL_S = 0.62;                                   // molecule scale (radius about 1.7 units)
  const LAY = { smiY: 2.55, chemX: -3.3, eX: 3.3, gridY: 0.35, qY: 0.35 };    // the query forms between the two grids   // frame layout, in units at 9.5 from the camera
  const SMI_W = 10.4, SMI_H = 0.6;
  const smiCv = document.createElement("canvas"); smiCv.width = 2048; smiCv.height = 128;
  const smiTex = keep(new THREE.CanvasTexture(smiCv)); smiTex.colorSpace = THREE.SRGBColorSpace; smiTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const smiMat = keep(new THREE.MeshBasicMaterial({ map: smiTex, transparent: true, depthWrite: false, fog: false, opacity: 0, toneMapped: false }));
  const smiPlane = new THREE.Mesh(keep(new THREE.PlaneGeometry(SMI_W, SMI_H)), smiMat); drugGroup.add(smiPlane);
  // atoms (ball) and bonds (stick)
  const atomGlow = new THREE.InstancedBufferAttribute(new Float32Array(MAXA), 1);
  const atomGeo = keep(new THREE.IcosahedronGeometry(1, 3)); atomGeo.setAttribute("aGlow", atomGlow);
  const atomMat = keep(new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.32, metalness: 0, envMapIntensity: 1.1 }));
  atomMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aGlow;\nvarying float vGlow;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = aGlow;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vGlow;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.9,0.94,1.0) * vGlow * 1.8;");
  };
  const atoms = new THREE.InstancedMesh(atomGeo, atomMat, MAXA); atoms.frustumCulled = false; atoms.instanceMatrix.setUsage(THREE.DynamicDrawUsage); molGroup.add(atoms);
  const bondPos = new Float32Array(MAXB * 6), bondGeo = keep(new THREE.BufferGeometry());
  bondGeo.setAttribute("position", new THREE.BufferAttribute(bondPos, 3).setUsage(THREE.DynamicDrawUsage));
  const bondMat = keep(new THREE.LineBasicMaterial({ color: "#566079", transparent: true, opacity: 0, depthWrite: false }));
  const bondLines = new THREE.LineSegments(bondGeo, bondMat); bondLines.frustumCulled = false; molGroup.add(bondLines);
  const NPULSE = 90, pulsePos = new Float32Array(NPULSE * 3), pulseInfo = Array.from({ length: NPULSE }, () => ({ b: 0, t: R(), v: 0.8 + R() * 1.4, dir: R() < 0.5 }));
  const pulseGeo = keep(new THREE.BufferGeometry()); pulseGeo.setAttribute("position", new THREE.BufferAttribute(pulsePos, 3).setUsage(THREE.DynamicDrawUsage));
  const pulseMat = keep(new THREE.PointsMaterial({ color: new THREE.Color(2.4, 2.5, 2.7), size: 0.08, transparent: true, opacity: 0, depthWrite: false }));
  const pulses2 = new THREE.Points(pulseGeo, pulseMat); pulses2.frustumCulled = false; molGroup.add(pulses2);
  // number grids: unlit cells in the drug's own colours (bright = on / large), slate = off / small
  const cellGeo = keep(new RoundedBoxGeometry(1, 1, 0.35, 2, 0.12));
  const gridMat = () => keep(new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false }));
  const makeGrid = (n) => { const m = new THREE.InstancedMesh(cellGeo, gridMat(), n); m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); drugGroup.add(m); for (let i = 0; i < n; i++) m.setColorAt(i, new THREE.Color("#7c8499")); return m; };
  const chemG = makeGrid(256), eG = makeGrid(64), qG = makeGrid(32);
  const ON = new THREE.Color(1.7, 1.75, 1.85), OFF = new THREE.Color("#aab1c2"), cTmp = new THREE.Color();
  const ELEM = { C: ["#d6dae4", 0.17], N: ["#9db0dc", 0.19], O: ["#ffffff", 0.19], S: ["#bfc5d2", 0.23], F: ["#cad7ea", 0.16], Cl: ["#c3cfe2", 0.22], Br: ["#b7c0d0", 0.24], P: ["#c8cdd8", 0.22] };
  const drugState = { i: 0, d: null, charX: [], hop: [], rad: [], fp: new Uint8Array(256), e: new Float32Array(64), q: new Float32Array(32), over: false, phase: -1, targets: {} };
  function setDrug(k) {
    if (!DRUGS.length) return;
    const d = DRUGS[((k % DRUGS.length) + DRUGS.length) % DRUGS.length]; drugState.i = DRUGS.indexOf(d); drugState.d = d;
    // the SMILES on one line, monospace; each character's centre is remembered so every atom starts from its own letter
    const x = smiCv.getContext("2d"); x.clearRect(0, 0, 2048, 128);
    const fs = Math.min(60, Math.floor(1960 / (d.smi.length * 0.6)));
    x.font = `500 ${fs}px 'IBM Plex Mono', monospace`; x.textBaseline = "middle"; x.fillStyle = "#ffffff"; x.shadowColor = "rgba(40,46,64,0.6)"; x.shadowBlur = 8;
    const cw = x.measureText("C").width, x0 = (2048 - cw * d.smi.length) / 2;
    for (let c = 0; c < d.smi.length; c++) x.fillText(d.smi[c], x0 + c * cw, 66);
    smiTex.needsUpdate = true;
    drugState.charX = Array.from({ length: d.smi.length }, (_, c) => ((x0 + (c + 0.5) * cw) / 2048 - 0.5) * SMI_W);
    // hop distance from the most central atom: the GNN rounds spread from it
    const n = d.atoms.length, adj = Array.from({ length: n }, () => []);
    d.bonds.forEach(([a, b]) => { adj[a].push(b); adj[b].push(a); });
    let c0 = 0, best = 1e9; d.pos.forEach((v, i) => { const r = v[0] * v[0] + v[1] * v[1] + v[2] * v[2]; if (r < best) { best = r; c0 = i; } });
    const hop = new Array(n).fill(99); hop[c0] = 0; const q = [c0];
    while (q.length) { const a = q.shift(); adj[a].forEach((b) => { if (hop[b] > hop[a] + 1) { hop[b] = hop[a] + 1; q.push(b); } }); }
    drugState.hop = hop;
    drugState.rad = d.atoms.map((el, i) => { const e = ELEM[el] || ["#d0d4de", 0.2]; cTmp.set(e[0]); atoms.setColorAt(i, cTmp); return e[1]; });
    for (let i = n; i < MAXA; i++) { m4.makeScale(0, 0, 0); atoms.setMatrixAt(i, m4); }
    atoms.count = n; atoms.instanceColor.needsUpdate = true; atoms.instanceMatrix.needsUpdate = true;
    bondGeo.setDrawRange(0, d.bonds.length * 2);
    pulseInfo.forEach((pi) => { pi.b = (R() * d.bonds.length) | 0; });
    // CHEM: the drug's 256-bit fingerprint (Morgan, radius 2, from its SMILES)
    drugState.fp.fill(0); (d.fp || []).forEach((b) => { drugState.fp[b] = 1; });
    for (let i = 0; i < 256; i++) chemG.setColorAt(i, drugState.fp[i] ? ON : OFF);
    chemG.instanceColor.needsUpdate = true;
    // e and the query are learned numbers inside the model; shown here as levels that differ per drug
    for (let i = 0; i < 64; i++) drugState.e[i] = hash2(i * 1.7 + drugState.i * 13, 3.1);
    for (let i = 0; i < 32; i++) drugState.q[i] = hash2(i * 2.3 + drugState.i * 7, 9.7);
    for (let i = 0; i < 64; i++) eG.setColorAt(i, cTmp.copy(OFF).lerp(ON, drugState.e[i]));
    for (let i = 0; i < 32; i++) qG.setColorAt(i, cTmp.copy(OFF).lerp(ON, drugState.q[i]));
    eG.instanceColor.needsUpdate = true; qG.instanceColor.needsUpdate = true;
  }
  setDrug(0);
  smiPlane.visible = false; molGroup.visible = false;          // page 4 shows only CHEM, e and the query (no example drug)
  for (let i = 0; i < 256; i++) chemG.setColorAt(i, hash2(i * 0.73, 5.3) > 0.78 ? ON : OFF);
  chemG.instanceColor.needsUpdate = true;

  // ---------------- the ring
  const RING = new THREE.Vector3(0, 5, -80);
  const ringGroup = new THREE.Group(); ringGroup.position.copy(RING); scene.add(ringGroup);
  const ringMat = keep(new THREE.MeshPhysicalMaterial({ color: "#e2e6ef", map: iceBump.map, bumpMap: iceBump.bump, bumpScale: 0.5, roughness: 0.42, metalness: 0,
    clearcoat: 0.65, clearcoatRoughness: 0.28, sheen: 0.35, sheenColor: new THREE.Color("#eef3ff"), envMapIntensity: 0.9 }));
  // an arc block: annulus sector (inner r0, outer r1, angle a) extruded with a rounded bevel, centred on z = 0
  function arcBlock(r0, r1, a, depth, bev) {
    const sh = new THREE.Shape();
    sh.absarc(0, 0, r1, 0, a, false); sh.lineTo(Math.cos(a) * r0, Math.sin(a) * r0); sh.absarc(0, 0, r0, a, 0, true); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 4, curveSegments: 72, steps: 1 });
    g.translate(0, 0, -depth / 2); g.computeVertexNormals();
    return keep(g);
  }
  const arc = (Math.PI * 2) / 5 - 0.055;
  const ringPieces = studies.map((st, i) => {
    const m = new THREE.Mesh(arcBlock(3.78, 4.82, arc, 0.9, 0.14), ringMat);
    const final = new THREE.Euler(0, 0, i * (Math.PI * 2) / 5 + Math.PI / 2 - arc / 2);
    const from = new THREE.Vector3((R() - 0.5) * 22, (R() - 0.5) * 14, -8 - R() * 14);
    const fromRot = new THREE.Euler(R() * 3, R() * 3, R() * 3);
    ringGroup.add(m);
    const mid = i * (Math.PI * 2) / 5 + Math.PI / 2;
    return { m, final, from, fromRot, st, anchor: new THREE.Vector3(Math.cos(mid) * 5.2, Math.sin(mid) * 5.2, 0) };
  });
  const inner = [], innerSpin = [0, 0];
  const INNER_Z = [-12, -20];                                                      // the inner circles sit deeper: the camera passes each in turn
  [[2.25, 4, 0.25, 1], [1.55, 3, 0.2, 1.35]].forEach(([rad, n, tube, spin], ri) => {
    const gapA = 0.24 / rad, a = (Math.PI * 2) / n - gapA;                         // same 0.24-unit gaps as the outer ring
    const g = arcBlock(rad - tube, rad + tube, a, tube * 1.7, tube * 0.32);
    for (let j = 0; j < n; j++) {
      const m = new THREE.Mesh(g, ringMat); ringGroup.add(m);
      inner.push({ m, ring: ri, j, spin, r0: rad - tube, a, base: j * (Math.PI * 2) / n + ri * 0.5, twist: -(2.5 + R() * 3),     // negative: they spiral in clockwise
        from: new THREE.Vector3((R() - 0.5) * 9, (R() - 0.5) * 7, INNER_Z[ri] - 3 - R() * 6) });
    }
  });
  // light along the ring's inner rim
  // each block carries its own light along its inner edge, so the parts glow while they fly in, as on igloo.inc
  const rimMat = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 3.1, 3.35), transparent: true, opacity: 0, depthWrite: false }));
  const rimMatIn = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 3.1, 3.35), transparent: true, opacity: 0, depthWrite: false }));
  const outerRim = keep(new THREE.TorusGeometry(3.7, 0.1, 8, 72, arc));
  ringPieces.forEach((rp) => { const g = new THREE.Mesh(outerRim, rimMat); g.position.z = 0.2; rp.m.add(g); });
  inner.forEach((it) => {
    const g = new THREE.Mesh(keep(new THREE.TorusGeometry(it.r0 + 0.04, 0.085, 8, 64, it.a)), rimMatIn); g.position.z = 0.16; it.m.add(g);   // same lit inner edge as the outer ring
  });
  // a faint flickering web of lines filling a circle (outer ring, and each inner circle)
  const makeWeb = (seed, n, r0, r1, z, near) => {
    const P = [], rr = rng(seed);
    for (let i = 0; i < n; i++) { const t = rr() * Math.PI * 2, r = r0 + Math.sqrt(rr()) * (r1 - r0); P.push(new THREE.Vector3(Math.cos(t) * r, Math.sin(t) * r, z + (rr() - 0.5) * 0.4)); }
    const seg = [];
    P.forEach((a, i) => {
      P.map((b, j) => [j, a.distanceToSquared(b)]).filter((d) => d[0] !== i).sort((x, y) => x[1] - y[1]).slice(0, 3)
        .forEach(([j, d]) => { if (j > i && d < near) seg.push(a.x, a.y, a.z, P[j].x, P[j].y, P[j].z); });
    });
    const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.Float32BufferAttribute(seg, 3));
    const m = keep(new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false }));
    ringGroup.add(new THREE.LineSegments(g, m)); return m;
  };
  const web = makeWeb(4242, 240, 0.6, 3.55, 0, 0.9);
  const webIn = [makeWeb(4343, 110, 0.35, 1.95, INNER_Z[0], 0.45), makeWeb(4444, 70, 0.25, 1.3, INNER_Z[1], 0.3)];
  const ringLight = new THREE.PointLight("#f2f6ff", 0, 30, 1.5); ringLight.position.z = -14; ringGroup.add(ringLight);
  const core = (() => {
    const N = 2600, pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) { const u = R(), v = R(), w = Math.pow(R(), 1.8) * 1.3; const th = u * Math.PI * 2, ph = Math.acos(2 * v - 1);
      pos.set([Math.sin(ph) * Math.cos(th) * w, Math.sin(ph) * Math.sin(th) * w, Math.cos(ph) * w * 0.6], i * 3); seed[i] = R(); }
    const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    const m = keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uOp: { value: 0 }, uScale: { value: 1 } },
      vertexShader: `attribute float aSeed; uniform float uTime; uniform float uScale; varying float vS;
        void main(){ float a = uTime*(0.4+aSeed*0.8); mat2 r = mat2(cos(a),-sin(a),sin(a),cos(a)); vec3 p = position; p.xy = r*p.xy;
          vec4 mv = modelViewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = (1.5+aSeed*3.0)*uScale/ -mv.z; vS = aSeed; }`,
      fragmentShader: "uniform float uOp; varying float vS; void main(){ float d=length(gl_PointCoord-0.5); if(d>0.5) discard; gl_FragColor=vec4(vec3(2.2),uOp*(0.5+vS*0.5)*smoothstep(0.5,0.0,d)); }",
    }));
    const p = new THREE.Points(g, m); p.position.z = -27; ringGroup.add(p); return m;            // the core waits behind the inner circles
  })();

  // ---------------- three ways in (after the model, before the stage): Predict, Sensitivity map, Results as big floating
  // blocks of glazed ice, each with its page's icon and name; click one to open it
  const VIEWS = new THREE.Vector3(70, 5, -100);
  const viewGroup = new THREE.Group(); viewGroup.position.copy(VIEWS); viewGroup.visible = false; scene.add(viewGroup);
  const VIEW_DEFS = [
    { page: "predict", title: "Predict", sub: ["One drug on one cell line,", "with its explanation"],
      icon: (x) => { x.beginPath(); x.arc(12, 12, 7.5, 0, 7); x.stroke(); x.beginPath(); x.arc(12, 12, 3, 0, 7); x.stroke(); } },
    { page: "map", title: "Sensitivity map", sub: ["One drug on every", "cell line"],
      icon: (x) => { [[4, 4], [9.75, 4], [15.5, 4], [4, 9.75], [9.75, 9.75], [4, 15.5]].forEach(([a, b]) => { x.beginPath(); x.roundRect(a, b, 4.5, 4.5, 1); x.stroke(); }); } },
    { page: "results", title: "Results", sub: ["How well it works,", "study by study"],
      icon: (x) => { x.stroke(new Path2D("M5 19V11M12 19V5M19 19v-6")); } },
  ];
  // each block is a chunk of icy rock, cut like the old study crystals: a lumpy ellipsoid with flat cleave faces
  function iceRock(seed) {
    let g = new THREE.IcosahedronGeometry(1, 5);
    g.deleteAttribute("normal"); g.deleteAttribute("uv"); g = mergeVertices(g);          /* shared vertices: smooth, crack-free */
    const pa = g.attributes.position, rr = rng(seed), v = new THREE.Vector3();
    const planes = Array.from({ length: 8 }, () => { const n = new THREE.Vector3(rr() - 0.5, rr() - 0.5, rr() - 0.5).normalize(); return [n, 0.62 + rr() * 0.22]; });
    planes.push([new THREE.Vector3(0, 0, 1), 0.7]);                                       /* a flat front face for the name */
    for (let k = 0; k < pa.count; k++) {
      v.fromBufferAttribute(pa, k);
      v.multiplyScalar(0.86 + fbm(v.x * 1.7 + v.z * 0.9 + seed, v.y * 1.7 - v.z * 0.6 + seed * 0.3, 4) * 0.34);
      planes.forEach(([n, d]) => { const t = v.dot(n); if (t > d) v.addScaledVector(n, -(t - d) * 0.92); });
      pa.setXYZ(k, v.x * 1.55, v.y * 1.95, v.z * 0.8);
    }
    const uv = new Float32Array(pa.count * 2);
    for (let k = 0; k < pa.count; k++) { uv[k * 2] = (Math.atan2(pa.getZ(k), pa.getX(k)) / (Math.PI * 2) + 0.5) * 3; uv[k * 2 + 1] = pa.getY(k) * 0.8; }
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.computeVertexNormals(); return keep(g);
  }
  const iceMat = keep(new THREE.MeshPhysicalMaterial({ color: "#eef1f7", roughness: 0.2, metalness: 0, transmission: 1, thickness: 2.6, ior: 1.31, clearcoat: 1, clearcoatRoughness: 0.12,
    iridescence: 0.45, iridescenceIOR: 1.3, envMap: envTex, envMapIntensity: 2.0, specularIntensity: 1,
    bumpMap: snowBump.bump, bumpScale: 0.9, attenuationColor: new THREE.Color("#c9d0de"), attenuationDistance: 3.5 }));
  const views = VIEW_DEFS.map((d, i) => {
    const c = document.createElement("canvas"); c.width = 640; c.height = 800;
    const x = c.getContext("2d");
    x.shadowColor = "rgba(24,28,42,0.55)"; x.shadowBlur = 22;                               /* white glowing type, readable on the ice */
    x.save(); x.translate(320 - 132, 120); x.scale(11, 11); x.lineWidth = 1.8; x.lineCap = "round"; x.lineJoin = "round"; x.strokeStyle = "#ffffff"; d.icon(x); x.restore();
    x.fillStyle = "#ffffff"; x.textAlign = "center";
    x.font = `800 ${d.title.length > 10 ? 70 : 84}px 'Bricolage Grotesque', 'Segoe UI', sans-serif`; x.fillText(d.title, 320, 520);
    x.font = "500 34px 'IBM Plex Mono', monospace"; d.sub.forEach((t, k) => x.fillText(t, 320, 600 + k * 46));
    x.font = "500 26px 'IBM Plex Mono', monospace"; x.globalAlpha = 0.85; x.fillText("↳ CLICK TO OPEN", 320, 740);
    const tex = keep(new THREE.CanvasTexture(c)); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    const g = new THREE.Group(); viewGroup.add(g);
    const block = new THREE.Mesh(iceRock(31 + i * 7), iceMat); g.add(block);
    const face = new THREE.Mesh(keep(new THREE.PlaneGeometry(2.72, 3.4)), keep(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })));
    face.position.z = 0.6; g.add(face);
    const rim = new THREE.Mesh(keep(new THREE.TorusGeometry(1, 0.03, 8, 96)), keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.7, 2.95), transparent: true, opacity: 0 })));
    rim.scale.set(1.75, 2.15, 1); rim.position.z = -0.8; g.add(rim);                     // a light behind the block when pointed at
    return { d, g, block, rim, base: new THREE.Vector3((i - 1) * 3.6, 0.7, 0), hover: 0, from: new THREE.Vector3((i - 1) * 9, -9 - i * 2, -6) };
  });
  let overView = -1;

  // ---------------- the stage
  const STAGE = new THREE.Vector3(0, 0, -122);
  const stageGroup = new THREE.Group(); stageGroup.position.copy(STAGE); scene.add(stageGroup);
  plasterBump.map.repeat.set(3, 3); plasterBump.bump.repeat.set(3, 3);
  const plasterMat = keep(new THREE.MeshStandardMaterial({ color: "#aab0c0", map: plasterBump.map, bumpMap: plasterBump.bump, bumpScale: 1.1, roughness: 0.62, metalness: 0 }));
  const floorMat = keep(plasterMat.clone()); floorMat.color.set("#979dae");      // floor a step darker than the pedestal, both darker than the pale sculpture
  {
    const cv = document.createElement("canvas"); cv.width = cv.height = 256; const x = cv.getContext("2d");
    const gr = x.createRadialGradient(128, 128, 0, 128, 128, 128); gr.addColorStop(0, "#fff"); gr.addColorStop(0.55, "#fff"); gr.addColorStop(1, "#000");
    x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
    floorMat.alphaMap = keep(new THREE.CanvasTexture(cv)); floorMat.transparent = true;
  }
  const floor = new THREE.Mesh(keep(new THREE.CircleGeometry(21, 160)), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.012; stageGroup.add(floor);
  const grooveMat = keep(new THREE.MeshStandardMaterial({ color: "#eef1f7", roughness: 0.3, metalness: 0 }));
  const pedestal = new THREE.Mesh(keep(new THREE.CylinderGeometry(3.2, 3.45, 0.55, 96)), plasterMat);
  pedestal.position.y = 0.27; stageGroup.add(pedestal);
  const lineMat = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.25, 1.28, 1.35), transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
  [3.22, 5.2, 7.4, 10.2, 13.6, 17.5].forEach((r, i) => {
    const ring = new THREE.Mesh(keep(new THREE.RingGeometry(r, r + (i === 0 ? 0.05 : 0.035), 160)), lineMat);
    ring.rotation.x = -Math.PI / 2; ring.position.y = i === 0 ? 0.56 : 0.03; stageGroup.add(ring);
    if (i > 0) { const gr = new THREE.Mesh(keep(new THREE.TorusGeometry(r + 0.02, 0.045, 8, 220)), grooveMat); gr.rotation.x = -Math.PI / 2; gr.position.y = 0.012; stageGroup.add(gr); }   // a raised groove
  });
  const halo = new THREE.Mesh(keep(new THREE.TorusGeometry(6.5, 0.06, 10, 160)), keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 4, 4) })));
  halo.rotation.x = Math.PI / 2; halo.position.y = 13; stageGroup.add(halo);
  const stageLight = new THREE.SpotLight("#ffffff", 120, 40, 0.6, 0.6, 1.4); stageLight.position.set(0, 14, 2); stageLight.target.position.set(0, 1, 0);
  stageGroup.add(stageLight); stageGroup.add(stageLight.target);
  // a wall of blurred words around the stage
  const wall = (() => {
    const c = document.createElement("canvas"); c.width = 2048; c.height = 512;
    const x = c.getContext("2d"); x.fillStyle = "#7d8295"; x.fillRect(0, 0, 2048, 512);          // the same blue-grey as the void: the pale stage stands out
    x.filter = "blur(5px)"; x.fillStyle = "rgba(255,255,255,0.32)"; x.font = "500 26px 'IBM Plex Mono', monospace";
    const words = ["PATHDSP-X", "196 PATHWAYS", "1,031 FEATURES", "587,709 PAIRS", "749 DRUGS", "785 CELL LINES", "CCLE", "CTRPv2", "GDSCv1", "GDSCv2", "gCSI", "90 % RANGE", "SHAP", "MODEL B", "TEAM G1589"];
    // tileable: columns fit the width exactly, and every word is also drawn one width to the left, so the wrap has no seam
    for (let r = 0; r < 14; r++) for (let k = 0; k < 9; k++) {
      const w = words[(r * 5 + k * 3) % words.length], px = k * (2048 / 9) + (r % 2) * 90, py = 40 + r * 34;
      x.fillText(w, px, py); x.fillText(w, px - 2048, py);
    }
    const t = keep(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(2, 1);
    const m = new THREE.Mesh(keep(new THREE.CylinderGeometry(24, 24, 22, 96, 1, true)), keep(new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: true })));
    m.position.y = 10; stageGroup.add(m); return m;
  })();

  // particle sculpture
  const NP = 15000;
  const sculpt = (() => {
    const from = new Float32Array(NP * 3), to = new Float32Array(NP * 3), seed = new Float32Array(NP);
    for (let i = 0; i < NP; i++) seed[i] = R();
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.BufferAttribute(to, 3)); g.setAttribute("aFrom", new THREE.BufferAttribute(from, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    const m = keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uMix: { value: 1 }, uTime: { value: 0 }, uScale: { value: 1 }, uDir: { value: new THREE.Vector3(1, 0.3, 0) } },
      vertexShader: `attribute vec3 aFrom; attribute float aSeed; uniform float uMix; uniform float uTime; uniform float uScale; uniform vec3 uDir; varying float vB; varying float vG;
        void main(){ float k = clamp(uMix*1.55 - aSeed*0.55, 0.0, 1.0); k = k*k*(3.0-2.0*k);
          vec3 p = mix(aFrom, position, k); float g = sin(3.14159*k);
          p += uDir*g*(2.2+3.0*aSeed) + vec3(sin(uTime*2.1+aSeed*40.0), cos(uTime*1.7+aSeed*31.0), sin(uTime*1.3+aSeed*23.0))*0.45*g;
          p += vec3(sin(uTime*0.7+aSeed*12.0), sin(uTime*0.9+aSeed*9.0), cos(uTime*0.6+aSeed*7.0))*0.012;
          vec4 mv = modelViewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv;
          gl_PointSize = (1.6 + aSeed*1.6) * uScale / -mv.z; vB = 0.66 + 0.3*fract(aSeed*7.31) + clamp((p.y-1.0)*0.03,0.0,0.1); vG = g; }`,
      fragmentShader: "varying float vB; varying float vG; void main(){ float d=length(gl_PointCoord-0.5); if(d>0.5) discard; vec3 c = mix(vec3(vB*0.86,vB*0.9,vB*0.96), vec3(1.7), vG*0.75); gl_FragColor=vec4(c, smoothstep(0.5,0.25,d)); }",
    }));
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.position.y = 0.6; stageGroup.add(pts);
    return { g, m, pts, from, to };
  })();
  const shapes = buildShapes(data.world, NP, R);

  // ---------------- post-processing: bloom, then a film pass (grain, vignette, a little chromatic split)
  const rt = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.36, 1.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const film = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uFlash: { value: 0 }, uSplit: { value: 0.0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform float uFlash; uniform float uSplit; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
      void main(){ vec2 d = (vUv-0.5); float r2 = dot(d,d);
        vec3 c; c.r = texture2D(tDiffuse, vUv + d*uSplit*4.0*r2*8.0).r; c.g = texture2D(tDiffuse, vUv).g; c.b = texture2D(tDiffuse, vUv - d*uSplit*4.0*r2*8.0).b;
        c *= 1.0 - r2*0.55;
        c += (h(vUv*vec2(1731.0,977.0) + fract(uTime)*91.0) - 0.5) * 0.045;
        c = mix(c, vec3(0.93,0.945,0.96), uFlash);
        gl_FragColor = vec4(c, 1.0); }`,
  });
  composer.addPass(film);

  // ---------------- interaction
  const fwd = new THREE.Vector3();
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(-9, -9), hOc = new THREE.Vector3(), hDir = new THREE.Vector3(), tV = new THREE.Vector3(), lw = new THREE.Vector3();
  let pVel = 0, lastP = 0;
  let hoverTile = -1, hoverCrystal = -1, pointerIn = false, mx = 0, my = 0, spin = 0, spinK = 1;
  const onMove = (e) => {
    const r = canvas.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    mx = e.clientX; my = e.clientY; pointerIn = true;
  };
  const onLeave = () => { pointerIn = false; mouse.set(-9, -9); };
  window.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("pointerleave", onLeave);
  const onClick = () => {
    if (false) { /* page 4 has no clickable example drug */ }
    else if (overView >= 0) ui.onView && ui.onView(views[overView].d.page);
    else if (state.p > 0.805 && state.p < 0.88 && state.overSculpt) ui.onOpen && ui.onOpen(state.shape);
  };
  canvas.addEventListener("click", onClick);

  // ---------------- size
  let liteK = 1, skip = 0;                          // (6 Dec) lite: behind the dashboard the world keeps moving at half size and 30 fps
  const size = () => {
    const w = host.clientWidth || window.innerWidth, h = host.clientHeight || window.innerHeight, r = dpr * liteK;
    renderer.setPixelRatio(r); renderer.setSize(w, h, false); composer.setPixelRatio(r); composer.setSize(w, h);
    camera.aspect = w / h; camera.fov = w / h < 1 ? 55 : 40; camera.updateProjectionMatrix();
    const sc = h * r * 0.5 / Math.tan((camera.fov * Math.PI) / 360);
    snow.uniforms.uScale.value = sc * 0.035; graphNodes.uniforms.uScale.value = sc * 0.012; backGlow.m.uniforms.uScale.value = sc; core.uniforms.uScale.value = sc * 0.02; sculpt.m.uniforms.uScale.value = sc * 0.028;
  };
  const ro = new ResizeObserver(size); ro.observe(host); size();

  // ---------------- per-frame update
  const state = { p: 0, shape: 0, overSculpt: false, scene: -1, hoverText: null };
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3(), proj = new THREE.Vector3();
  let raf = 0, last = performance.now(), time = 0, morphT = 1, morphDur = 2.2, running = true;

  function setShape(i) {
    i = ((i % shapes.length) + shapes.length) % shapes.length;
    if (i === state.shape && morphT >= 1) return;
    const posAttr = sculpt.g.attributes.position, fromAttr = sculpt.g.attributes.aFrom;
    // the current look becomes the start
    const k = morphT;
    for (let j = 0; j < NP * 3; j++) fromAttr.array[j] = k >= 1 ? posAttr.array[j] : lerp(fromAttr.array[j], posAttr.array[j], k);
    posAttr.array.set(shapes[i].pts);
    fromAttr.needsUpdate = posAttr.needsUpdate = true;
    sculpt.m.uniforms.uDir.value.set(state.shape < i ? 1 : -1, 0.25, 0);
    state.shape = i; morphT = 0;
    ui.onShape && ui.onShape(i, shapes[i]);
  }
  sculpt.g.attributes.position.array.set(shapes[0].pts); sculpt.g.attributes.aFrom.array.set(shapes[0].pts);
  sculpt.g.attributes.position.needsUpdate = sculpt.g.attributes.aFrom.needsUpdate = true;

  function project(v) { proj.copy(v).project(camera); return { x: (proj.x * 0.5 + 0.5) * canvas.clientWidth, y: (-proj.y * 0.5 + 0.5) * canvas.clientHeight, on: proj.z < 1 && proj.z > -1 }; }

  function frame(now) {
    raf = running ? requestAnimationFrame(frame) : 0;
    if (liteK < 1 && (skip ^= 1)) return;           // lite: every other frame
    const real = Math.min(0.5, (now - last) / 1000), dt = Math.min(0.05, real); last = now; time += dt;
    const p = state.p;
    pVel += ((p - lastP) / Math.max(real, 1e-3) - pVel) * Math.min(1, real * 8); lastP = p;
    cameraAt(p, camPos, camTgt);
    // a little parallax from the pointer
    const par = pointerIn ? 1 : 0;
    camPos.x += mouse.x * 0.35 * par; camPos.y += mouse.y * 0.2 * par;
    camera.position.copy(camPos); camera.lookAt(camTgt);

    // fog thickens in the flights
    const ab = sstep(seg(p, 0.585, 0.62)) * (p < 0.88 ? 1 : 0);
    terrainFade.value = ab; terrain.visible = ab < 0.999;
    sky.material.uniforms.top.value.lerpColors(skyA[0], skyB[0], ab); sky.material.uniforms.bottom.value.lerpColors(skyA[1], skyB[1], ab);
    scene.fog.color.lerpColors(fogA, fogB, ab); scene.background.copy(scene.fog.color);
    hemi.color.lerpColors(hemiA[0], hemiB[0], ab); hemi.groundColor.lerpColors(hemiA[1], hemiB[1], ab); hemi.intensity = 0.95 - 0.1 * ab;
    renderer.toneMappingExposure = 0.9 - 0.08 * ab;
    clouds.forEach((c) => {
      const cf = ab * (1 - sstep(seg(p, 0.735, 0.75)));
      c.sp.visible = cf > 0.01; if (!c.sp.visible) return;
      c.m.opacity = cf * c.o;
      c.sp.position.set(c.base.x + Math.sin(time * 0.05 * c.v + c.ph) * 4, c.base.y + Math.sin(time * 0.07 * c.v + c.ph) * 0.7, c.base.z);
    });
    scene.fog.density = 0.0085 * (1 - 0.55 * ab) + bump(p, 0.4, 0.46, 0.55, 0.58) * 0.01 + bump(p, 0.73, 0.745, 0.76, 0.79) * 0.03;   // light: the mountains show
    const flash = Math.max(bump(p, 0.735, 0.748, 0.752, 0.77), bump(p, 0.785, 0.798, 0.802, 0.815), bump(p, 0.865, 0.878, 0.882, 0.9));
    film.uniforms.uFlash.value = flash; film.uniforms.uTime.value = time;
    snow.uniforms.uTime.value = time; snow.uniforms.uCam.value.copy(camPos);

    // ---- the cell
    const reveal = sstep(seg(p, 0.13, 0.21)) * (1 - sstep(seg(p, 0.26, 0.3)));
    const explode = seg(p, 0.27, 0.385);
    const gone = sstep(seg(p, 0.4, 0.44));
    const rebuild = seg(p, 0.9, 0.99);
    const cellOn = p < 0.45 || p > 0.885;
    cellGroup.visible = cellOn;
    if (cellOn) {
      // the cell turns slowly; it eases to a stop while a tile is hovered (that pathway stays put) and resumes after
      spinK += ((hoverTile >= 0 && p < 0.12 ? 0 : 1) - spinK) * Math.min(1, dt * 5);
      focusU.value += ((hoverTile >= 0 && p < 0.12 ? 1 : 0) - focusU.value) * Math.min(1, dt * 6);
      spin += dt * 0.085 * spinK;                   // (6 Dec) a little faster
      cellGroup.rotation.y = spin + p * 2.2;
      const nucOp = p > 0.885 ? sstep(seg(p, 0.93, 0.99)) : 1 - sstep(seg(p, 0.115, 0.17));
      nucleus.visible = nucOp > 0.01; nucleus.material.emissiveIntensity = 1.55 * (1 - 0.45 * focusU.value);
      nucleus.scale.setScalar(Math.max(0.001, nucOp));
      fullU.value += ((liteK < 1 ? 1 : 0) - fullU.value) * Math.min(1, dt * 3);
      coreLight.intensity = 1.4 * nucOp * (1 + 0.9 * fullU.value);
      // the bright patch: a slow wandering direction inside the cell (in the cell's own turning frame)
      spotU.value.set(Math.sin(time * 0.31) * Math.cos(time * 0.13), 0.35 + 0.45 * Math.sin(time * 0.21), Math.cos(time * 0.31) * Math.cos(time * 0.13)).normalize();
      coreLight.position.copy(spotU.value).multiplyScalar(1.6 * (1 - fullU.value));   // behind the dashboard the light sits in the middle
      cage.material.opacity = reveal * 0.4;
      graphEdges.opacity = reveal * 0.2; graphNodes.uniforms.uOp.value = reveal; pulses.m.opacity = reveal;
      field.m.opacity = reveal * 0.22; field.pm.opacity = reveal * 0.5;
      // hover on the cell surface
      let hit = -1;
      if (p < 0.12 && pointerIn) {                         // exact ray-sphere test, then the tile whose direction is nearest
        ray.setFromCamera(mouse, camera);
        hOc.subVectors(ray.ray.origin, CELL);
        const hb = hOc.dot(ray.ray.direction), hc2 = hOc.lengthSq() - (RAD * 1.08) * (RAD * 1.08), disc = hb * hb - hc2;
        if (disc > 0) {
          const t = -hb - Math.sqrt(disc);
          if (t > 0) {
            hDir.copy(ray.ray.direction).multiplyScalar(t).add(hOc).applyAxisAngle(Y, -cellGroup.rotation.y).normalize();
            let best = -2; for (let i = 0; i < NF; i++) { const d = nrm[i].dot(hDir); if (d > best) { best = d; hit = i; } }
          }
        }
      }
      if (hit !== hoverTile) {
        hoverTile = hit; lift.fill(0);
        linkTotal = 0; linked = [];
        if (hit >= 0) {
          const all = linksOf(hit); linkTotal = all.length;
          tV.copy(camera.position).sub(CELL).normalize();
          linked = all.filter((f) => lw.copy(nrm[f]).applyAxisAngle(Y, cellGroup.rotation.y).dot(tV) > 0.25)
            .sort((a, b) => nrm[b].dot(nrm[hit]) - nrm[a].dot(nrm[hit])).slice(0, 7);   // the nearest ones: one place on the cell
        }
        if (hit >= 0) { lift[hit] = 1; linked.forEach((f) => { lift[f] = 0.85; }); ui.tick && ui.tick(); }
      }
      qInv.setFromAxisAngle(Y, -cellGroup.rotation.y);
      for (let i = 0; i < NF; i++) {
        popT[i] = lift[i];
        pop[i] += (popT[i] - pop[i]) * Math.min(1, dt * 9);
        // where it is
        const k = sstep(clamp01((explode - delay[i] * 0.55) / 0.45));
        const kb = sstep(clamp01((rebuild - delay[i] * 0.5) / 0.5));
        if (p > 0.885) {
          tPos.lerpVectors(scat[i], sph[i], kb); tQ.copy(sq[i]); tScale.setScalar(Math.max(0.001, kb));
        } else {
          tPos.copy(sph[i]).addScaledVector(nrm[i], pop[i] * 0.95);
          if (k > 0) {
            // slab positions live in world space: bring them into the rotating cell group
            tLocal.copy(slab[i]).sub(CELL).applyQuaternion(qInv);
            tPos.lerp(tLocal, k).addScaledVector(sph[i], Math.sin(Math.PI * k) * 0.5);
            tmpQ.copy(slq[i]).premultiply(qInv);
            tQ.slerpQuaternions(sq[i], tmpQ, k);
          } else tQ.copy(sq[i]);
          const r = lerp(1, 0.2, reveal), s = k > 0 ? lerp(r, 0.74, k) : r;
          tScale.setScalar(Math.max(0.001, s * (1 - gone)));
        }
        m4.compose(tPos, tQ, tScale); tiles.setMatrixAt(i, m4);
        glowAttr.array[i] = p > 0.885 ? 0 : pop[i];
        sparkAttr.array[i] = p > 0.885 ? 0 : (k > 0.98 && hash2(i, 3) > 0.93 ? 0.35 : 0);
      }
      tiles.instanceMatrix.needsUpdate = true; glowAttr.needsUpdate = true; sparkAttr.needsUpdate = true;
      // light behind the lifted tiles (hovered one and its linked pathways)
      let ng = 0;
      if (hoverTile >= 0 && p < 0.12) [hoverTile, ...linked].forEach((f) => {
        if (ng >= backGlow.N) return;
        const b = sph[f]; backGlow.pos[ng * 3] = b.x * 0.985; backGlow.pos[ng * 3 + 1] = b.y * 0.985; backGlow.pos[ng * 3 + 2] = b.z * 0.985;
        backGlow.a[ng] = Math.min(1, pop[f] * 1.3) * (f === hoverTile ? 1 : 0.8); ng++;
      });
      backGlow.g.setDrawRange(0, ng);
      if (ng) { backGlow.g.attributes.position.needsUpdate = true; backGlow.g.attributes.aA.needsUpdate = true; }
      // pulses along graph links
      if (reveal > 0.01) {
        for (let j = 0; j < pulses.N; j++) {
          const it = pulses.info[j]; it.t += dt * it.v;
          if (it.t > 1) { it.t = 0; it.e = (R() * G.edges.length) | 0; }
          const e = G.edges[it.e], a = gpos[e[0]], b = gpos[e[1]];
          pulses.pos[j * 3] = lerp(a.x, b.x, it.t); pulses.pos[j * 3 + 1] = lerp(a.y, b.y, it.t); pulses.pos[j * 3 + 2] = lerp(a.z, b.z, it.t);
        }
        pulses.g.attributes.position.needsUpdate = true;
      }
    }

    // ---- crystals
    const flyOn = p > 0.405 && p < 0.62;
    let hc = -1;
    if (flyOn && pointerIn) { ray.setFromCamera(mouse, camera); const hits = ray.intersectObjects(crystals.map((c) => c.mesh), false); if (hits[0]) hc = crystals.findIndex((c) => c.mesh === hits[0].object); }
    if (hc !== hoverCrystal) { hoverCrystal = hc; if (hc >= 0) ui.tick && ui.tick(1.4); canvas.style.cursor = hc >= 0 ? "pointer" : ""; }
    // ---- the drug's inputs to Model B: the CHEM fingerprint (256 bits) and the GNN embedding e (64) combine into the
    // 32-number drug query, which flies on into the attention over the 196 pathways (the ring)
    const drugOn = p > 0.41 && p < 0.6 && DRUGS.length;
    drugGroup.visible = !!drugOn;
    drugState.phase = -1;
    if (drugOn) {
      fwd.subVectors(camTgt, camPos).normalize();
      drugGroup.position.copy(camPos).addScaledVector(fwd, 9.5);
      drugGroup.quaternion.copy(camera.quaternion);
      const show = sstep(seg(p, 0.415, 0.435)) * (1 - sstep(seg(p, 0.588, 0.6)));
      const fpK = seg(p, 0.43, 0.47);                                       // the fingerprint is written row by row
      const eK = sstep(seg(p, 0.46, 0.5));                                  // e appears
      const qk = sstep(seg(p, 0.52, 0.56));                                 // CHEM + e fold into the query
      const away = sstep(seg(p, 0.575, 0.598));                             // the query flies on to the attention
      drugState.phase = p < 0.46 ? 0 : p < 0.52 ? 1 : 2;
      const put = (g, i, x, y, s) => { tPos.set(x, y, 0); tScale.set(s, s, s); m4.compose(tPos, tQ.identity(), tScale); g.setMatrixAt(i, m4); };
      const QW = 0.17, qx = (k) => (k - 15.5) * QW;
      const pulse = 0.5 + 0.5 * Math.sin(time * 3);
      for (let i = 0; i < 256; i++) {
        const cx = LAY.chemX + ((i % 16) - 7.5) * 0.17, cy = LAY.gridY + (7.5 - Math.floor(i / 16)) * 0.17;
        const born = sstep(clamp01((fpK * 1.15 - i / 256) * 6));
        const t = sstep(clamp01((qk * 1.3 - (i % 16) / 40)));              // columns leave one after another
        put(chemG, i, lerp(cx, qx(i % 32), t), lerp(cy, LAY.qY, t), 0.14 * born * (1 - t * 0.7));
      }
      for (let i = 0; i < 64; i++) {
        const cx = LAY.eX + ((i % 8) - 3.5) * 0.34, cy = LAY.gridY + (3.5 - Math.floor(i / 8)) * 0.34;
        const born = sstep(clamp01((eK * 1.2 - (i % 8) / 10)));
        const t = sstep(clamp01((qk * 1.3 - (7 - (i % 8)) / 20)));
        put(eG, i, lerp(cx, qx(i % 32), t), lerp(cy, LAY.qY, t), 0.28 * born * (1 - t * 0.7));
      }
      for (let i = 0; i < 32; i++) {
        tPos.set(qx(i), LAY.qY, lerp(0, -16, away));   /* away from the camera, into the ring */ const h = 0.25 + 0.55 * drugState.q[i];
        tScale.set(0.14, h * (1 + 0.15 * pulse * (1 - away)), 0.14).multiplyScalar(Math.max(0.0001, qk));
        m4.compose(tPos, tQ.identity(), tScale); qG.setMatrixAt(i, m4);
      }
      chemG.instanceMatrix.needsUpdate = true; eG.instanceMatrix.needsUpdate = true; qG.instanceMatrix.needsUpdate = true;
      chemG.material.opacity = show * (1 - sstep(seg(p, 0.55, 0.565))); eG.material.opacity = show * (1 - sstep(seg(p, 0.55, 0.565)));
      qG.material.opacity = show * qk * (1 - away);
    }

    // ---- ring
    const ringOn = p > 0.597 && p < 0.755;                                  // after the drug query has formed and flown on
    ringGroup.visible = ringOn;
    if (ringOn) {
      const a = seg(p, 0.6, 0.68);
      ringPieces.forEach((rp, i) => {
        const k = sstep(clamp01((a - i * 0.08) / 0.6));
        rp.m.position.lerpVectors(rp.from, new THREE.Vector3(0, 0, 0), k);
        rp.m.rotation.set(lerp(rp.fromRot.x, rp.final.x, k), lerp(rp.fromRot.y, rp.final.y, k), lerp(rp.fromRot.z, rp.final.z, k));
      });
      // inner circles assemble once the camera is inside the outer ring, spinning clockwise, faster while you scroll
      const kRing = [sstep(seg(p, 0.692, 0.715)), sstep(seg(p, 0.699, 0.721))], speed = Math.min(14, Math.abs(pVel) * 70);
      innerSpin.forEach((_, r) => { innerSpin[r] -= dt * inner.find((x) => x.ring === r).spin * (0.15 + speed + (1 - kRing[r]) * 3); });
      inner.forEach((it) => {
        const k = sstep(clamp01((kRing[it.ring] - it.j * 0.06) / 0.82));
        it.m.position.set(lerp(it.from.x, 0, k), lerp(it.from.y, 0, k), lerp(it.from.z, INNER_Z[it.ring], k));
        it.m.rotation.set(0, 0, it.base + innerSpin[it.ring] + (1 - k) * it.twist);
        it.m.visible = kRing[it.ring] > 0.001;
      });
      const lit = sstep(seg(p, 0.64, 0.69));
      rimMat.opacity = 0.35 + 0.65 * lit; rimMatIn.opacity = 0.3 + 0.7 * Math.max(kRing[0], kRing[1]); ringLight.intensity = lit * 6;
      web.opacity = lit * (0.22 + 0.1 * Math.sin(time * 6.3) * Math.sin(time * 2.1));
      webIn.forEach((w, r) => { w.opacity = kRing[r] * (0.24 + 0.1 * Math.sin(time * 5.1 + r * 2) * Math.sin(time * 1.7 + r)); });
      core.uniforms.uOp.value = 0.25 + lit * 0.6; core.uniforms.uTime.value = time;
      ringGroup.rotation.z = time * 0.04;
    }

    // ---- stage
    // ---- three ways in
    const viewsOn = p > 0.745 && p < 0.805;
    viewGroup.visible = viewsOn;
    overView = -1;
    if (viewsOn) {
      if (pointerIn && p > 0.765 && p < 0.795) {
        ray.setFromCamera(mouse, camera);
        const hits = ray.intersectObjects(views.map((v) => v.block), false);
        if (hits.length) overView = views.findIndex((v) => v.block === hits[0].object);
      }
      views.forEach((v, i) => {
        const k = sstep(clamp01((seg(p, 0.752, 0.772) - i * 0.12) / 0.76));             // they rise in one after another
        v.hover += ((i === overView ? 1 : 0) - v.hover) * Math.min(1, real * 8);
        v.g.position.lerpVectors(v.from, v.base, k);
        v.g.position.y += Math.sin(time * 0.8 + i * 2.1) * 0.12 * k;
        v.g.position.z += v.hover * 0.6;
        const tx = pointerIn ? mouse.y : 0, ty = pointerIn ? mouse.x : 0;                // a gentle turn towards the pointer
        v.g.rotation.set((1 - k) * -1.2 - tx * 0.08 * k, (1 - k) * (i - 1) * 0.9 + ty * 0.12 * k, 0);
        v.g.scale.setScalar(lerp(0.6, 1, k) * (1 + v.hover * 0.05));
        v.rim.material.opacity = v.hover * 0.9;
      });
      canvas.style.cursor = overView >= 0 ? "pointer" : canvas.style.cursor;
    }

    const stageOn = p > 0.795 && p < 0.885;
    stageGroup.visible = stageOn;
    state.overSculpt = false;
    if (!stageOn && (state.shape !== 0 || morphT < 1)) {                 /* away from the stage: go back to Team, so 07/07 always opens on Team */
      sculpt.g.attributes.position.array.set(shapes[0].pts); sculpt.g.attributes.aFrom.array.set(shapes[0].pts);
      sculpt.g.attributes.position.needsUpdate = sculpt.g.attributes.aFrom.needsUpdate = true;
      state.shape = 0; morphT = 1;
    }
    if (stageOn) {
      if (morphT < 1) { morphT = Math.min(1, morphT + real / morphDur); }
      sculpt.m.uniforms.uMix.value = morphT; sculpt.m.uniforms.uTime.value = time;
      sculpt.pts.rotation.y = Math.sin(time * 0.25) * 0.5;
      if (pointerIn) { ray.setFromCamera(mouse, camera); const c = STAGE.clone().add(new THREE.Vector3(0, 3.2, 0)); state.overSculpt = ray.ray.distanceSqToPoint(c) < 7.5; }
      canvas.style.cursor = state.overSculpt ? "pointer" : (hoverCrystal >= 0 ? "pointer" : "");
    }

    // ---- labels (screen positions for the overlay)
    const L = [], links = [];
    if (cellOn && p < 0.12 && hoverTile >= 0) {
      const w = sph[hoverTile].clone().addScaledVector(nrm[hoverTile], 0.12 + pop[hoverTile] * 0.95).applyAxisAngle(Y, cellGroup.rotation.y).add(CELL);
      const s = project(w); L.push({ id: "tile", x: s.x, y: s.y, dx: 70, dy: -95, kind: "tile", i: hoverTile, n: linked.length, of: linkTotal });
      // the linked tiles that face the camera: a thin line from the hovered tile and a small name
      tV.copy(camPos).sub(CELL).normalize();
      linked.forEach((f, k) => {
        lw.copy(sph[f]).addScaledVector(nrm[f], 0.12 + pop[f] * 0.95).applyAxisAngle(Y, cellGroup.rotation.y);
        const facing = lw.clone().normalize().dot(tV);
        if (facing < 0.05) return;
        const sp = project(lw.add(CELL)), op = Math.min(1, pop[f] * 1.4) * Math.min(1, (facing - 0.05) / 0.15);
        if (nrm[f].dot(nrm[hoverTile]) > 0.77) links.push({ x1: s.x, y1: s.y, x2: sp.x, y2: sp.y, op });   // a line only to near ones; far ones just lift and show their name
        L.push({ id: "lk" + k, x: sp.x, y: sp.y, dx: sp.x >= s.x ? 34 : -34, dy: 0, kind: "link", i: f, op });
      });
    }
    if (explode > 0.75 && gone < 0.5) centers.forEach((c, i) => { const s = project(c.top); L.push({ id: "blk" + i, x: s.x, y: s.y, dx: 12, dy: -34, kind: "block", i, op: sstep((explode - 0.75) / 0.25) * (1 - gone) }); });
    if (drugState.phase >= 0) {
      // tags anchored to each part (drugGroup space -> screen), each only while its part is on stage
      const at = (x, y) => project(tV.set(x, y, 0).applyQuaternion(drugGroup.quaternion).add(drugGroup.position));
      const fin = sstep(seg(p, 0.425, 0.44)) * (1 - sstep(seg(p, 0.585, 0.597)));
      if (p < 0.55) { const s = at(LAY.chemX, LAY.gridY + 1.45); L.push({ id: "dchem", x: s.x, y: s.y, dx: 30, dy: -34, kind: "dchem", i: 0, op: fin * sstep(seg(p, 0.43, 0.445)) * (1 - sstep(seg(p, 0.53, 0.55))) }); }
      if (p > 0.46 && p < 0.55) { const s = at(LAY.eX, LAY.gridY + 1.45); L.push({ id: "de", x: s.x, y: s.y, dx: -30, dy: -34, kind: "de", i: 0, op: fin * sstep(seg(p, 0.46, 0.48)) * (1 - sstep(seg(p, 0.53, 0.55))) }); }
      if (p > 0.53) { const s = at(2.4, LAY.qY + 0.6); L.push({ id: "dq", x: s.x, y: s.y, dx: 60, dy: -70, kind: "dq", i: 0, op: fin * sstep(seg(p, 0.535, 0.55)) }); }
    }
    if (ringOn) {
      const a = seg(p, 0.6, 0.67), b = bump(p, 0.6, 0.62, 0.685, 0.697);
      if (b > 0) ringPieces.forEach((rp, i) => { const s = project(rp.anchor.clone().add(RING)); L.push({ id: "rg" + i, x: s.x, y: s.y, dx: rp.anchor.x > 0 || rp.anchor.y < -1 ? 50 : -50, dy: rp.anchor.y > 0 ? -26 : 18, kind: "ring", i, op: b * a }); });
      const m = bump(p, 0.72, 0.728, 0.74, 0.747);
      if (m > 0) { const s = project(RING.clone().add(new THREE.Vector3(0, -0.2, -27))); L.push({ id: "core", x: s.x, y: s.y, dx: 120, dy: 90, kind: "core", op: m }); }
    }
    ui.onFrame && ui.onFrame({ p, labels: L, links, stage: stageOn && p > 0.845 && p < 0.875, flash });

    composer.render(dt);
  }
  raf = requestAnimationFrame(frame);

  let paused = false;                               // a view panel covers the world: stop drawing
  const vis = () => { running = !document.hidden && !paused; if (running && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  document.addEventListener("visibilitychange", vis);

  return {
    blocks: centers, studies, shapes,
    setProgress(p) { state.p = p; },
    setPaused(v) { paused = !!v; vis(); },
    setLite(v) { const k = v ? 0.5 : 1; if (k !== liteK) { liteK = k; size(); } },
    setShape(i) { setShape(i); },
    get shape() { return state.shape; },
    destroy() {
      running = false; cancelAnimationFrame(raf);
      ro.disconnect(); window.removeEventListener("pointermove", onMove); document.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", vis); canvas.removeEventListener("click", onClick);
      disposables.forEach((d) => d.dispose && d.dispose());
      envTex.dispose(); pmrem.dispose(); composer.dispose && composer.dispose(); rt.dispose(); renderer.dispose();
      canvas.remove();
    },
  };
}

// ------------------------------------------------------------------ particle shapes for the stage (real data where there is data)
function buildShapes(world, N, R) {
  const out = [];
  // 1. the team logo (G1589: five arcs for the five studies, five nodes between them), for Team
  {
    const c = document.createElement("canvas"); c.width = 400; c.height = 400;
    const x = c.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, 400, 400);
    x.strokeStyle = "#fff"; x.fillStyle = "#fff"; x.lineWidth = 20; x.lineCap = "round";
    for (let k = 0; k < 5; k++) {
      const cdeg = -90 + k * 72, a0 = ((cdeg + 10) * Math.PI) / 180, a1 = ((cdeg + 62) * Math.PI) / 180;
      x.beginPath(); x.arc(200, 200, 168, a0, a1); x.stroke();
      x.beginPath(); x.arc(200 + 168 * Math.cos((cdeg * Math.PI) / 180), 200 + 168 * Math.sin((cdeg * Math.PI) / 180), 11, 0, Math.PI * 2); x.fill();
    }
    x.font = "800 90px 'Bricolage Grotesque', 'Arial Black', sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("G1589", 200, 206);
    const d = x.getImageData(0, 0, 400, 400).data, on = [];
    for (let yy = 0; yy < 400; yy += 2) for (let xx = 0; xx < 400; xx += 2) if (d[(yy * 400 + xx) * 4] > 128) on.push([xx, yy]);
    const pts = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const q = on[(R() * on.length) | 0] || [200, 200]; pts.set([(q[0] - 200) / 72 + (R() - 0.5) * 0.02, (200 - q[1]) / 72 + 3.4, (R() - 0.5) * 0.35], i * 3); }
    out.push({ key: "team", label: "Team G1589", page: null, caption: "Team G1589 · CSM, NGIT", pts });
  }
  // GitHub: a git history as a sculpture (commits on the main line, a branch that splits off and merges back)
  // GitHub: Octocat silhouette inside a circular ring
  // GitHub: Octocat silhouette inside a circular ring
  {
    const c = document.createElement("canvas"); c.width = 400; c.height = 400;
    const x = c.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, 400, 400);
    x.strokeStyle = "#fff"; x.lineWidth = 32;
    x.beginPath(); x.arc(200, 200, 158, 0, Math.PI * 2); x.stroke();                                    // outer ring
    x.fillStyle = "#fff";
    x.beginPath();
    x.moveTo(200, 114);
    x.bezierCurveTo(215, 114, 228, 116, 238, 120);                                                      // right forehead
    x.bezierCurveTo(252, 109, 265, 103, 274, 104);                                                      // right ear inner
    x.quadraticCurveTo(279, 104, 280, 110);                                                             // right ear tip
    x.bezierCurveTo(284, 123, 285, 136, 283, 148);                                                      // right ear outer
    x.bezierCurveTo(294, 162, 298, 178, 298, 196);                                                      // right cheek upper
    x.bezierCurveTo(298, 238, 272, 264, 229, 269);                                                      // right cheek lower
    x.bezierCurveTo(235, 278, 238, 290, 238, 304);                                                      // right torso
    x.lineTo(238, 358); x.lineTo(162, 358); x.lineTo(162, 312);                                         // base into ring
    x.bezierCurveTo(152, 313, 142, 314, 132, 312);                                                      // tail lower trough
    x.bezierCurveTo(116, 308, 111, 282, 92, 267);                                                       // tail lower sweep
    x.bezierCurveTo(86, 263, 88, 259, 95, 260);                                                         // tail tip
    x.bezierCurveTo(114, 263, 120, 289, 134, 293);                                                      // tail upper sweep
    x.bezierCurveTo(145, 296, 155, 294, 163, 292);                                                      // tail join torso
    x.bezierCurveTo(164, 283, 167, 275, 171, 269);                                                      // left torso upper
    x.bezierCurveTo(128, 264, 102, 238, 102, 196);                                                      // left cheek lower
    x.bezierCurveTo(102, 178, 106, 162, 117, 148);                                                      // left cheek upper
    x.bezierCurveTo(115, 136, 116, 123, 120, 110);                                                      // left ear outer
    x.quadraticCurveTo(121, 104, 126, 104);                                                             // left ear tip
    x.bezierCurveTo(135, 103, 148, 109, 162, 120);                                                      // left ear inner
    x.bezierCurveTo(172, 116, 185, 114, 200, 114);                                                      // left forehead
    x.closePath(); x.fill();
    const d = x.getImageData(0, 0, 400, 400).data, on = [];
    for (let yy = 0; yy < 400; yy++) for (let xx = 0; xx < 400; xx++) if (d[(yy * 400 + xx) * 4] > 128) on.push([xx, yy]);
    const pts = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const q = on[(R() * on.length) | 0] || [200, 200]; pts.set([(q[0] - 200) / 72 + (R() - 0.5) * 0.015, (200 - q[1]) / 72 + 3.4, (R() - 0.5) * 0.35], i * 3); }
    out.push({ key: "github", label: "GitHub", page: null, url: "https://github.com/Harsha-21-hub/PathDSP-X", caption: "Code, data, trained models and their history: github.com/Harsha-21-hub/PathDSP-X", pts });
  }
  return out;
}
