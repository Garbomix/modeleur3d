import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';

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
  transparent: true,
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
const axis = (to, color) => new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(), to]), new THREE.LineBasicMaterial({ color }));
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
  grid.material.uniforms.uFade.value = Math.max(40, dist * 6);
  grid.material.uniforms.uCenter.value.copy(orbit.target);
  renderer.render(scene, camera);
});

// ---------- Modèle : points, traits, faces ----------
// v : [x, y, z] · e : [a, b] (indices de points) · f : [a, b, c, …] (contour fermé)
let model = { v: [], e: [], f: [] };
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
  for (const loop of model.f) {
    const k = loop.findIndex((v, i) => { const w = loop[(i + 1) % loop.length]; return (v === a && w === b) || (v === b && w === a); });
    if (k >= 0) loop.splice(k + 1, 0, m);
  }
  return m;
}

// Ajoute un trait ; renvoie true si ça ferme un contour et crée une face
function addEdge(a, b) {
  if (a === b || edgeIndex(a, b) >= 0) return false;
  const path = shortestPath(b, a);
  model.e.push([a, b]);
  return !!path && path.length >= 3 && addFace(path);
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

function faceGeometry(loop, m) {
  const plane = planeOf(loop, m);
  if (!plane) return null;
  const { n, pts } = plane;
  const u = new V3().crossVectors(Math.abs(n.y) < 0.9 ? new V3(0, 1, 0) : new V3(1, 0, 0), n).normalize();
  const w = new V3().crossVectors(n, u);
  const tris = THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(p.dot(u), p.dot(w))), []);
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  g.setIndex(tris.flat());
  g.computeVertexNormals();
  return g;
}

// Épaissir : copie du modèle où la face fi est tirée de d le long de sa normale
function extruded(src, fi, n, d) {
  const m = JSON.parse(JSON.stringify(src));
  const loop = m.f[fi];
  const top = loop.map((i) => { const p = P(i, m).addScaledVector(n, d); m.v.push([p.x, p.y, p.z]); return m.v.length - 1; });
  loop.forEach((a, k) => {
    const b = loop[(k + 1) % loop.length], a2 = top[k], b2 = top[(k + 1) % loop.length];
    m.e.push([a, a2], [a2, b2]);
    m.f.push([a, b, b2, a2]);
  });
  m.f.push(top);
  return m;
}

// Pièces : groupes de points reliés entre eux par des traits ou des faces
function pieceOf(vertex) {
  const parent = model.v.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  model.e.forEach(([a, b]) => (parent[find(a)] = find(b)));
  model.f.forEach((f) => f.forEach((v) => (parent[find(v)] = find(f[0]))));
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
  const used = new Set([...model.e.flat(), ...model.f.flat()]);
  if (chain !== null) used.add(chain);
  const map = new Map(), v = [];
  model.v.forEach((p, i) => { if (used.has(i)) { map.set(i, v.length); v.push(p); } });
  model.v = v;
  model.e = model.e.map((e) => e.map((i) => map.get(i)));
  model.f = model.f.map((f) => f.map((i) => map.get(i)));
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

function rebuild(m = model) {
  drawing.children.forEach((o) => o.geometry.dispose());
  drawing.clear();
  m.f.forEach((loop, i) => {
    const g = faceGeometry(loop, m);
    if (!g) return;
    const mesh = new THREE.Mesh(g, hotFaces.has(i) ? hotFaceMat : faceMat);
    mesh.userData.face = i;
    drawing.add(mesh);
  });
  const pts = m.e.flatMap(([a, b]) => [P(a, m), P(b, m)]);
  if (pts.length) drawing.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), edgeMat));
}

const preview = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(), new V3()]), new THREE.LineBasicMaterial({ color: 0xe4e6eb }));
preview.visible = false;
scene.add(preview);
// Pastilles des points stratégiques (dessinées par-dessus la vue 3D)
const marksEl = Object.assign(document.createElement('div'), { id: 'marks' });
view.append(marksEl);
let marks = [];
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
    const mid = Math.abs(t - 0.5) < 0.05;
    if (mid) t = 0.5;
    best = { p: A.lerp(B, t), type: mid ? 'mid' : 'edge', index: i };
  });
  return best;
}

function pointer(ev) {
  const r = canvas.getBoundingClientRect();
  const mx = ev.clientX - r.left, my = ev.clientY - r.top;
  ray.setFromCamera(new THREE.Vector2((mx / r.width) * 2 - 1, -(my / r.height) * 2 + 1), camera);
  return [mx, my];
}
const faceUnder = (skip) => ray.intersectObjects(drawing.children.filter((o) => o.isMesh && !skip?.has(o.userData.face)))[0];

// Point visé par la souris, avec aimantation. last : point de départ ; skip : points (et faces) à ignorer
function computeHover(ev, last = chain !== null ? P(chain) : null, skip = new Set(chain !== null ? [chain] : []), skipFaces = null) {
  const [mx, my] = pointer(ev);
  const snapped = nearestVertex(mx, my, 12, skip) ?? nearestEdge(mx, my, 8, skip);
  if (snapped) return snapped;

  // Maj : trait vertical
  if (ev.shiftKey && last) {
    const n = camera.getWorldDirection(new V3()).setY(0);
    if (n.lengthSq() < 1e-6) n.set(0, 0, 1);
    const hit = ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n.normalize(), last), new V3());
    if (hit) return { p: new V3(last.x, last.y + snapStep(hit.y - last.y), last.z), type: 'free', axis: 'y' };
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
  if (!last) return { p: hit, type: 'free' };

  // Sur un axe (rouge / bleu) ou parallèle à un trait existant
  const dir = new V3(hit.x - last.x, 0, hit.z - last.z);
  if (dir.lengthSq() < 1e-9) return { p: hit, type: 'free' };
  let lock = null;
  if (Math.abs(dir.z) <= Math.abs(dir.x) * 0.09) lock = { d: new V3(1, 0, 0), axis: 'x' };
  else if (Math.abs(dir.x) <= Math.abs(dir.z) * 0.09) lock = { d: new V3(0, 0, 1), axis: 'z' };
  else {
    for (const [a, b] of model.e) {
      const d = P(b).sub(P(a)).setY(0);
      if (d.lengthSq() < 1e-9) continue;
      d.normalize();
      if (Math.abs(dir.dot(d)) / dir.length() > Math.cos(THREE.MathUtils.degToRad(3))) { lock = { d, axis: 'par' }; break; }
    }
  }
  if (!lock) return { p: hit, type: 'free' };
  const p = last.clone().addScaledVector(lock.d, snapStep(dir.dot(lock.d)));

  // … et qui s'arrête pile à l'aplomb d'un point existant
  const [px, py] = toScreen(p);
  for (let i = 0; i < model.v.length; i++) {
    if (skip.has(i)) continue;
    const t = new V3(model.v[i][0] - last.x, 0, model.v[i][2] - last.z).dot(lock.d);
    if (Math.abs(t) < 1e-6) continue;
    const q = last.clone().addScaledVector(lock.d, t);
    const [x, y, z] = toScreen(q);
    if (z < 1 && Math.hypot(x - px, y - py) < 10) return { p: q, type: 'free', axis: lock.axis, aligned: true };
  }
  return { p, type: 'free', axis: lock.axis };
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

const HINTS = {
  pencil: 'Clic : poser un point · Tape une longueur puis Entrée pour un trait exact · Maj : trait vertical · Échap : arrêter · Revenir sur le 1er point crée une face',
  push: "Clic sur une face, bouge la souris, puis clic · Ou tape l'épaisseur puis Entrée · Échap : annuler",
  move: 'Clic sur un point de la pièce, puis clic sur la destination · Ou tape une distance puis Entrée · Échap : annuler',
};

function setTool(t) {
  stopChain();
  cancelPush();
  cancelMove();
  tool = t;
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  view.classList.toggle('pencil', t === 'pencil');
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
  meas.textContent = typed ? `${typed} ${unit} ⏎` : text;
}

function onMove(ev) {
  if (tool === 'pencil') pencilMove(ev);
  else if (tool === 'push') pushMove(ev);
  else moveMove(ev);
}

function showCursor(h) {
  const cur = $('#cursor');
  const info = h && (SNAP_INFO[h.type] ?? AXIS_INFO[h.axis]);
  cur.hidden = !info;
  if (!info) return;
  const [x, y] = toScreen(h.p);
  const [text, color] = info;
  Object.assign(cur.style, { left: x + 'px', top: y + 'px', borderColor: color });
  $('#cursor-label').textContent = h.aligned ? text + ' · aligné' : text;
}

function pencilMove(ev) {
  hover = computeHover(ev);
  showCursor(hover);
  const last = chain !== null && hover ? P(chain) : null;
  preview.visible = !!last;
  if (!last) return label(null);
  preview.geometry.setFromPoints([last, hover.p]);
  preview.material.color.setHex(AXIS_COLORS[hover.axis] ?? 0xe4e6eb);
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
  push.dist = snapStep(alongNormal(ev) - push.start);
  rebuild(extruded(model, push.face, push.n, push.dist));
  label(push.center.clone().addScaledVector(push.n, push.dist / 2), show(Math.abs(push.dist)));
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
  push = { face, n, center, start: 0, dist: 0 };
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
  preview.visible = true;
  preview.geometry.setFromPoints([move.base, hover.p]);
  preview.material.color.setHex(AXIS_COLORS[hover.axis] ?? 0xe4e6eb);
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

// Longueur tapée au clavier + Entrée
function applyTyped() {
  const len = parseFloat(typed.replace(',', '.')) / UNITS[unit].perCm;
  if (!(len > 0)) { typed = ''; return lastMouse && onMove(lastMouse); }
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
  if (document.querySelector('.menu.open')) { closeMenus(); down = null; return; } // ce clic sert juste à fermer le menu
  down = e.button === 0 ? [e.clientX, e.clientY] : null;
});
canvas.addEventListener('pointermove', (e) => { lastMouse = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey }; onMove(lastMouse); });
canvas.addEventListener('pointerleave', () => { lastMouse = null; $('#cursor').hidden = true; });
canvas.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
  down = null;
  if (tool === 'pencil') pencilClick(e);
  else if (tool === 'push') pushClick(e);
  else moveClick();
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
  stopChain(); cancelPush(); cancelMove();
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
  if (!res) return;
  let data;
  try { data = JSON.parse(res.data); } catch { return toast("Ce fichier n'est pas un projet Modeleur 3D"); }
  if (data.format !== 'modeleur3d' || data.version !== 2) return toast("Ce fichier n'est pas un projet Modeleur 3D compatible");
  stopChain(); cancelPush(); cancelMove();
  history.length = 0;
  step = -1;
  restore(JSON.stringify(data.model));
  commit();
  filePath = res.path;
  dirty = false;
  updateTitle();
}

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
  const geos = model.f.map((loop) => faceGeometry(loop, model)).filter(Boolean);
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
  model = JSON.parse(snap);
  rebuild();
  if (lastMouse) onMove(lastMouse);
}
const undo = () => { stopChain(); cancelPush(); cancelMove(); if (step > 0) { restore(history[--step]); dirty = true; updateTitle(); } };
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
  const typing = (tool === 'pencil' && chain !== null) || (tool === 'push' && push) || (tool === 'move' && move);
  if (typing && /^[0-9]$/.test(e.key)) { typed += e.key; return lastMouse && onMove(lastMouse); }
  if (typing && (e.key === ',' || e.key === '.') && !/[,.]/.test(typed)) { typed += ','; return lastMouse && onMove(lastMouse); }
  if (typed && k === 'backspace') { typed = typed.slice(0, -1); return lastMouse && onMove(lastMouse); }
  if (typed && k === 'enter') return applyTyped();
  if (MOVE_KEYS[k]) return e.preventDefault(), held.add(k);
  if (k === 'l') setTool('pencil');
  else if (k === 'p') setTool('push');
  else if (k === 'm') setTool('move');
  else if (k === 'escape') {
    if (typed) { typed = ''; if (lastMouse) onMove(lastMouse); }
    else { stopChain(); cancelPush(); cancelMove(); }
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
