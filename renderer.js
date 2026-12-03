import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';

const $ = (s) => document.querySelector(s);
const api = window.api;
const V3 = THREE.Vector3;

// ---------- Unités (en interne : 1 = 1 cm) ----------
const UNITS = { mm: { perCm: 10, snap: 0.1 }, cm: { perCm: 1, snap: 0.5 } };
let unit = 'mm';
try { if (UNITS[localStorage.getItem('unite')]) unit = localStorage.getItem('unite'); } catch {}
const show = (cm) => `${String(+(cm * UNITS[unit].perCm).toFixed(2)).replace('.', ',')} ${unit}`;
const snapStep = (x) => Math.round(x / UNITS[unit].snap) * UNITS[unit].snap;

// ---------- Scène ----------
const view = $('#viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(devicePixelRatio);
view.prepend(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a2c33);
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 1e6);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8890a0, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(5, 10, 7);
scene.add(sun);

// Grille infinie : un carreau = 1 cm, une ligne plus marquée tous les 10 cm, qui s'estompe au loin
const grid = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
  transparent: false, // dessinée en premier : les faces passent toujours par-dessus
  blending: THREE.CustomBlending, // tout en gardant la transparence
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  depthWrite: false,
  side: THREE.DoubleSide,
  uniforms: { uMinor: { value: new THREE.Color(0x3d414c) }, uMajor: { value: new THREE.Color(0x596070) }, uFade: { value: 50 }, uCenter: { value: new V3() } },
  vertexShader: 'varying vec3 vPos; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vPos = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `varying vec3 vPos; uniform vec3 uMinor; uniform vec3 uMajor; uniform float uFade; uniform vec3 uCenter;
    float line(float size) { vec2 c = vPos.xz / size; vec2 g = abs(fract(c - 0.5) - 0.5) / fwidth(c); return 1.0 - min(min(g.x, g.y), 1.0); }
    void main() {
      float fade = 1.0 - smoothstep(uFade * 0.3, uFade, distance(uCenter.xz, vPos.xz));
      float minor = line(1.0), major = line(10.0);
      float a = max(minor * 0.8, major) * fade;
      if (a < 0.01) discard;
      gl_FragColor = vec4(mix(uMinor, uMajor, major), a);
      #include <colorspace_fragment>
    }`,
}));
grid.scale.setScalar(1e5);
grid.position.y = -0.005; // juste sous les faces posées au sol
grid.renderOrder = -1;
scene.add(grid);

// Axes infinis : en couleur côté positif, en gris côté négatif
// Ils s'estompent au loin comme la grille et passent sous les faces
const axisFade = { uFade: { value: 50 }, uCenter: { value: new V3() } };
function axis(to, color) {
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(), to]), new THREE.ShaderMaterial({
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    depthWrite: false,
    uniforms: { ...axisFade, uColor: { value: new THREE.Color(color) } },
    vertexShader: 'varying vec3 vPos; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vPos = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 vPos; uniform vec3 uColor; uniform float uFade; uniform vec3 uCenter;
      void main() {
        float a = 1.0 - smoothstep(uFade * 0.3, uFade, distance(uCenter, vPos));
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  }));
  line.renderOrder = -1;
  return line;
}
const FAR = 1e5;
scene.add(axis(new V3(FAR, 0, 0), 0xd94040), axis(new V3(0, 0, FAR), 0x3a6fd9), axis(new V3(0, FAR, 0), 0x2fa84f));
scene.add(axis(new V3(-FAR, 0, 0), 0x6b7080), axis(new V3(0, 0, -FAR), 0x6b7080));

const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true;
orbit.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }; // clic droit = tourner, clic molette = se déplacer

// Vue de départ d'un nouveau projet
function resetView() {
  camera.position.set(-7.29, 5.02, 7.75);
  orbit.target.set(7.08, 0, 3.18);
  orbit.update();
}
resetView();

new ResizeObserver(() => {
  const { clientWidth: w, clientHeight: h } = view;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  previewHalo.material.resolution.set(w, h);
  previewCore.material.resolution.set(w, h);
}).observe(view);

// Déplacement au clavier : Z Q S D ou flèches
const MOVE_KEYS = { z: [0, 1], arrowup: [0, 1], s: [0, -1], arrowdown: [0, -1], q: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0] };
const held = new Set();
addEventListener('blur', () => held.clear());
const clock = new THREE.Clock();
function moveCamera(dt) {
  let x = 0, y = 0;
  for (const k of held) if (MOVE_KEYS[k]) { x += MOVE_KEYS[k][0]; y += MOVE_KEYS[k][1]; }
  if (!x && !y) return;
  const forward = new V3().subVectors(orbit.target, camera.position).setY(0).normalize();
  const right = new V3().crossVectors(forward, camera.up);
  const speed = Math.max(camera.position.distanceTo(orbit.target), 2) * 0.8 * dt;
  const step = forward.multiplyScalar(y).add(right.multiplyScalar(x)).normalize().multiplyScalar(speed);
  camera.position.add(step);
  orbit.target.add(step);
  if (lastMouse) onMove(lastMouse);
}
renderer.setAnimationLoop(() => {
  moveCamera(Math.min(clock.getDelta(), 0.1));
  if (orbit.update() && lastMouse) onMove(lastMouse);
  const dist = camera.position.distanceTo(orbit.target);
  grid.material.uniforms.uFade.value = axisFade.uFade.value = Math.max(40, dist * 6);
  grid.material.uniforms.uCenter.value.copy(orbit.target);
  axisFade.uCenter.value.copy(orbit.target);
  if (marks.length) placeMarkers();
  renderer.render(scene, camera);
});

// ---------- Modèle : points, traits, faces ----------
// v : [x, y, z] · e : [a, b] (indices de points) · f : [a, b, c, …] (contour fermé)
let model = { v: [], e: [], f: [], h: [] }; // h : trous de chaque face (contours intérieurs)
// Les anciens projets n'ont pas de trous : on complète
function normalize(m) {
  m.h ??= [];
  while (m.h.length < m.f.length) m.h.push([]);
  return m;
}
const P = (i, m = model) => new V3(...m.v[i]);

function addVertex(p) {
  const i = model.v.findIndex((q) => Math.abs(q[0] - p.x) < 1e-4 && Math.abs(q[1] - p.y) < 1e-4 && Math.abs(q[2] - p.z) < 1e-4);
  if (i >= 0) return i;
  model.v.push([p.x, p.y, p.z]);
  return model.v.length - 1;
}
const edgeIndex = (a, b) => model.e.findIndex(([x, y]) => (x === a && y === b) || (x === b && y === a));

// Coupe un trait en deux quand on pose un point dessus
function splitEdge(ei, p) {
  const [a, b] = model.e[ei];
  const m = addVertex(p);
  if (m === a || m === b) return m;
  model.e.splice(ei, 1, [a, m], [m, b]);
  for (const loop of [...model.f, ...model.h.flat()]) {
    const k = loop.findIndex((v, i) => { const w = loop[(i + 1) % loop.length]; return (v === a && w === b) || (v === b && w === a); });
    if (k >= 0) loop.splice(k + 1, 0, m);
  }
  return m;
}

const EPS = 1e-4;

// Position (0..1) de p sur le segment AB s'il est dessus (hors extrémités), sinon null
function onSegment(p, A, B) {
  const AB = B.clone().sub(A), L = AB.lengthSq();
  if (L < 1e-12) return null;
  const t = p.clone().sub(A).dot(AB) / L;
  if (t <= 1e-6 || t >= 1 - 1e-6) return null;
  return A.clone().addScaledVector(AB, t).distanceTo(p) < EPS ? t : null;
}

// Point où les segments AB et CD se croisent (hors extrémités), sinon null
function crossing(A, B, C, D) {
  const u = B.clone().sub(A), v = D.clone().sub(C), w = A.clone().sub(C);
  const a = u.dot(u), b = u.dot(v), c = v.dot(v), d = u.dot(w), e = v.dot(w);
  const den = a * c - b * b;
  if (den < 1e-10 * a * c) return null; // parallèles
  const t = (b * e - c * d) / den, s = (a * e - b * d) / den;
  if (t <= 1e-6 || t >= 1 - 1e-6 || s <= 1e-6 || s >= 1 - 1e-6) return null;
  const p = A.clone().addScaledVector(u, t);
  return p.distanceTo(C.clone().addScaledVector(v, s)) < EPS ? { t, p } : null;
}

// Ajoute un trait de a à b, puis recalcule les faces des plans touchés. Renvoie true si une nouvelle face est née.
const addEdge = (a, b) => remakeFaces(insertEdge(a, b));

// Ajoute un trait de a à b, coupé là où il croise d'autres traits ou passe sur des points. Renvoie les morceaux ajoutés.
function insertEdge(a, b) {
  if (a === b) return [];
  for (const v of [a, b]) { // point posé au milieu d'un trait : on coupe ce trait
    const ei = model.e.findIndex(([x, y]) => x !== v && y !== v && onSegment(P(v), P(x), P(y)) !== null);
    if (ei >= 0) splitEdge(ei, P(v));
  }
  const A = P(a), B = P(b);
  const cuts = [{ t: 0, v: a }, { t: 1, v: b }];
  model.v.forEach((_, i) => {
    if (i === a || i === b) return;
    const t = onSegment(P(i), A, B);
    if (t !== null) cuts.push({ t, v: i });
  });
  for (const [x, y] of [...model.e]) {
    if (x === a || x === b || y === a || y === b) continue;
    const hit = crossing(A, B, P(x), P(y));
    if (hit) cuts.push({ t: hit.t, p: hit.p, x, y });
  }
  cuts.sort((p, q) => p.t - q.t);
  const pts = [];
  for (const c of cuts) {
    const v = c.v ?? splitEdge(edgeIndex(c.x, c.y), c.p);
    if (pts.at(-1) !== v) pts.push(v);
  }
  const added = [];
  for (let k = 1; k < pts.length; k++) {
    if (edgeIndex(pts[k - 1], pts[k]) >= 0) continue;
    model.e.push([pts[k - 1], pts[k]]);
    added.push([pts[k - 1], pts[k]]);
  }
  return added;
}

// Repère (u, w) posé dans un plan de normale n
function frame(n) {
  const u = new V3().crossVectors(Math.abs(n.y) < 0.9 ? new V3(0, 1, 0) : new V3(1, 0, 0), n).normalize();
  return { u, w: new V3().crossVectors(n, u) };
}

// Le point (2D) est-il à l'intérieur du polygone (2D) ?
function insidePoly(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// Plans qui contiennent le trait ab : ceux des faces qui le portent, et ceux qu'il forme avec ses traits voisins
function planesOf(a, b) {
  const A = P(a), B = P(b), dir = B.clone().sub(A).normalize(), out = [];
  const add = (n) => {
    if (n.lengthSq() < 1e-10) return;
    n.normalize();
    const d = n.dot(A);
    if (Math.abs(n.dot(B) - d) > 1e-3) return;
    if (!out.some((q) => Math.abs(Math.abs(q.n.dot(n)) - 1) < 1e-6 && Math.abs(q.d - Math.sign(q.n.dot(n)) * d) < 1e-3)) out.push({ n, d });
  };
  model.f.forEach((loop) => { const pl = planeOf(loop); if (pl && Math.abs(pl.n.dot(A) - pl.n.dot(pl.pts[0])) < 1e-3) add(pl.n.clone()); });
  model.e.forEach(([x, y]) => {
    const o = x === a || x === b ? y : y === a || y === b ? x : -1;
    if (o >= 0 && o !== a && o !== b) add(new V3().crossVectors(dir, P(o).sub(A)));
  });
  return out;
}

// Toutes les zones fermées dessinées par les traits d'un plan, avec leurs trous
function regionsIn(pl, on) {
  const { u, w } = frame(pl.n);
  let edges = model.e.filter(([x, y]) => on(x) && on(y));
  for (;;) { // on enlève les traits « en l'air », qui ne ferment rien
    const deg = new Map();
    edges.forEach(([x, y]) => { deg.set(x, (deg.get(x) ?? 0) + 1); deg.set(y, (deg.get(y) ?? 0) + 1); });
    const kept = edges.filter(([x, y]) => deg.get(x) > 1 && deg.get(y) > 1);
    if (kept.length === edges.length) break;
    edges = kept;
  }
  const xy = new Map();
  const at = (i) => { if (!xy.has(i)) { const p = P(i); xy.set(i, new THREE.Vector2(p.dot(u), p.dot(w))); } return xy.get(i); };
  const nb = new Map();
  const link = (x, y) => (nb.get(x) ?? nb.set(x, []).get(x)).push(y);
  edges.forEach(([x, y]) => { link(x, y); link(y, x); });
  const ang = (i, j) => Math.atan2(at(j).y - at(i).y, at(j).x - at(i).x);
  nb.forEach((list, i) => list.sort((p, q) => ang(i, p) - ang(i, q)));
  // On fait le tour de chaque zone en tournant toujours au plus serré
  const seen = new Set(), regions = [], outlines = [];
  for (const [x, y] of edges) for (const [s, t] of [[x, y], [y, x]]) {
    if (seen.has(s + '>' + t)) continue;
    const loop = [];
    let a = s, b = t;
    while (!seen.has(a + '>' + b)) {
      seen.add(a + '>' + b);
      loop.push(a);
      const list = nb.get(b), k = list.indexOf(a);
      [a, b] = [b, list[(k - 1 + list.length) % list.length]];
    }
    const area = THREE.ShapeUtils.area(loop.map(at));
    if (area > 1e-8) regions.push({ loop, area, holes: [] });
    else if (area < -1e-8) outlines.push(loop);
  }
  // Le contour extérieur d'un groupe de traits posé dans une zone devient un trou de cette zone
  for (const o of outlines) {
    let best = null;
    for (const r of regions) if (!r.loop.some((i) => o.includes(i)) && insidePoly(at(o[0]), r.loop.map(at)) && (!best || r.area < best.area)) best = r;
    if (best) best.holes.push(o);
  }
  return { regions, at };
}

// Un point bien à l'intérieur d'une zone (centre de son plus grand triangle)
function interiorPoint(r, at) {
  const c = r.loop.map(at), hs = r.holes.map((h) => h.map(at));
  const tris = THREE.ShapeUtils.triangulateShape(c, hs);
  const all = [c, ...hs].flat();
  let best = null, size = -1;
  for (const [i, j, k] of tris) {
    const A = all[i], B = all[j], C = all[k];
    const s = Math.abs((B.x - A.x) * (C.y - A.y) - (C.x - A.x) * (B.y - A.y));
    if (s > size) { size = s; best = new THREE.Vector2((A.x + B.x + C.x) / 3, (A.y + B.y + C.y) / 3); }
  }
  return best;
}

// Recalcule les faces des plans où l'on vient d'ajouter des traits :
// une face coupée en deux donne deux faces, un contour qui se ferme donne une nouvelle face.
function remakeFaces(added) {
  const fresh = new Set(added.flatMap(([x, y]) => [x + '>' + y, y + '>' + x]));
  const planes = [];
  added.forEach(([a, b]) => planesOf(a, b).forEach((pl) => {
    if (!planes.some((q) => Math.abs(Math.abs(q.n.dot(pl.n)) - 1) < 1e-6 && Math.abs(q.d - Math.sign(q.n.dot(pl.n)) * pl.d) < 1e-3)) planes.push(pl);
  }));
  let born = false;
  for (const pl of planes) {
    const on = (i) => Math.abs(pl.n.dot(P(i)) - pl.d) < 1e-3;
    const { regions, at } = regionsIn(pl, on);
    const old = model.f.flatMap((l, i) => (l.every(on) && planeOf(l) ? [i] : []));
    const inOld = (pt) => old.filter((i) => insidePoly(pt, model.f[i].map(at)) && !model.h[i].some((h) => insidePoly(pt, h.map(at))));
    const made = [], replaced = new Set();
    for (const r of regions) {
      const pt = interiorPoint(r, at);
      if (!pt) continue;
      const srcs = inOld(pt);
      const isNew = r.loop.some((v, k) => fresh.has(v + '>' + r.loop[(k + 1) % r.loop.length]));
      if (!srcs.length && !isNew) continue;
      let loop = r.loop;
      if (srcs.length) {
        srcs.forEach((i) => replaced.add(i));
        if (planeOf(loop).n.dot(planeOf(model.f[srcs[0]]).n) < 0) loop = [...loop].reverse(); // même sens que la face d'origine
      } else born = true;
      made.push([loop, r.holes]);
    }
    if (!made.length) continue;
    model.f = model.f.filter((_, i) => !replaced.has(i));
    model.h = model.h.filter((_, i) => !replaced.has(i));
    made.forEach(([l, h]) => { model.f.push(l); model.h.push(h); });
  }
  return born;
}

function shortestPath(from, to) {
  const adj = new Map();
  const link = (x, y) => (adj.get(x) ?? adj.set(x, []).get(x)).push(y);
  for (const [x, y] of model.e) { link(x, y); link(y, x); }
  const prev = new Map([[from, -1]]);
  const queue = [from];
  while (queue.length) {
    const n = queue.shift();
    if (n === to) {
      const path = [];
      for (let c = to; c !== -1; c = prev.get(c)) path.push(c);
      return path.reverse();
    }
    for (const m of adj.get(n) ?? []) if (!prev.has(m)) { prev.set(m, n); queue.push(m); }
  }
  return null;
}

// Plan du contour (null si les points ne sont pas tous dans le même plan)
function planeOf(loop, m = model) {
  const pts = loop.map((i) => P(i, m));
  const n = new V3();
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    n.x += (p.y - q.y) * (p.z + q.z);
    n.y += (p.z - q.z) * (p.x + q.x);
    n.z += (p.x - q.x) * (p.y + q.y);
  });
  if (n.length() < 1e-9) return null;
  n.normalize();
  const d = n.dot(pts[0]);
  return pts.every((p) => Math.abs(n.dot(p) - d) < 1e-3) ? { n, pts } : null;
}

function addFace(loop) {
  const key = [...loop].sort((x, y) => x - y).join();
  if (model.f.some((f) => [...f].sort((x, y) => x - y).join() === key) || !planeOf(loop)) return false;
  model.f.push(loop);
  return true;
}

function faceGeometry(loop, m, holes = []) {
  const plane = planeOf(loop, m);
  if (!plane) return null;
  const { n, pts } = plane;
  const { u, w } = frame(n);
  const hp = holes.map((h) => h.map((i) => P(i, m)));
  const flat = (ps) => ps.map((p) => new THREE.Vector2(p.dot(u), p.dot(w)));
  const tris = THREE.ShapeUtils.triangulateShape(flat(pts), hp.map(flat));
  const g = new THREE.BufferGeometry().setFromPoints([...pts, ...hp.flat()]);
  g.setIndex(tris.flat());
  g.computeVertexNormals();
  return g;
}

// Le point pt est-il enfermé dans un volume ? (deux rayons partant vers dir : nombre impair de faces traversées)
function insideSolid(pt, dir, skip) {
  const hit = new V3(), A = new V3(), B = new V3(), C = new V3();
  const tilt = [new V3(0.13, 0.071, 0.037), new V3(-0.061, 0.029, 0.117)];
  return tilt.every((t) => {
    const r = new THREE.Ray(pt, dir.clone().add(t).normalize());
    let n = 0;
    model.f.forEach((loop, i) => {
      if (i === skip) return;
      const g = faceGeometry(loop, model, model.h[i]);
      if (!g) return;
      const pos = g.attributes.position, idx = g.index.array;
      for (let k = 0; k < idx.length; k += 3) {
        A.fromBufferAttribute(pos, idx[k]); B.fromBufferAttribute(pos, idx[k + 1]); C.fromBufferAttribute(pos, idx[k + 2]);
        if (r.intersectTriangle(A, B, C, false, hit)) { n++; break; }
      }
      g.dispose();
    });
    return n % 2 === 1;
  });
}

// Un point bien à l'intérieur de la face fi
function facePoint(fi, m = model) {
  const g = faceGeometry(m.f[fi], m, m.h[fi]);
  if (!g) return null;
  const pos = g.attributes.position, idx = g.index.array;
  let best = null, size = -1;
  for (let k = 0; k < idx.length; k += 3) {
    const [A, B, C] = [0, 1, 2].map((j) => new V3().fromBufferAttribute(pos, idx[k + j]));
    const s = B.clone().sub(A).cross(C.clone().sub(A)).lengthSq();
    if (s > size) { size = s; best = A.add(B).add(C).divideScalar(3); }
  }
  g.dispose();
  return best;
}

// Ajoute à un contour les points posés sur ses côtés (traits coupés en route)
function fillLoop(loop) {
  return loop.flatMap((a, k) => {
    const b = loop[(k + 1) % loop.length], A = P(a), B = P(b), on = [];
    model.v.forEach((_, i) => { const t = i !== a && i !== b ? onSegment(P(i), A, B) : null; if (t !== null) on.push([t, i]); });
    return [a, ...on.sort((x, y) => x[0] - y[0]).map((x) => x[1])];
  });
}

const edgeKey = (a, b) => (a < b ? a + '>' + b : b + '>' + a);
const usedEdges = () => new Set(model.f.flatMap((l, i) => [l, ...model.h[i]]).flatMap((l) => l.map((v, k) => edgeKey(v, l[(k + 1) % l.length]))));

// Deux faces posées l'une sur l'autre dans un même plan s'annulent : il ne reste que les parties couvertes une seule fois.
// C'est ce qui creuse un trou quand on enfonce une face jusqu'à la face d'en face.
function resolvePlane(pl) {
  const on = (i) => Math.abs(pl.n.dot(P(i)) - pl.d) < 1e-3;
  const old = model.f.flatMap((l, i) => (l.every(on) && planeOf(l) ? [i] : []));
  if (old.length < 2) return;
  const { regions, at } = regionsIn(pl, on);
  const cover = (pt) => old.filter((i) => insidePoly(pt, model.f[i].map(at)) && !model.h[i].some((h) => insidePoly(pt, h.map(at))));
  const made = [];
  let overlap = false;
  for (const r of regions) {
    const pt = interiorPoint(r, at);
    const c = pt ? cover(pt) : [];
    if (c.length > 1) overlap = true;
    if (c.length !== 1) continue;
    made.push([planeOf(r.loop).n.dot(planeOf(model.f[c[0]]).n) < 0 ? [...r.loop].reverse() : r.loop, r.holes]);
  }
  if (!overlap) return;
  const drop = new Set(old);
  model.f = model.f.filter((_, i) => !drop.has(i));
  model.h = model.h.filter((_, i) => !drop.has(i));
  made.forEach(([l, h]) => { model.f.push(l); model.h.push(h); });
}

// Épaissir : copie du modèle où la face fi est tirée (ou enfoncée) de d le long de sa normale.
// Comme dans SketchUp : une face posée sur un volume disparaît (le volume grandit ou se creuse),
// et une face enfoncée jusqu'à la face d'en face fait un trou.
function extruded(src, fi, n, d) {
  const saved = model;
  model = normalize(JSON.parse(JSON.stringify(src)));
  try {
    if (Math.abs(d) < 1e-6) return model;
    const pt = facePoint(fi);
    const solid = pt && [1, -1].some((k) => insideSolid(pt.clone().addScaledVector(n, k * 1e-3), n.clone().multiplyScalar(k), fi));
    const used0 = usedEdges();
    const free = new Set(model.e.map(([a, b]) => edgeKey(a, b)).filter((k) => !used0.has(k))); // traits seuls, dessinés à la main
    const loops = [model.f[fi], ...model.h[fi]].map((l) => [...l]);
    const tops = loops.map((l) => l.map((i) => addVertex(P(i).addScaledVector(n, d))));
    if (solid) { model.f.splice(fi, 1); model.h.splice(fi, 1); }
    const first = model.f.length;
    loops.forEach((l, j) => l.forEach((a, k) => {
      const b = l[(k + 1) % l.length], a2 = tops[j][k], b2 = tops[j][(k + 1) % l.length];
      model.f.push([a, b, b2, a2]);
      model.h.push([]);
    }));
    model.f.push(tops[0]);
    model.h.push(tops.slice(1));
    loops.forEach((l, j) => l.forEach((a, k) => { insertEdge(a, tops[j][k]); insertEdge(tops[j][k], tops[j][(k + 1) % l.length]); }));
    for (let i = first; i < model.f.length; i++) { model.f[i] = fillLoop(model.f[i]); model.h[i] = model.h[i].map(fillLoop); }
    // Plans à remettre au propre : celui de la face de départ et ceux des nouvelles faces
    const planes = [];
    const addPlane = (loop) => {
      const pl = planeOf(loop);
      if (!pl) return;
      const dd = pl.n.dot(pl.pts[0]);
      if (!planes.some((q) => Math.abs(Math.abs(q.n.dot(pl.n)) - 1) < 1e-6 && Math.abs(q.d - Math.sign(q.n.dot(pl.n)) * dd) < 1e-3)) planes.push({ n: pl.n, d: dd });
    };
    addPlane(loops[0]);
    for (let i = first; i < model.f.length; i++) addPlane(model.f[i]);
    planes.forEach(resolvePlane);
    // Faces aplaties et traits qui ne bordent plus aucune face
    const keep = model.f.map((l) => !!planeOf(l));
    model.f = model.f.filter((_, i) => keep[i]);
    model.h = model.h.filter((_, i) => keep[i]);
    const used = usedEdges();
    model.e = model.e.filter(([a, b]) => used.has(edgeKey(a, b)) || free.has(edgeKey(a, b)));
    compact();
    return model;
  } finally {
    model = saved;
  }
}

// Pièces : groupes de points reliés entre eux par des traits ou des faces
function pieceOf(vertex) {
  const parent = model.v.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  model.e.forEach(([a, b]) => (parent[find(a)] = find(b)));
  model.f.forEach((f, k) => [...f, ...(model.h[k] ?? []).flat()].forEach((v) => (parent[find(v)] = find(f[0]))));
  const id = find(vertex);
  const verts = new Set(model.v.flatMap((_, i) => (find(i) === id ? [i] : [])));
  const faces = new Set(model.f.flatMap((f, k) => (verts.has(f[0]) ? [k] : [])));
  return { verts, faces };
}

// Points stratégiques d'une pièce : coins, milieux des traits, centres des faces
function keyPoints(pc) {
  const pts = [...pc.verts].map((i) => ({ p: P(i), type: 'vertex' }));
  model.e.forEach(([a, b]) => pc.verts.has(a) && pts.push({ p: P(a).lerp(P(b), 0.5), type: 'mid' }));
  pc.faces.forEach((k) => {
    const loop = model.f[k];
    pts.push({ p: loop.reduce((s, i) => s.add(P(i)), new V3()).divideScalar(loop.length), type: 'center' });
  });
  return pts;
}

function translated(src, verts, d) {
  const m = JSON.parse(JSON.stringify(src));
  verts.forEach((i) => { m.v[i] = [m.v[i][0] + d.x, m.v[i][1] + d.y, m.v[i][2] + d.z]; });
  return m;
}

// Supprime les points qui ne servent plus et renumérote
function compact() {
  const used = new Set([...model.e.flat(), ...model.f.flat(), ...model.h.flat(2)]);
  if (chain !== null) used.add(chain);
  const map = new Map(), v = [];
  model.v.forEach((p, i) => { if (used.has(i)) { map.set(i, v.length); v.push(p); } });
  model.v = v;
  model.e = model.e.map((e) => e.map((i) => map.get(i)));
  model.f = model.f.map((f) => f.map((i) => map.get(i)));
  model.h = model.h.map((hs) => hs.map((h) => h.map((i) => map.get(i))));
  if (chain !== null) chain = map.get(chain);
}

// ---------- Affichage ----------
const faceMat = new THREE.MeshStandardMaterial({ color: 0xc9c1af, side: THREE.DoubleSide, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const hotFaceMat = faceMat.clone();
hotFaceMat.color.set(0x7fa0e6);
const edgeMat = new THREE.LineBasicMaterial({ color: 0x14161b });
const drawing = new THREE.Group();
scene.add(drawing);
let hotFaces = new Set(); // faces surlignées (Épaissir, Déplacer)
const sel = { faces: new Set(), edges: new Set() }; // sélection (outil Sélection)
const selFaceMat = faceMat.clone();
selFaceMat.color.set(0x4f8cff);
const selEdgeMat = new THREE.LineBasicMaterial({ color: 0x4f8cff });

function rebuild(m = model) {
  drawing.children.forEach((o) => o.geometry.dispose());
  drawing.clear();
  m.f.forEach((loop, i) => {
    const g = faceGeometry(loop, m, m.h?.[i]);
    if (!g) return;
    const mesh = new THREE.Mesh(g, sel.faces.has(i) && m === model ? selFaceMat : hotFaces.has(i) ? hotFaceMat : faceMat);
    mesh.userData.face = i;
    drawing.add(mesh);
  });
  for (const selected of [false, true]) {
    const pts = m.e.filter((_, i) => (sel.edges.has(i) && m === model) === selected).flatMap(([a, b]) => [P(a, m), P(b, m)]);
    if (pts.length) drawing.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), selected ? selEdgeMat : edgeMat));
  }
}

// Aperçu du trait en cours : un trait épais bordé de clair, visible sur le fond comme sur les faces
function previewLine(color, linewidth, opacity, order) {
  const l = new Line2(new LineGeometry().setPositions([0, 0, 0, 1, 0, 0]), new LineMaterial({ color, linewidth, transparent: true, opacity, depthWrite: false }));
  l.renderOrder = order;
  l.frustumCulled = false;
  return l;
}
const previewHalo = previewLine(0xffffff, 6, 0.6, 1);
const previewCore = previewLine(0x14161b, 2.5, 1, 2);
const preview = new THREE.Group().add(previewHalo, previewCore);
preview.visible = false;
scene.add(preview);
function setPreview(a, b, axis) {
  for (const l of [previewHalo, previewCore]) {
    l.geometry.dispose();
    l.geometry = new LineGeometry().setPositions([a.x, a.y, a.z, b.x, b.y, b.z]);
  }
  previewCore.material.color.setHex(AXIS_COLORS[axis] ?? 0x14161b);
  preview.visible = true;
}
// Pastilles des points stratégiques (dessinées par-dessus la vue 3D)
const marksEl = Object.assign(document.createElement('div'), { id: 'marks' });
view.append(marksEl);
let marks = [];
// Recale les pastilles à chaque image (zoom, rotation, déplacement de la vue)
function placeMarkers() {
  [...marksEl.children].forEach((el, k) => {
    const [x, y, z] = toScreen(marks[k].p);
    Object.assign(el.style, { left: x + 'px', top: y + 'px', display: z < 1 ? '' : 'none' });
  });
}
function showMarkers(pts) {
  marks = pts;
  marksEl.replaceChildren(...pts.map((k) => {
    const [x, y, z] = toScreen(k.p);
    const el = document.createElement('i');
    el.className = k.type;
    Object.assign(el.style, { left: x + 'px', top: y + 'px', display: z < 1 ? '' : 'none' });
    return el;
  }));
}
const AXIS_COLORS = { x: 0xd94040, y: 0x2fa84f, z: 0x3a6fd9, par: 0xc026d3 };
const AXIS_INFO = { x: ['Axe rouge', '#d94040'], y: ['Vertical', '#2fa84f'], z: ['Axe bleu', '#3a6fd9'], par: ['Parallèle', '#c026d3'] };
const SNAP_INFO = { vertex: ['Extrémité', '#2fa84f'], mid: ['Milieu', '#14b8c4'], align: ['Aligné avec un point', '#9b51e0'], center: ['Centre de la face', '#3a6fd9'], edge: ["Sur l'arête", '#d94040'], face: ['Sur la face', '#3a6fd9'] };

// ---------- Aimantation du curseur ----------
const ray = new THREE.Raycaster();
function toScreen(p) {
  const q = p.clone().project(camera);
  return [((q.x + 1) / 2) * canvas.clientWidth, ((1 - q.y) / 2) * canvas.clientHeight, q.z];
}

function nearestVertex(mx, my, tol, skip) {
  let best = null;
  model.v.forEach((_, i) => {
    if (skip?.has(i)) return;
    const [x, y, z] = toScreen(P(i));
    const d = Math.hypot(x - mx, y - my);
    if (z < 1 && d < tol) { tol = d; best = { p: P(i), type: 'vertex', index: i }; }
  });
  return best;
}

function nearestEdge(mx, my, tol, skip) {
  let best = null;
  model.e.forEach(([a, b], i) => {
    if (skip?.has(a)) return;
    const A = P(a), B = P(b);
    const [ax, ay, az] = toScreen(A), [bx, by, bz] = toScreen(B);
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    if (az > 1 || bz > 1 || !len) return;
    let t = ((mx - ax) * dx + (my - ay) * dy) / len;
    if (t <= 0.02 || t >= 0.98) return;
    const d = Math.hypot(ax + t * dx - mx, ay + t * dy - my);
    if (d >= tol) return;
    tol = d;
    let s = rayToSegment(A, B); // position exacte sur le trait en 3D (l'écran déforme les distances)
    const mid = Math.abs(s - 0.5) < 0.05;
    if (mid) s = 0.5;
    best = { p: A.lerp(B, s), type: mid ? 'mid' : 'edge', index: i };
  });
  return best;
}

// Position (0 à 1) sur le segment AB du point le plus proche du rayon de la souris
function rayToSegment(A, B) {
  const u = B.clone().sub(A), w0 = A.clone().sub(ray.ray.origin), r = ray.ray.direction;
  const a = u.dot(u), b = u.dot(r), d = u.dot(w0), e = r.dot(w0);
  const den = a - b * b;
  return den < 1e-12 ? 0.5 : THREE.MathUtils.clamp((b * e - d) / den, 0, 1);
}

function pointer(ev) {
  const r = canvas.getBoundingClientRect();
  const mx = ev.clientX - r.left, my = ev.clientY - r.top;
  ray.setFromCamera(new THREE.Vector2((mx / r.width) * 2 - 1, -(my / r.height) * 2 + 1), camera);
  return [mx, my];
}
const faceUnder = (skip) => ray.intersectObjects(drawing.children.filter((o) => o.isMesh && !skip?.has(o.userData.face)))[0];

const WORLD_AXES = [{ axis: 'x', d: new V3(1, 0, 0) }, { axis: 'y', d: new V3(0, 1, 0) }, { axis: 'z', d: new V3(0, 0, 1) }];
let axisLock = null; // axe bloqué avec Maj : { axis, d }

// Paramètre t du point de la droite (o + t·d) le plus proche du rayon de la souris
function lineParam(o, d) {
  const { origin: O, direction: R } = ray.ray;
  const w = o.clone().sub(O), b = d.dot(R), den = 1 - b * b;
  return den < 1e-6 ? null : (b * R.dot(w) - d.dot(w)) / den;
}

// Directions qu'on peut suivre : les 3 axes, puis celles des traits existants (parallèle)
function directions() {
  const out = [...WORLD_AXES];
  for (const [a, b] of model.e) {
    const d = P(b).sub(P(a));
    if (d.lengthSq() < 1e-9) continue;
    d.normalize();
    if (out.some((c) => Math.abs(c.d.dot(d)) > 0.9995)) continue;
    out.push({ axis: 'par', d });
    if (out.length > 40) break;
  }
  return out;
}

// Point sur l'une des directions partant de last, si la souris est près de cette direction à l'écran
function onDirection(last, mx, my, skip, dirs, tol) {
  let best = null;
  for (const c of dirs) {
    const t0 = lineParam(last, c.d);
    if (t0 === null) continue;
    const [x, y, z] = toScreen(last.clone().addScaledVector(c.d, t0));
    const dist = Math.hypot(x - mx, y - my);
    if (z >= 1 || dist >= tol) continue;
    tol = dist;
    best = { p: last.clone().addScaledVector(c.d, snapStep(t0)), type: 'free', axis: c.axis, d: c.d };
  }
  if (!best) return null;
  // … et qui s'arrête pile au niveau d'un point existant
  const [px, py] = toScreen(best.p);
  for (let i = 0; i < model.v.length; i++) {
    if (skip.has(i)) continue;
    const t = P(i).sub(last).dot(best.d);
    if (Math.abs(t) < 1e-6) continue;
    const q = last.clone().addScaledVector(best.d, t);
    const [x, y, z] = toScreen(q);
    if (z < 1 && Math.hypot(x - px, y - py) < 10) return { ...best, p: q, aligned: true };
  }
  return best;
}

// Axe dont la direction à l'écran ressemble le plus au geste de la souris
function axisUnderMouse(last, mx, my) {
  const [lx, ly] = toScreen(last);
  const m = new THREE.Vector2(mx - lx, my - ly);
  if (m.lengthSq() < 9) return null;
  m.normalize();
  let best = null, score = -1;
  for (const c of WORLD_AXES) {
    const [x, y] = toScreen(last.clone().add(c.d));
    const s = new THREE.Vector2(x - lx, y - ly);
    if (s.lengthSq() < 1e-6) continue;
    const k = Math.abs(s.normalize().dot(m));
    if (k > score) { score = k; best = c; }
  }
  return best;
}

// Point visé par la souris, avec aimantation. last : point de départ ; skip : points (et faces) à ignorer
function computeHover(ev, last = chain !== null ? P(chain) : null, skip = new Set(chain !== null ? [chain] : []), skipFaces = null) {
  const [mx, my] = pointer(ev);
  const snapped = nearestVertex(mx, my, 12, skip) ?? nearestEdge(mx, my, 8, skip);

  // Maj : on bloque l'axe suivi, ou celui qui va dans le sens de la souris
  if (ev.shiftKey && last) {
    axisLock ??= hover?.d ? { axis: hover.axis, d: hover.d } : axisUnderMouse(last, mx, my);
    if (axisLock) {
      const { axis, d } = axisLock;
      if (snapped) return { p: last.clone().addScaledVector(d, snapped.p.clone().sub(last).dot(d)), type: 'free', axis, d, aligned: true, locked: true };
      const h = onDirection(last, mx, my, skip, [axisLock], Infinity);
      if (h) return { ...h, locked: true };
    }
  } else axisLock = null;

  if (snapped) return snapped;

  // Le long d'un axe (rouge, vert, bleu) ou parallèle à un trait existant
  if (last) {
    const [lx, ly] = toScreen(last);
    if (Math.hypot(mx - lx, my - ly) > 6) {
      const h = onDirection(last, mx, my, skip, directions(), 10);
      if (h) return h;
    }
  }

  const face = faceUnder(skipFaces);
  if (face) return { p: face.point.clone(), type: 'face', index: face.object.userData.face };

  // Sol, ou hauteur du dernier point
  const hit = ray.ray.intersectPlane(new THREE.Plane(new V3(0, 1, 0), -(last ? last.y : 0)), new V3());
  if (!hit) return null;
  hit.x = snapStep(hit.x);
  hit.z = snapStep(hit.z);

  // Aligné : à la verticale d'un point existant
  for (let i = 0; i < model.v.length; i++) {
    if (skip.has(i)) continue;
    const q = new V3(model.v[i][0], hit.y, model.v[i][2]);
    const [x, y, z] = toScreen(q);
    if (z < 1 && Math.hypot(x - mx, y - my) < 10) return { p: q, type: 'align' };
  }
  return { p: hit, type: 'free' };
}

// ---------- Outils ----------
let tool = 'pencil';
let chain = null; // dernier point du trait en cours
let hover = null;
let push = null; // épaississement en cours : { face, n, center, start, dist }
let move = null; // déplacement en cours : { pc, base, delta }
let grab = null; // point stratégique visé avant de déplacer
let typed = ''; // longueur tapée au clavier
let lastMouse = null;
orbit.addEventListener('change', () => lastMouse && onMove(lastMouse)); // zoom ou rotation sans bouger la souris

const HINTS = {
  select: 'Clic : choisir une face ou un trait · Maj+clic : en ajouter · Glisser : sélectionner une zone · Clic droit : Supprimer',
  pencil: "Clic : poser un point · Suis un axe (rouge, vert, bleu) pour tracer droit · Maj : bloquer l'axe · Tape une longueur puis Entrée · Échap : arrêter · Un contour fermé crée une face",
  push: "Clic sur une face, bouge la souris, puis clic · Ou tape l'épaisseur puis Entrée · Échap : annuler",
  rotate: "Clic sur une pièce : pivot (sur une face, on tourne dans le plan de la face) · 2e clic : direction de départ · 3e clic : angle (aimanté sur 45° et 90°, sinon degré par degré · Ctrl : sans aimant) · Ou tape un angle puis Entrée · Échap : annuler",
  compass: 'Clic : centre du rond · 2e clic : rayon (molette : nombre de segments) · 3e clic : fin de l’arc (aimanté sur 45°, 90°, 180°…) · Double-clic : rond complet · Tape une valeur puis Entrée · Échap : annuler',
  measure: 'Survole un trait ou une face pour voir sa mesure · Clic sur un point puis sur un autre : distance entre les deux · Échap : effacer',
  move: 'Clic sur un point de la pièce, puis clic sur la destination · Ou tape une distance puis Entrée · Échap : annuler',
};

function setTool(t) {
  stopChain();
  cancelPush();
  cancelMove();
  cancelRotate(); cancelCompass(); cancelMeasure();
  clearSelection();
  tool = t;
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  view.classList.toggle('pencil', t === 'pencil');
  canvas.style.cursor = '';
  $('#hint').textContent = HINTS[t];
  $('#cursor').hidden = true;
  if (lastMouse) onMove(lastMouse);
}

function label(at, text) {
  const meas = $('#measure');
  meas.hidden = !at;
  if (!at) return;
  const [x, y] = toScreen(at);
  Object.assign(meas.style, { left: x + 'px', top: y + 'px' });
  meas.textContent = typed ? `${typed}${tool === 'rotate' || comp?.stage === 2 ? '°' : ' ' + unit} ⏎` : text;
}

function onMove(ev) {
  if (tool === 'pencil') pencilMove(ev);
  else if (tool === 'push') pushMove(ev);
  else if (tool === 'rotate') rotateMove(ev);
  else if (tool === 'move') moveMove(ev);
  else if (tool === 'compass') compassMove(ev);
  else if (tool === 'measure') measureMove(ev);
  else selectMove(ev);
}

function showCursor(h) {
  const cur = $('#cursor');
  const info = h && (SNAP_INFO[h.type] ?? AXIS_INFO[h.axis]);
  cur.hidden = !info;
  if (!info) return;
  const [x, y] = toScreen(h.p);
  const [text, color] = info;
  Object.assign(cur.style, { left: x + 'px', top: y + 'px', borderColor: color });
  $('#cursor-label').textContent = text + (h.locked ? ' · bloqué' : '') + (h.aligned ? ' · aligné' : '');
}

function pencilMove(ev) {
  hover = computeHover(ev);
  showCursor(hover);
  const last = chain !== null && hover ? P(chain) : null;
  if (!last) { preview.visible = false; return label(null); }
  setPreview(last, hover.p, hover.axis);
  label(last.clone().lerp(hover.p, 0.5), show(last.distanceTo(hover.p)));
}

function stopChain() {
  typed = '';
  if (chain === null) return;
  chain = null;
  compact();
  rebuild();
  preview.visible = false;
  label(null);
}

function placePoint(idx) {
  typed = '';
  if (chain === null) chain = idx;
  else if (idx !== chain) {
    const closed = addEdge(chain, idx);
    chain = closed ? null : idx;
    commit();
  }
  rebuild();
  if (lastMouse) onMove(lastMouse);
}

function pencilClick(ev) {
  const h = computeHover(ev);
  if (h) placePoint(h.type === 'edge' || h.type === 'mid' ? splitEdge(h.index, h.p) : addVertex(h.p));
}

// Distance le long de la normale de la face, d'après la souris
function alongNormal(ev) {
  pointer(ev);
  const { origin: o, direction: r } = ray.ray;
  const w0 = push.center.clone().sub(o);
  const b = push.n.dot(r);
  const den = 1 - b * b;
  return den < 1e-6 ? push.start : (b * r.dot(w0) - push.n.dot(w0)) / den;
}

function pushMove(ev) {
  if (!push) {
    pointer(ev);
    const f = faceUnder();
    const idx = f ? f.object.userData.face : -1;
    if (!hotFaces.has(idx) || hotFaces.size !== 1) { hotFaces = new Set(idx >= 0 ? [idx] : []); rebuild(); }
    return;
  }
  const raw = alongNormal(ev) - push.start;
  const tol = camera.position.distanceTo(push.center) * 0.015;
  const level = push.levels.reduce((best, l) => (Math.abs(l - raw) < Math.abs((best ?? Infinity) - raw) && Math.abs(l - raw) < tol ? l : best), null);
  push.dist = level ?? snapStep(raw);
  rebuild(extruded(model, push.face, push.n, push.dist));
  label(push.center.clone().addScaledVector(push.n, push.dist / 2), show(Math.abs(push.dist)) + (level !== null ? ' · au niveau d’une face' : ''));
}

function pushClick(ev) {
  if (push) return finishPush(push.dist);
  pointer(ev);
  const f = faceUnder();
  if (!f) return;
  const face = f.object.userData.face;
  const { n, pts } = planeOf(model.f[face]);
  const center = pts.reduce((s, p) => s.add(p), new V3()).divideScalar(pts.length);
  hotFaces = new Set();
  // Hauteurs des autres faces parallèles : on s'y aimante (affleurer une face voisine, traverser jusqu'à la face d'en face)
  const levels = model.f.flatMap((l) => { const pl = planeOf(l); return pl && Math.abs(Math.abs(pl.n.dot(n)) - 1) < 1e-6 ? [n.dot(pl.pts[0]) - n.dot(center)] : []; }).filter((x) => Math.abs(x) > 1e-4);
  push = { face, n, center, start: 0, dist: 0, levels };
  push.start = alongNormal(ev);
}

function finishPush(dist) {
  const { face, n } = push;
  push = null;
  typed = '';
  label(null);
  if (Math.abs(dist) > 1e-6) {
    model = extruded(model, face, n, dist);
    commit();
  }
  rebuild();
}

function cancelPush() {
  typed = '';
  if (!push) return;
  push = null;
  label(null);
  rebuild();
}

// ---------- Déplacer ----------
function moveMove(ev) {
  if (!move) {
    const [mx, my] = pointer(ev);
    const f = faceUnder();
    const v = f ? model.f[f.object.userData.face][0] : (nearestEdge(mx, my, 10) ? model.e[nearestEdge(mx, my, 10).index][0] : nearestVertex(mx, my, 12)?.index);
    const pc = v !== undefined ? pieceOf(v) : null;
    const pts = pc ? keyPoints(pc) : [];
    let best = null, tol = 14;
    for (const k of pts) {
      const [x, y, z] = toScreen(k.p);
      const d = Math.hypot(x - mx, y - my);
      if (z < 1 && d < tol) { tol = d; best = k; }
    }
    grab = best && { pc, base: best.p };
    showMarkers(pts);
    showCursor(best);
    const faces = pc ? pc.faces : new Set();
    if ([...faces].join() !== [...hotFaces].join()) { hotFaces = faces; rebuild(); }
    return;
  }
  hover = computeHover(ev, move.base, move.pc.verts, move.pc.faces);
  if (!hover) return;
  move.delta = hover.p.clone().sub(move.base);
  showCursor(hover);
  rebuild(translated(model, move.pc.verts, move.delta));
  setPreview(move.base, hover.p, hover.axis);
  label(move.base.clone().lerp(hover.p, 0.5), show(move.delta.length()));
}

function moveClick() {
  if (move) return finishMove(move.delta);
  if (!grab) return;
  move = { ...grab, delta: new V3() };
  hotFaces = new Set();
  showMarkers([]);
}

function finishMove(delta) {
  const { pc } = move;
  move = null;
  typed = '';
  preview.visible = false;
  label(null);
  if (delta.lengthSq() > 1e-12) {
    model = translated(model, pc.verts, delta);
    commit();
  }
  rebuild();
  if (lastMouse) onMove(lastMouse);
}

function cancelMove() {
  typed = '';
  grab = null;
  showMarkers([]);
  hotFaces = new Set();
  if (!move) return;
  move = null;
  preview.visible = false;
  label(null);
  rebuild();
}

// ---------- Pivoter ----------
let rot = null; // rotation en cours : { pc, pivot, n, ref, v, angle }
let rotGrab = null; // pivot visé avant le premier clic
const protractor = new THREE.Group(); // rapporteur dessiné autour du pivot
{
  const ring = [], ticks = [];
  for (let k = 0; k <= 72; k++) ring.push(new V3(Math.cos((k / 72) * Math.PI * 2), Math.sin((k / 72) * Math.PI * 2), 0));
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2, r = k % 3 ? 0.9 : k % 6 ? 0.8 : 0.7; // grands traits à 90°, moyens à 45°
    ticks.push(new V3(Math.cos(a) * r, Math.sin(a) * r, 0), new V3(Math.cos(a), Math.sin(a), 0));
  }
  const mat = new THREE.LineBasicMaterial({ color: 0x4f8cff, depthTest: false, transparent: true });
  protractor.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ring), mat), new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ticks), mat));
  protractor.children.forEach((c) => (c.renderOrder = 3));
}
protractor.visible = false;
scene.add(protractor);
const refLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(), new V3(1, 0, 0)]), new THREE.LineBasicMaterial({ color: 0x4f8cff, depthTest: false, transparent: true }));
refLine.renderOrder = 3;
refLine.visible = false;
scene.add(refLine);

function showProtractor(pivot, n) {
  protractor.visible = !!pivot;
  if (!pivot) return;
  protractor.position.copy(pivot);
  protractor.quaternion.setFromUnitVectors(new V3(0, 0, 1), n);
  protractor.scale.setScalar(camera.position.distanceTo(pivot) * 0.08);
}

// Axe de rotation : la normale de la face visée (calée sur un axe si elle en est proche), sinon la verticale
function rotAxis(f) {
  if (!f) return new V3(0, 1, 0);
  const n = planeOf(model.f[f.object.userData.face]).n.clone();
  const near = WORLD_AXES.find((c) => Math.abs(c.d.dot(n)) > Math.cos(THREE.MathUtils.degToRad(8)));
  return near ? near.d.clone() : n;
}

// Copie du modèle où les points verts tournent de deg degrés autour de l'axe (pivot, n)
function rotated(src, verts, pivot, n, deg) {
  const m = JSON.parse(JSON.stringify(src));
  const q = new THREE.Quaternion().setFromAxisAngle(n, THREE.MathUtils.degToRad(deg));
  verts.forEach((i) => { const p = P(i, m).sub(pivot).applyQuaternion(q).add(pivot); m.v[i] = [p.x, p.y, p.z]; });
  return m;
}

function rotateMove(ev) {
  if (!rot) {
    const [mx, my] = pointer(ev);
    const f = faceUnder();
    const e = nearestEdge(mx, my, 10);
    const v = f ? model.f[f.object.userData.face][0] : e ? model.e[e.index][0] : nearestVertex(mx, my, 12)?.index;
    const pc = v !== undefined ? pieceOf(v) : null;
    const pts = pc ? keyPoints(pc) : [];
    let best = null, tol = 14;
    for (const k of pts) {
      const [x, y, z] = toScreen(k.p);
      const d = Math.hypot(x - mx, y - my);
      if (z < 1 && d < tol) { tol = d; best = k; }
    }
    const pivot = best ? best.p : f ? f.point.clone() : null;
    rotGrab = pc && pivot ? { pc, pivot, n: rotAxis(f) } : null;
    showMarkers(pts);
    showCursor(best ?? (f ? { p: f.point, type: 'face' } : null));
    showProtractor(rotGrab?.pivot, rotGrab?.n);
    const faces = pc ? pc.faces : new Set();
    if ([...faces].join() !== [...hotFaces].join()) { hotFaces = faces; rebuild(); }
    return;
  }
  pointer(ev);
  const hit = ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(rot.n, rot.pivot), new V3());
  if (!hit || hit.distanceToSquared(rot.pivot) < 1e-12) return;
  rot.v = hit.sub(rot.pivot);
  const tip = rot.pivot.clone().addScaledVector(rot.v.clone().normalize(), protractor.scale.x * 1.3);
  setPreview(rot.pivot, tip, null);
  if (!rot.ref) return label(tip, 'Clic : direction de départ');
  let a = THREE.MathUtils.radToDeg(Math.atan2(rot.n.dot(new V3().crossVectors(rot.ref, rot.v)), rot.ref.dot(rot.v)));
  const k45 = Math.round(a / 45) * 45;
  const snap = !ev.ctrlKey && Math.abs(a - k45) <= 3; // aimanté sur 0, 45, 90, 135, 180°… sinon degré par degré
  a = snap ? k45 : Math.round(a);
  rot.angle = a;
  rebuild(rotated(model, rot.pc.verts, rot.pivot, rot.n, a));
  label(tip, `${a}°${snap ? ' ✓' : ''}`);
}

function rotateClick() {
  if (!rot) {
    if (!rotGrab) return;
    rot = { ...rotGrab, ref: null, v: null, angle: 0 };
    hotFaces = new Set();
    showMarkers([]);
    $('#cursor').hidden = true;
    rebuild();
    return;
  }
  if (!rot.ref) {
    if (!rot.v) return;
    rot.ref = rot.v.clone().normalize();
    refLine.geometry.setFromPoints([rot.pivot, rot.pivot.clone().addScaledVector(rot.ref, protractor.scale.x * 1.3)]);
    refLine.visible = true;
    return;
  }
  finishRotate(rot.angle);
}

function endRotate() {
  rot = null;
  typed = '';
  preview.visible = false;
  refLine.visible = false;
  protractor.visible = false;
  label(null);
}

function finishRotate(deg) {
  const { pc, pivot, n } = rot;
  endRotate();
  if (Math.abs(deg) > 1e-9) {
    model = rotated(model, pc.verts, pivot, n, deg);
    commit();
  }
  rebuild();
  if (lastMouse) onMove(lastMouse);
}

function cancelRotate() {
  typed = '';
  rotGrab = null;
  protractor.visible = false;
  if (!rot) return;
  endRotate();
  rebuild();
}

// ---------- Compas ----------
let comp = null; // rond en cours : { c, n, stage: 1 (rayon) puis 2 (angle), u, v, r, raw, prev, sweep }
let compGrab = null; // centre visé avant le premier clic
let segments = 24; // nombre de segments d'un rond complet (molette)
const arcLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x14161b, depthTest: false, transparent: true }));
arcLine.renderOrder = 3;
arcLine.frustumCulled = false;
arcLine.visible = false;
scene.add(arcLine);

function arcPoints(full) {
  const { c, u, v, r } = comp, total = full ? 360 : comp.sweep;
  const segs = full ? segments : Math.max(1, Math.round((segments * Math.abs(total)) / 360));
  const pts = [];
  for (let k = 0; k <= segs; k++) {
    const a = THREE.MathUtils.degToRad((total * k) / segs);
    pts.push(c.clone().addScaledVector(u, r * Math.cos(a)).addScaledVector(v, r * Math.sin(a)));
  }
  return pts;
}

// Point visé dans le plan du rond (aimanté sur les points et les traits)
function onCompassPlane(ev) {
  const [mx, my] = pointer(ev);
  const s = nearestVertex(mx, my, 12) ?? nearestEdge(mx, my, 8);
  const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(comp.n, comp.c);
  return s ? pl.projectPoint(s.p, new V3()) : ray.ray.intersectPlane(pl, new V3());
}

function compassMove(ev) {
  if (!comp) {
    const h = computeHover(ev, null, new Set());
    compGrab = h ? { c: h.p.clone(), n: rotAxis(faceUnder()) } : null;
    showCursor(h);
    arcLine.visible = false;
    return label(null);
  }
  const hit = onCompassPlane(ev);
  if (!hit) return;
  const w = hit.sub(comp.c);
  if (comp.stage === 1) {
    if (w.lengthSq() < 1e-12) return;
    comp.u = w.clone().normalize();
    comp.v = new V3().crossVectors(comp.n, comp.u);
    comp.r = snapStep(w.length());
    const pts = arcPoints(true);
    arcLine.geometry.setFromPoints(pts);
    arcLine.visible = true;
    setPreview(comp.c, pts[0]);
    return label(comp.c.clone().lerp(pts[0], 0.5), `Rayon ${show(comp.r)} · ${segments} segments`);
  }
  // Angle parcouru depuis le point de départ (on peut faire plusieurs fois le tour : il s'arrête à 360°)
  const a = THREE.MathUtils.radToDeg(Math.atan2(w.dot(comp.v), w.dot(comp.u)));
  comp.raw = THREE.MathUtils.clamp(comp.raw + ((a - comp.prev + 540) % 360) - 180, -360, 360);
  comp.prev = a;
  const k45 = Math.round(comp.raw / 45) * 45;
  const snap = !ev.ctrlKey && Math.abs(comp.raw - k45) <= 4;
  comp.sweep = snap ? k45 : Math.round(comp.raw);
  const full = Math.abs(comp.sweep) >= 360;
  const pts = comp.sweep ? arcPoints(full) : [comp.c.clone().addScaledVector(comp.u, comp.r)];
  arcLine.geometry.setFromPoints(pts.length > 1 ? pts : [pts[0], pts[0]]);
  setPreview(comp.c, pts.at(-1));
  const segs = pts.length - 1;
  label(pts.at(-1), full ? `Rond complet · ${segments} segments` : `${Math.abs(comp.sweep)}°${snap ? ' ✓' : ''} · ${segs} segment${segs > 1 ? 's' : ''}`);
}

function compassClick() {
  if (!comp) {
    if (!compGrab) return;
    comp = { ...compGrab, stage: 1, r: 0 };
    $('#cursor').hidden = true;
    return;
  }
  if (comp.stage === 1) {
    if (!(comp.r > 0)) return;
    Object.assign(comp, { stage: 2, raw: 0, prev: 0, sweep: 0 });
    return lastMouse && onMove(lastMouse);
  }
  finishArc(Math.abs(comp.sweep) < 1 || Math.abs(comp.sweep) >= 360); // cliquer deux fois au même endroit : rond complet
}

function finishArc(full) {
  const idx = arcPoints(full).map(addVertex);
  for (let k = 1; k < idx.length; k++) addEdge(idx[k - 1], idx[k]);
  commit();
  endCompass();
  rebuild();
  if (lastMouse) onMove(lastMouse);
}

function endCompass() {
  comp = null;
  typed = '';
  arcLine.visible = false;
  preview.visible = false;
  label(null);
}

function cancelCompass() {
  compGrab = null;
  if (!comp) return;
  endCompass();
  rebuild();
}

// Molette pendant un rond : nombre de segments (sinon elle zoome)
view.addEventListener('wheel', (e) => {
  if (tool !== 'compass' || !comp) return;
  e.preventDefault();
  e.stopPropagation();
  const step = segments < 12 ? 1 : segments < 32 ? 2 : 4;
  segments = THREE.MathUtils.clamp(segments + (e.deltaY < 0 ? step : -step), 3, 360);
  if (lastMouse) onMove(lastMouse);
}, { capture: true, passive: false });

// ---------- Mètre ----------
let tape = null; // mesure en cours : { a, b, text }
const showArea = (cm2) => `${String(+(cm2 * UNITS[unit].perCm ** 2).toFixed(2)).replace('.', ',')} ${unit}²`;

function faceArea(i) {
  const g = faceGeometry(model.f[i], model, model.h[i]);
  if (!g) return 0;
  const pos = g.attributes.position, idx = g.index.array;
  let s = 0;
  for (let k = 0; k < idx.length; k += 3) {
    const [A, B, C] = [0, 1, 2].map((j) => new V3().fromBufferAttribute(pos, idx[k + j]));
    s += B.sub(A).cross(C.sub(A)).length() / 2;
  }
  g.dispose();
  return s;
}

function setHot(idx) {
  const faces = new Set(idx >= 0 ? [idx] : []);
  if ([...faces].join() !== [...hotFaces].join()) { hotFaces = faces; rebuild(); }
}

function measureMove(ev) {
  if (tape?.b) return label(tape.a.clone().lerp(tape.b, 0.5), tape.text);
  const h = computeHover(ev, tape?.a ?? null, new Set());
  showCursor(h);
  if (tape) {
    if (!h) return;
    setPreview(tape.a, h.p, h.axis);
    tape.p = h.p;
    return label(tape.a.clone().lerp(h.p, 0.5), show(tape.a.distanceTo(h.p)));
  }
  // Survol : longueur du trait ou surface de la face
  const [mx, my] = pointer(ev);
  const e = h?.type === 'vertex' ? null : nearestEdge(mx, my, 8);
  if (e) {
    const [a, b] = model.e[e.index];
    setHot(-1);
    setPreview(P(a), P(b), 'par');
    return label(P(a).lerp(P(b), 0.5), `Trait : ${show(P(a).distanceTo(P(b)))}`);
  }
  preview.visible = false;
  const f = faceUnder();
  setHot(f ? f.object.userData.face : -1);
  label(f ? f.point : null, f ? `Face : ${showArea(faceArea(f.object.userData.face))}` : '');
}

function measureClick() {
  if (!tape || tape.b) {
    const h = lastMouse && computeHover(lastMouse, null, new Set());
    preview.visible = false;
    tape = h ? { a: h.p.clone() } : null;
    setHot(-1);
    return lastMouse && onMove(lastMouse);
  }
  if (!tape.p) return;
  tape.b = tape.p.clone();
  const d = tape.b.clone().sub(tape.a);
  const parts = [['X', d.x], ['Y', d.y], ['Z', d.z]].filter(([, x]) => Math.abs(x) > 1e-4);
  tape.text = show(d.length()) + (parts.length > 1 ? ` (${parts.map(([k, x]) => `${k} ${show(Math.abs(x))}`).join(' · ')})` : '');
  label(tape.a.clone().lerp(tape.b, 0.5), tape.text);
}

function cancelMeasure() {
  if (tool !== 'measure' && !tape) return;
  tape = null;
  preview.visible = false;
  label(null);
  if (hotFaces.size) { hotFaces = new Set(); rebuild(); }
}

// ---------- Sélection ----------
function pickAt(ev) {
  const [mx, my] = pointer(ev);
  const e = nearestEdge(mx, my, 6);
  if (e) return { kind: 'edges', index: e.index };
  const f = faceUnder();
  return f ? { kind: 'faces', index: f.object.userData.face } : null;
}

function clearSelection() {
  if (!sel.faces.size && !sel.edges.size) return;
  sel.faces.clear();
  sel.edges.clear();
  rebuild();
}

function selectMove(ev) {
  if (box) return updateBox(ev);
  const pick = pickAt(ev);
  canvas.style.cursor = pick ? 'pointer' : 'default'; // la main
  const faces = new Set(pick?.kind === 'faces' ? [pick.index] : []);
  if ([...faces].join() !== [...hotFaces].join()) { hotFaces = faces; rebuild(); }
}

function selectClick(ev) {
  const pick = pickAt(ev);
  if (!ev.shiftKey) { sel.faces.clear(); sel.edges.clear(); }
  if (pick) {
    const set = sel[pick.kind];
    set.has(pick.index) ? set.delete(pick.index) : set.add(pick.index);
  }
  rebuild();
}

// Sélection par zone : glisser avec le clic gauche
let box = null;
const boxEl = Object.assign(document.createElement('div'), { id: 'selbox', hidden: true });
view.append(boxEl);
function updateBox(ev) {
  const r = canvas.getBoundingClientRect();
  box.x2 = ev.clientX - r.left;
  box.y2 = ev.clientY - r.top;
  Object.assign(boxEl.style, { left: Math.min(box.x1, box.x2) + 'px', top: Math.min(box.y1, box.y2) + 'px', width: Math.abs(box.x2 - box.x1) + 'px', height: Math.abs(box.y2 - box.y1) + 'px' });
  boxEl.hidden = false;
}
function finishBox(ev) {
  const x1 = Math.min(box.x1, box.x2), x2 = Math.max(box.x1, box.x2), y1 = Math.min(box.y1, box.y2), y2 = Math.max(box.y1, box.y2);
  box = null;
  boxEl.hidden = true;
  const inside = model.v.map((_, i) => { const [x, y, z] = toScreen(P(i)); return z < 1 && x >= x1 && x <= x2 && y >= y1 && y <= y2; });
  if (!ev.shiftKey) { sel.faces.clear(); sel.edges.clear(); }
  model.e.forEach(([a, b], i) => inside[a] && inside[b] && sel.edges.add(i));
  model.f.forEach((loop, i) => loop.every((v) => inside[v]) && sel.faces.add(i));
  rebuild();
}

// Clic droit → Supprimer
const ctxEl = $('#ctxmenu');
function openContext(ev) {
  const pick = pickAt(ev);
  if (pick && !sel[pick.kind].has(pick.index)) { sel.faces.clear(); sel.edges.clear(); sel[pick.kind].add(pick.index); rebuild(); }
  if (!sel.faces.size && !sel.edges.size) return;
  const r = view.getBoundingClientRect();
  Object.assign(ctxEl.style, { left: ev.clientX - r.left + 'px', top: ev.clientY - r.top + 'px' });
  ctxEl.hidden = false;
}
// Supprimer : un trait entre deux faces du même plan les fusionne en une seule face ;
// un trait en bord de face (ou entre deux plans différents) emporte les faces qui l'utilisent.
function deleteSelection() {
  ctxEl.hidden = true;
  const gone = [...sel.edges].map((i) => model.e[i]);
  const usesEdge = (loop, [a, b]) => loop.some((v, k) => { const w = loop[(k + 1) % loop.length]; return (v === a && w === b) || (v === b && w === a); });
  const usersOf = (ed) => model.f.flatMap((l, i) => ([l, ...model.h[i]].some((x) => usesEdge(x, ed)) ? [i] : []));
  const samePlane = (i, j) => {
    const p = planeOf(model.f[i]), q = planeOf(model.f[j]);
    return p && q && Math.abs(Math.abs(p.n.dot(q.n)) - 1) < 1e-6 && Math.abs(p.n.dot(q.pts[0]) - p.n.dot(p.pts[0])) < 1e-3;
  };
  const drop = new Set(sel.faces), merged = new Set();
  for (const ed of gone) {
    const users = usersOf(ed);
    if (users.length === 2 && samePlane(users[0], users[1])) users.forEach((i) => merged.add(i));
    else users.forEach((i) => drop.add(i));
  }
  // Un point à l'intérieur de chaque face fusionnée, pour retrouver la grande zone ensuite
  const probes = [...merged].filter((i) => !drop.has(i)).map((i) => {
    const { n, pts } = planeOf(model.f[i]);
    const { u, w } = frame(n);
    const at = (k) => { const p = P(k); return new THREE.Vector2(p.dot(u), p.dot(w)); };
    const c = interiorPoint({ loop: model.f[i], holes: model.h[i] }, at);
    return { n, d: n.dot(pts[0]), p: u.clone().multiplyScalar(c.x).addScaledVector(w, c.y).addScaledVector(n, n.dot(pts[0])) };
  });
  const keep = model.f.map((_, i) => !drop.has(i) && !merged.has(i));
  model.f = model.f.filter((_, i) => keep[i]);
  model.h = model.h.filter((_, i) => keep[i]);
  model.e = model.e.filter((_, i) => !sel.edges.has(i));
  for (const pr of probes) {
    const on = (i) => Math.abs(pr.n.dot(P(i)) - pr.d) < 1e-3;
    const { regions, at } = regionsIn({ n: pr.n, d: pr.d }, on);
    const { u, w } = frame(pr.n);
    const pt = new THREE.Vector2(pr.p.dot(u), pr.p.dot(w));
    const r = regions.find((r) => insidePoly(pt, r.loop.map(at)) && !r.holes.some((h) => insidePoly(pt, h.map(at))));
    const key = (l) => [...l].sort((x, y) => x - y).join();
    if (r && !model.f.some((l) => key(l) === key(r.loop))) { model.f.push(r.loop); model.h.push(r.holes); }
  }
  sel.faces.clear();
  sel.edges.clear();
  hotFaces = new Set();
  compact();
  rebuild();
  commit();
}
$('#ctx-delete').onclick = deleteSelection;

// Longueur tapée au clavier + Entrée
function applyTyped() {
  const len = parseFloat(typed.replace(',', '.')) / UNITS[unit].perCm;
  if (!(len > 0)) { typed = ''; return lastMouse && onMove(lastMouse); }
  if (tool === 'compass' && comp?.stage === 2) {
    const deg = parseFloat(typed.replace(',', '.'));
    if (deg >= 360) return finishArc(true);
    comp.sweep = deg * (Math.sign(comp.sweep) || 1);
    return finishArc(false);
  }
  if (tool === 'compass' && comp?.stage === 1) {
    if (!comp.u) return toast('Bouge la souris dans la direction du rayon, puis tape sa longueur');
    comp.r = len;
    typed = '';
    return compassClick();
  }
  if (tool === 'rotate' && rot?.ref) return finishRotate(parseFloat(typed.replace(',', '.')) * (Math.sign(rot.angle) || 1));
  if (tool === 'push' && push) return finishPush(len * (Math.sign(push.dist) || 1));
  if (tool === 'move' && move) {
    if (move.delta.lengthSq() < 1e-12) return toast('Bouge la souris dans la direction voulue, puis tape la distance');
    return finishMove(move.delta.clone().normalize().multiplyScalar(len));
  }
  if (tool !== 'pencil' || chain === null || !hover) return;
  const last = P(chain);
  const dir = hover.p.clone().sub(last);
  if (dir.lengthSq() < 1e-12) return toast('Bouge la souris dans la direction du trait, puis tape la longueur');
  placePoint(addVertex(last.addScaledVector(dir.normalize(), len)));
}

let down = null;
canvas.addEventListener('pointerdown', (e) => {
  if (!ctxEl.hidden) { ctxEl.hidden = true; down = null; return; }
  if (document.querySelector('.menu.open')) { closeMenus(); down = null; return; } // ce clic sert juste à fermer le menu
  down = [e.clientX, e.clientY, e.button];
});
canvas.addEventListener('pointermove', (e) => {
  lastMouse = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey };
  if (tool === 'select' && down?.[2] === 0 && !box && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) {
    const r = canvas.getBoundingClientRect();
    box = { x1: down[0] - r.left, y1: down[1] - r.top };
  }
  onMove(lastMouse);
});
canvas.addEventListener('pointerleave', () => { lastMouse = null; $('#cursor').hidden = true; if (tool === 'move' && !move) showMarkers([]); });
canvas.addEventListener('pointerup', (e) => {
  if (box) { down = null; return finishBox(e); }
  if (!down || down[2] !== e.button || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return (down = null);
  down = null;
  if (e.button === 2) return tool === 'select' && openContext(e); // clic droit sans bouger
  if (e.button !== 0) return;
  if (tool === 'pencil') pencilClick(e);
  else if (tool === 'push') pushClick(e);
  else if (tool === 'rotate') rotateClick();
  else if (tool === 'move') moveClick();
  else if (tool === 'compass') compassClick();
  else if (tool === 'measure') measureClick();
  else selectClick(e);
});
canvas.addEventListener('dblclick', () => tool === 'pencil' && stopChain());
document.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));

// ---------- Fichier ----------
let filePath = null; // fichier du projet ouvert (null : pas encore enregistré)
let dirty = false; // modifications non enregistrées
function updateTitle() {
  const name = filePath ? filePath.split(/[\\/]/).pop() : 'Sans titre';
  document.title = `${dirty ? '• ' : ''}${name} – Modeleur 3D`;
}
const confirmLoss = () => !dirty || confirm("Le projet actuel n'est pas enregistré. Continuer quand même ?");

function newProject() {
  if (!confirmLoss()) return;
  stopChain(); cancelPush(); cancelMove(); cancelRotate(); cancelCompass(); cancelMeasure();
  history.length = 0;
  step = -1;
  restore(JSON.stringify({ v: [], e: [], f: [] }));
  commit();
  filePath = null;
  dirty = false;
  updateTitle();
  resetView();
}

async function openProject() {
  if (!confirmLoss()) return;
  const res = await api.openFile();
  if (res) loadProject(res);
}

// Charge un projet { path, data } (menu Ouvrir ou double-clic sur un fichier .m3d)
function loadProject(res) {
  let data;
  try { data = JSON.parse(res.data); } catch { return toast("Ce fichier n'est pas un projet Modeleur 3D"); }
  if (data.format !== 'modeleur3d' || data.version !== 2) return toast("Ce fichier n'est pas un projet Modeleur 3D compatible");
  stopChain(); cancelPush(); cancelMove(); cancelRotate(); cancelCompass(); cancelMeasure();
  history.length = 0;
  step = -1;
  restore(JSON.stringify(data.model));
  commit();
  filePath = res.path;
  dirty = false;
  updateTitle();
}

api.onOpenPath?.(loadProject);

async function saveProject(askWhere) {
  const p = await api.saveFile({
    path: askWhere ? null : filePath,
    name: filePath ? filePath.split(/[\\/]/).pop() : 'projet.m3d',
    filters: [{ name: 'Projet Modeleur 3D', extensions: ['m3d'] }],
    data: JSON.stringify({ format: 'modeleur3d', version: 2, model }),
  });
  if (!p) return;
  filePath = p;
  dirty = false;
  updateTitle();
  toast('Projet enregistré');
}

async function exportSTL() {
  const geos = model.f.map((loop, i) => faceGeometry(loop, model, model.h[i])).filter(Boolean);
  if (!geos.length) return toast("Rien à exporter : dessine d'abord une face");
  const g = new THREE.Group();
  geos.forEach((geo) => g.add(new THREE.Mesh(geo)));
  g.rotation.x = Math.PI / 2; // les imprimantes 3D ont l'axe Z vers le haut
  g.scale.setScalar(10); // le fichier STL est en millimètres
  g.updateMatrixWorld(true);
  const data = new STLExporter().parse(g, { binary: true }).buffer;
  const name = (filePath ? filePath.split(/[\\/]/).pop().replace(/\.m3d$/i, '') : 'modele') + '.stl';
  const p = await api.saveFile({ name, filters: [{ name: 'STL (impression 3D)', extensions: ['stl'] }], data });
  if (p) toast('Exporté : ' + p);
}

// ---------- Menus ----------
const COMMANDS = {
  new: newProject,
  window: () => api.newWindow(),
  open: openProject,
  save: () => saveProject(false),
  saveas: () => saveProject(true),
  export: exportSTL,
  undo: () => undo(),
  redo: () => redo(),
};
const menus = [...document.querySelectorAll('.menu')];
const closeMenus = () => menus.forEach((m) => m.classList.remove('open'));
menus.forEach((m) => {
  m.firstElementChild.onclick = (e) => { e.stopPropagation(); const was = m.classList.contains('open'); closeMenus(); m.classList.toggle('open', !was); };
  m.onmouseenter = () => { if (menus.some((x) => x.classList.contains('open'))) { closeMenus(); m.classList.add('open'); } };
});
document.querySelectorAll('[data-cmd]').forEach((b) => (b.onclick = () => { closeMenus(); COMMANDS[b.dataset.cmd](); }));
addEventListener('click', (e) => { if (!e.target.closest('.dropdown label, .dropdown input')) closeMenus(); });

// ---------- Paramètres ----------
function setUnit(u) {
  unit = u;
  try { localStorage.setItem('unite', u); } catch {}
  document.querySelectorAll('input[name=unit]').forEach((r) => (r.checked = r.value === u));
  $('#scale').textContent = `1 carreau = ${show(1)}`;
  if (lastMouse) onMove(lastMouse);
}
document.querySelectorAll('input[name=unit]').forEach((r) => (r.onchange = () => setUnit(r.value)));

// ---------- Annuler (Ctrl+Z) / rétablir (Ctrl+Y) ----------
const history = [];
let step = -1;
function commit() {
  const snap = JSON.stringify(model);
  if (snap === history[step]) return;
  if (step >= 0) { dirty = true; updateTitle(); }
  history.splice(step + 1, Infinity, snap);
  if (history.length > 200) history.shift();
  step = history.length - 1;
}
function restore(snap) {
  chain = null;
  sel.faces.clear();
  sel.edges.clear();
  model = normalize(JSON.parse(snap));
  rebuild();
  if (lastMouse) onMove(lastMouse);
}
const undo = () => { stopChain(); cancelPush(); cancelMove(); cancelRotate(); cancelCompass(); cancelMeasure(); if (step > 0) { restore(history[--step]); dirty = true; updateTitle(); } };
const redo = () => { if (step < history.length - 1) { restore(history[++step]); dirty = true; updateTitle(); } };

// ---------- Clavier ----------
addEventListener('keydown', (e) => {
  if (e.target.matches('input, select')) return;
  const k = e.key.toLowerCase();
  if (k === 'shift' && lastMouse) return onMove({ ...lastMouse, shiftKey: (lastMouse.shiftKey = true) });
  if (e.ctrlKey && k === 'z') return e.preventDefault(), e.shiftKey ? redo() : undo();
  if (e.ctrlKey && k === 'y') return e.preventDefault(), redo();
  if (e.ctrlKey && k === 's') return e.preventDefault(), saveProject(e.shiftKey);
  if (e.ctrlKey && k === 'o') return e.preventDefault(), openProject();
  if (e.ctrlKey && k === 'n') return e.preventDefault(), newProject();
  if (e.ctrlKey) return;
  const typing = (tool === 'pencil' && chain !== null) || (tool === 'push' && push) || (tool === 'move' && move) || (tool === 'rotate' && rot?.ref) || (tool === 'compass' && comp);
  if (typing && /^[0-9]$/.test(e.key)) { typed += e.key; return lastMouse && onMove(lastMouse); }
  if (typing && (e.key === ',' || e.key === '.') && !/[,.]/.test(typed)) { typed += ','; return lastMouse && onMove(lastMouse); }
  if (typed && k === 'backspace') { typed = typed.slice(0, -1); return lastMouse && onMove(lastMouse); }
  if (typed && k === 'enter') return applyTyped();
  if (MOVE_KEYS[k]) return e.preventDefault(), held.add(k);
  if (k === 'l') setTool('pencil');
  else if (k === 'p') setTool('push');
  else if (k === 'm') setTool('move');
  else if (k === 'r') setTool('rotate');
  else if (k === 'c') setTool('compass');
  else if (k === 't') setTool('measure');
  else if (k === ' ') { e.preventDefault(); setTool('select'); }
  else if (k === 'escape') {
    if (typed) { typed = ''; if (lastMouse) onMove(lastMouse); }
    else { stopChain(); cancelPush(); cancelMove(); cancelRotate(); cancelCompass(); cancelMeasure(); clearSelection(); ctxEl.hidden = true; }
  }
});
addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  held.delete(k);
  if (k === 'shift' && lastMouse) onMove({ ...lastMouse, shiftKey: (lastMouse.shiftKey = false) });
});

// ---------- Messages ----------
const toastEl = Object.assign(document.createElement('div'), { style: 'opacity:0;position:absolute;left:50%;bottom:16px;transform:translateX(-50%);background:#000c;color:#fff;padding:8px 14px;border-radius:8px;pointer-events:none;transition:opacity .2s' });
view.append(toastEl);
let toastTimer;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.style.opacity = msg ? 1 : 0;
  clearTimeout(toastTimer);
  if (msg) toastTimer = setTimeout(() => (toastEl.style.opacity = 0), 3000);
}

// ---------- Mises à jour ----------
api.onVersion((v) => ($('#version').textContent = `v${v}`));
api.onUpdate(({ state, version, percent, message }) => {
  const box = $('#update'), text = $('#update-text'), btn = $('#update-btn');
  box.hidden = state === 'error';
  btn.hidden = state === 'progress';
  if (state === 'available') {
    text.textContent = `Version ${version} disponible`;
    btn.textContent = 'Mettre à jour';
    btn.onclick = () => api.downloadUpdate();
  } else if (state === 'progress') text.textContent = `Téléchargement… ${percent} %`;
  else if (state === 'ready') {
    text.textContent = 'Mise à jour prête';
    btn.textContent = 'Redémarrer';
    btn.onclick = () => api.installUpdate();
  } else console.warn('Mise à jour :', message);
});

// ---------- Démarrage ----------
setUnit(unit);
setTool('pencil');
rebuild();
commit();
