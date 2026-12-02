import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';

const $ = (s) => document.querySelector(s);
const api = window.api;
const DEG = Math.PI / 180;

// ---------- Scène ----------
const view = $('#viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(devicePixelRatio);
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a2c33);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
camera.position.set(6, 5, 8);
scene.add(new THREE.HemisphereLight(0xffffff, 0x444455, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(5, 10, 7);
scene.add(sun);
scene.add(new THREE.GridHelper(20, 20, 0x5a5f6e, 0x3a3d47));
const parts = new THREE.Group();
scene.add(parts);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }; // clic droit = tourner, clic molette = se déplacer
const gizmo = new TransformControls(camera, renderer.domElement);
scene.add(gizmo.getHelper());
gizmo.addEventListener('dragging-changed', (e) => { orbit.enabled = !e.value; if (!e.value) commit(); });
gizmo.addEventListener('objectChange', showProps);

new ResizeObserver(() => {
  const { clientWidth: w, clientHeight: h } = view;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}).observe(view);
// Déplacement au clavier : Z Q S D ou flèches
const MOVE_KEYS = { z: [0, 1], arrowup: [0, 1], s: [0, -1], arrowdown: [0, -1], q: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0] };
const held = new Set();
addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));
addEventListener('blur', () => held.clear());
const clock = new THREE.Clock();
function moveCamera(dt) {
  let x = 0, y = 0;
  for (const k of held) if (MOVE_KEYS[k]) { x += MOVE_KEYS[k][0]; y += MOVE_KEYS[k][1]; }
  if (!x && !y) return;
  const forward = new THREE.Vector3().subVectors(orbit.target, camera.position).setY(0).normalize();
  const right = new THREE.Vector3().crossVectors(forward, camera.up);
  const speed = Math.max(camera.position.distanceTo(orbit.target), 2) * 0.8 * dt;
  const step = forward.multiplyScalar(y).add(right.multiplyScalar(x)).normalize().multiplyScalar(speed);
  camera.position.add(step);
  orbit.target.add(step);
}
renderer.setAnimationLoop(() => { moveCamera(Math.min(clock.getDelta(), 0.1)); orbit.update(); renderer.render(scene, camera); });

// ---------- Objets ----------
const SHAPES = {
  cube: ['Cube', () => new THREE.BoxGeometry(1, 1, 1)],
  sphere: ['Sphère', () => new THREE.SphereGeometry(0.5, 48, 24)],
  cylinder: ['Cylindre', () => new THREE.CylinderGeometry(0.5, 0.5, 1, 48)],
  cone: ['Cône', () => new THREE.ConeGeometry(0.5, 1, 48)],
  pyramid: ['Pyramide', () => new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4)],
  torus: ['Tore', () => new THREE.TorusGeometry(0.4, 0.15, 24, 64).rotateX(Math.PI / 2)],
};
const COLORS = [0x4f8cff, 0xf2994a, 0x27ae60, 0xeb5757, 0x9b51e0, 0xf2c94c];
let counter = 0;

function makeMesh({ shape, geometry, name, color, hole = false, position, rotation, scale }) {
  const geo = shape ? SHAPES[shape][1]() : new THREE.BufferGeometryLoader().parse(geometry);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.05 }));
  mesh.name = name;
  mesh.userData = { shape, geo: geometry };
  mesh.material.color.setHex(color);
  setHole(mesh, hole);
  if (position) mesh.position.fromArray(position);
  if (rotation) mesh.rotation.fromArray(rotation);
  if (scale) mesh.scale.fromArray(scale);
  parts.add(mesh);
  return mesh;
}

function setHole(mesh, hole) {
  mesh.userData.hole = hole;
  Object.assign(mesh.material, { transparent: hole, opacity: hole ? 0.35 : 1, depthWrite: !hole });
}

function addShape(shape) {
  const m = makeMesh({ shape, name: `${SHAPES[shape][0]} ${++counter}`, color: COLORS[counter % COLORS.length] });
  ground(m);
  select([m]);
  commit();
}

function ground(m) {
  m.updateMatrixWorld();
  m.position.y -= new THREE.Box3().setFromObject(m).min.y;
}

function duplicate() {
  if (!selected.length) return;
  const copies = selected.map((m) => {
    const c = makeMesh({ ...toData(m), name: `${m.name} (copie)` });
    c.position.x += 1;
    return c;
  });
  select(copies);
  commit();
}

function remove() {
  if (!selected.length) return;
  selected.forEach((m) => { parts.remove(m); m.material.dispose(); });
  select([]);
  commit();
}

// ---------- Sélection ----------
let selected = [];
function select(list) {
  selected.forEach((m) => m.material.emissive.setHex(0));
  selected = list;
  selected.forEach((m, i) => m.material.emissive.setHex(i === selected.length - 1 ? 0x1d3d7a : 0x10264d));
  const primary = selected.at(-1);
  primary ? gizmo.attach(primary) : gizmo.detach();
  refreshList();
  showProps();
}

const ray = new THREE.Raycaster();
let down = null;
renderer.domElement.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
renderer.domElement.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || gizmo.axis) return;
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const hit = ray.intersectObjects(parts.children)[0]?.object;
  pick(hit, e.shiftKey);
});

function pick(obj, additive) {
  if (!additive) return select(obj ? [obj] : []);
  if (!obj) return;
  select(selected.includes(obj) ? selected.filter((m) => m !== obj) : [...selected, obj]);
}

// ---------- Liste des objets ----------
function refreshList() {
  $('#list').replaceChildren(...parts.children.map((m) => {
    const li = document.createElement('li');
    li.className = selected.includes(m) ? 'sel' : '';
    li.innerHTML = `<span class="dot" style="background:#${m.material.color.getHexString()};opacity:${m.userData.hole ? 0.4 : 1}"></span>`;
    li.append(m.name + (m.userData.hole ? ' (trou)' : ''));
    li.onclick = (e) => pick(m, e.shiftKey);
    li.ondblclick = () => focus([m]);
    return li;
  }));
}

// ---------- Propriétés ----------
const fields = [...document.querySelectorAll('[data-p]')];
function showProps() {
  const m = selected.at(-1);
  $('#props-form').hidden = !m;
  $('#props-empty').hidden = !!m;
  if (!m) return;
  if (document.activeElement !== $('#p-name')) $('#p-name').value = m.name;
  $('#p-color').value = '#' + m.material.color.getHexString();
  $('#p-hole').checked = m.userData.hole;
  for (const f of fields) {
    if (f === document.activeElement) continue;
    const [k, axis] = f.dataset.p.split('.');
    const v = m[k][axis] / (k === 'rotation' ? DEG : 1);
    f.value = +v.toFixed(2);
  }
}
for (const f of fields) f.addEventListener('change', () => {
  const m = selected.at(-1);
  const [k, axis] = f.dataset.p.split('.');
  m[k][axis] = (+f.value || 0) * (k === 'rotation' ? DEG : 1);
  commit();
});
$('#p-name').addEventListener('change', (e) => { selected.at(-1).name = e.target.value; refreshList(); commit(); });
$('#p-color').addEventListener('input', (e) => selected.at(-1).material.color.set(e.target.value));
$('#p-color').addEventListener('change', () => { refreshList(); commit(); });
$('#p-hole').addEventListener('change', (e) => { setHole(selected.at(-1), e.target.checked); refreshList(); commit(); });
$('#btn-dup').onclick = duplicate;
$('#btn-del').onclick = remove;
$('#btn-ground').onclick = () => { selected.forEach(ground); showProps(); commit(); };

// ---------- Outils ----------
function setMode(mode) {
  gizmo.setMode(mode);
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
}
function applySnap() {
  const on = $('#snap').checked;
  gizmo.setTranslationSnap(on ? 0.5 : null);
  gizmo.setRotationSnap(on ? 15 * DEG : null);
  gizmo.setScaleSnap(on ? 0.1 : null);
}
document.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => addShape(b.dataset.add)));
document.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
$('#snap').onchange = applySnap;
applySnap();

function focus(list = parts.children) {
  if (!list.length) return;
  const box = new THREE.Box3();
  list.forEach((m) => box.expandByObject(m));
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length() || 1;
  const dir = camera.position.clone().sub(orbit.target).normalize();
  orbit.target.copy(center);
  camera.position.copy(center).addScaledVector(dir, size * 1.6 + 1);
}

// ---------- Booléens (fusionner / creuser) ----------
const evaluator = new Evaluator();
evaluator.attributes = ['position', 'normal'];
evaluator.useGroups = false;

function toBrush(m) {
  const g = m.geometry.clone();
  for (const name of Object.keys(g.attributes)) if (!evaluator.attributes.includes(name)) g.deleteAttribute(name);
  const b = new Brush(g);
  b.position.copy(m.position); b.quaternion.copy(m.quaternion); b.scale.copy(m.scale);
  b.updateMatrixWorld();
  return b;
}

function csg(op) {
  if (selected.length < 2) return toast('Sélectionne au moins 2 objets (Maj + clic)');
  let [base, ...others] = selected;
  let ops;
  if (op === 'union') {
    // Les objets « trou » creusent, les autres s'ajoutent
    const all = [...selected].sort((a, b) => a.userData.hole - b.userData.hole);
    [base, ...others] = all;
    if (base.userData.hole) return toast('Il faut au moins un objet plein');
    ops = others.map((m) => (m.userData.hole ? SUBTRACTION : ADDITION));
  } else ops = others.map(() => (op === 'subtract' ? SUBTRACTION : INTERSECTION));

  toast('Calcul en cours…');
  setTimeout(() => {
    try {
      let result = toBrush(base);
      others.forEach((m, i) => (result = evaluator.evaluate(result, toBrush(m), ops[i])));
      const geo = result.geometry;
      if (!geo.attributes.position.count) return toast('Le résultat est vide');
      geo.computeBoundingBox();
      const center = geo.boundingBox.getCenter(new THREE.Vector3());
      geo.translate(-center.x, -center.y, -center.z);
      const mesh = makeMesh({ geometry: geo.toJSON(), name: `Forme ${++counter}`, color: base.material.color.getHex(), position: center.toArray() });
      selected.forEach((m) => parts.remove(m));
      select([mesh]);
      commit();
      toast('');
    } catch (err) {
      console.error(err);
      toast('Opération impossible sur ces formes');
    }
  }, 30);
}
document.querySelectorAll('[data-csg]').forEach((b) => (b.onclick = () => csg(b.dataset.csg)));

// ---------- Sauvegarde / annuler ----------
function toData(m) {
  return {
    name: m.name, color: m.material.color.getHex(), hole: m.userData.hole,
    shape: m.userData.shape, geometry: m.userData.shape ? undefined : (m.userData.geo ??= m.geometry.toJSON()),
    position: m.position.toArray(), rotation: m.rotation.toArray().slice(0, 3), scale: m.scale.toArray(),
  };
}
const serialize = () => JSON.stringify({ format: 'modeleur3d', version: 1, counter, objects: parts.children.map(toData) });

function load(json) {
  const data = JSON.parse(json);
  if (data.format !== 'modeleur3d') return toast("Ce fichier n'est pas un projet Modeleur 3D");
  select([]);
  [...parts.children].forEach((m) => { parts.remove(m); m.material.dispose(); });
  data.objects.forEach(makeMesh);
  counter = data.counter ?? data.objects.length;
  refreshList();
}

const history = [];
let step = -1;
function commit() {
  const snap = serialize();
  if (snap === history[step]) return;
  history.splice(step + 1, Infinity, snap);
  if (history.length > 100) history.shift();
  step = history.length - 1;
  refreshList();
}
const undo = () => step > 0 && load(history[--step]);
const redo = () => step < history.length - 1 && load(history[++step]);

// ---------- Fichiers ----------
$('#btn-new').onclick = () => {
  if (parts.children.length && !confirm('Effacer la scène actuelle ?')) return;
  load(JSON.stringify({ format: 'modeleur3d', objects: [], counter: 0 }));
  commit();
};
$('#btn-save').onclick = async () => {
  const p = await api.saveFile({ name: 'projet.m3d', filters: [{ name: 'Projet Modeleur 3D', extensions: ['m3d'] }], data: serialize() });
  if (p) toast('Projet enregistré');
};
$('#btn-open').onclick = async () => {
  const json = await api.openFile();
  if (json) { load(json); commit(); focus(); }
};

$('#export').onchange = async (e) => {
  const fmt = e.target.value;
  e.target.value = '';
  select([]);
  const solids = parts.children.filter((m) => !m.userData.hole);
  if (!solids.length) return toast('Rien à exporter');
  const g = new THREE.Group();
  solids.forEach((m) => g.add(m.clone()));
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
  if (e.ctrlKey && k === 'z') return e.preventDefault(), e.shiftKey ? redo() : undo();
  if (e.ctrlKey && k === 'y') return e.preventDefault(), redo();
  if (e.ctrlKey && k === 'd') return e.preventDefault(), duplicate();
  if (e.ctrlKey && k === 's') return e.preventDefault(), $('#btn-save').click();
  if (e.ctrlKey) return;
  if (MOVE_KEYS[k]) return e.preventDefault(), held.add(k);
  if (k === 'w') setMode('translate');
  else if (k === 'e') setMode('rotate');
  else if (k === 'r') setMode('scale');
  else if (k === 'f') focus(selected.length ? selected : undefined);
  else if (k === 'delete' || k === 'backspace') remove();
  else if (k === 'escape') select([]);
});

// ---------- Messages ----------
const toastEl = Object.assign(document.createElement('div'), { style: 'opacity:0;position:absolute;left:50%;bottom:16px;transform:translateX(-50%);background:#000c;padding:8px 14px;border-radius:8px;pointer-events:none;transition:opacity .2s' });
view.append(toastEl);
let toastTimer;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.style.opacity = msg ? 1 : 0;
  clearTimeout(toastTimer);
  if (msg) toastTimer = setTimeout(() => (toastEl.style.opacity = 0), 3000);
}

// ---------- Mises à jour ----------
api.onVersion((v) => ($('#version').textContent = `1 carreau = 1 cm · v${v}`));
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
addShape('cube');
