import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

const $ = (s) => document.querySelector(s);
const api = window.api;
const V3 = THREE.Vector3;
const GRID_STEP = 0.5; // aimantation : 0,5 cm

// ---------- Scène ----------
const view = $('#viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(devicePixelRatio);
view.prepend(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdfe3ea);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
camera.position.set(8, 7, 10);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8890a0, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(5, 10, 7);
scene.add(sun);
const grid = new THREE.GridHelper(20, 20, 0xa3a9b5, 0xc5cad3);
grid.position.y = -0.005; // juste sous les faces posées au sol
scene.add(grid);
const axis = (to, color) => new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(), to]), new THREE.LineBasicMaterial({ color }));
scene.add(axis(new V3(10, 0, 0), 0xd94040), axis(new V3(0, 0, 10), 0x3a6fd9), axis(new V3(0, 5, 0), 0x2fa84f));

const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true;
orbit.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }; // clic droit = tourner, clic molette = se déplacer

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
  if (lastMouse) updateHover(lastMouse);
}
renderer.setAnimationLoop(() => {
  moveCamera(Math.min(clock.getDelta(), 0.1));
  if (orbit.update() && lastMouse) updateHover(lastMouse);
  renderer.render(scene, camera);
});

// ---------- Modèle : points, traits, faces ----------
// v : [x, y, z] · e : [a, b] (indices de points) · f : [a, b, c, …] (contour fermé)
let model = { v: [], e: [], f: [] };
const P = (i) => new V3(...model.v[i]);

function addVertex(p) {
  const i = model.v.findIndex((q) => Math.abs(q[0] - p.x) < 1e-4 && Math.abs(q[1] - p.y) < 1e-4 && Math.abs(q[2] - p.z) < 1e-4);
  if (i >= 0) return i;
  model.v.push([p.x, p.y, p.z]);
  return model.v.length - 1;
}
const edgeIndex = (a, b) => model.e.findIndex(([x, y]) => (x === a && y === b) || (x === b && y === a));
const loopHasEdge = (loop, a, b) => loop.some((v, k) => { const w = loop[(k + 1) % loop.length]; return (v === a && w === b) || (v === b && w === a); });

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
function planeOf(loop) {
  const pts = loop.map(P);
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

function faceGeometry(loop) {
  const plane = planeOf(loop);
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
const faceMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, side: THREE.DoubleSide, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const selFaceMat = faceMat.clone();
selFaceMat.color.set(0x7fa8ff);
const edgeMat = new THREE.LineBasicMaterial({ color: 0x1b1d22 });
const selEdgeMat = new THREE.LineBasicMaterial({ color: 0x1f5fe0 });
const drawing = new THREE.Group();
scene.add(drawing);
const sel = { edges: new Set(), faces: new Set() };

function rebuild() {
  drawing.children.forEach((o) => o.geometry.dispose());
  drawing.clear();
  model.f.forEach((loop, i) => {
    const g = faceGeometry(loop);
    if (!g) return;
    const m = new THREE.Mesh(g, sel.faces.has(i) ? selFaceMat : faceMat);
    m.userData.face = i;
    drawing.add(m);
  });
  for (const selected of [false, true]) {
    const pts = model.e.filter((_, i) => sel.edges.has(i) === selected).flatMap(([a, b]) => [P(a), P(b)]);
    if (pts.length) drawing.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), selected ? selEdgeMat : edgeMat));
  }
  $('#counts').textContent = `${model.e.length} trait${model.e.length > 1 ? 's' : ''} · ${model.f.length} face${model.f.length > 1 ? 's' : ''}`;
}

const preview = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(), new V3()]), new THREE.LineBasicMaterial({ color: 0x1b1d22 }));
preview.visible = false;
scene.add(preview);
const AXIS_COLORS = { x: 0xd94040, y: 0x2fa84f, z: 0x3a6fd9, par: 0xc026d3 };
const AXIS_INFO = { x: ['Axe rouge', '#d94040'], y: ['Vertical', '#2fa84f'], z: ['Axe bleu', '#3a6fd9'], par: ['Parallèle', '#c026d3'] };
const SNAP_INFO = { vertex: ['Extrémité', '#2fa84f'], mid: ['Milieu', '#14b8c4'], align: ['Aligné avec un point', '#9b51e0'], edge: ["Sur l'arête", '#d94040'], face: ['Sur la face', '#3a6fd9'] };

// ---------- Aimantation du curseur ----------
const ray = new THREE.Raycaster();
const snapStep = (x) => Math.round(x / GRID_STEP) * GRID_STEP;
function toScreen(p) {
  const q = p.clone().project(camera);
  return [((q.x + 1) / 2) * canvas.clientWidth, ((1 - q.y) / 2) * canvas.clientHeight, q.z];
}

function nearestVertex(mx, my, tol) {
  let best = null;
  model.v.forEach((_, i) => {
    const [x, y, z] = toScreen(P(i));
    const d = Math.hypot(x - mx, y - my);
    if (z < 1 && d < tol) { tol = d; best = { p: P(i), type: 'vertex', index: i }; }
  });
  return best;
}

function nearestEdge(mx, my, tol) {
  let best = null;
  model.e.forEach(([a, b], i) => {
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

function computeHover(ev) {
  const [mx, my] = pointer(ev);
  const snapped = nearestVertex(mx, my, 12) ?? nearestEdge(mx, my, 8);
  if (snapped) return snapped;
  const grid = $('#snap').checked;
  const last = chain !== null ? P(chain) : null;

  // Maj : trait vertical
  if (ev.shiftKey && last) {
    const n = camera.getWorldDirection(new V3()).setY(0);
    if (n.lengthSq() < 1e-6) n.set(0, 0, 1);
    const hit = ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n.normalize(), last), new V3());
    if (hit) return { p: new V3(last.x, grid ? snapStep(hit.y) : hit.y, last.z), type: 'free', axis: 'y' };
  }

  const face = ray.intersectObjects(drawing.children.filter((o) => o.isMesh))[0];
  if (face) return { p: face.point.clone(), type: 'face', index: face.object.userData.face };

  // Sol, ou hauteur du dernier point
  const hit = ray.ray.intersectPlane(new THREE.Plane(new V3(0, 1, 0), -(last ? last.y : 0)), new V3());
  if (!hit) return null;
  if (grid) { hit.x = snapStep(hit.x); hit.z = snapStep(hit.z); }

  // Aligné : à la verticale d'un point existant
  for (let i = 0; i < model.v.length; i++) {
    if (i === chain) continue;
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
  const p = last.clone().addScaledVector(lock.d, dir.dot(lock.d));

  // … et qui s'arrête pile à l'aplomb d'un point existant
  const [px, py] = toScreen(p);
  for (let i = 0; i < model.v.length; i++) {
    if (i === chain) continue;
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
let lastMouse = null;

function setTool(t) {
  stopChain();
  tool = t;
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  view.classList.toggle('pencil', t === 'pencil');
  $('#hint').textContent = t === 'pencil'
    ? 'Clic : poser un point · Maj : trait vertical · Échap ou double-clic : arrêter · Fermer un contour crée une face'
    : 'Clic : sélectionner un trait ou une face · Maj+clic : en ajouter · Suppr : effacer';
  if (lastMouse) updateHover(lastMouse);
}

function updateHover(ev) {
  hover = tool === 'pencil' ? computeHover(ev) : null;
  const cur = $('#cursor'), meas = $('#measure');
  const info = hover && (SNAP_INFO[hover.type] ?? AXIS_INFO[hover.axis]);
  cur.hidden = !info;
  if (info) {
    const [x, y] = toScreen(hover.p);
    const [label, color] = info;
    Object.assign(cur.style, { left: x + 'px', top: y + 'px', borderColor: color });
    $('#cursor-label').textContent = hover.aligned ? label + ' · aligné' : label;
  }
  const last = chain !== null && hover ? P(chain) : null;
  preview.visible = meas.hidden = !last;
  if (!last) return;
  meas.hidden = false;
  preview.geometry.setFromPoints([last, hover.p]);
  preview.material.color.setHex(AXIS_COLORS[hover.axis] ?? 0x1b1d22);
  const [x, y] = toScreen(last.clone().lerp(hover.p, 0.5));
  Object.assign(meas.style, { left: x + 'px', top: y + 'px' });
  meas.textContent = last.distanceTo(hover.p).toFixed(2).replace('.', ',') + ' cm';
}

function stopChain() {
  if (chain === null) return;
  chain = null;
  compact();
  rebuild();
  preview.visible = false;
  $('#measure').hidden = true;
}

function pencilClick(ev) {
  const h = computeHover(ev);
  if (!h) return;
  const idx = h.type === 'edge' || h.type === 'mid' ? splitEdge(h.index, h.p) : addVertex(h.p);
  if (chain === null) chain = idx;
  else if (idx !== chain) {
    const closed = addEdge(chain, idx);
    chain = closed ? null : idx;
    commit();
  }
  rebuild();
  updateHover(ev);
}

function selectClick(ev) {
  const [mx, my] = pointer(ev);
  const edge = nearestEdge(mx, my, 6);
  const face = edge ? null : ray.intersectObjects(drawing.children.filter((o) => o.isMesh))[0];
  if (!ev.shiftKey) { sel.edges.clear(); sel.faces.clear(); }
  const toggle = (set, i) => (set.has(i) ? set.delete(i) : set.add(i));
  if (edge) toggle(sel.edges, edge.index);
  else if (face) toggle(sel.faces, face.object.userData.face);
  rebuild();
}

function removeSelection() {
  if (!sel.edges.size && !sel.faces.size) return;
  const gone = [...sel.edges].map((i) => model.e[i]);
  model.f = model.f.filter((loop, i) => !sel.faces.has(i) && !gone.some(([a, b]) => loopHasEdge(loop, a, b)));
  model.e = model.e.filter((_, i) => !sel.edges.has(i));
  sel.edges.clear();
  sel.faces.clear();
  compact();
  rebuild();
  commit();
}

let down = null;
canvas.addEventListener('pointerdown', (e) => (down = e.button === 0 ? [e.clientX, e.clientY] : null));
canvas.addEventListener('pointermove', (e) => { lastMouse = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey }; updateHover(lastMouse); });
canvas.addEventListener('pointerleave', () => { lastMouse = null; $('#cursor').hidden = true; });
canvas.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
  down = null;
  tool === 'pencil' ? pencilClick(e) : selectClick(e);
});
canvas.addEventListener('dblclick', () => tool === 'pencil' && stopChain());

document.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
$('#btn-del').onclick = removeSelection;
$('#snap').onchange = () => lastMouse && updateHover(lastMouse);

function focus() {
  if (!model.v.length) return;
  const box = new THREE.Box3().setFromPoints(model.v.map((p) => new V3(...p)));
  const center = box.getCenter(new V3());
  const size = box.getSize(new V3()).length() || 1;
  const dir = camera.position.clone().sub(orbit.target).normalize();
  orbit.target.copy(center);
  camera.position.copy(center).addScaledVector(dir, size * 1.6 + 2);
}

// ---------- Annuler / rétablir ----------
const history = [];
let step = -1;
function commit() {
  const snap = JSON.stringify(model);
  if (snap === history[step]) return;
  history.splice(step + 1, Infinity, snap);
  if (history.length > 200) history.shift();
  step = history.length - 1;
}
function restore(snap) {
  chain = null;
  model = JSON.parse(snap);
  sel.edges.clear();
  sel.faces.clear();
  rebuild();
  if (lastMouse) updateHover(lastMouse);
}
const undo = () => { stopChain(); if (step > 0) restore(history[--step]); };
const redo = () => step < history.length - 1 && restore(history[++step]);

// ---------- Fichiers ----------
const serialize = () => JSON.stringify({ format: 'modeleur3d', version: 2, model });

$('#btn-new').onclick = () => {
  if (model.v.length && !confirm('Effacer le dessin actuel ?')) return;
  restore(JSON.stringify({ v: [], e: [], f: [] }));
  commit();
};
$('#btn-save').onclick = async () => {
  const p = await api.saveFile({ name: 'projet.m3d', filters: [{ name: 'Projet Modeleur 3D', extensions: ['m3d'] }], data: serialize() });
  if (p) toast('Projet enregistré');
};
$('#btn-open').onclick = async () => {
  const json = await api.openFile();
  if (!json) return;
  const data = JSON.parse(json);
  if (data.format !== 'modeleur3d') return toast("Ce fichier n'est pas un projet Modeleur 3D");
  if (data.version !== 2) return toast("Ce projet vient de l'ancienne version (formes) et ne peut pas s'ouvrir ici");
  restore(JSON.stringify(data.model));
  commit();
  focus();
};

$('#export').onchange = async (e) => {
  const fmt = e.target.value;
  e.target.value = '';
  const faces = drawing.children.filter((o) => o.isMesh);
  if (!faces.length) return toast("Aucune face à exporter : ferme d'abord un contour");
  const g = new THREE.Group();
  faces.forEach((m) => g.add(new THREE.Mesh(m.geometry, faceMat)));
  let data;
  if (fmt === 'stl') {
    g.rotation.x = Math.PI / 2; // les imprimantes 3D ont l'axe Z vers le haut
    g.scale.setScalar(10); // 1 carreau = 1 cm = 10 mm
    g.updateMatrixWorld(true);
    data = new STLExporter().parse(g, { binary: true }).buffer;
  } else if (fmt === 'obj') {
    g.updateMatrixWorld(true);
    data = new OBJExporter().parse(g);
  } else {
    data = await new GLTFExporter().parseAsync(g, { binary: true });
  }
  const p = await api.saveFile({ name: `modele.${fmt}`, filters: [{ name: fmt.toUpperCase(), extensions: [fmt] }], data });
  if (p) toast('Exporté : ' + p);
};

// ---------- Clavier ----------
addEventListener('keydown', (e) => {
  if (e.target.matches('input, select')) return;
  const k = e.key.toLowerCase();
  if (k === 'shift' && lastMouse) return updateHover({ ...lastMouse, shiftKey: (lastMouse.shiftKey = true) });
  if (e.ctrlKey && k === 'z') return e.preventDefault(), e.shiftKey ? redo() : undo();
  if (e.ctrlKey && k === 'y') return e.preventDefault(), redo();
  if (e.ctrlKey && k === 's') return e.preventDefault(), $('#btn-save').click();
  if (e.ctrlKey) return;
  if (MOVE_KEYS[k]) return e.preventDefault(), held.add(k);
  if (k === 'l') setTool('pencil');
  else if (k === ' ') { e.preventDefault(); setTool('select'); }
  else if (k === 'escape') { stopChain(); sel.edges.clear(); sel.faces.clear(); rebuild(); }
  else if (k === 'delete' || k === 'backspace') removeSelection();
  else if (k === 'f') focus();
});
addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  held.delete(k);
  if (k === 'shift' && lastMouse) updateHover({ ...lastMouse, shiftKey: (lastMouse.shiftKey = false) });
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
setTool('pencil');
rebuild();
commit();
