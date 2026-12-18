// Predict: "watch the model think". A short 3-D sequence built from this prediction's own data:
//   the drug's molecule (a real 3-D conformer), the cell line, the 196-pathway graph lighting up by the model's
//   attention for this pair (or by SHAP for models without the graph), the network's layers, then the answer.
import * as THREE from "../vendor/three.module.min.js";
import { EffectComposer } from "../vendor/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "../vendor/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "../vendor/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "../vendor/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "../vendor/jsm/environments/RoomEnvironment.js";
import { reduced } from "./ui.js";

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const seg = (t, a, b) => clamp01((t - a) / (b - a));
const sstep = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

let molCache = null, graphCache = null;
export async function loadAssets() {
  if (!graphCache) graphCache = fetch("data/graph.json").then((r) => r.json());
  if (!molCache) molCache = fetch("data/molecules.json").then((r) => r.json()).catch(() => null);
  return Promise.all([graphCache, molCache]);
}
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export function findMolecule(mols, drug) {
  if (!mols) return null;
  const id = mols.by_id[drug] ? drug : mols.by_name[norm(drug)] || mols.by_name[norm(String(drug).replace(/\(.*\)/, ""))];
  return id ? mols.by_id[id] : null;
}

// Timeline (seconds)
export const STEPS = [
  { t: 0.0, key: "drug", text: "The drug: its molecule becomes a 256-bit fingerprint and the pathways its targets touch." },
  { t: 1.1, key: "cell", text: "The cell line: expression, mutation and copy number become scores for 196 cancer pathways." },
  { t: 2.2, key: "pass", text: "Messages pass along the 3,342 links between pathways that share genes." },
  { t: 3.3, key: "attend", text: "" },
  { t: 4.6, key: "net", text: "The PathDSP network (1,000 → 800 → 500 → 100 → 1) turns it all into one number." },
  { t: 5.8, key: "done", text: "" },
];
const END = 6.4;

export function createThink(host, opt) {
  const { graph, mol, weights, kind, arch, onStep, onLabels } = opt;
  const graphModel = !!(arch && arch.graph);
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" }); } catch (e) { return null; }
  if (!renderer.getContext()) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
  const canvas = renderer.domElement;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "The model at work: the drug molecule, the pathway graph lighting up, and the network's layers");
  host.append(canvas);
  const BG = new THREE.Color("#a9afb9");
  const scene = new THREE.Scene(); scene.background = BG; scene.fog = new THREE.FogExp2(BG, 0.022);
  const camera = new THREE.PerspectiveCamera(36, 2, 0.1, 200);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env; scene.environmentIntensity = 0.5;
  scene.add(new THREE.HemisphereLight("#eef2f7", "#6c737e", 0.8));
  const key = new THREE.DirectionalLight("#ffffff", 1.3); key.position.set(-6, 9, 8); scene.add(key);
  const keep = []; const K = (o) => { keep.push(o); return o; };
  const R = rng(7);

  // ---------- the molecule (left)
  const molGroup = new THREE.Group(); molGroup.position.set(-7.2, 0.2, 0); scene.add(molGroup);
  let atomMesh = null, bondMesh = null, nAtoms = 0;
  if (mol) {
    const n = mol.atoms.length / 2; nAtoms = n;
    const P = []; for (let i = 0; i < n; i++) P.push(new THREE.Vector3(mol.pos[i * 3], mol.pos[i * 3 + 1], mol.pos[i * 3 + 2]));
    let rad = 0; P.forEach((v) => { rad = Math.max(rad, v.length()); });
    const s = 2.9 / Math.max(rad, 1); P.forEach((v) => v.multiplyScalar(s));
    const el = (i) => mol.atoms.slice(i * 2, i * 2 + 2).trim();
    const shade = { C: "#c8cdd5", N: "#eef3ff", O: "#ffffff", S: "#e9e3cf", F: "#e5f2ea", Cl: "#e5f2ea", Br: "#ead8d0", P: "#f0e3d6" };
    atomMesh = new THREE.InstancedMesh(K(new THREE.SphereGeometry(1, 20, 14)), K(new THREE.MeshPhysicalMaterial({ roughness: 0.25, clearcoat: 0.6, color: "#ffffff" })), n);
    const m4 = new THREE.Matrix4(), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const r = (el(i) === "C" ? 0.19 : 0.24) * Math.min(1.2, s);
      m4.compose(P[i], new THREE.Quaternion(), new THREE.Vector3(r, r, r)); atomMesh.setMatrixAt(i, m4);
      atomMesh.setColorAt(i, c.set(shade[el(i)] || "#dfe3ea"));
    }
    molGroup.add(atomMesh);
    const nb = mol.bonds.length / 3;
    bondMesh = new THREE.InstancedMesh(K(new THREE.CylinderGeometry(1, 1, 1, 10)), K(new THREE.MeshStandardMaterial({ color: "#e6eaf0", roughness: 0.5 })), nb);
    const up = new THREE.Vector3(0, 1, 0);
    for (let k = 0; k < nb; k++) {
      const a = P[mol.bonds[k * 3]], b = P[mol.bonds[k * 3 + 1]];
      const mid = a.clone().add(b).multiplyScalar(0.5), dir = b.clone().sub(a), len = dir.length();
      const q = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());
      const w = 0.06 * Math.min(1.2, s) * (mol.bonds[k * 3 + 2] >= 4 ? 1.5 : 1);
      m4.compose(mid, q, new THREE.Vector3(w, len, w)); bondMesh.setMatrixAt(k, m4);
    }
    molGroup.add(bondMesh);
  } else {
    // no molecule on file: a fingerprint grid stands in (256 bits)
    const g = new THREE.InstancedMesh(K(new THREE.BoxGeometry(0.16, 0.16, 0.16)), K(new THREE.MeshStandardMaterial({ color: "#dfe3ea" })), 256);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 256; i++) { m4.makeTranslation(((i % 16) - 7.5) * 0.22, (Math.floor(i / 16) - 7.5) * 0.22, 0); g.setMatrixAt(i, m4); }
    molGroup.add(g); atomMesh = g;
  }

  // ---------- the cell and its pathway graph (centre)
  const cellGroup = new THREE.Group(); scene.add(cellGroup);
  const shell = new THREE.Mesh(K(new THREE.SphereGeometry(3.3, 64, 40)), K(new THREE.MeshPhysicalMaterial({ color: "#e9edf2", roughness: 0.35, transmission: 0.85, thickness: 0.6, ior: 1.25, transparent: true, opacity: 0, depthWrite: false })));
  cellGroup.add(shell);
  let gmax = 0; graph.nodes.forEach((n) => { gmax = Math.max(gmax, Math.hypot(n.p[0], n.p[1], n.p[2])); });
  const gs = 2.8 / gmax;
  const GP = graph.nodes.map((n) => new THREE.Vector3(n.p[0] * gs, n.p[1] * gs, n.p[2] * gs));
  const idOf = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const W = new Float32Array(graph.nodes.length);
  if (weights) Object.entries(weights).forEach(([k, v]) => { const i = idOf.get(k); if (i !== undefined) W[i] = v; });
  const nodeGeo = K(new THREE.BufferGeometry());
  const npos = new Float32Array(GP.length * 3); GP.forEach((v, i) => npos.set([v.x, v.y, v.z], i * 3));
  nodeGeo.setAttribute("position", new THREE.BufferAttribute(npos, 3));
  nodeGeo.setAttribute("aW", new THREE.BufferAttribute(W, 1));
  const nodeMat = K(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uOn: { value: 0 }, uAtt: { value: 0 }, uScale: { value: 1 }, uTime: { value: 0 } },
    vertexShader: `attribute float aW; uniform float uOn; uniform float uAtt; uniform float uScale; uniform float uTime; varying float vI;
      void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv;
        float w = mix(0.0, aW, uAtt); float s = mix(0.7, 0.5 + 3.2*w, uAtt);
        gl_PointSize = s*uScale/ -mv.z * (1.0 + 0.08*sin(uTime*3.0 + position.x*4.0));
        vI = uOn * mix(0.42, 0.14 + 2.2*w*w, uAtt); }`,
    fragmentShader: "varying float vI; void main(){ float d=length(gl_PointCoord-0.5); if(d>0.5) discard; gl_FragColor = vec4(vec3(1.0)*vI*0.95, smoothstep(0.5,0.05,d)*min(1.0,vI)); }",
  }));
  cellGroup.add(new THREE.Points(nodeGeo, nodeMat));
  const epos = new Float32Array(graph.edges.length * 6);
  graph.edges.forEach((e, i) => { const a = GP[e[0]], b = GP[e[1]]; epos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6); });
  const edgeGeo = K(new THREE.BufferGeometry()); edgeGeo.setAttribute("position", new THREE.BufferAttribute(epos, 3));
  const edgeMat = K(new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  cellGroup.add(new THREE.LineSegments(edgeGeo, edgeMat));
  const NP = 320, ppos = new Float32Array(NP * 3), pinfo = [];
  for (let i = 0; i < NP; i++) pinfo.push({ e: (R() * graph.edges.length) | 0, t: R(), v: 0.5 + R() });
  const pGeo = K(new THREE.BufferGeometry()); pGeo.setAttribute("position", new THREE.BufferAttribute(ppos, 3));
  const pMat = K(new THREE.PointsMaterial({ color: new THREE.Color(2.4, 2.4, 2.4), size: 0.09, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  const pPts = new THREE.Points(pGeo, pMat); pPts.frustumCulled = false; cellGroup.add(pPts);
  const top = [...W.keys()].sort((a, b) => W[b] - W[a]).slice(0, 5).filter((i) => W[i] > 0);

  // ---------- flow: drug -> cell, cell -> network
  function stream(from, to, n, lift) {
    const pos = new Float32Array(n * 3), seeds = new Float32Array(n);
    for (let i = 0; i < n; i++) seeds[i] = R();
    const g = K(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const m = K(new THREE.PointsMaterial({ color: new THREE.Color(2.2, 2.2, 2.2), size: 0.07, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    const p = new THREE.Points(g, m); p.frustumCulled = false; scene.add(p);
    const a = from.clone(), b = to.clone(), c = a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, lift, 0));
    return { m, update(time) { for (let i = 0; i < n; i++) { const t = (time * 0.6 + seeds[i]) % 1, u = 1 - t;
      pos[i * 3] = u * u * a.x + 2 * u * t * c.x + t * t * b.x; pos[i * 3 + 1] = u * u * a.y + 2 * u * t * c.y + t * t * b.y + Math.sin(seeds[i] * 40 + time) * 0.06; pos[i * 3 + 2] = u * u * a.z + 2 * u * t * c.z + t * t * b.z; }
      g.attributes.position.needsUpdate = true; } };
  }
  const s1 = stream(new THREE.Vector3(-5.4, 0.2, 0), new THREE.Vector3(-3.0, 0, 0), 90, 1.0);
  const s2 = stream(new THREE.Vector3(3.0, 0, 0), new THREE.Vector3(5.2, 0, 0), 90, 1.0);

  // ---------- the network (right): columns of units, 1000 / 800 / 500 / 100 / 1, drawn in proportion
  const netGroup = new THREE.Group(); netGroup.position.set(7.4, 0, 0); scene.add(netGroup);
  const cols = [1000, 800, 500, 100, 1].map((n) => Math.max(1, Math.round(n / 20)));
  const units = [];
  cols.forEach((n, ci) => {
    const x = (ci - 2) * 0.62, rows = Math.min(n, 25), per = Math.ceil(n / rows);
    for (let k = 0; k < n; k++) { const r = k % rows, d = Math.floor(k / rows); units.push({ x: x + (d - (per - 1) / 2) * 0.13, y: (r - (rows - 1) / 2) * 0.17, z: 0, c: ci }); }
  });
  const uGeo = K(new THREE.BufferGeometry());
  const upos = new Float32Array(units.length * 3), ucol = new Float32Array(units.length);
  units.forEach((u, i) => { upos.set([u.x, u.y, u.z], i * 3); ucol[i] = u.c; });
  uGeo.setAttribute("position", new THREE.BufferAttribute(upos, 3)); uGeo.setAttribute("aCol", new THREE.BufferAttribute(ucol, 1));
  const uMat = K(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uFill: { value: -1 }, uScale: { value: 1 }, uOn: { value: 0 } },
    vertexShader: "attribute float aCol; uniform float uFill; uniform float uScale; uniform float uOn; varying float vL; varying float vO; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; float lit = clamp(uFill - aCol + 1.0, 0.0, 1.0); vL = lit; vO = uOn; gl_PointSize = (aCol > 3.5 ? 3.2 : 1.0) * uScale * (1.0 + lit*0.4) / -mv.z; }",
    fragmentShader: "varying float vL; varying float vO; void main(){ float d=length(gl_PointCoord-0.5); if(d>0.5) discard; vec3 c = mix(vec3(0.62,0.66,0.72), vec3(2.2), vL); gl_FragColor = vec4(c, vO*smoothstep(0.5,0.2,d)); }",
  }));
  netGroup.add(new THREE.Points(uGeo, uMat));
  const linkPos = [];
  for (let ci = 0; ci < 4; ci++) {
    const A = units.filter((u) => u.c === ci), B = units.filter((u) => u.c === ci + 1);
    for (let k = 0; k < Math.min(60, A.length * 2); k++) { const a = A[(R() * A.length) | 0], b = B[(R() * B.length) | 0]; linkPos.push(a.x, a.y, a.z, b.x, b.y, b.z); }
  }
  const lGeo = K(new THREE.BufferGeometry()); lGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(linkPos), 3));
  const lMat = K(new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false }));
  netGroup.add(new THREE.LineSegments(lGeo, lMat));

  // ---------- render
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.4, 1.6));
  composer.addPass(new OutputPass());
  const size = () => {
    const w = host.clientWidth || 800, h = host.clientHeight || 420;
    renderer.setSize(w, h, false); composer.setSize(w, h);
    camera.aspect = w / h;
    camera.position.set(0, 1.2, w / h < 1.2 ? 30 : 19.5); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix();
    const sc = h * dpr * 0.5 / Math.tan((camera.fov * Math.PI) / 360);
    nodeMat.uniforms.uScale.value = sc * 0.16; uMat.uniforms.uScale.value = sc * 0.085;
  };
  const ro = new ResizeObserver(size); ro.observe(host); size();

  const proj = new THREE.Vector3();
  const screen = (v) => { proj.copy(v).project(camera); return { x: (proj.x * 0.5 + 0.5) * canvas.clientWidth, y: (-proj.y * 0.5 + 0.5) * canvas.clientHeight }; };
  let t = reduced() ? END : 0, playing = false, raf = 0, last = performance.now(), time = 0, step = -1, alive = true;
  function frame(now) {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000); last = now; time += dt;
    if (playing) { t += dt; if (t >= END) { t = END; playing = false; } }
    let s = 0; STEPS.forEach((x, i) => { if (t >= x.t) s = i; });
    if (s !== step) { step = s; onStep && onStep(STEPS[s].key, s); }
    // drug
    const a0 = sstep(seg(t, 0, 0.8));
    molGroup.scale.setScalar(0.6 + 0.4 * a0); molGroup.visible = a0 > 0.01;
    molGroup.rotation.y = time * 0.35; molGroup.rotation.x = Math.sin(time * 0.3) * 0.25;
    // cell + graph
    const a1 = sstep(seg(t, 1.0, 1.8));
    shell.material.opacity = a1 * 0.55; nodeMat.uniforms.uOn.value = a1;
    cellGroup.rotation.y = time * 0.12;
    edgeMat.opacity = a1 * 0.12 + (graphModel ? sstep(seg(t, 2.2, 2.8)) * 0.18 * (1 - 0.5 * sstep(seg(t, 3.3, 4.0))) : 0);
    pMat.opacity = graphModel ? sstep(seg(t, 2.2, 2.6)) * (1 - sstep(seg(t, 4.0, 4.6))) : 0;
    if (pMat.opacity > 0) {
      for (let i = 0; i < NP; i++) { const it = pinfo[i]; it.t += dt * it.v; if (it.t > 1) { it.t = 0; it.e = (R() * graph.edges.length) | 0; }
        const e = graph.edges[it.e], A = GP[e[0]], B = GP[e[1]]; ppos[i * 3] = A.x + (B.x - A.x) * it.t; ppos[i * 3 + 1] = A.y + (B.y - A.y) * it.t; ppos[i * 3 + 2] = A.z + (B.z - A.z) * it.t; }
      pGeo.attributes.position.needsUpdate = true;
    }
    nodeMat.uniforms.uAtt.value = sstep(seg(t, 3.3, 4.2)); nodeMat.uniforms.uTime.value = time;
    s1.m.opacity = sstep(seg(t, 0.6, 1.2)) * (1 - sstep(seg(t, 4.4, 5.0))) * 0.9; s1.update(time);
    // network
    s2.m.opacity = sstep(seg(t, 4.4, 4.8)) * (1 - sstep(seg(t, 5.8, 6.4))) * 0.9; s2.update(time);
    uMat.uniforms.uOn.value = 0.35 + 0.65 * sstep(seg(t, 4.2, 4.6));
    uMat.uniforms.uFill.value = -1 + 5.2 * seg(t, 4.6, 5.8);
    lMat.opacity = 0.05 + 0.25 * sstep(seg(t, 4.6, 5.4));
    netGroup.rotation.y = Math.sin(time * 0.4) * 0.25;
    // labels for the top pathways
    if (onLabels) {
      const on = sstep(seg(t, 3.7, 4.3));
      onLabels(on > 0.01 ? top.map((i) => { const w = GP[i].clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), cellGroup.rotation.y); const sp = screen(w); return { id: graph.nodes[i].id, name: graph.nodes[i].name, w: W[i], x: sp.x, y: sp.y, op: on }; }) : [],
        { drug: screen(new THREE.Vector3(-7.2, 2.7, 0)), cell: screen(new THREE.Vector3(0, 3.6, 0)), net: screen(new THREE.Vector3(7.4, 2.6, 0)), t });
    }
    composer.render();
  }
  raf = requestAnimationFrame(frame);
  return {
    play() { t = reduced() ? END : 0; step = -1; playing = !reduced(); },
    skip() { t = END; playing = false; },
    destroy() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); keep.forEach((o) => o.dispose && o.dispose()); env.dispose(); pmrem.dispose(); renderer.dispose(); canvas.remove(); },
  };
}

// A schematic dose–response curve for the answer: it is drawn from the prediction, not measured.
//   IC50 models: Hill slope 1, crossing 50 % at the predicted IC50; the band spans the 90 % range of IC50.
//   AAC models: the area above the curve over the tested doses (shaded) equals the predicted AAC.
export function doseCurve(p) {
  const NS = "http://www.w3.org/2000/svg", W = 560, H = 250, L = 52, Rt = 16, T = 14, B = 40;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("class", "dose"); svg.setAttribute("role", "img");
  const mk = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v)); if (text !== undefined) e.textContent = text; svg.append(e); return e; };
  const ic = !!p.unit.ic50, has = (v) => v !== null && v !== undefined && Number.isFinite(v);
  let x0, x1, v, mid, lo = null, hi = null, meas = null;
  if (ic) {                                                  // x = log10 dose in µM; response −log10 IC50 -> log10 IC50 = −response
    v = (x, c) => 1 / (1 + Math.pow(10, x - c));
    mid = -p.pred;
    if (p.interval) { lo = -p.interval.hi; hi = -p.interval.lo; }
    if (has(p.measured)) meas = -p.measured;
    x0 = Math.floor(Math.min(mid, lo ?? mid, meas ?? mid) - 2); x1 = Math.ceil(Math.max(mid, hi ?? mid, meas ?? mid) + 2);
  } else {                                                   // x = tested dose range scaled to 0..1 (6 log units)
    v = (x, c) => 1 / (1 + Math.pow(10, (x - c) * 6));
    const area = (c) => { let s = 0; for (let i = 0; i < 200; i++) s += 1 - v((i + 0.5) / 200, c); return s / 200; };
    const solve = (aac) => { aac = Math.min(0.985, Math.max(0.015, aac)); let a = -1, b = 2; for (let k = 0; k < 60; k++) { const c = (a + b) / 2; if (area(c) > aac) a = c; else b = c; } return (a + b) / 2; };
    x0 = 0; x1 = 1;
    mid = solve(p.pred);
    if (p.interval) { lo = solve(p.interval.hi); hi = solve(p.interval.lo); }
    if (has(p.measured)) meas = solve(p.measured);
  }
  const X = (x) => L + ((x - x0) / (x1 - x0)) * (W - L - Rt), Y = (y) => T + (1 - y) * (H - T - B);
  const pts = (c) => { const o = []; for (let i = 0; i <= 140; i++) { const x = x0 + (x1 - x0) * i / 140; o.push([X(x), Y(v(x, c))]); } return o; };
  const line = (a) => a.map((q, i) => (i ? "L" : "M") + q[0].toFixed(1) + "," + q[1].toFixed(1)).join("");
  mk("line", { x1: L, y1: Y(0), x2: W - Rt, y2: Y(0), class: "ax" });
  mk("line", { x1: L, y1: Y(0), x2: L, y2: Y(1), class: "ax" });
  [0, 0.5, 1].forEach((y) => { mk("line", { x1: L, x2: W - Rt, y1: Y(y), y2: Y(y), class: "gr" }); mk("text", { x: L - 8, y: Y(y) + 4, "text-anchor": "end", class: "tk" }, `${Math.round(y * 100)} %`); });
  mk("text", { x: W - Rt, y: H - 8, "text-anchor": "end", class: "tk" }, ic ? "log₁₀ dose, µM" : "dose, lowest to highest tested");
  mk("text", { x: 10, y: T + 2, class: "tk", transform: `rotate(-90 10 ${T + 2})`, "text-anchor": "end" }, "growth");
  if (ic) for (let k = x0; k <= x1; k++) mk("text", { x: X(k), y: Y(0) + 16, "text-anchor": "middle", class: "tk" }, String(k));
  if (lo !== null && hi !== null) { const a = pts(lo), b = pts(hi).reverse(); mk("path", { d: line(a) + b.map((q) => "L" + q[0].toFixed(1) + "," + q[1].toFixed(1)).join("") + "Z", class: "band" }); }
  if (!ic) { const a = pts(mid); mk("path", { d: `M${X(0)},${Y(1)}` + a.map((q) => "L" + q[0].toFixed(1) + "," + q[1].toFixed(1)).join("") + `L${X(1)},${Y(1)}Z`, class: "area" }); }
  const path = mk("path", { d: line(pts(mid)), class: "crv" });
  mk("line", { x1: X(mid), x2: X(mid), y1: Y(0), y2: Y(0.5), class: "mk" });
  mk("circle", { cx: X(mid), cy: Y(0.5), r: 4.5, class: "pt" });
  const right = X(mid) > W * 0.62;
  mk("text", { x: X(mid) + (right ? -10 : 10), y: Y(0.5) - 10, class: "lb", "text-anchor": right ? "end" : "start" }, ic ? `predicted IC50 ${p.ic50} µM` : `predicted AAC ${p.pred.toFixed(3)}`);
  if (meas !== null) { mk("circle", { cx: X(meas), cy: Y(0.5), r: 4, class: "ms" }); mk("text", { x: X(meas) + (right ? -10 : 10), y: Y(0.5) + 18, class: "lb2", "text-anchor": right ? "end" : "start" }, "measured"); }
  const len = 1400; path.style.strokeDasharray = len; path.style.strokeDashoffset = reduced() ? 0 : len;
  requestAnimationFrame(() => requestAnimationFrame(() => { path.style.transition = "stroke-dashoffset 1.4s cubic-bezier(.22,.8,.24,1)"; path.style.strokeDashoffset = 0; }));
  svg.setAttribute("aria-label", ic ? `Schematic dose–response curve crossing 50 % growth at the predicted IC50 of ${p.ic50} µM` : `Schematic dose–response curve whose shaded area is the predicted AAC ${p.pred.toFixed(3)}`);
  return svg;
}
