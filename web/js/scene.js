// The two 3-D pieces of the Home page, both drawn from real project data:
//   createPlate  a 384-well assay plate; each well is one cancer cell line, coloured by its measured response to a drug
//   createGraph  Model B's pathway graph: 196 pathways, linked where they share genes
// Colours are read from the CSS variables, so both follow the light / dark theme. Everything stops when off screen.
import * as THREE from "../vendor/three.module.min.js";
import { tip, esc, reduced } from "./ui.js";

const probe = document.createElement("canvas"); probe.width = probe.height = 1;
const pctx = probe.getContext("2d", { willReadFrequently: true });
export function cssColor(name) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "gray";
  pctx.clearRect(0, 0, 1, 1); pctx.fillStyle = v; pctx.fillRect(0, 0, 1, 1);
  const d = pctx.getImageData(0, 0, 1, 1).data;
  return new THREE.Color().setRGB(d[0] / 255, d[1] / 255, d[2] / 255, THREE.SRGBColorSpace);
}
const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
export function wellColor(t, stops) {                       // pale -> pink -> deep pink
  t = Math.max(0, Math.min(1, t));
  return t < 0.5 ? stops[0].clone().lerp(stops[1], t * 2) : stops[1].clone().lerp(stops[2], (t - 0.5) * 2);
}

function base(host, fov, label) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" }); }
  catch (e) { return null; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", label);
  host.append(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 400);
  const still = reduced();
  const S = { renderer, scene, camera, canvas, still, visible: true, raf: 0, dirty: true, t0: performance.now(), onFrame: null, onTheme: null, onSize: null };
  const size = () => { const w = host.clientWidth || 600, h = host.clientHeight || 500; renderer.setSize(w, h, false); camera.aspect = w / h; S.onSize && S.onSize(w, h); camera.updateProjectionMatrix(); S.dirty = true; };
  const ro = new ResizeObserver(size); ro.observe(host);
  const io = new IntersectionObserver((e) => { S.visible = e[0].isIntersecting; if (S.visible) loop(); }, { rootMargin: "80px" });
  io.observe(host);
  const mo = new MutationObserver(() => { S.onTheme && S.onTheme(); S.dirty = true; if (still) frame(); });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  function frame() { S.onFrame && S.onFrame((performance.now() - S.t0) / 1000); renderer.render(scene, camera); S.dirty = false; }
  function loop() {
    cancelAnimationFrame(S.raf);
    if (!S.visible || document.hidden) return;
    if (!still || S.dirty) frame();
    S.raf = requestAnimationFrame(loop);
  }
  const vis = () => loop();
  document.addEventListener("visibilitychange", vis);
  S.start = () => { size(); loop(); };
  S.kick = () => { S.dirty = true; };
  S.destroy = () => {
    cancelAnimationFrame(S.raf); ro.disconnect(); io.disconnect(); mo.disconnect(); document.removeEventListener("visibilitychange", vis);
    scene.traverse((o) => { o.geometry && o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map && m.map.dispose(); m.dispose(); }); });
    renderer.dispose(); canvas.remove(); tip.hide();
  };
  return S;
}

// =====================================================================================================================
// the plate
// =====================================================================================================================
export function createPlate(host, plate, opt = {}) {
  const S = base(host, 30, "A 384-well plate. Each filled well is one cancer cell line, coloured by its measured response to the chosen drug.");
  if (!S) return null;
  const COLS = 24, ROWS = 16, N = COLS * ROWS;
  const rig = new THREE.Group(); S.scene.add(rig);

  const shape = new THREE.Shape(); const W = 27, D = 19, R = 1.5;
  shape.moveTo(-W / 2 + R, -D / 2); shape.lineTo(W / 2 - R, -D / 2); shape.quadraticCurveTo(W / 2, -D / 2, W / 2, -D / 2 + R);
  shape.lineTo(W / 2, D / 2 - R); shape.quadraticCurveTo(W / 2, D / 2, W / 2 - R, D / 2); shape.lineTo(-W / 2 + R, D / 2);
  shape.quadraticCurveTo(-W / 2, D / 2, -W / 2, D / 2 - R); shape.lineTo(-W / 2, -D / 2 + R); shape.quadraticCurveTo(-W / 2, -D / 2, -W / 2 + R, -D / 2);
  const bodyGeo = new THREE.ExtrudeGeometry(shape, { depth: 1.1, bevelEnabled: true, bevelThickness: 0.22, bevelSize: 0.22, bevelSegments: 4, curveSegments: 10 });
  bodyGeo.rotateX(Math.PI / 2);                               // lies flat, top face at y = 0.22
  const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0 });
  const body = new THREE.Mesh(bodyGeo, bodyMat); body.position.y = -0.22; rig.add(body);

  const rimGeo = new THREE.TorusGeometry(0.405, 0.05, 8, 30); rimGeo.rotateX(Math.PI / 2);
  const rimMat = new THREE.MeshStandardMaterial({ roughness: 0.7 });
  const rims = new THREE.InstancedMesh(rimGeo, rimMat, N);
  const floorGeo = new THREE.CircleGeometry(0.39, 26); floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const floors = new THREE.InstancedMesh(floorGeo, floorMat, N);
  const dropGeo = new THREE.SphereGeometry(0.365, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2); dropGeo.scale(1, 0.42, 1);
  const dropMat = new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 0.0 });
  const drops = new THREE.InstancedMesh(dropGeo, dropMat, N);
  drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const m4 = new THREE.Matrix4(), pos = [];
  for (let i = 0; i < N; i++) {
    const c = Math.floor(i / ROWS), r = i % ROWS, x = c - (COLS - 1) / 2, z = r - (ROWS - 1) / 2;
    pos.push([x, z, c]);
    m4.makeTranslation(x, 0.02, z); rims.setMatrixAt(i, m4);
    m4.makeTranslation(x, 0.012, z); floors.setMatrixAt(i, m4);
  }
  rig.add(floors, rims, drops);

  const shadowTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"); const gr = g.createRadialGradient(64, 64, 6, 64, 64, 62);
    gr.addColorStop(0, "oklch(0.27 0.06 255 / 0.34)"); gr.addColorStop(1, "oklch(0.27 0.06 255 / 0)"); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(40, 30), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = -2.6; rig.add(shadow);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x8880aa, 1.25); S.scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 1.9); key.position.set(-10, 26, 14); S.scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.5); fill.position.set(16, 8, -10); S.scene.add(fill);

  let stops = [], from = new Float32Array(N * 3), to = new Float32Array(N * 3), has = new Uint8Array(N), mixT = 1, mixStart = 0;
  let wells = [], drugIx = -1, fillT = S.still ? 1 : 0, fillStart = -1, hoverI = -1;
  const col = new THREE.Color();
  function theme() {
    stops = [cssColor("--well-0"), cssColor("--well-1"), cssColor("--well-2")];
    bodyMat.color.copy(cssColor("--plate")); rimMat.color.copy(cssColor("--plate-edge")); floorMat.color.copy(cssColor("--well-empty"));
    const dark = document.documentElement.dataset.theme === "dark";
    hemi.intensity = dark ? 0.95 : 1.25; key.intensity = dark ? 1.5 : 1.9; shadow.material.opacity = dark ? 0.55 : 1;
    if (drugIx >= 0) setDrug(drugIx, true);
  }
  function setDrug(ix, instant = false) {
    const d = plate.drugs[ix]; if (!d) return;
    for (let i = 0; i < N; i++) { const k = i * 3; if (mixT < 1 && !instant) { const a = smooth(mixT); from[k] += (to[k] - from[k]) * a; from[k + 1] += (to[k + 1] - from[k + 1]) * a; from[k + 2] += (to[k + 2] - from[k + 2]) * a; } else { from[k] = to[k]; from[k + 1] = to[k + 1]; from[k + 2] = to[k + 2]; } }
    wells = d.wells; drugIx = ix;
    for (let i = 0; i < N; i++) {
      const w = wells[i]; has[i] = w ? 1 : 0;
      const c = w ? wellColor((w.v - d.lo) / ((d.hi - d.lo) || 1), stops) : stops[0];
      to[i * 3] = c.r; to[i * 3 + 1] = c.g; to[i * 3 + 2] = c.b;
    }
    if (instant || S.still) { mixT = 1; } else { mixT = 0; mixStart = performance.now(); }
    S.kick();
  }
  const sv = new THREE.Vector3(), q = new THREE.Quaternion(), pv = new THREE.Vector3();
  let px = 0, py = 0, tx = 0, ty = 0, scrollP = 0;
  S.onSize = (w, h) => { const a = w / h; const dist = a > 1.6 ? 46 : a > 1.05 ? 55 : 64; S.camera.position.set(0, dist * 0.62, dist * 0.8); S.camera.lookAt(0, -0.6, 0); };
  S.onFrame = (t) => {
    if (fillStart < 0) fillStart = t;
    if (!S.still) fillT = Math.min(1, (t - fillStart - 0.25) / 1.7);
    if (mixT < 1) mixT = Math.min(1, (performance.now() - mixStart) / 850);
    const a = smooth(mixT);
    for (let i = 0; i < N; i++) {
      const [x, z, c] = pos[i];
      let sc = has[i] ? smooth((Math.max(0, fillT) * (COLS + 4) - c) / 4) : 0;
      if (i === hoverI) sc *= 1.3;
      sv.set(sc, sc, sc); pv.set(x, 0.02, z); m4.compose(pv, q, sv); drops.setMatrixAt(i, m4);
      const k = i * 3; col.setRGB(from[k] + (to[k] - from[k]) * a, from[k + 1] + (to[k + 1] - from[k + 1]) * a, from[k + 2] + (to[k + 2] - from[k + 2]) * a);
      drops.setColorAt(i, col);
    }
    drops.instanceMatrix.needsUpdate = true; if (drops.instanceColor) drops.instanceColor.needsUpdate = true;
    px += (tx - px) * 0.06; py += (ty - py) * 0.06;
    const idle = S.still ? 0 : 1;
    rig.rotation.y = -0.42 + idle * Math.sin(t * 0.22) * 0.05 + px * 0.16 + scrollP * 0.55;
    rig.rotation.x = 0.04 + py * 0.07 - scrollP * 0.12;
    rig.rotation.z = -0.03 + idle * Math.sin(t * 0.17 + 1) * 0.012;
    rig.position.y = idle * Math.sin(t * 0.45) * 0.18 + scrollP * 5.5;
  };
  S.onTheme = theme;

  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  function move(e) {
    const r = S.canvas.getBoundingClientRect();
    tx = ((e.clientX - r.left) / r.width) * 2 - 1; ty = ((e.clientY - r.top) / r.height) * 2 - 1;
    ptr.set(tx, -ty); ray.setFromCamera(ptr, S.camera);
    const hit = ray.intersectObject(drops, false)[0];
    const i = hit && has[hit.instanceId] ? hit.instanceId : -1;
    if (i !== hoverI) { hoverI = i; S.kick(); }
    if (i >= 0) { const w = wells[i]; tip.show(`<b>${esc(w.cell)}</b><br>${esc(w.tissue)}<br>${w.v.toFixed(2)} ${opt.unit || ""}`, e.clientX, e.clientY); S.canvas.style.cursor = "crosshair"; }
    else { tip.hide(); S.canvas.style.cursor = ""; }
  }
  const leave = () => { tx = ty = 0; hoverI = -1; tip.hide(); S.kick(); };
  S.canvas.addEventListener("pointermove", move); S.canvas.addEventListener("pointerleave", leave);

  theme(); setDrug(opt.start || 0, true); S.start();
  return { setDrug: (i) => setDrug(i), setScroll: (p) => { scrollP = p; S.kick(); }, destroy: S.destroy };
}

// =====================================================================================================================
// the pathway graph
// =====================================================================================================================
export function createGraph(host, graph, opt = {}) {
  const S = base(host, 38, "The pathway graph of the enhanced model in 3-D: 196 cancer pathways, linked where two pathways share genes. Drag to turn it.");
  if (!S) return null;
  const n = graph.nodes.length, K = 10;
  const rig = new THREE.Group(); S.scene.add(rig);
  const P = graph.nodes.map((d) => new THREE.Vector3(d.p[0] * K, d.p[1] * K, d.p[2] * K));
  // a few pathways share almost no genes and sit far out; pull them to the edge of the cloud so the cloud fills the frame
  const dist = P.map((v) => v.length()).sort((a, b) => a - b);
  const core = dist[Math.floor(dist.length * 0.9)] || 1, edge = core * 1.12;
  P.forEach((v) => { const l = v.length(); if (l > edge) v.multiplyScalar(edge / l); });
  const fit = edge + 0.35;                                    // sphere that holds every node
  S.onSize = (w, h) => {                                      // the cloud fills the shorter side, whatever way it is turned
    const half = THREE.MathUtils.degToRad(S.camera.fov / 2), a = w / h;
    const byH = fit / Math.tan(half), byW = fit / (Math.tan(half) * a);
    S.camera.position.set(0, 0, Math.max(byH, byW) / 0.97);
  };
  const maxDeg = Math.max(...graph.nodes.map((d) => d.degree));
  const radius = graph.nodes.map((d) => 0.13 + 0.3 * Math.sqrt(d.degree / maxDeg));
  const nbr = graph.nodes.map(() => []);
  graph.edges.forEach(([i, j, w]) => { nbr[i].push([j, w]); nbr[j].push([i, w]); });

  const ePos = new Float32Array(graph.edges.length * 6);
  graph.edges.forEach(([i, j], k) => { P[i].toArray(ePos, k * 6); P[j].toArray(ePos, k * 6 + 3); });
  const eGeo = new THREE.BufferGeometry(); eGeo.setAttribute("position", new THREE.BufferAttribute(ePos, 3));
  const eMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.1, depthWrite: false });
  rig.add(new THREE.LineSegments(eGeo, eMat));
  const hGeo = new THREE.BufferGeometry(); hGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(maxDeg * 6), 3));
  const hMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false });
  const hi = new THREE.LineSegments(hGeo, hMat); hi.frustumCulled = false; rig.add(hi);

  const nodes = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 18, 12), new THREE.MeshStandardMaterial({ roughness: 0.45 }), n);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3();
  rig.add(nodes);
  S.scene.add(new THREE.HemisphereLight(0xffffff, 0x778899, 1.5));
  const dl = new THREE.DirectionalLight(0xffffff, 1.3); dl.position.set(-6, 10, 14); S.scene.add(dl);

  let sel = -1, hov = -1, cInk, cDim, cAcc, cMid;
  function paint() {
    const set = new Set(sel >= 0 ? nbr[sel].map((x) => x[0]) : []);
    for (let i = 0; i < n; i++) {
      const big = i === sel ? 1.7 : i === hov ? 1.35 : 1;
      sv.setScalar(radius[i] * big); m4.compose(P[i], q, sv); nodes.setMatrixAt(i, m4);
      nodes.setColorAt(i, i === sel ? cAcc : set.has(i) ? cMid : (sel >= 0 ? cDim : cInk));
    }
    nodes.instanceMatrix.needsUpdate = true; nodes.instanceColor.needsUpdate = true;
    const arr = hGeo.attributes.position.array; let k = 0;
    if (sel >= 0) nbr[sel].forEach(([j]) => { P[sel].toArray(arr, k); P[j].toArray(arr, k + 3); k += 6; });
    hGeo.setDrawRange(0, k / 3); hGeo.attributes.position.needsUpdate = true;
    S.kick();
  }
  function theme() {
    cInk = cssColor("--ink-2"); cDim = cssColor("--line-2"); cAcc = cssColor("--accent"); cMid = cssColor("--well-1");
    eMat.color.copy(cssColor("--ink")); hMat.color.copy(cAcc);
    eMat.color.copy(cssColor("--ink-2"));
    eMat.opacity = document.documentElement.dataset.theme === "dark" ? 0.12 : 0.085;
    paint();
  }
  function select(i, quiet) {
    sel = i; paint();
    if (!quiet && opt.onPick && i >= 0) opt.onPick(graph.nodes[i], nbr[i].slice().sort((a, b) => b[1] - a[1]).map(([j, w]) => ({ ...graph.nodes[j], w })));
  }

  let drag = false, moved = 0, lx = 0, ly = 0, vy = 0.0016, last = 0;
  rig.rotation.set(0.25, 0.6, 0);
  S.onFrame = (t) => { if (!drag && !S.still) rig.rotation.y += vy * Math.min(3, (t - last) * 60 || 1); last = t; };
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  function pick(e) {
    const r = S.canvas.getBoundingClientRect();
    ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    ray.setFromCamera(ptr, S.camera);
    const hit = ray.intersectObject(nodes, false)[0];
    return hit ? hit.instanceId : -1;
  }
  S.canvas.addEventListener("pointerdown", (e) => { drag = true; moved = 0; lx = e.clientX; ly = e.clientY; S.canvas.setPointerCapture(e.pointerId); });
  S.canvas.addEventListener("pointermove", (e) => {
    if (drag) { const dx = e.clientX - lx, dy = e.clientY - ly; moved += Math.abs(dx) + Math.abs(dy); lx = e.clientX; ly = e.clientY;
      rig.rotation.y += dx * 0.006; rig.rotation.x = Math.max(-1.2, Math.min(1.2, rig.rotation.x + dy * 0.006)); tip.hide(); S.kick(); return; }
    const i = pick(e);
    if (i !== hov) { hov = i; paint(); }
    if (i >= 0) { const d = graph.nodes[i]; tip.show(`<b>${esc(d.name)}</b><br>${d.genes} genes, ${d.degree} linked pathways`, e.clientX, e.clientY); S.canvas.style.cursor = "pointer"; } else { tip.hide(); S.canvas.style.cursor = ""; }
  });
  S.canvas.addEventListener("pointerup", (e) => { drag = false; if (moved < 6) { const i = pick(e); if (i >= 0) select(i); } });
  S.canvas.addEventListener("pointerleave", () => { hov = -1; tip.hide(); paint(); });

  theme(); S.onTheme = theme;
  const start = graph.nodes.findIndex((d) => d.id === (opt.start || "PID_P53_DOWNSTREAM_PATHWAY"));
  select(start >= 0 ? start : 0);
  S.start();
  return { select: (id) => { const i = graph.nodes.findIndex((d) => d.id === id); if (i >= 0) select(i); }, destroy: S.destroy };
}

// =====================================================================================================================
// flat drawings for browsers without WebGL
// =====================================================================================================================
export function flatPlate(host, plate, ix = 0) {
  const c = document.createElement("canvas"); host.append(c);
  const draw = () => {
    const w = host.clientWidth || 600, h = host.clientHeight || 500, dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = w * dpr; c.height = h * dpr; c.style.width = w + "px"; c.style.height = h + "px";
    const g = c.getContext("2d"); g.scale(dpr, dpr);
    const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
    const d = plate.drugs[ix], step = Math.min((w - 40) / 24, (h - 40) / 16), ox = (w - step * 24) / 2, oy = (h - step * 16) / 2;
    g.fillStyle = css("--plate"); g.strokeStyle = css("--plate-edge"); g.beginPath(); g.roundRect(ox - 14, oy - 14, step * 24 + 28, step * 16 + 28, 16); g.fill(); g.stroke();
    const stops = [cssColor("--well-0"), cssColor("--well-1"), cssColor("--well-2")];
    for (let i = 0; i < 384; i++) { const col = Math.floor(i / 16), row = i % 16, wl = d.wells[i];
      g.beginPath(); g.arc(ox + step * (col + 0.5), oy + step * (row + 0.5), step * 0.36, 0, 7);
      g.fillStyle = wl ? "#" + wellColor((wl.v - d.lo) / ((d.hi - d.lo) || 1), stops).getHexString() : css("--well-empty"); g.fill(); }
  };
  draw(); const ro = new ResizeObserver(draw); ro.observe(host);
  return { setDrug: (i) => { ix = i; draw(); }, setScroll: () => {}, destroy: () => { ro.disconnect(); c.remove(); } };
}
