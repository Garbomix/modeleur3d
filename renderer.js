import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';

const $ = (s) => document.querySelector(s);
const api = window.api;
const V3 = THREE.Vector3;

// ---------- Unités (en interne : 1 = 1 cm) ----------
const UNITS = { mm: { perCm: 10 }, cm: { perCm: 1 } };
let unit = 'mm';
try { if (UNITS[localStorage.getItem('unite')]) unit = localStorage.getItem('unite'); } catch {}
const show = (cm) => `${String(+(cm * UNITS[unit].perCm).toFixed(2)).replace('.', ',')} ${unit}`;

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
  fatMats.forEach((m) => m.resolution.set(w, h));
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
let frameNo = 0; // change à chaque image : les positions à l'écran sont recalculées au besoin
let moveQueued = false; // survol à recalculer (une seule fois par image, même si la souris bouge plusieurs fois)
const queueMove = () => (moveQueued = true);
let camTween = null; // caméra qui glisse vers une vue rapide
renderer.setAnimationLoop(() => {
  moveCamera(Math.min(clock.getDelta(), 0.1));
  if (camTween) {
    const t = Math.min(1, (performance.now() - camTween.start) / 350), e = t * t * (3 - 2 * t);
    camera.position.lerpVectors(camTween.p0, camTween.p1, e);
    orbit.target.lerpVectors(camTween.t0, camTween.t1, e);
    if (t === 1) camTween = null;
  }
  if (orbit.update()) moveQueued = true;
  frameTick?.();
  frameNo++;
  if (moveQueued && lastMouse) { moveQueued = false; onMove(lastMouse); }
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
function addEdge(a, b) {
  let added = insertEdge(a, b);
  // Trait repassé sur des traits déjà là : il peut refermer une face qui manque
  if (!added.length && a !== b) {
    const A = P(a), B = P(b);
    const pts = [a, ...model.v.flatMap((_, i) => { const t = i !== a && i !== b ? onSegment(P(i), A, B) : null; return t === null ? [] : [[t, i]]; }).sort((x, y) => x[0] - y[0]).map((x) => x[1]), b];
    added = pts.slice(1).map((v, k) => [pts[k], v]).filter(([x, y]) => edgeIndex(x, y) >= 0);
  }
  return remakeFaces(added);
}

// Ajoute un trait de a à b, coupé là où il croise d'autres traits ou passe sur des points. Renvoie les morceaux ajoutés.
function insertEdge(a, b) {
  if (a === b) return [];
  const box = (i, j, x) => Math.min(model.v[i][x], model.v[j][x]) - 1e-3; // boîte d'un trait : on écarte vite ceux qui sont loin
  const boxH = (i, j, x) => Math.max(model.v[i][x], model.v[j][x]) + 1e-3;
  const near = (p, i, j) => [0, 1, 2].every((x) => p[x] >= box(i, j, x) && p[x] <= boxH(i, j, x));
  const overlap = (i, j, k, l) => [0, 1, 2].every((x) => box(i, j, x) <= boxH(k, l, x) && box(k, l, x) <= boxH(i, j, x));
  for (const v of [a, b]) { // point posé au milieu d'un trait : on coupe ce trait
    const ei = model.e.findIndex(([x, y]) => x !== v && y !== v && near(model.v[v], x, y) && onSegment(P(v), P(x), P(y)) !== null);
    if (ei >= 0) splitEdge(ei, P(v));
  }
  const A = P(a), B = P(b);
  const cuts = [{ t: 0, v: a }, { t: 1, v: b }];
  model.v.forEach((q, i) => {
    if (i === a || i === b || !near(q, a, b)) return;
    const t = onSegment(P(i), A, B);
    if (t !== null) cuts.push({ t, v: i });
  });
  for (const [x, y] of [...model.e]) {
    if (x === a || x === b || y === a || y === b || !overlap(a, b, x, y)) continue;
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
    const lo = A.clone().min(B).subScalar(1e-3), hi = A.clone().max(B).addScalar(1e-3);
    model.v.forEach(([x, y, z], i) => {
      if (x < lo.x || y < lo.y || z < lo.z || x > hi.x || y > hi.y || z > hi.z || i === a || i === b) return; // loin du côté
      const t = onSegment(P(i), A, B);
      if (t !== null) on.push([t, i]);
    });
    return [a, ...on.sort((x, y) => x[0] - y[0]).map((x) => x[1])];
  });
}

const KEY = 1e7; // numéro unique d'un trait à partir de ses deux points
const edgeKey = (a, b) => (a < b ? a * KEY + b : b * KEY + a);
function usedEdges() {
  const out = new Set();
  model.f.forEach((l, i) => [l, ...(model.h[i] ?? [])].forEach((x) => x.forEach((v, k) => out.add(edgeKey(v, x[(k + 1) % x.length])))));
  return out;
}

// Deux faces posées l'une sur l'autre dans un même plan s'annulent : il ne reste que les parties couvertes une seule fois.
// C'est ce qui creuse un trou quand on enfonce une face jusqu'à la face d'en face.
// fresh : les faces qui viennent d'être créées. Seules elles peuvent en annuler d'autres :
// des faces anciennes posées l'une sur l'autre (vieux projets) restent telles quelles.
function resolvePlane(pl, fresh) {
  const { x: nx, y: ny, z: nz } = pl.n;
  const on = (i) => { const q = model.v[i]; return Math.abs(nx * q[0] + ny * q[1] + nz * q[2] - pl.d) < 1e-3; };
  const old = model.f.flatMap((l, i) => (l.every(on) && planeOf(l) ? [i] : []));
  if (old.length < 2 || !old.some((i) => fresh.has(model.f[i]))) return;
  const { regions, at } = regionsIn(pl, on);
  const cover = (pt) => old.filter((i) => insidePoly(pt, model.f[i].map(at)) && !model.h[i].some((h) => insidePoly(pt, h.map(at))));
  const regs = regions.map((r) => { const pt = interiorPoint(r, at); return { r, c: pt ? cover(pt) : [] }; });
  const involved = new Set(); // faces qui touchent une nouvelle face
  regs.forEach(({ c }) => { if (c.some((i) => fresh.has(model.f[i]))) c.forEach((i) => involved.add(i)); });
  const made = [];
  let overlap = false;
  for (const { r, c } of regs) {
    const ci = c.filter((i) => involved.has(i));
    if (!ci.length) continue;
    if (ci.length > 1) overlap = true;
    if (ci.length % 2 === 0) continue; // couvert deux fois : les deux faces s'annulent
    made.push([planeOf(r.loop).n.dot(planeOf(model.f[ci[0]]).n) < 0 ? [...r.loop].reverse() : r.loop, r.holes]);
  }
  if (!overlap) return;
  model.f = model.f.filter((_, i) => !involved.has(i));
  model.h = model.h.filter((_, i) => !involved.has(i));
  made.forEach(([l, h]) => { model.f.push(l); model.h.push(h); fresh.add(l); });
}

// Épaissir : copie du modèle où la face fi est tirée (ou enfoncée) de d le long de sa normale.
// Comme dans SketchUp : une face posée sur un volume disparaît (le volume grandit ou se creuse),
// et une face enfoncée jusqu'à la face d'en face fait un trou.
// La face fi est-elle posée sur un volume (d'un côté ou de l'autre) ?
function faceOnSolid(fi, n) {
  const pt = facePoint(fi);
  return !!pt && [1, -1].some((k) => insideSolid(pt.clone().addScaledVector(n, k * 1e-3), n.clone().multiplyScalar(k), fi));
}

function extruded(src, fi, n, d, solidHint) {
  const saved = model;
  model = normalize(JSON.parse(JSON.stringify(src)));
  try {
    if (Math.abs(d) < 1e-6) return model;
    const solid = solidHint ?? faceOnSolid(fi, n);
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
    const fresh = new Set(model.f.slice(first));
    planes.forEach((pl) => resolvePlane(pl, fresh));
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
let _pieces = null; // groupes calculés une fois tant que le modèle ne change pas
function pieceOf(vertex) {
  if (_pieces?.edit !== editCount || _pieces.v !== model.v || _pieces.n !== model.v.length) {
    const parent = model.v.map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    model.e.forEach(([a, b]) => (parent[find(a)] = find(b)));
    model.f.forEach((f, k) => [...f, ...(model.h[k] ?? []).flat()].forEach((v) => (parent[find(v)] = find(f[0]))));
    _pieces = { edit: editCount, v: model.v, n: model.v.length, root: model.v.map((_, i) => find(i)), cache: new Map() };
  }
  const root = _pieces.root, id = root[vertex];
  if (_pieces.cache.has(id)) return _pieces.cache.get(id);
  const find = (i) => root[i];
  const verts = new Set(model.v.flatMap((_, i) => (find(i) === id ? [i] : [])));
  const faces = new Set(model.f.flatMap((f, k) => (verts.has(f[0]) ? [k] : [])));
  const pc = { verts, faces };
  _pieces.cache.set(id, pc);
  return pc;
}

// Points stratégiques d'une pièce : coins, milieux des traits, centres des faces
function keyPoints(pc) {
  if (pc.verts.size > 200) { // grosse pièce (filetage…) : ses points les plus au bord, et le centre du dessous et du dessus
    const box = new THREE.Box3(), ext = new Map();
    pc.verts.forEach((i) => {
      box.expandByPoint(P(i));
      [0, 1, 2].forEach((k) => {
        const lo = ext.get('l' + k), hi = ext.get('h' + k);
        if (lo === undefined || model.v[i][k] < model.v[lo][k]) ext.set('l' + k, i);
        if (hi === undefined || model.v[i][k] > model.v[hi][k]) ext.set('h' + k, i);
      });
    });
    const c = box.getCenter(new V3());
    return [...new Set(ext.values())].map((i) => ({ p: P(i), type: 'vertex' })).concat([
      { p: new V3(c.x, box.min.y, c.z), type: 'center' },
      { p: new V3(c.x, box.max.y, c.z), type: 'center' },
    ]);
  }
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
  const map = new Map(), v = [], vg = [];
  model.v.forEach((p, i) => { if (used.has(i)) { map.set(i, v.length); v.push(p); vg.push(model.vg?.[i] ?? 0); } });
  model.v = v;
  model.vg = vg;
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

// Toutes les faces sont regroupées en quelques gros maillages (rapide même avec des milliers de faces, ex. un filetage)
const badFaceMat = faceMat.clone();
badFaceMat.color.set(0xe5484d);
let badFaces = new Set(); // faces d'une pièce non fermée (vérification avant export)
let shown = model; // modèle affiché (peut être un aperçu)
// Un seul maillage pour plusieurs faces : triangles et quadrilatères posés directement, le reste découpé
function mergedMesh(m, ids, mat, planes) {
  const pos = [], nor = [], tri = [];
  for (const i of ids) {
    const loop = m.f[i], holes = m.h?.[i] ?? [];
    const pl = planes ? planes[i] : planeOf(loop, m);
    if (!pl) continue;
    const { n, pts } = pl;
    let all = pts, idx;
    if (!holes.length && pts.length === 3) idx = [0, 1, 2];
    else if (!holes.length && pts.length === 4 && convexQuad(pts, n)) idx = [0, 1, 2, 0, 2, 3];
    else {
      const { u, w } = frame(n);
      const hp = holes.map((h) => h.map((k) => P(k, m)));
      const flat = (ps) => ps.map((p) => new THREE.Vector2(p.dot(u), p.dot(w)));
      idx = THREE.ShapeUtils.triangulateShape(flat(pts), hp.map(flat)).flat();
      all = [...pts, ...hp.flat()];
    }
    for (const k of idx) { pos.push(all[k].x, all[k].y, all[k].z); nor.push(n.x, n.y, n.z); }
    for (let k = 0; k < idx.length; k += 3) tri.push(i);
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const mesh = new THREE.Mesh(g, mat);
  mesh.userData.tri = tri; // triangle → numéro de face
  return mesh;
}
function convexQuad(p, n) {
  for (let k = 0; k < 4; k++) {
    const a = p[k], b = p[(k + 1) % 4], c = p[(k + 2) % 4];
    if (b.clone().sub(a).cross(c.clone().sub(b)).dot(n) <= 0) return false;
  }
  return true;
}

let editCount = 0; // augmente à chaque modification affichée
let softEdges = new Set(), softOf = null; // traits cachés du modèle
function rebuild(m = model) {
  shown = m;
  editCount++;
  drawing.children.forEach((o) => o.geometry.dispose());
  drawing.clear();
  const groups = [[], [], []];
  const planes = m.f.map((l) => planeOf(l, m));
  m.f.forEach((_, i) => groups[m === model && sel.faces.has(i) ? 1 : badFaces.has(i) ? 2 : 0].push(i));
  [faceMat, selFaceMat, badFaceMat].forEach((mat, k) => { const mesh = mergedMesh(m, groups[k], mat, planes); if (mesh) drawing.add(mesh); });
  // Traits adoucis : seuls les tout petits traits entre deux faces presque dans le même plan (filetage) sont cachés,
  // les autres restent visibles pour pouvoir les choisir ou les effacer
  const normals = planes.map((pl) => pl?.n);
  const NV = m.v.length, key = (a, b) => (a < b ? a * NV + b : b * NV + a);
  const u1 = new Map(), u2 = new Map(), many = new Set(); // les deux faces de chaque trait
  m.f.forEach((l, i) => normals[i] && [l, ...(m.h?.[i] ?? [])].forEach((x) => x.forEach((v, k) => {
    const kk = key(v, x[(k + 1) % x.length]);
    if (!u1.has(kk)) u1.set(kk, i); else if (!u2.has(kk)) u2.set(kk, i); else many.add(kk);
  })));
  const soft = ([a, b]) => {
    const kk = key(a, b);
    if (!u2.has(kk) || many.has(kk)) return false;
    const c = Math.abs(normals[u1.get(kk)].dot(normals[u2.get(kk)]));
    if (!(c < 1 - 1e-11 && c > 0.94)) return false; // pliure de plus de 20°, ou trait qui coupe une face plate : visible
    const pa = m.v[a], pb = m.v[b];
    return Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]) < 0.2; // moins de 2 mm (les filets)
  };
  const softIdx = new Set(m.e.flatMap((ed, i) => (soft(ed) ? [i] : [])));
  if (m === model) { softEdges = softIdx; softOf = model; }
  for (const selected of [false, true]) {
    const pts = m.e.filter((ed, i) => (sel.edges.has(i) && m === model) === selected && (selected || !softIdx.has(i))).flatMap(([a, b]) => [P(a, m), P(b, m)]);
    if (pts.length) drawing.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), selected ? selEdgeMat : edgeMat));
  }
  drawHot();
}

// Face survolée : dessinée par-dessus, sans tout reconstruire
const hotLayer = new THREE.Group();
scene.add(hotLayer);
hotFaceMat.polygonOffsetFactor = -1;
hotFaceMat.polygonOffsetUnits = -1;
function drawHot() {
  hotLayer.children.forEach((o) => o.geometry.dispose());
  hotLayer.clear();
  const ids = [...hotFaces].filter((i) => shown.f[i]);
  const mesh = ids.length && mergedMesh(shown, ids, hotFaceMat);
  if (mesh) hotLayer.add(mesh);
}
function setHot(ids) {
  const next = new Set(ids);
  if ([...next].join() === [...hotFaces].join()) return;
  hotFaces = next;
  drawHot();
}

// Traits épais (gomme, bords ouverts)
const fatMats = [];
function fatLines(color) {
  const mat = new LineMaterial({ color, linewidth: 4, depthTest: false, transparent: true });
  mat.resolution.set(view.clientWidth, view.clientHeight);
  fatMats.push(mat);
  const l = new LineSegments2(new LineSegmentsGeometry(), mat);
  l.renderOrder = 5;
  l.frustumCulled = false;
  l.visible = false;
  scene.add(l);
  return l;
}
function setFatLines(l, edges) {
  l.geometry.dispose();
  l.geometry = new LineSegmentsGeometry();
  l.visible = edges.length > 0;
  if (l.visible) l.geometry.setPositions(edges.flatMap(([a, b]) => [...P(a).toArray(), ...P(b).toArray()]));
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
const SNAP_INFO = { vertex: ['Extrémité', '#2fa84f'], mid: ['Milieu', '#14b8c4'], align: ['Aligné avec un point', '#9b51e0'], center: ['Centre de la face', '#3a6fd9'], circle: ['Centre du rond', '#3a6fd9'], edge: ["Sur l'arête", '#d94040'], face: ['Sur la face', '#3a6fd9'] };

// ---------- Aimantation du curseur ----------
const ray = new THREE.Raycaster();
// Projection à l'écran, sans créer d'objets (des dizaines de milliers de points à chaque image)
const _pm = new THREE.Matrix4();
let _pmFrame = -1, _W = 1, _H = 1;
function projMat() {
  if (_pmFrame !== frameNo) {
    camera.updateMatrixWorld();
    _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _W = canvas.clientWidth;
    _H = canvas.clientHeight;
    _pmFrame = frameNo;
  }
  return _pm.elements;
}
function project(x, y, z, out, k = 0) {
  const e = projMat(), w = e[3] * x + e[7] * y + e[11] * z + e[15];
  out[k] = (((e[0] * x + e[4] * y + e[8] * z + e[12]) / w + 1) / 2) * _W;
  out[k + 1] = ((1 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / w) / 2) * _H;
  out[k + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) / w;
  return out;
}
function toScreen(p) {
  return project(p.x, p.y, p.z, [0, 0, 0]);
}
// Tous les points du modèle à l'écran, calculés une fois par image
let _scr = null, _scrKey = null;
function screenVerts() {
  if (!_scr || _scrKey.f !== frameNo || _scrKey.v !== model.v || _scrKey.n !== model.v.length || _scrKey.edit !== editCount) {
    if (!_scr || _scr.length < model.v.length * 3) _scr = new Float32Array(model.v.length * 3 + 3000);
    model.v.forEach((q, i) => project(q[0], q[1], q[2], _scr, i * 3));
    _scrKey = { f: frameNo, v: model.v, n: model.v.length, edit: editCount };
  }
  return _scr;
}

// front : seulement les points qu'on voit ; skipFaces : faces qui ne cachent rien (la pièce qu'on déplace)
function nearestVertex(mx, my, tol, skip, front = false, skipFaces = null) {
  const s = screenVerts(), cands = [];
  for (let i = 0; i < model.v.length; i++) {
    const x = s[i * 3] - mx, y = s[i * 3 + 1] - my;
    if (Math.abs(x) >= tol || Math.abs(y) >= tol || s[i * 3 + 2] >= 1 || skip?.has(i)) continue;
    const d = Math.hypot(x, y);
    if (d < tol) cands.push([d, i]);
  }
  cands.sort((a, b) => a[0] - b[0]);
  const best = front ? cands.find(([, i]) => visibleAt(P(i), skipFaces)) : cands[0];
  return best ? { p: P(best[1]), type: 'vertex', index: best[1] } : null;
}

// front : seulement les traits qu'on voit (pas ceux cachés derrière une face)
function nearestEdge(mx, my, tol, skip, front = false, skipFaces = null) {
  let best = null;
  const cands = [];
  const sv = screenVerts(), soft = softOf === model ? softEdges : null;
  model.e.forEach(([a, b], i) => {
    const ax = sv[a * 3], ay = sv[a * 3 + 1], bx = sv[b * 3], by = sv[b * 3 + 1];
    if ((ax < mx - tol && bx < mx - tol) || (ax > mx + tol && bx > mx + tol) || (ay < my - tol && by < my - tol) || (ay > my + tol && by > my + tol)) return; // trop loin
    if (skip?.has(a) || soft?.has(i)) return; // traits cachés (filetage, ronds) : on ne s'y accroche pas
    const A = P(a), B = P(b), az = sv[a * 3 + 2], bz = sv[b * 3 + 2];
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    if (az > 1 || bz > 1 || !len) return;
    let t = ((mx - ax) * dx + (my - ay) * dy) / len;
    if (t <= 0.02 || t >= 0.98) return;
    const d = Math.hypot(ax + t * dx - mx, ay + t * dy - my);
    if (d >= tol) return;
    if (!front) tol = d;
    let s = rayToSegment(A, B); // position exacte sur le trait en 3D (l'écran déforme les distances)
    const mid = Math.abs(s - 0.5) < 0.05;
    if (mid) s = 0.5;
    best = { p: A.lerp(B, s), type: mid ? 'mid' : 'edge', index: i };
    cands.push([d, best]);
  });
  if (!front) return best;
  return cands.sort((x, y) => x[0] - y[0]).map((c) => c[1]).find((c) => visibleAt(c.p, skipFaces)) ?? null;
}

// Rien ne cache ce point (aucune face entre la caméra et lui) ?
const _vr = new THREE.Raycaster();
function visibleAt(p, skipFaces = null) {
  const o = camera.position, dist = o.distanceTo(p);
  _vr.set(o, p.clone().sub(o).normalize());
  _vr.far = dist;
  const h = _vr.intersectObjects(drawing.children.filter((x) => x.isMesh)).find((x) => !skipFaces?.has(x.object.userData.tri[x.faceIndex]));
  return !h || h.distance >= dist - Math.max(1e-4, dist * 2e-3);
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
function faceUnder(skip) {
  for (const h of ray.intersectObjects(drawing.children.filter((o) => o.isMesh))) {
    h.fid = h.object.userData.tri[h.faceIndex]; // numéro de la face touchée
    if (!skip?.has(h.fid)) return h;
  }
}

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
  const out = [...WORLD_AXES], soft = softOf === model ? softEdges : null;
  for (let i = 0; i < model.e.length; i++) {
    if (soft?.has(i)) continue;
    const [a, b] = model.e[i];
    if (model.vg?.[a]) continue; // pas les traits d'une vis ou d'un écrou
    const d = P(b).sub(P(a));
    if (d.lengthSq() < 0.01) continue; // traits très courts (moins d'1 mm, ex. un filet) : direction peu fiable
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
    best = { p: last.clone().addScaledVector(c.d, t0), type: 'free', axis: c.axis, d: c.d };
  }
  if (!best) return null;
  // … et qui s'arrête pile au niveau d'un point existant
  const [px, py] = toScreen(best.p);
  const { d } = best, o = [0, 0, 0];
  for (let i = 0; i < model.v.length; i++) {
    const [vx, vy, vz] = model.v[i];
    const t = (vx - last.x) * d.x + (vy - last.y) * d.y + (vz - last.z) * d.z;
    if (Math.abs(t) < 1e-6 || skip.has(i)) continue;
    project(last.x + d.x * t, last.y + d.y * t, last.z + d.z * t, o);
    if (o[2] < 1 && Math.hypot(o[0] - px, o[1] - py) < 10) return { ...best, p: last.clone().addScaledVector(d, t), aligned: true };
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
  const snapped = nearestVertex(mx, my, 12, skip, true, skipFaces) ?? nearestEdge(mx, my, 8, skip, true, skipFaces); // seulement ce qu'on voit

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
  if (face) return { p: face.point.clone(), type: 'face', index: face.fid };

  // Sol, ou hauteur du dernier point
  const hit = ray.ray.intersectPlane(new THREE.Plane(new V3(0, 1, 0), -(last ? last.y : 0)), new V3());
  if (!hit) return null;

  // Aligné : à la verticale d'un point existant
  const o = [0, 0, 0];
  for (let i = 0; i < model.v.length; i++) {
    project(model.v[i][0], hit.y, model.v[i][2], o);
    if (o[2] < 1 && Math.hypot(o[0] - mx, o[1] - my) < 10 && !skip.has(i)) return { p: new V3(model.v[i][0], hit.y, model.v[i][2]), type: 'align' };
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
orbit.addEventListener('change', queueMove); // zoom ou rotation sans bouger la souris

const HINTS = {
  select: 'Clic : choisir une face ou un trait · Maj+clic : en ajouter · Glisser : sélectionner une zone · Clic droit : Supprimer ou Symétrie · Ctrl+C puis Ctrl+V : copier-coller la pièce',
  pencil: "Clic : poser un point · Suis un axe (rouge, vert, bleu) pour tracer droit · Maj : bloquer l'axe · Tape une longueur puis Entrée · Échap : arrêter · Un contour fermé crée une face",
  push: "Clic sur une face, bouge la souris, puis clic · Ou tape l'épaisseur puis Entrée · Échap : annuler",
  rotate: "Clic sur une pièce : pivot (sur une face, on tourne dans le plan de la face) · 2e clic : direction de départ · 3e clic : angle (tourne par pas de 15° · Alt enfoncé : rotation libre) · Ou tape un angle puis Entrée · Échap : annuler",
  compass: 'Clic : point A (centre) · Clic : point B (rayon) · Puis tourne la souris autour : l’arc suit · Clic : créer l’arc (fais le tour complet puis clic pour un rond) · Molette : nombre de segments · Échap : annuler',
  measure: 'Clic sur un point A, puis clic sur un point B : la distance s’affiche · Échap : effacer',
  eraser: 'Clic sur un trait pour l’effacer · Glisse sur plusieurs traits puis lâche pour tous les effacer · Effacer un trait entre deux faces du même plan les fusionne',
  move: 'Clic sur un point de la pièce (ou n’importe où dessus), puis clic sur la destination · Ou tape une distance puis Entrée · Échap : annuler',
};

function setTool(t) {
  stopChain();
  cancelPush();
  cancelMove();
  cancelRotate(); cancelCompass(); cancelMeasure(); cancelErase(); cancelPaste(); cancelThreadPick();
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
  if (at) {
    const [x, y] = toScreen(at);
    Object.assign(meas.style, { left: x + 'px', top: y + 'px' });
    meas.textContent = typed ? `${typed}${tool === 'rotate' || comp?.stage === 2 ? '°' : ' ' + unit} ⏎` : text;
  }
  const v = at && (typed || !threadPick) ? meas.textContent : ''; // la case « Mesures », en bas à droite
  if ($('#vcb').textContent !== v) $('#vcb').textContent = v;
}

function onMove(ev) {
  if (paste) return pasteMove(ev);
  if (threadPick) return threadPickMove(ev);
  if (tool === 'pencil') pencilMove(ev);
  else if (tool === 'push') pushMove(ev);
  else if (tool === 'rotate') rotateMove(ev);
  else if (tool === 'move') moveMove(ev);
  else if (tool === 'compass') compassMove(ev);
  else if (tool === 'measure') measureMove(ev);
  else if (tool === 'eraser') eraserMove(ev);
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
    setHot(f ? [f.fid] : []);
    return;
  }
  const raw = alongNormal(ev) - push.start;
  const tol = camera.position.distanceTo(push.center) * 0.015;
  const level = push.levels.reduce((best, l) => (Math.abs(l - raw) < Math.abs((best ?? Infinity) - raw) && Math.abs(l - raw) < tol ? l : best), null);
  push.dist = level ?? raw;
  rebuild(push.local ? pushedLocal(push.dist) : pushed(push.dist));
  label(push.center.clone().addScaledVector(push.n, push.dist / 2), show(Math.abs(push.dist)) + (level !== null ? ' · au niveau d’une face' : ''));
}

function pushClick(ev) {
  if (push) return finishPush(push.dist);
  pointer(ev);
  const f = faceUnder();
  if (!f) return;
  const face = f.fid;
  const { n, pts } = planeOf(model.f[face]);
  const center = pts.reduce((s, p) => s.add(p), new V3()).divideScalar(pts.length);
  hotFaces = new Set();
  // Hauteurs des autres faces parallèles : on s'y aimante (affleurer une face voisine, traverser jusqu'à la face d'en face)
  const levels = model.f.flatMap((l) => { const pl = planeOf(l); return pl && Math.abs(Math.abs(pl.n.dot(n)) - 1) < 1e-6 ? [n.dot(pl.pts[0]) - n.dot(center)] : []; }).filter((x) => Math.abs(x) > 1e-4);
  push = { face, n, center, start: 0, dist: 0, levels };
  // Grand modèle : on ne recalcule que la pièce touchée, le reste est remis tel quel
  if (model.f.length > 1500) {
    const pc = pieceOf(model.f[face][0]);
    const inPc = model.f.flatMap((l, i) => (l.every((x) => pc.verts.has(x)) ? [i] : []));
    const rest = new Set(model.v.flatMap((_, i) => (pc.verts.has(i) ? [] : [i])));
    push.local = { m: subModel(pc.verts), fi: inPc.indexOf(face), rest: subModel(rest) };
    // Le reste du modèle est dessiné une seule fois, à part, pendant qu'on tire
    rebuild(push.local.rest);
    restView.add(...drawing.children);
    drawing.clear();
    rebuild(push.local.m);
    const saved = model;
    model = push.local.m;
    push.solid = faceOnSolid(push.local.fi, n);
    model = saved;
  } else push.solid = faceOnSolid(face, n);
  push.start = alongNormal(ev);
}

const restView = new THREE.Group(); // reste du modèle, figé pendant qu'on tire une face
scene.add(restView);
function clearRestView() {
  restView.children.forEach((o) => o.geometry.dispose());
  restView.clear();
}
const pushedLocal = (d) => extruded(push.local.m, push.local.fi, push.n, d, push.solid);

// Modèle avec la face tirée de d (seulement la pièce touchée quand le modèle est gros)
function pushed(d) {
  const { face, n, solid, local } = push;
  if (!local) return extruded(model, face, n, d, solid);
  const r = extruded(local.m, local.fi, n, d, solid), a = local.rest, off = a.v.length;
  return {
    v: [...a.v, ...r.v],
    vg: [...a.v.map((_, i) => a.vg?.[i] ?? 0), ...r.v.map((_, i) => r.vg?.[i] ?? 0)],
    e: [...a.e, ...r.e.map(([x, y]) => [x + off, y + off])],
    f: [...a.f, ...r.f.map((l) => l.map((x) => x + off))],
    h: [...a.h, ...r.h.map((hs) => hs.map((hl) => hl.map((x) => x + off)))],
  };
}

function finishPush(dist) {
  const m = Math.abs(dist) > 1e-6 ? pushed(dist) : null;
  push = null;
  clearRestView();
  typed = '';
  label(null);
  if (m) {
    model = m;
    commit();
  }
  rebuild();
}

function cancelPush() {
  typed = '';
  if (!push) return;
  push = null;
  clearRestView();
  label(null);
  rebuild();
}

// ---------- Déplacer ----------
function moveMove(ev) {
  if (!move) {
    const [mx, my] = pointer(ev);
    const f = faceUnder();
    const e = !f && nearestEdge(mx, my, 10, null, true);
    const v = f ? model.f[f.fid][0] : e ? model.e[e.index][0] : nearestVertex(mx, my, 12, null, true)?.index;
    const pc = v !== undefined ? pieceOf(v) : null;
    const pts = pc ? keyPoints(pc) : [];
    let best = null, tol = 14;
    for (const k of pts) {
      const [x, y, z] = toScreen(k.p);
      const d = Math.hypot(x - mx, y - my);
      if (z < 1 && d < tol) { tol = d; best = k; }
    }
    if (!best && pc) best = nearestVertex(mx, my, 12, null, true) ?? (f && { p: f.point.clone(), type: 'face' }) ?? (e && e); // sinon : le point visé sur la pièce
    if (best && pc && best.index !== undefined && best.type === 'vertex' && !pc.verts.has(best.index)) best = f ? { p: f.point.clone(), type: 'face' } : null;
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
  const n = planeOf(model.f[f.fid]).n.clone();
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
    const v = f ? model.f[f.fid][0] : e ? model.e[e.index][0] : nearestVertex(mx, my, 12)?.index;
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
  a = ev.altKey ? Math.round(a * 10) / 10 : Math.round(a / 15) * 15; // par pas de 15°, Alt : libre
  rot.angle = a;
  rebuild(rotated(model, rot.pc.verts, rot.pivot, rot.n, a));
  label(tip, `${String(a).replace('.', ',')}°${ev.altKey ? ' · libre' : ''}`);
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
const arcHalo = previewLine(0xffffff, 6, 0.6, 1), arcCore = previewLine(0x14161b, 2.5, 1, 2); // même style que le trait du crayon
const arcLine = new THREE.Group().add(arcHalo, arcCore);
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
    comp.r = w.length();
    const b = comp.c.clone().addScaledVector(comp.u, comp.r);
    arcLine.visible = false;
    setPreview(comp.c, b);
    return label(comp.c.clone().lerp(b, 0.5), `Rayon ${show(comp.r)}`);
  }
  // Angle parcouru depuis le point de départ (on peut faire plusieurs fois le tour : il s'arrête à 360°)
  const a = THREE.MathUtils.radToDeg(Math.atan2(w.dot(comp.v), w.dot(comp.u)));
  comp.raw = THREE.MathUtils.clamp(comp.raw + ((a - comp.prev + 540) % 360) - 180, -360, 360);
  comp.prev = a;
  const k45 = Math.round(comp.raw / 45) * 45;
  const snap = !ev.altKey && Math.abs(comp.raw - k45) <= 3;
  comp.sweep = snap ? k45 : Math.round(comp.raw);
  const full = Math.abs(comp.raw) >= 359.5; // tour complet : on montre le rond, il se ferme au clic
  arcLine.visible = true;
  const pts = comp.sweep ? arcPoints(full) : [comp.c.clone().addScaledVector(comp.u, comp.r)];
  for (const l of [arcHalo, arcCore]) {
    l.geometry.dispose(); // nouvelle géométrie : le nombre de points change à chaque mouvement
    l.geometry = new LineGeometry().setPositions((pts.length > 1 ? pts : [pts[0], pts[0]]).flatMap((q) => [q.x, q.y, q.z]));
  }
  setPreview(comp.c, pts.at(-1));
  const segs = pts.length - 1;
  label(pts.at(-1), full ? `Rond complet · ${segs} segments (molette) · clic pour le créer` : `${Math.abs(comp.sweep)}°${snap ? ' ✓' : ''} · ${segs} segment${segs > 1 ? 's' : ''} (molette)`);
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
  if (Math.abs(comp.sweep) < 1) return; // pas encore d'arc : on attend que la souris tourne
  finishArc(Math.abs(comp.raw) >= 359.5);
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
  preview.visible = false;
  label(null);
}

function measureClick() {
  if (!tape || tape.b) {
    const h = lastMouse && computeHover(lastMouse, null, new Set());
    preview.visible = false;
    tape = h ? { a: h.p.clone() } : null;
    showMarkers(tape ? [{ p: tape.a, type: 'vertex' }] : []); // point A
    return lastMouse && onMove(lastMouse);
  }
  if (!tape.p) return;
  tape.b = tape.p.clone();
  tape.text = show(tape.a.distanceTo(tape.b));
  showMarkers([{ p: tape.a, type: 'vertex' }, { p: tape.b, type: 'vertex' }]);
  label(tape.a.clone().lerp(tape.b, 0.5), tape.text);
}

function cancelMeasure() {
  if (!tape) return;
  tape = null;
  showMarkers([]);
  preview.visible = false;
  label(null);
}

// ---------- Gomme ----------
let erase = null; // traits marqués pendant qu'on glisse
const eraseLines = fatLines(0xff3b30);
function eraserMove(ev) {
  const [mx, my] = pointer(ev);
  let e = nearestEdge(mx, my, 8, null, true); // seulement les traits qu'on voit
  const f = !e && faceUnder();
  const g = e ? groupOfVert(model.e[e.index][0]) : f ? groupOfVert(model.f[f.fid][0]) : 0;
  const parts = g ? groupParts(g).edges : e ? [e.index] : []; // un objet s'efface en entier
  canvas.style.cursor = parts.length ? 'pointer' : 'default';
  if (erase) parts.forEach((i) => erase.add(i));
  setHot(g ? groupParts(g).faces : []);
  setFatLines(eraseLines, [...new Set([...(erase ?? []), ...parts])].filter((i) => !(softOf === model && softEdges.has(i))).map((i) => model.e[i]));
}
function finishErase() {
  const set = erase;
  erase = null;
  setFatLines(eraseLines, []);
  if (!set?.size) return;
  sel.faces.clear();
  sel.edges = set;
  // Les objets touchés partent en entier, faces comprises
  new Set([...set].map((i) => groupOfVert(model.e[i][0])).filter(Boolean)).forEach((g) => groupParts(g).faces.forEach((i) => sel.faces.add(i)));
  setHot([]);
  deleteSelection();
  if (lastMouse) onMove(lastMouse);
}
function cancelErase() {
  erase = null;
  setFatLines(eraseLines, []);
}

// ---------- Copier (Ctrl+C) / coller (Ctrl+V) ----------
let clip = null; // pièces copiées
let paste = null; // collage en cours : la copie suit la souris
function subModel(verts) {
  const map = new Map(), v = [], vg = [];
  verts.forEach((i) => { map.set(i, v.length); v.push([...model.v[i]]); vg.push(model.vg?.[i] ?? 0); });
  const fs = model.f.flatMap((l, i) => (l.every((x) => verts.has(x)) ? [i] : []));
  return {
    v,
    vg,
    e: model.e.filter(([a, b]) => verts.has(a) && verts.has(b)).map(([a, b]) => [map.get(a), map.get(b)]),
    f: fs.map((i) => model.f[i].map((x) => map.get(x))),
    h: fs.map((i) => (model.h[i] ?? []).map((hl) => hl.map((x) => map.get(x)))),
  };
}
function copySelection() {
  const seeds = [...[...sel.faces].map((i) => model.f[i][0]), ...[...sel.edges].map((i) => model.e[i][0])];
  if (!seeds.length) return toast('Clique d’abord sur la pièce avec la main ✋, puis Ctrl+C');
  const verts = new Set();
  seeds.forEach((v) => verts.has(v) || pieceOf(v).verts.forEach((i) => verts.add(i))); // la pièce entière
  clip = subModel(verts);
  toast('Copié · Ctrl+V pour coller');
}
// La copie est montrée à part (déplacée et tournée sans tout recalculer)
const pasteView = new THREE.Group();
scene.add(pasteView);
function startPaste(c, stand = false, hint = 'Clic pour poser la copie · Échap : annuler') {
  if (!c) return toast('Rien à coller : clique sur une pièce avec la main ✋, puis Ctrl+C');
  stopChain(); cancelPush(); cancelMove(); cancelRotate(); cancelCompass(); cancelMeasure(); cancelErase(); cancelPaste(); cancelThreadPick();
  clearSelection();
  const box = new THREE.Box3();
  c.v.forEach((p) => box.expandByPoint(new V3(...p)));
  const anchor = new V3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2); // posé par le bas, au centre
  const inner = new THREE.Group();
  const mesh = mergedMesh(c, c.f.map((_, i) => i), faceMat);
  if (mesh) inner.add(mesh);
  inner.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(c.e.flatMap(([a, b]) => [new V3(...c.v[a]), new V3(...c.v[b])])), edgeMat));
  inner.position.copy(anchor).negate();
  pasteView.add(inner);
  pasteView.visible = false;
  paste = { clip: c, anchor, stand, at: null, q: new THREE.Quaternion() };
  $('#hint').textContent = hint;
  if (lastMouse) onMove(lastMouse);
}
function pasteMove(ev) {
  const h = computeHover(ev, null, new Set());
  showCursor(h);
  if (!h) return (pasteView.visible = false);
  paste.at = h.p.clone();
  paste.q.identity();
  if (paste.stand && h.type === 'face') { // posé debout sur la face visée
    const n = planeOf(model.f[h.index]).n.clone();
    if (n.dot(camera.position.clone().sub(h.p)) < 0) n.negate();
    paste.q.setFromUnitVectors(new V3(0, 1, 0), n);
  }
  pasteView.position.copy(paste.at);
  pasteView.quaternion.copy(paste.q);
  pasteView.visible = true;
}
function pasteClick() {
  if (!paste.at) return;
  const { clip: c, anchor, at, q } = paste;
  insertClip(c, anchor, at, q);
  cancelPaste();
  rebuild();
  commit();
}
// Ajoute une pièce toute faite au modèle : anchor (dans la pièce) va en at, tournée de q
function insertClip(c, anchor, at, q) {
  const off = model.v.length;
  model.vg = model.v.map((_, i) => model.vg?.[i] ?? 0);
  const renum = new Map(); // chaque objet collé devient un nouvel objet
  let next = Math.max(0, ...model.vg) + 1;
  c.v.forEach((_, i) => { const g = c.vg?.[i] ?? 0; if (g && !renum.has(g)) renum.set(g, next++); model.vg.push(renum.get(g) ?? 0); });
  model.v.push(...c.v.map((p) => new V3(...p).sub(anchor).applyQuaternion(q).add(at).toArray()));
  model.e.push(...c.e.map(([a, b]) => [a + off, b + off]));
  model.f.push(...c.f.map((l) => l.map((x) => x + off)));
  model.h.push(...c.h.map((hs) => hs.map((hl) => hl.map((x) => x + off))));
}
function cancelPaste() {
  if (!paste) return;
  paste = null;
  pasteView.children.forEach((g) => g.children.forEach((o) => o.geometry.dispose()));
  pasteView.clear();
  $('#hint').textContent = HINTS[tool];
  $('#cursor').hidden = true;
}

// ---------- Vérification avant l'export : la pièce est-elle bien fermée ? ----------
const openLines = fatLines(0xff3b30);
// Un bord ouvert n'appartient qu'à une seule face : la surface a un trou, l'imprimante ne saura pas où est l'intérieur
function openEdges() {
  const count = new Map();
  model.f.forEach((l, i) => [l, ...(model.h[i] ?? [])].forEach((x) => x.forEach((v, k) => {
    const key = edgeKey(v, x[(k + 1) % x.length]);
    count.set(key, (count.get(key) ?? 0) + 1);
  })));
  return [...count].filter(([, c]) => c === 1).map(([key]) => [Math.floor(key / KEY), key % KEY]);
}
function clearBad() {
  if (!badFaces.size && !openLines.visible) return;
  badFaces = new Set();
  setFatLines(openLines, []);
  rebuild();
}

// ---------- Filetage ----------
// Profil d'un filet sur un pas (0 → 1) : [position, profondeur 0 = sommet … 1 = fond], h = profondeur en pas
const PROFILES = {
  v60: { name: 'Triangulaire 60° (ISO, UNC, UNF)', h: 0.5413, pts: [[0, 0], [0.125, 0], [0.4375, 1], [0.6875, 1], [1, 0]] },
  v55: { name: 'Triangulaire 55° (gaz, Whitworth)', h: 0.6403, pts: [[0, 0], [0.1667, 0], [0.5, 1], [0.6667, 1], [1, 0]] },
  trap: { name: 'Trapézoïdal 30°', h: 0.5, pts: [[0, 0], [0.366, 0], [0.5, 1], [0.866, 1], [1, 0]] },
  square: { name: 'Carré', h: 0.5, pts: [[0, 0], [0.47, 0], [0.53, 1], [0.97, 1], [1, 0]] },
  round: { name: 'Rond', h: 0.5, fn: (t) => (1 - Math.cos(2 * Math.PI * t)) / 2 },
  buttress: { name: 'Dents de scie', h: 0.75, pts: [[0, 0], [0.264, 0], [0.303, 1], [0.567, 1], [1, 0]] },
};
const inch = (list) => list.map(([n, d, tpi]) => ({ label: `${n}-${tpi}`, d: d * 25.4, p: 25.4 / tpi }));
const mm = (pre, list) => list.map(([d, p]) => ({ label: `${pre}${String(d).replace('.', ',')} × ${String(p).replace('.', ',')}`, d, p }));
const THREADS = {
  m: { name: 'Métrique ISO (M) – le plus courant', prof: 'v60', def: 6, sizes: mm('M', [[2, 0.4], [2.5, 0.45], [3, 0.5], [4, 0.7], [5, 0.8], [6, 1], [8, 1.25], [10, 1.5], [12, 1.75], [14, 2], [16, 2], [20, 2.5], [24, 3], [30, 3.5], [36, 4]]) },
  mf: { name: 'Métrique pas fin (MF)', prof: 'v60', sizes: mm('M', [[6, 0.75], [8, 1], [10, 1], [10, 1.25], [12, 1.25], [12, 1.5], [14, 1.5], [16, 1.5], [18, 1.5], [20, 1.5], [20, 2], [24, 2], [30, 2]]) },
  unc: { name: 'UNC – pouces, pas gros', prof: 'v60', sizes: inch([['#4', 0.112, 40], ['#6', 0.138, 32], ['#8', 0.164, 32], ['#10', 0.19, 24], ['1/4"', 0.25, 20], ['5/16"', 0.3125, 18], ['3/8"', 0.375, 16], ['7/16"', 0.4375, 14], ['1/2"', 0.5, 13], ['5/8"', 0.625, 11], ['3/4"', 0.75, 10], ['1"', 1, 8]]) },
  unf: { name: 'UNF – pouces, pas fin', prof: 'v60', sizes: inch([['#4', 0.112, 48], ['#6', 0.138, 40], ['#8', 0.164, 36], ['#10', 0.19, 32], ['1/4"', 0.25, 28], ['5/16"', 0.3125, 24], ['3/8"', 0.375, 24], ['7/16"', 0.4375, 20], ['1/2"', 0.5, 20], ['5/8"', 0.625, 18], ['3/4"', 0.75, 16], ['1"', 1, 12]]) },
  bsp: { name: 'Gaz BSP (G) – plomberie', prof: 'v55', sizes: [['G1/8', 9.728, 28], ['G1/4', 13.157, 19], ['G3/8', 16.662, 19], ['G1/2', 20.955, 14], ['G3/4', 26.441, 14], ['G1', 33.249, 11]].map(([label, d, tpi]) => ({ label, d, p: 25.4 / tpi })) },
  tr: { name: 'Trapézoïdal (Tr) – vis de mouvement', prof: 'trap', sizes: mm('Tr', [[8, 1.5], [10, 2], [12, 3], [14, 3], [16, 4], [20, 4], [24, 5], [30, 6], [40, 7]]) },
  sq: { name: 'Carré – étaux, presses', prof: 'square', sizes: mm('Carré ', [[8, 1.5], [10, 2], [12, 3], [16, 4], [20, 4], [24, 5], [30, 6]]) },
  rd: { name: 'Rond (Rd) – raccords, bocaux', prof: 'round', sizes: mm('Rd', [[10, 2.54], [12, 2.54], [16, 3.175], [20, 3.175], [24, 4.233], [30, 4.233], [40, 4.233]]) },
  s: { name: 'Dents de scie (S) – efforts dans un seul sens', prof: 'buttress', sizes: mm('S', [[10, 2], [12, 3], [16, 4], [20, 4], [24, 5], [30, 6]]) },
  custom: { name: 'Personnalisé (diamètre et pas au choix)', prof: 'v60', sizes: [] },
};
function threadDepth(prof, t) {
  if (prof.fn) return prof.fn(t);
  const k = prof.pts.findIndex(([x], i) => i > 0 && t <= x);
  const [x0, y0] = prof.pts[k - 1], [x1, y1] = prof.pts[k];
  return x1 === x0 ? y1 : y0 + ((t - x0) / (x1 - x0)) * (y1 - y0);
}
const hexSize = (d) => Math.round((1.5 * d + 1) * 2) / 2; // largeur sur plats, proche des normes ISO

// Construit la pièce filetée (en mm, axe vertical, base au centre), puis la renvoie en cm
// o : { d, p, prof, kind: 'rod' | 'bolt' | 'nut', len, gap, left }
// Le filet est une bande en hélice : chaque rangée suit un point du profil (sommet, flanc, fond…),
// et ses bouts sont rabattus à plat sur le haut et le bas de la pièce.
function threadModel(o) {
  const prof = PROFILES[o.prof], H = prof.h * o.p, P = o.p;
  const nut = o.kind === 'nut';
  const R0 = o.d / 2 + (nut ? o.gap / 2 : -o.gap / 2);
  const len = nut && !o.surface ? Math.max(P * 2, 0.8 * o.d) : o.len;
  const N = THREE.MathUtils.clamp(Math.round(o.d * 4), 32, 72); // points par tour
  const T = prof.fn ? Array.from({ length: 12 }, (_, k) => k / 12) : prof.pts.slice(0, -1).map(([t]) => t); // rangées par pas
  const K = T.length;
  const radius = (t) => R0 - H * threadDepth(prof, ((t % 1) + 1) % 1);
  const v = [], ids = new Map(), e = new Set(), f = [], h = [];
  const at = (key, x) => ids.get(key) ?? (v.push(x), ids.set(key, v.length - 1), v.length - 1);
  const pos = (a, r, y) => [r * Math.cos(a), y, -r * Math.sin(a)];
  const ang = (j) => (2 * Math.PI * j) / N;
  const rowZ = (g) => P * (Math.floor(g / K) + T[g % K]) - P;
  const vert = (g, j) => {
    if (j === N) { g += K; j = 0; } // un tour plus loin = même hélice, un pas plus haut
    const z = rowZ(g) + (P * j) / N;
    if (z <= 0) return at('b' + j, pos(ang(j), radius(-j / N), 0)); // rabattu sur le dessous
    if (z >= len) return at('t' + j, pos(ang(j), radius(len / P - j / N), len)); // rabattu sur le dessus
    return at(g * N + j, pos(ang(j), radius(T[g % K]), z));
  };
  const edge = (a, b) => e.add(a < b ? a + ',' + b : b + ',' + a);
  const face = (loop, holes = []) => { f.push(loop); h.push(holes); [loop, ...holes].forEach((l) => l.forEach((x, k) => edge(x, l[(k + 1) % l.length]))); };
  const tri = (a, b, c) => { if (a !== b && b !== c && a !== c) face(nut ? [a, c, b] : [a, b, c]); };
  let G = 0;
  while (rowZ(G) <= len + 2 * P) G++;
  for (let g = 0; g + K + 1 < G; g++) for (let j = 0; j < N; j++) {
    const a = vert(g, j), b = vert(g, j + 1), c = vert(g + 1, j + 1), d = vert(g + 1, j);
    const [A, B, C, D] = [a, b, c, d].map((i) => new V3(...v[i]));
    const n = B.clone().sub(A).cross(C.clone().sub(A));
    if (new Set([a, b, c, d]).size === 4 && Math.abs(n.normalize().dot(D.sub(A))) < 1e-9) face(nut ? [a, d, c, b] : [a, b, c, d]); // morceau plat : une seule face, sans diagonale
    else { tri(a, b, c); tri(a, c, d); }
  }
  const bottom = Array.from({ length: N }, (_, j) => ids.get('b' + j));
  const top = Array.from({ length: N }, (_, j) => ids.get('t' + j));
  const hex = (y) => Array.from({ length: 6 }, (_, k) => {
    const a = (k * Math.PI) / 3, r = hexSize(o.d) / Math.sqrt(3);
    v.push([r * Math.cos(a), y, -r * Math.sin(a)]);
    return v.length - 1;
  });
  const prism = (lo, hi, holeLo, holeHi) => {
    face([...lo].reverse(), holeLo ? [holeLo] : []);
    face(hi, holeHi ? [holeHi] : []);
    for (let k = 0; k < 6; k++) face([lo[k], lo[(k + 1) % 6], hi[(k + 1) % 6], hi[k]]);
  };
  if (o.surface) {} // filet seul, posé dans un rond existant
  else if (o.kind === 'rod') { face([...bottom].reverse()); face(top); }
  else if (o.kind === 'bolt') { face([...bottom].reverse()); prism(hex(len), hex(len + 0.65 * o.d), top, null); }
  else if (nut) prism(hex(0), hex(len), bottom, top);
  const flip = o.left ? -1 : 1; // filet à gauche : la même pièce vue dans un miroir
  return {
    v: v.map(([x, y, z]) => [x / 10, y / 10, (flip * z) / 10]),
    vg: o.surface ? undefined : v.map(() => 1), // une vis, un écrou… forment un seul objet
    e: [...e].map((k) => k.split(',').map(Number)),
    f: o.left ? f.map((l) => [...l].reverse()) : f,
    h,
    bottom,
    top,
  };
}

// ---------- Fileter un rond déjà dessiné (tige ou trou) ----------
// Les faces du tour d'un rond épaissi sont reliées par des traits adoucis : on les regroupe,
// puis on vérifie qu'elles forment bien un cylindre droit et complet.
let _adj = null;
function adjacency() {
  if (_adj?.edit === editCount && _adj.f === model.f) return _adj;
  const NV = model.v.length, key = (a, b) => (a < b ? a * NV + b : b * NV + a), users = new Map();
  model.f.forEach((l, i) => [l, ...(model.h[i] ?? [])].forEach((x) => x.forEach((v, k) => {
    const kk = key(v, x[(k + 1) % x.length]);
    users.has(kk) ? users.get(kk).push(i) : users.set(kk, [i]);
  })));
  return (_adj = { edit: editCount, f: model.f, key, users, normals: model.f.map((l) => planeOf(l)?.n), cyl: new Map() });
}
function cylinderAt(fid) {
  const adj = adjacency();
  if (adj.cyl.has(fid)) return adj.cyl.get(fid);
  const res = findCylinder(fid, adj);
  if (res) res.faces.forEach((i) => adj.cyl.set(i, res));
  else adj.cyl.set(fid, null);
  return res;
}
function findCylinder(fid, { key, users, normals }) {
  if (!normals[fid]) return null;
  const group = new Set([fid]), stack = [fid];
  while (stack.length) {
    const i = stack.pop(), l = model.f[i];
    l.forEach((v, k) => {
      const u = users.get(key(v, l[(k + 1) % l.length]));
      if (u?.length !== 2) return;
      const j = u[0] === i ? u[1] : u[0];
      if (group.has(j) || !normals[j]) return;
      const c = Math.abs(normals[i].dot(normals[j]));
      // côté voisin du tour (ou morceau du même côté, coupé là où un trait arrivait sur le rond)
      if ((c < 1 - 1e-11 && c > 0.94) || (c >= 1 - 1e-11 && l.length === 4 && model.f[j].length === 4)) { group.add(j); stack.push(j); }
    });
  }
  if (group.size < 6) return null;
  // Axe : perpendiculaire à toutes les faces du tour
  const ns = [...group].map((i) => normals[i]);
  let d = null, best = 0;
  ns.forEach((n) => { const c = new V3().crossVectors(ns[0], n); if (c.length() > best) { best = c.length(); d = c; } });
  if (!d || best < 0.3) return null;
  d.normalize();
  if (ns.some((n) => Math.abs(n.dot(d)) > 0.02)) return null;
  const verts = [...new Set([...group].flatMap((i) => model.f[i]))];
  const { u, w } = frame(d);
  const pts = verts.map((i) => { const p = P(i); return [p.dot(u), p.dot(w), p.dot(d)]; });
  // Cercle qui passe au mieux par les points (moindres carrés)
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, sxz = 0, syz = 0, sz = 0;
  pts.forEach(([x, y]) => { const z = x * x + y * y; sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y; sxz += x * z; syz += y * z; sz += z; });
  const n = pts.length, A = new THREE.Matrix3().set(sxx, sxy, sx, sxy, syy, sy, sx, sy, n);
  if (Math.abs(A.determinant()) < 1e-12) return null;
  const sol = new V3(-sxz, -syz, -sz).applyMatrix3(A.clone().invert());
  const cx = -sol.x / 2, cy = -sol.y / 2, r = Math.sqrt(cx * cx + cy * cy - sol.z);
  if (!(r > 0) || pts.some(([x, y]) => Math.abs(Math.hypot(x - cx, y - cy) - r) > 0.03 * r)) return null;
  // Tour complet, et seulement deux hauteurs (un rond tiré tout droit)
  const angles = pts.map(([x, y]) => Math.atan2(y - cy, x - cx)).sort((a, b) => a - b);
  const gap = Math.max(...angles.map((a, k) => (k ? a - angles[k - 1] : a + 2 * Math.PI - angles.at(-1))));
  if (gap > Math.PI / 2) return null;
  const t0 = Math.min(...pts.map((q) => q[2])), t1 = Math.max(...pts.map((q) => q[2]));
  if (t1 - t0 < 1e-3 || pts.some(([, , t]) => Math.min(Math.abs(t - t0), Math.abs(t - t1)) > 1e-3)) return null;
  const bottom = verts.filter((_, k) => Math.abs(pts[k][2] - t0) < 1e-3), top = verts.filter((_, k) => Math.abs(pts[k][2] - t1) < 1e-3);
  const axisPt = (t) => u.clone().multiplyScalar(cx).addScaledVector(w, cy).addScaledVector(d, t);
  const outer = insideSolid(axisPt((t0 + t1) / 2), u, -1); // l'axe est dans la matière : c'est une tige
  return { faces: group, d, u, r, t0, t1, bottom, top, base: axisPt(t0), outer };
}
// Taille de filetage la plus proche du diamètre d'un rond déjà dessiné
function fitSize(o, cyl) {
  const D = cyl.r * 20, nf = (x) => String(+x.toFixed(2)).replace('.', ','); // en mm
  if (o.custom) return { ...o, d: D, label: `Ø ${nf(D)} × ${nf(o.p)}` };
  const s = o.sizes.reduce((a, b) => (Math.abs(b.d - D) < Math.abs(a.d - D) ? b : a));
  return { ...o, d: s.d, p: s.p, label: s.label };
}
function threadCylinder(cyl, o) {
  const len = (cyl.t1 - cyl.t0) * 10;
  const t = threadModel({ ...o, kind: cyl.outer ? 'rod' : 'nut', len, surface: true });
  const { d, u, base } = cyl, w = new V3().crossVectors(u, d); // repère du filet : y = axe du rond
  const off = model.v.length;
  model.v.push(...t.v.map(([x, y, z]) => base.clone().addScaledVector(u, x).addScaledVector(d, y).addScaledVector(w, z).toArray()));
  // Chaque point des anciens bords ronds (dessus, dessous) va sur le point le plus proche du bord du filet
  const ang = (i) => { const q = P(i).sub(base); return Math.atan2(q.dot(w), q.dot(u)); };
  const turn = (a, b) => ((b - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI; // petit angle signé de a vers b
  const remap = new Map();
  for (const [old, mine] of [[cyl.bottom, t.bottom], [cyl.top, t.top]]) {
    const ring = mine.map((x) => x + off), ra = ring.map(ang), dir = Math.sign(turn(ra[0], ra[1]));
    old.forEach((v) => {
      const a = ang(v);
      let k = 0;
      ra.forEach((b, j) => { if (Math.abs(turn(a, b)) < Math.abs(turn(a, ra[k]))) k = j; });
      remap.set(v, { ring, k, dir, a });
    });
  }
  // Les contours des faces voisines (dessus, dessous, plaque percée…) suivent maintenant le bord du filet,
  // même si le rond est partagé entre plusieurs faces
  const follow = (l) => {
    if (!l.some((v) => remap.has(v))) return l;
    const s0 = l.findIndex((v) => !remap.has(v));
    const rot = s0 < 0 ? [...l, l[0]] : [...l.slice(s0), ...l.slice(0, s0)];
    const out = [];
    for (let i = 0; i < rot.length;) {
      if (!remap.has(rot[i])) { out.push(rot[i++]); continue; }
      const { ring } = remap.get(rot[i]);
      let j = i + 1;
      while (j < rot.length && remap.get(rot[j])?.ring === ring) j++;
      const run = rot.slice(i, j).map((v) => remap.get(v));
      i = j;
      const N = ring.length, { k: k0, dir } = run[0], k1 = run.at(-1).k;
      if (run.length === 1) { out.push(ring[k0]); continue; }
      let sweep = 0;
      for (let k = 1; k < run.length; k++) sweep += turn(run[k - 1].a, run[k].a);
      const step = Math.sign(sweep) * dir || 1;
      let steps = (((k1 - k0) * step) % N + N) % N;
      while ((steps * 2 * Math.PI) / N < Math.abs(sweep) - Math.PI) steps += N; // tour complet (ou presque)
      for (let k = 0; k <= steps; k++) out.push(ring[(((k0 + k * step) % N) + N) % N]);
    }
    if (s0 < 0) out.pop(); // le contour était tout le rond : on ne répète pas le premier point
    return out.filter((v, k) => v !== out[(k + 1) % out.length]);
  };
  model.f.forEach((l, i) => {
    if (cyl.faces.has(i)) return;
    model.f[i] = follow(l);
    model.h[i] = model.h[i].map(follow);
  });
  const old = new Set(cyl.faces);
  model.f = model.f.filter((_, i) => !old.has(i));
  model.h = model.h.filter((_, i) => !old.has(i));
  // Traits : ceux de l'ancien rond partent, ceux qui arrivaient dessus vont au bord du filet
  const to = (v) => { const r = remap.get(v); return r ? r.ring[r.k] : v; };
  model.e = model.e.flatMap(([a, b]) => (remap.has(a) && remap.has(b) ? [] : [[to(a), to(b)]])).filter(([a, b]) => a !== b);
  model.e.push(...t.e.map(([a, b]) => [a + off, b + off]));
  model.f.push(...t.f.map((l) => l.map((x) => x + off)));
  model.h.push(...t.h.map((hs) => hs.map((hl) => hl.map((x) => x + off))));
  compact();
}

let threadPick = null; // filetage à placer : options de la fenêtre + endroit visé (target)
const THREAD_HINTS = {
  hole: 'Vise l’endroit du trou sur une face : il s’accroche aux coins (vert), aux milieux (turquoise) et aux centres (bleu) · Clic : percer le trou fileté · Sur un trou rond déjà fait (son côté ou son centre) : il est fileté à sa taille · Échap : annuler',
  rod: 'Vise l’endroit sur une face, ou le sol : il s’accroche aux coins (vert), aux milieux (turquoise) et aux centres (bleu) · Clic : la tige filetée sort de la face (ou se pose sur le sol) · Sur une tige ronde déjà faite (son côté ou son centre) : elle est filetée à sa taille · Échap : annuler',
};
function startThreadPick(o) {
  stopChain(); cancelPush(); cancelMove(); cancelRotate(); cancelCompass(); cancelMeasure(); cancelErase(); cancelPaste();
  clearSelection();
  threadPick = { ...o, target: null };
  $('#hint').textContent = THREAD_HINTS[o.mode];
  if (lastMouse) onMove(lastMouse);
}
const threadRing = fatLines(0x4f8cff);
function setRing(c, n, r) {
  const { u, w } = frame(n), pts = [];
  for (let k = 0; k <= 48; k++) { const a = (k / 48) * Math.PI * 2; pts.push(c.clone().addScaledVector(u, r * Math.cos(a)).addScaledVector(w, r * Math.sin(a)).addScaledVector(n, 1e-3)); }
  threadRing.geometry.dispose();
  threadRing.geometry = new LineSegmentsGeometry();
  threadRing.geometry.setPositions(pts.slice(1).flatMap((p, k) => [...pts[k].toArray(), ...p.toArray()]));
  threadRing.visible = true;
}
// Point de la face visée où s'accrocher : coins, milieux des côtés, centre de la face, centres des ronds (trous ou tiges)
function threadSnap(mx, my, fid) {
  const { users, key } = adjacency(), pts = [];
  const centre = (loop) => loop.reduce((s, i) => s.add(P(i)), new V3()).divideScalar(loop.length);
  const roundAt = (loop) => { // rond déjà épaissi le long de ce contour (côté d'une tige ou paroi d'un trou)
    for (let k = 0; k < loop.length; k++) {
      const j = users.get(key(loop[k], loop[(k + 1) % loop.length]))?.find((x) => x !== fid);
      const c = j !== undefined && cylinderAt(j);
      if (c) return c;
    }
    return null;
  };
  [model.f[fid], ...(model.h[fid] ?? [])].forEach((l, k) => {
    const round = l.length > 12; // un rond : seulement son centre
    if (!round) l.forEach((v, i) => pts.push({ p: P(v), type: 'vertex' }, { p: P(v).lerp(P(l[(i + 1) % l.length]), 0.5), type: 'mid' }));
    if (round || k === 0) pts.push({ p: centre(l), type: round ? 'circle' : 'center', cyl: round ? roundAt(l) : null });
  });
  // … et tous les points et milieux de traits posés dans le même plan (bout d'un trait dessiné sur la face…)
  const pl = planeOf(model.f[fid]), d0 = pl.n.dot(pl.pts[0]), on = (i) => Math.abs(pl.n.dot(P(i)) - d0) < 1e-4;
  const sv = screenVerts(), near = (i) => Math.abs(sv[i * 3] - mx) < 30 && Math.abs(sv[i * 3 + 1] - my) < 30 && sv[i * 3 + 2] < 1;
  model.v.forEach((_, i) => { if (near(i) && on(i)) pts.push({ p: P(i), type: 'vertex' }); });
  model.e.forEach(([a, b]) => { if ((near(a) || near(b)) && on(a) && on(b)) pts.push({ p: P(a).lerp(P(b), 0.5), type: 'mid' }); });
  let best = null, tol = 14;
  pts.forEach((c) => { const [x, y, z] = toScreen(c.p); const d = Math.hypot(x - mx, y - my); if (z < 1 && d < tol) { tol = d; best = c; } });
  return best;
}
// Tige filetée qui sort d'une face plate, ou trou fileté percé dedans.
// Le rond peut passer sur des traits : ceux qui séparent des faces du même plan (ou dessinés en l'air) sont coupés,
// et leur bout à l'intérieur du rond disparaît. Seul le bord de la pièce l'arrête.
function threadOnFlat(fid, at, o) {
  const r = o.d / 20, before = JSON.stringify(model), hole = o.mode === 'hole', N = 32;
  const pl = planeOf(model.f[fid]), d0 = pl.n.dot(pl.pts[0]);
  let n = pl.n.clone();
  if (insideSolid(at.clone().addScaledVector(n, 1e-3), n, -1)) n.negate(); // vers l'extérieur de la pièce
  let len = o.len / 10;
  if (hole) { // épaisseur de la pièce à cet endroit : le trou traverse s'il est plus profond
    _vr.set(at.clone().addScaledVector(n, -1e-3), n.clone().negate());
    _vr.far = Infinity;
    const h = _vr.intersectObjects(drawing.children.filter((x) => x.isMesh))[0];
    if (h && len >= h.distance - 1e-3) len = h.distance + 1e-3;
  }
  const fail = (msg) => { model = normalize(JSON.parse(before)); toast(msg); return false; };
  const on = (i) => Math.abs(pl.n.dot(P(i)) - d0) < 1e-4;
  const lateral = (p) => { const q = p.clone().sub(at); return q.sub(n.clone().multiplyScalar(q.dot(n))).length(); };
  const rIn = r * Math.cos(Math.PI / N); // distance du centre au milieu d'un côté du rond
  const onRing = (i) => { const d = lateral(P(i)); return d > rIn - 1e-4 && d < r + 1e-4; };
  // 1. Le rond (coupé là où il croise des traits)
  const { u, w } = frame(n);
  const ids = Array.from({ length: N }, (_, k) => addVertex(at.clone().addScaledVector(u, r * Math.cos((2 * Math.PI * k) / N)).addScaledVector(w, r * Math.sin((2 * Math.PI * k) / N))));
  ids.forEach((v, k) => addEdge(v, ids[(k + 1) % N]));
  // 2. Les traits du plan à l'intérieur du rond
  const faceIn = model.f.map((l) => l.every(on));
  const users = new Map();
  model.f.forEach((l, i) => [l, ...model.h[i]].forEach((x) => x.forEach((v, k) => { const kk = edgeKey(v, x[(k + 1) % x.length]); (users.get(kk) ?? users.set(kk, []).get(kk)).push(i); })));
  const inside = model.e.map(([a, b]) => on(a) && on(b) && lateral(P(a).lerp(P(b), 0.5)) < rIn - 1e-5);
  if (model.e.some(([a, b], i) => inside[i] && (users.get(edgeKey(a, b)) ?? []).some((f) => !faceIn[f]))) return fail('Le rond dépasse du bord de la pièce : vise plus loin du bord');
  if (inside.some(Boolean)) {
    model.e = model.e.filter((_, i) => !inside[i]);
    // Les morceaux de faces dans le rond sont refaits en un seul disque
    const inRing = (l) => l.every((v) => lateral(P(v)) < r + 1e-4);
    const drop = new Set(model.f.flatMap((l, i) => (faceIn[i] && inRing(l) ? [i] : [])));
    model.f = model.f.filter((_, i) => !drop.has(i));
    model.h = model.h.filter((_, i) => !drop.has(i));
    remakeFaces(ids.map((v, k) => [v, ids[(k + 1) % N]]));
  }
  // 3. Le disque, que l'on épaissit
  const disc = model.f.findIndex((l) => ids.every((v) => l.includes(v)) && l.every(onRing));
  if (disc < 0) return fail('Pas assez de place ici pour ce diamètre : vise plus loin du bord');
  if (planeOf(model.f[disc]).n.dot(pl.n) < 0) { model.f[disc].reverse(); model.h[disc] = model.h[disc].map((x) => [...x].reverse()); }
  model = extruded(model, disc, n, hole ? -len : len);
  const side = model.f.findIndex((l) => l.length === 4 && l.every((v) => { const d = lateral(P(v)); return d > rIn - 1e-4 && d < r + 1e-4; }));
  const cyl = side >= 0 && cylinderAt(side);
  if (!cyl) return fail('Le filetage n’a pas pu être posé ici');
  threadCylinder(cyl, o);
  return true;
}

function threadPickMove(ev) {
  const [mx, my] = pointer(ev), T = threadPick, hole = T.mode === 'hole', mmStr = (x) => String(+x.toFixed(2)).replace('.', ',');
  const f = faceUnder();
  T.target = null;
  threadRing.visible = false;
  setHot([]);
  canvas.style.cursor = 'crosshair';
  if (!f) {
    showCursor(null);
    const hit = !hole && ray.ray.intersectPlane(new THREE.Plane(new V3(0, 1, 0), 0), new V3());
    if (!hit) return label(null);
    T.target = { kind: 'ground', p: hit }; // tige posée seule sur le sol
    setRing(hit, new V3(0, 1, 0), T.d / 20);
    return label(hit, `Clic : tige filetée ${T.label} de ${mmStr(T.len)} mm, posée sur le sol`);
  }
  let cyl = cylinderAt(f.fid), snap = null;
  if (!cyl) { snap = threadSnap(mx, my, f.fid); cyl = snap?.cyl ?? null; }
  showCursor(snap ?? { p: f.point, type: 'face' });
  if (cyl) { // un rond déjà dessiné : on le filète à sa taille
    setHot([...cyl.faces]);
    const at = snap?.p ?? f.point, D = mmStr(cyl.r * 20);
    if (cyl.outer === hole) return label(at, hole ? 'Ce rond est une tige : choisis « Tige filetée » pour la fileter' : 'Ce rond est un trou : choisis « Trou fileté » pour le fileter');
    const o = fitSize(T, cyl);
    if (o.p >= cyl.r * 20) return label(at, 'Ce rond est trop petit pour ce filetage');
    T.target = { kind: 'round', cyl, o };
    return label(at, hole ? `Clic : fileter ce trou de Ø ${D} mm → ${o.label}` : `Clic : fileter cette tige de Ø ${D} mm → ${o.label}`);
  }
  const p = snap ? snap.p : f.point.clone();
  T.target = { kind: 'flat', fid: f.fid, p };
  setRing(p, planeOf(model.f[f.fid]).n, T.d / 20);
  label(p, hole ? `Clic : trou fileté ${T.label}, ${mmStr(T.len)} mm de profondeur` : `Clic : tige filetée ${T.label} de ${mmStr(T.len)} mm`);
}
function threadPickClick() {
  const T = threadPick, t = T.target, hole = T.mode === 'hole';
  if (!t) return toast(hole ? 'Vise une face de ta pièce pour y percer le trou' : 'Vise une face de ta pièce, ou le sol');
  let what = `${hole ? 'Trou fileté' : 'Tige filetée'} ${T.label} créé${hole ? '' : 'e'}`;
  if (t.kind === 'round') {
    threadCylinder(t.cyl, t.o);
    what = `${hole ? 'Trou fileté' : 'Tige filetée'} ${t.o.label}`;
  } else if (t.kind === 'flat') {
    if (!threadOnFlat(t.fid, t.p, T)) { cancelThreadPick(); return rebuild(); }
  } else insertClip(threadModel({ ...T, kind: 'rod' }), new V3(), t.p, new THREE.Quaternion());
  cancelThreadPick();
  rebuild();
  commit();
  toast(what);
}
function cancelThreadPick() {
  if (!threadPick) return;
  threadPick = null;
  threadRing.visible = false;
  setHot([]);
  label(null);
  canvas.style.cursor = '';
  $('#cursor').hidden = true;
  $('#hint').textContent = HINTS[tool];
}

const thDlg = $('#thread-dlg');
const thMode = () => thDlg.querySelector('input[name=th-mode]:checked').value;
function threadOptions() {
  const key = $('#th-type').value, type = THREADS[key], custom = key === 'custom';
  const size = custom ? null : type.sizes[+$('#th-size').value];
  const d = custom ? parseFloat($('#th-d').value) : size.d, p = custom ? parseFloat($('#th-p').value) : size.p;
  const nf = (x) => String(+(+x).toFixed(2)).replace('.', ',');
  return {
    mode: thMode(), custom, sizes: type.sizes, d, p,
    prof: custom ? $('#th-prof').value : type.prof,
    label: custom ? `Ø ${nf(d)} × ${nf(p)}` : size.label,
    len: parseFloat($('#th-len').value),
    gap: Math.max(0, parseFloat($('#th-gap').value) || 0),
    left: $('#th-left').value === '1',
  };
}
function refreshThread(resetSize) {
  const key = $('#th-type').value, type = THREADS[key];
  if (resetSize) $('#th-size').innerHTML = type.sizes.map((s, i) => `<option value="${i}"${i === (type.def ?? Math.min(2, type.sizes.length - 1)) ? ' selected' : ''}>${s.label}</option>`).join('');
  $('#th-size-row').hidden = key === 'custom';
  $('#th-custom').hidden = key !== 'custom';
  const o = threadOptions(), hole = o.mode === 'hole', f = (x) => String(+x.toFixed(2)).replace('.', ',');
  $('#th-len-label').textContent = hole ? 'Profondeur du trou (mm)' : 'Longueur de la tige (mm)';
  const ok = o.d > 0 && o.p > 0 && o.p < o.d && o.len > 0;
  $('#th-ok').disabled = !ok;
  $('#th-info').textContent = !ok ? 'Vérifie le diamètre, le pas et la longueur'
    : hole ? `Trou de Ø ${f(o.d)} mm, pas de ${f(o.p)} mm. S’il est plus profond que la pièce, il la traverse. Ensuite, clique sur la face où le percer.`
    : `Tige de Ø ${f(o.d)} mm, pas de ${f(o.p)} mm (${f(o.len / o.p)} tours). Ensuite, clique sur une face pour qu’elle en sorte, ou sur le sol pour la poser seule.`;
}
$('#th-type').innerHTML = Object.entries(THREADS).map(([k, t]) => `<option value="${k}">${t.name}</option>`).join('');
$('#th-prof').innerHTML = Object.entries(PROFILES).map(([k, p]) => `<option value="${k}">${p.name}</option>`).join('');
$('#th-type').onchange = () => refreshThread(true);
thDlg.querySelectorAll('select, input').forEach((el) => { if (el.id !== 'th-type') el.oninput = el.onchange = () => refreshThread(false); });
$('#thread-btn').onclick = () => { closeMenus(); refreshThread(!$('#th-size').options.length); thDlg.hidden = false; };
$('#th-cancel').onclick = () => (thDlg.hidden = true);
thDlg.querySelector('form').onsubmit = (ev) => {
  ev.preventDefault();
  thDlg.hidden = true;
  startThreadPick(threadOptions());
};

// ---------- Objets (vis, écrous… : une seule pièce qu'on choisit d'un clic) ----------
const groupOfVert = (i) => model.vg?.[i] ?? 0;
function groupParts(g) {
  const faces = model.f.flatMap((l, i) => (groupOfVert(l[0]) === g ? [i] : []));
  const edges = model.e.flatMap(([a], i) => (groupOfVert(a) === g ? [i] : []));
  return { faces, edges };
}

// ---------- Sélection ----------
function pickAt(ev) {
  const [mx, my] = pointer(ev);
  const f = faceUnder();
  const e = nearestEdge(mx, my, 6, null, true);
  const g = e ? groupOfVert(model.e[e.index][0]) : f ? groupOfVert(model.f[f.fid][0]) : 0;
  if (g) return { kind: 'group', group: g, ...groupParts(g) }; // un objet se choisit en entier
  if (e) return { kind: 'edges', index: e.index };
  return f ? { kind: 'faces', index: f.fid } : null;
}
// Toute la pièce sous la souris (double-clic)
function pickPiece(ev) {
  const pick = pickAt(ev);
  if (!pick || pick.kind === 'group') return pick;
  const pc = pieceOf(pick.kind === 'faces' ? model.f[pick.index][0] : model.e[pick.index][0]);
  return { kind: 'group', faces: [...pc.faces], edges: model.e.flatMap(([a], i) => (pc.verts.has(a) ? [i] : [])) };
}
function toggleParts(pick) {
  if (pick.kind !== 'group') {
    const set = sel[pick.kind];
    return set.has(pick.index) ? set.delete(pick.index) : set.add(pick.index);
  }
  const all = pick.faces.every((i) => sel.faces.has(i));
  pick.faces.forEach((i) => (all ? sel.faces.delete(i) : sel.faces.add(i)));
  pick.edges.forEach((i) => (all ? sel.edges.delete(i) : sel.edges.add(i)));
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
  setHot(pick?.kind === 'faces' ? [pick.index] : pick?.kind === 'group' ? pick.faces : []);
}

function selectClick(ev) {
  const pick = pickAt(ev);
  if (!ev.shiftKey) { sel.faces.clear(); sel.edges.clear(); }
  if (pick) toggleParts(pick);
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
  const s = screenVerts();
  const inside = model.v.map((_, i) => { const x = s[i * 3], y = s[i * 3 + 1]; return s[i * 3 + 2] < 1 && x >= x1 && x <= x2 && y >= y1 && y <= y2; });
  if (!ev.shiftKey) { sel.faces.clear(); sel.edges.clear(); }
  model.e.forEach(([a, b], i) => inside[a] && inside[b] && sel.edges.add(i));
  model.f.forEach((loop, i) => loop.every((v) => inside[v]) && sel.faces.add(i));
  rebuild();
}

// Clic droit → Supprimer
const ctxEl = $('#ctxmenu');
function openContext(ev) {
  const pick = pickAt(ev);
  const chosen = pick && (pick.kind === 'group' ? pick.faces.every((i) => sel.faces.has(i)) : sel[pick.kind].has(pick.index));
  if (pick && !chosen) { sel.faces.clear(); sel.edges.clear(); toggleParts(pick); rebuild(); }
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
  const users = new Map(); // faces de chaque trait, calculées une seule fois
  model.f.forEach((l, i) => [l, ...model.h[i]].forEach((x) => x.forEach((v, k) => {
    const kk = edgeKey(v, x[(k + 1) % x.length]);
    users.has(kk) ? users.get(kk).add(i) : users.set(kk, new Set([i]));
  })));
  const usersOf = ([a, b]) => [...(users.get(edgeKey(a, b)) ?? [])];
  const samePlane = (i, j) => {
    const p = planeOf(model.f[i]), q = planeOf(model.f[j]);
    return p && q && Math.abs(Math.abs(p.n.dot(q.n)) - 1) < 1e-6 && Math.abs(p.n.dot(q.pts[0]) - p.n.dot(p.pts[0])) < 1e-3;
  };
  const drop = new Set(sel.faces), merged = new Set();
  for (const ed of gone) {
    const users = usersOf(ed);
    if (users.every((i) => drop.has(i))) continue; // ses faces partent déjà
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
document.querySelectorAll('[data-mirror]').forEach((b) => (b.onclick = () => mirrorSelection(+b.dataset.mirror)));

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
  clearBad();
  if (tool === 'eraser' && e.button === 0 && !paste) { erase = new Set(); eraserMove(e); }
});
canvas.addEventListener('pointermove', (e) => {
  lastMouse = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey, altKey: e.altKey };
  if (tool === 'select' && down?.[2] === 0 && !box && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) {
    const r = canvas.getBoundingClientRect();
    box = { x1: down[0] - r.left, y1: down[1] - r.top };
  }
  queueMove();
});
canvas.addEventListener('pointerleave', () => { lastMouse = null; if (paste) pasteView.visible = false; $('#cursor').hidden = true; if (tool === 'move' && !move) showMarkers([]); });
canvas.addEventListener('pointerup', (e) => {
  if (moveQueued && lastMouse) { moveQueued = false; onMove(lastMouse); } // survol à jour avant le clic
  if (box) { down = null; return finishBox(e); }
  if (erase && e.button === 0) { down = null; return finishErase(); }
  if (!down || down[2] !== e.button || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return (down = null);
  down = null;
  if (e.button === 2) return tool === 'select' && openContext(e); // clic droit sans bouger
  if (e.button !== 0) return;
  if (paste) return pasteClick();
  if (threadPick) return threadPickClick();
  if (tool === 'pencil') pencilClick(e);
  else if (tool === 'push') pushClick(e);
  else if (tool === 'rotate') rotateClick();
  else if (tool === 'move') moveClick();
  else if (tool === 'compass') compassClick();
  else if (tool === 'measure') measureClick();
  else selectClick(e);
});
canvas.addEventListener('dblclick', (e) => {
  if (tool === 'pencil') return stopChain();
  if (tool === 'select' && !paste && !threadPick) { // double-clic : toute la pièce
    const pick = pickPiece(e);
    if (!e.shiftKey) { sel.faces.clear(); sel.edges.clear(); }
    if (pick) toggleParts(pick);
    rebuild();
  }
});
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
  const open = openEdges();
  if (open.length) {
    // Surligne en rouge les faces et les bords en cause, puis demande
    const openSet = new Set(open.map(([a, b]) => edgeKey(a, b)));
    badFaces = new Set(model.f.flatMap((l, i) => ([l, ...(model.h[i] ?? [])].some((x) => x.some((v, k) => openSet.has(edgeKey(v, x[(k + 1) % x.length])))) ? [i] : [])));
    rebuild();
    setFatLines(openLines, open);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const go = confirm(`Attention : ta pièce n'est pas fermée.\n\nIl manque des faces le long des bords en rouge (${open.length} bord${open.length > 1 ? 's' : ''} ouvert${open.length > 1 ? 's' : ''}). Une imprimante 3D risque de mal l'imprimer.\n\nExporter quand même ?`);
    if (!go) return toast('Ferme les trous au crayon (repasse sur les bords rouges), puis exporte à nouveau');
    clearBad();
  }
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

// ---------- Vues rapides ----------
// Boîte qui contient tout le modèle (ou une zone par défaut s'il est vide)
function modelBox() {
  const box = new THREE.Box3();
  model.v.forEach((p) => box.expandByPoint(new V3(...p)));
  return box.isEmpty() ? new THREE.Box3(new V3(-3, 0, -3), new V3(3, 1, 3)) : box;
}
// dir : d'où on regarde (vers le centre du modèle) ; null = même direction, juste recadrer
function viewTo(dir) {
  const box = modelBox(), c = box.getCenter(new V3()), r = Math.max(box.getSize(new V3()).length() / 2, 0.3);
  const d = (dir ?? camera.position.clone().sub(orbit.target)).clone().normalize();
  const dist = (r / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.1;
  camTween = { p0: camera.position.clone(), t0: orbit.target.clone(), p1: c.clone().addScaledVector(d, dist), t1: c, start: performance.now() };
}
const VIEWS = { top: new V3(0, 1, 0.0015), front: new V3(0, 0, 1), side: new V3(1, 0, 0), iso: new V3(-1, 0.75, 1), fit: null };
document.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => viewTo(VIEWS[b.dataset.view])));

// ---------- Annuler / Rétablir (boutons) ----------
$('#undo-btn').onclick = () => undo();
$('#redo-btn').onclick = () => redo();
function frameTick() {
  const u = step <= 0, r = step >= history.length - 1;
  if ($('#undo-btn').disabled !== u) $('#undo-btn').disabled = u;
  if ($('#redo-btn').disabled !== r) $('#redo-btn').disabled = r;
  if (statsShown() && statsEdit !== editCount && performance.now() - statsAt > 300) updateStats();
  drawGizmo();
}

// ---------- Boussole des vues (en haut à droite, comme Blender) ----------
// Clic sur une boule : on regarde depuis ce côté · Glisser : tourner la vue
const GZ = [
  { d: new V3(1, 0, 0), c: '#e05353', t: 'X', name: 'Vue de droite' },
  { d: new V3(-1, 0, 0), c: '#e05353', name: 'Vue de gauche' },
  { d: new V3(0, 1, 0), c: '#55b96b', t: 'Y', name: 'Vue de dessus', view: new V3(0, 1, 0.0015) },
  { d: new V3(0, -1, 0), c: '#55b96b', name: 'Vue de dessous', view: new V3(0, -1, 0.0015) },
  { d: new V3(0, 0, 1), c: '#4f86e0', t: 'Z', name: 'Vue de face' },
  { d: new V3(0, 0, -1), c: '#4f86e0', name: 'Vue de derrière' },
];
const gzSvg = $('#gz'), gzName = $('#gz-name'), SVGNS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
let gzDrag = null, gzQ = null, gzOrder = '';
GZ.forEach((g) => {
  g.line = g.t && svgEl('line', { x1: 0, y1: 0, stroke: g.c, 'stroke-width': 2.5, 'stroke-linecap': 'round' });
  g.ball = svgEl('circle', { r: g.t ? 9 : 7.5, class: 'ball', fill: g.t ? g.c : g.c + '50', stroke: g.c, 'stroke-width': g.t ? 0 : 1.5 });
  g.text = g.t && svgEl('text', {});
  if (g.text) g.text.textContent = g.t;
  g.ball.dataset.k = GZ.indexOf(g);
  g.ball.addEventListener('mouseenter', () => { gzName.textContent = g.name; gzName.classList.add('on'); });
  g.ball.addEventListener('mouseleave', () => gzName.classList.remove('on'));
});
function drawGizmo() {
  if (gzQ?.equals(camera.quaternion)) return;
  gzQ = camera.quaternion.clone();
  const inv = gzQ.clone().invert(), R = 34;
  GZ.forEach((g) => { const v = g.d.clone().applyQuaternion(inv); g.x = v.x * R; g.y = -v.y * R; g.z = v.z; });
  GZ.forEach((g) => {
    g.ball.setAttribute('cx', g.x); g.ball.setAttribute('cy', g.y);
    if (!g.t) return;
    g.line.setAttribute('x2', g.x * 0.75); g.line.setAttribute('y2', g.y * 0.75);
    g.text.setAttribute('x', g.x); g.text.setAttribute('y', g.y);
  });
  const sorted = [...GZ].sort((a, b) => a.z - b.z), order = sorted.map((g) => GZ.indexOf(g)).join();
  if (order === gzOrder) return; // les plus proches dessinés par-dessus, seulement quand l'ordre change
  gzOrder = order;
  gzSvg.replaceChildren(...sorted.flatMap((g) => (g.t ? [g.line, g.ball, g.text] : [g.ball])));
}
gzSvg.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.stopPropagation();
  gzDrag = { x: e.clientX, y: e.clientY, moved: false, ball: e.target.dataset?.k };
});
gzSvg.addEventListener('pointermove', (e) => {
  if (!gzDrag) return;
  const dx = e.clientX - gzDrag.x, dy = e.clientY - gzDrag.y;
  if (!gzDrag.moved && Math.hypot(dx, dy) < 4) return;
  if (!gzDrag.moved) { gzDrag.moved = true; gzSvg.setPointerCapture(e.pointerId); gzSvg.classList.add('drag'); gzName.classList.remove('on'); }
  gzDrag.x = e.clientX; gzDrag.y = e.clientY;
  camTween = null;
  const off = camera.position.clone().sub(orbit.target), sp = new THREE.Spherical().setFromVector3(off);
  sp.theta -= dx * 0.012;
  sp.phi = THREE.MathUtils.clamp(sp.phi - dy * 0.012, 0.001, Math.PI - 0.001);
  camera.position.copy(orbit.target).add(new V3().setFromSpherical(sp));
  camera.lookAt(orbit.target);
  queueMove();
});
gzSvg.addEventListener('pointerup', (e) => {
  gzSvg.classList.remove('drag');
  if (gzSvg.hasPointerCapture(e.pointerId)) gzSvg.releasePointerCapture(e.pointerId);
  if (gzDrag && !gzDrag.moved && gzDrag.ball !== undefined) { const g = GZ[+gzDrag.ball]; viewTo(g.view ?? g.d); }
  gzDrag = null;
});
$('#gizmo').addEventListener('wheel', (e) => e.stopPropagation());

// ---------- Symétrie (pièce retournée en miroir sur place) ----------
function mirrorSelection(axis) {
  ctxEl.hidden = true;
  const seeds = [...[...sel.faces].map((i) => model.f[i][0]), ...[...sel.edges].map((i) => model.e[i][0])];
  if (!seeds.length) return;
  const verts = new Set();
  seeds.forEach((v) => verts.has(v) || pieceOf(v).verts.forEach((i) => verts.add(i))); // la pièce entière
  let lo = Infinity, hi = -Infinity;
  verts.forEach((i) => { lo = Math.min(lo, model.v[i][axis]); hi = Math.max(hi, model.v[i][axis]); });
  const c = (lo + hi) / 2;
  model.v = model.v.map((p, i) => { if (!verts.has(i)) return p; const q = [...p]; q[axis] = 2 * c - q[axis]; return q; });
  model.f.forEach((l, i) => { if (verts.has(l[0])) { model.f[i] = [...l].reverse(); model.h[i] = model.h[i].map((hl) => [...hl].reverse()); } });
  clearSelection();
  rebuild();
  commit();
  toast('Pièce retournée en miroir');
}

// ---------- Importer un fichier STL ----------
// Les triangles d'un même plan qui se touchent sont regroupés en une seule face, pour pouvoir la modifier
function stlToModel(geo) {
  const pos = geo.attributes.position, v = [], ids = new Map(), tris = [];
  const vid = (x, y, z) => {
    const k = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    if (!ids.has(k)) { ids.set(k, v.length); v.push([x, y, z]); }
    return ids.get(k);
  };
  for (let i = 0; i + 2 < pos.count; i += 3) {
    // Fichier STL en mm, axe Z vers le haut → ici en cm, axe Y vers le haut
    const t = [0, 1, 2].map((k) => vid(pos.getX(i + k) / 10, pos.getZ(i + k) / 10, -pos.getY(i + k) / 10));
    if (new Set(t).size < 3) continue;
    const [A, B, C] = t.map((k) => new V3(...v[k]));
    const n = B.clone().sub(A).cross(C.clone().sub(A));
    if (n.lengthSq() < 1e-16) continue;
    n.normalize();
    tris.push({ t, n, d: n.dot(A) });
  }
  const NV = v.length, key = (a, b) => (a < b ? a * NV + b : b * NV + a), users = new Map();
  tris.forEach((tr, i) => tr.t.forEach((a, k) => { const kk = key(a, tr.t[(k + 1) % 3]); users.has(kk) ? users.get(kk).push(i) : users.set(kk, [i]); }));
  const parent = tris.map((_, i) => i), find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  users.forEach((u) => {
    if (u.length !== 2) return;
    const [x, y] = u.map((i) => tris[i]);
    if (x.n.dot(y.n) > 1 - 1e-6 && Math.abs(x.d - y.d) < 1e-4) parent[find(u[0])] = find(u[1]); // même plan
  });
  const groups = new Map();
  tris.forEach((_, i) => { const r = find(i); groups.has(r) ? groups.get(r).push(i) : groups.set(r, [i]); });
  const f = [], h = [], edges = new Set();
  const addFace = (loop, holes = []) => { f.push(loop); h.push(holes); [loop, ...holes].forEach((l) => l.forEach((a, k) => edges.add(key(a, l[(k + 1) % l.length])))); };
  groups.forEach((g) => {
    const asTris = () => g.forEach((i) => addFace([...tris[i].t]));
    if (g.length === 1) return asTris();
    // Bords du groupe : les côtés qui n'appartiennent qu'à un triangle du groupe
    const inG = new Set(g), next = new Map();
    let bad = false;
    g.forEach((i) => tris[i].t.forEach((a, k) => {
      const b = tris[i].t[(k + 1) % 3];
      if (users.get(key(a, b)).filter((j) => inG.has(j)).length !== 1) return;
      if (next.has(a)) bad = true;
      next.set(a, b);
    }));
    if (bad) return asTris();
    const loops = [], seen = new Set();
    for (const start of next.keys()) {
      if (seen.has(start)) continue;
      const loop = [];
      let a = start;
      while (!seen.has(a)) { seen.add(a); loop.push(a); a = next.get(a); if (a === undefined) return asTris(); }
      if (a !== start || loop.length < 3) return asTris();
      loops.push(loop);
    }
    const n = tris[g[0]].n, area = (l) => { const s = new V3(); l.forEach((x, k) => s.add(new V3(...v[x]).cross(new V3(...v[l[(k + 1) % l.length]])))); return s.dot(n) / 2; };
    const outer = loops.filter((l) => area(l) > 0), holes = loops.filter((l) => area(l) <= 0);
    if (outer.length !== 1) return asTris();
    addFace(outer[0], holes);
  });
  return { v, e: [...edges].map((k) => [Math.floor(k / NV), k % NV]), f, h };
}
async function importSTL() {
  const res = await api.openStl();
  if (!res) return;
  let geo;
  try {
    const u8 = res.data;
    geo = new STLLoader().parse(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
  } catch { return toast("Ce fichier STL n'a pas pu être lu"); }
  const m = stlToModel(geo);
  if (!m.f.length) return toast('Ce fichier STL est vide');
  const name = res.path.split(/[\\/]/).pop();
  startPaste(m, false, `Clic pour poser ${name} (${m.f.length} faces) · Échap : annuler`);
}

// ---------- Formes toutes faites ----------
// Dimensions en mm, base posée en y = 0, centrée ; renvoyée en cm
function shapeModel(kind, { w, d, h, dia }) {
  const v = [], f = [], e = new Set();
  const pt = (x, y, z) => (v.push([x / 10, y / 10, z / 10]), v.length - 1);
  const face = (l) => { f.push(l); l.forEach((a, k) => { const b = l[(k + 1) % l.length]; e.add(a < b ? a + ',' + b : b + ',' + a); }); };
  const ring = (r, y, n) => Array.from({ length: n }, (_, k) => pt(r * Math.cos((2 * Math.PI * k) / n), y, -r * Math.sin((2 * Math.PI * k) / n)));
  if (kind === 'box') {
    const b = [pt(-w / 2, 0, -d / 2), pt(w / 2, 0, -d / 2), pt(w / 2, 0, d / 2), pt(-w / 2, 0, d / 2)];
    const t = [pt(-w / 2, h, -d / 2), pt(w / 2, h, -d / 2), pt(w / 2, h, d / 2), pt(-w / 2, h, d / 2)];
    face([...b].reverse());
    face(t);
    for (let k = 0; k < 4; k++) face([b[k], b[(k + 1) % 4], t[(k + 1) % 4], t[k]]);
  } else if (kind === 'cyl' || kind === 'cone') {
    const N = 32, b = ring(dia / 2, 0, N);
    face([...b].reverse());
    if (kind === 'cyl') {
      const t = ring(dia / 2, h, N);
      face(t);
      for (let k = 0; k < N; k++) face([b[k], b[(k + 1) % N], t[(k + 1) % N], t[k]]);
    } else {
      const top = pt(0, h, 0);
      for (let k = 0; k < N; k++) face([b[k], b[(k + 1) % N], top]);
    }
  } else if (kind === 'sphere') {
    const R = dia / 2, LAT = 12, N = 24, rows = [];
    for (let i = 1; i < LAT; i++) { const a = (Math.PI * i) / LAT; rows.push(ring(R * Math.sin(a), R - R * Math.cos(a), N)); }
    const bottom = pt(0, 0, 0), top = pt(0, 2 * R, 0);
    for (let k = 0; k < N; k++) face([rows[0][(k + 1) % N], rows[0][k], bottom]);
    for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k < N; k++) face([rows[i][k], rows[i][(k + 1) % N], rows[i + 1][(k + 1) % N], rows[i + 1][k]]);
    const last = rows.at(-1);
    for (let k = 0; k < N; k++) face([last[k], last[(k + 1) % N], top]);
  }
  return { v, e: [...e].map((k) => k.split(',').map(Number)), f, h: f.map(() => []) };
}
const shapeDlg = $('#shape-dlg');
const SHAPE_NAMES = { box: 'la boîte', cyl: 'le cylindre', sphere: 'la sphère', cone: 'le cône' };
function refreshShape() {
  const k = $('#sh-kind').value;
  $('#sh-w-row').hidden = $('#sh-d-row').hidden = k !== 'box';
  $('#sh-dia-row').hidden = k === 'box';
  $('#sh-h-row').hidden = k === 'sphere';
}
$('#sh-kind').onchange = refreshShape;
$('#shapes-btn').onclick = () => { closeMenus(); refreshShape(); shapeDlg.hidden = false; };
$('#sh-cancel').onclick = () => (shapeDlg.hidden = true);
shapeDlg.querySelector('form').onsubmit = (ev) => {
  ev.preventDefault();
  const k = $('#sh-kind').value, num = (id) => Math.max(0.1, parseFloat($(id).value) || 10);
  const dims = { w: num('#sh-w'), d: num('#sh-d'), h: num('#sh-h'), dia: num('#sh-dia') };
  shapeDlg.hidden = true;
  startPaste(shapeModel(k, dims), true, `Clic pour poser ${SHAPE_NAMES[k]} (sur une face, elle se pose dessus) · Échap : annuler`);
};

// ---------- Infos impression 3D (panneau à droite) ----------
const infoEl = $('#pi-sec'), trayEl = $('#tray');
const statsShown = () => !trayEl.hidden && infoEl.open;
let statsEdit = -1, statsAt = 0;
const MATERIALS = { pla: ['PLA', 1.24], petg: ['PETG', 1.27], abs: ['ABS', 1.04], tpu: ['TPU (souple)', 1.21] };
const SPEEDS = { fine: ['Fine (lente)', 3], normal: ['Normale', 6], fast: ['Rapide', 12] }; // mm³ de plastique par seconde
$('#pi-mat').innerHTML = Object.entries(MATERIALS).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('');
$('#pi-speed').innerHTML = Object.entries(SPEEDS).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('');
$('#pi-speed').value = 'normal';
try {
  const saved = JSON.parse(localStorage.getItem('impression') ?? '{}');
  for (const id of ['pi-mat', 'pi-fill', 'pi-speed', 'pi-price']) if (saved[id] !== undefined) $('#' + id).value = saved[id];
} catch {}
infoEl.querySelectorAll('select, input').forEach((el) => (el.oninput = el.onchange = () => {
  try { localStorage.setItem('impression', JSON.stringify(Object.fromEntries(['pi-mat', 'pi-fill', 'pi-speed', 'pi-price'].map((id) => [id, $('#' + id).value])))); } catch {}
  updateStats();
}));
function setTray(show) {
  trayEl.hidden = !show;
  $('#tray-btn').classList.toggle('active', show);
  try { localStorage.setItem('panneau', show ? '1' : '0'); } catch {}
  if (statsShown()) updateStats();
}
$('#tray-btn').onclick = () => setTray(trayEl.hidden);
infoEl.addEventListener('toggle', () => {
  try { localStorage.setItem('panneau-impression', infoEl.open ? '1' : '0'); } catch {}
  if (statsShown()) updateStats();
});
try {
  if (localStorage.getItem('panneau') === '0') setTray(false);
  if (localStorage.getItem('panneau-impression') === '1') infoEl.open = true;
} catch {}

// Volume : chaque face compte pour (point de la face · vecteur surface) / 3, une fois toutes les faces d'une pièce
// tournées dans le même sens (sinon le calcul ne tombe pas juste)
function volumeAndArea() {
  const vec = (l) => { const s = new V3(); l.forEach((x, k) => s.add(P(x).cross(P(l[(k + 1) % l.length])))); return s.multiplyScalar(0.5); };
  const loops = model.f.map((l, i) => {
    const out = vec(l);
    return [l, ...(model.h[i] ?? []).map((hl) => (vec(hl).dot(out) > 0 ? [...hl].reverse() : hl))]; // trous dans l'autre sens
  });
  const dir = new Map(); // trait orienté → face
  loops.forEach((ls, i) => ls.forEach((l) => l.forEach((a, k) => dir.set(a + '>' + l[(k + 1) % l.length], i))));
  const flip = new Array(loops.length).fill(null);
  for (let s = 0; s < loops.length; s++) {
    if (flip[s] !== null) continue;
    flip[s] = false;
    const stack = [s];
    while (stack.length) {
      const i = stack.pop();
      loops[i].forEach((l) => l.forEach((a, k) => {
        const b = l[(k + 1) % l.length];
        const [x, y] = flip[i] ? [b, a] : [a, b]; // sens réel du trait dans la face i
        // Le voisin doit parcourir ce trait dans l'autre sens
        for (const [j, mustFlip] of [[dir.get(y + '>' + x), false], [dir.get(x + '>' + y), true]]) {
          if (j === undefined || j === i || flip[j] !== null) continue;
          flip[j] = mustFlip;
          stack.push(j);
        }
      }));
    }
  }
  let vol = 0, area = 0;
  const pieces = new Map();
  loops.forEach((ls, i) => {
    const a = ls.reduce((acc, l, k) => acc.add(vec(l)), new V3());
    if (flip[i]) a.negate();
    area += a.length();
    pieceOf(ls[0][0]);
    const id = _pieces.root[ls[0][0]];
    pieces.set(id, (pieces.get(id) ?? 0) + P(ls[0][0]).dot(a) / 3);
  });
  pieces.forEach((x) => (vol += Math.abs(x)));
  return { vol, area, pieces: pieces.size };
}
function fmtTime(s) {
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${Math.max(1, m)} min`;
}
function updateStats() {
  statsEdit = editCount;
  statsAt = performance.now();
  const nf = (x, d = 1) => String(+x.toFixed(d)).replace('.', ',');
  if (!model.f.length) {
    $('#pi-result').innerHTML = '<p class="pi-empty">Dessine ou importe une pièce pour voir sa taille, son poids et le temps d’impression.</p>';
    return;
  }
  const box = modelBox(), size = box.getSize(new V3()), per = UNITS[unit].perCm;
  const { vol, area, pieces } = volumeAndArea(); // cm³, cm²
  const fill = THREE.MathUtils.clamp(parseFloat($('#pi-fill').value) || 0, 0, 100) / 100;
  const [, density] = MATERIALS[$('#pi-mat').value], [, speed] = SPEEDS[$('#pi-speed').value];
  const shell = Math.min(vol, area * 0.08); // parois et dessus/dessous : environ 0,8 mm d'épaisseur
  const plastic = shell + Math.max(0, vol - shell) * fill; // cm³ de plastique
  const grams = plastic * density, meters = plastic / (Math.PI * 0.0875 * 0.0875) / 100; // fil de 1,75 mm
  const seconds = ((plastic * 1000) / speed) * 1.15 + 120; // + déplacements et chauffe
  const price = parseFloat($('#pi-price').value) || 0;
  const open = openEdges().length;
  $('#pi-result').innerHTML = `
    <div class="pi-row"><span>Taille</span><b>${nf(size.x * per)} × ${nf(size.z * per)} × ${nf(size.y * per)} ${unit}</b></div>
    <div class="pi-row"><span>Volume de la pièce</span><b>${nf(vol, 2)} cm³</b></div>
    <div class="pi-row"><span>Plastique utilisé</span><b>${nf(plastic, 2)} cm³</b></div>
    <div class="pi-row big"><span>Poids</span><b>${nf(grams)} g</b></div>
    <div class="pi-row"><span>Longueur de fil</span><b>${nf(meters, 2)} m</b></div>
    <div class="pi-row big"><span>Temps d’impression</span><b>≈ ${fmtTime(seconds)}</b></div>
    <div class="pi-row"><span>Coût du plastique</span><b>${nf(grams / 1000 * price, 2)} €</b></div>
    ${pieces > 1 ? `<p class="pi-note">${pieces} pièces comptées ensemble.</p>` : ''}
    ${open ? '<p class="pi-warn">Une pièce n’est pas fermée : les chiffres sont approximatifs.</p>' : ''}
    <p class="pi-note">Estimation : ton logiciel d’impression (trancheur) donnera les valeurs exactes.</p>`;
}

// ---------- Menus ----------
const COMMANDS = {
  new: newProject,
  window: () => api.newWindow(),
  open: openProject,
  save: () => saveProject(false),
  saveas: () => saveProject(true),
  export: exportSTL,
  importstl: importSTL,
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

// ---------- Mode d'emploi (panneau de droite) : l'outil en cours et ses étapes ----------
const TOOL_NAMES = { select: 'Sélection', pencil: 'Crayon', push: 'Épaissir', move: 'Déplacer', rotate: 'Pivoter', compass: 'Compas', measure: 'Mètre', eraser: 'Gomme' };
function updateInstructor() {
  const icon = threadPick ? $('#thread-btn svg') : paste ? null : document.querySelector(`#tools [data-tool="${tool}"] svg`);
  $('#ins-icon').replaceChildren(...(icon ? [icon.cloneNode(true)] : []));
  $('#ins-title').textContent = threadPick ? (threadPick.mode === 'hole' ? 'Trou fileté' : 'Tige filetée') : paste ? 'Poser la pièce' : TOOL_NAMES[tool];
  $('#ins-steps').replaceChildren(...$('#hint').textContent.split(' · ').map((t) => Object.assign(document.createElement('li'), { textContent: t })));
}
new MutationObserver(updateInstructor).observe($('#hint'), { childList: true, characterData: true, subtree: true });
updateInstructor();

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
  if (k === 'alt') { e.preventDefault(); return lastMouse && onMove({ ...lastMouse, altKey: (lastMouse.altKey = true) }); }
  if (e.ctrlKey && k === 'z') return e.preventDefault(), e.shiftKey ? redo() : undo();
  if (e.ctrlKey && k === 'y') return e.preventDefault(), redo();
  if (e.ctrlKey && k === 's') return e.preventDefault(), saveProject(e.shiftKey);
  if (e.ctrlKey && k === 'o') return e.preventDefault(), openProject();
  if (e.ctrlKey && k === 'n') return e.preventDefault(), newProject();
  if (e.ctrlKey && k === 'c') return e.preventDefault(), copySelection();
  if (e.ctrlKey && k === 'v') return e.preventDefault(), startPaste(clip);
  if (e.ctrlKey) return;
  const dlg = document.querySelector('.dlg:not([hidden])');
  if (dlg) { if (k === 'escape') dlg.hidden = true; return; }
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
  else if (k === 'e') setTool('eraser');
  else if (k === ' ') { e.preventDefault(); setTool('select'); }
  else if (k === 'escape') {
    if (typed) { typed = ''; if (lastMouse) onMove(lastMouse); }
    else { stopChain(); cancelPush(); cancelMove(); cancelRotate(); cancelCompass(); cancelMeasure(); cancelErase(); cancelPaste(); cancelThreadPick(); clearBad(); clearSelection(); ctxEl.hidden = true; }
  }
});
addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  held.delete(k);
  if (k === 'shift' && lastMouse) onMove({ ...lastMouse, shiftKey: (lastMouse.shiftKey = false) });
  if (k === 'alt') { e.preventDefault(); if (lastMouse) onMove({ ...lastMouse, altKey: (lastMouse.altKey = false) }); }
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
