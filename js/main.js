import * as THREE from 'https://unpkg.com/three@0.160.0/build/three.module.js';
import { VRButton } from 'https://unpkg.com/three@0.160.0/examples/jsm/webxr/VRButton.js';

/* ---------- Renderer / Scene ---------- */
const canvas   = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
renderer.xr.enabled = true;
document.body.appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0e24);
scene.add(new THREE.AmbientLight(0xffffff, 0.8));

const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 100);
scene.add(camera);

const group = new THREE.Group();
scene.add(group);

/* ---------- Capas ---------- */
const LAYER_LEFT  = 1;
const LAYER_RIGHT = 2;
camera.layers.enable(LAYER_LEFT);
camera.layers.enable(LAYER_RIGHT);

/* ---------- UI refs ---------- */
const size = document.getElementById('size');
const dist = document.getElementById('dist');
const lx = document.getElementById('lx');
const ly = document.getElementById('ly');
const lr = document.getElementById('lr');
const rx = document.getElementById('rx');
const ry = document.getElementById('ry');
const rr = document.getElementById('rr');

const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');
const playBtn = document.getElementById('playBtn');
const pairSelect = document.getElementById('pairSelect');
const swapBtn = document.getElementById('swapBtn');

/* ---------- Estado ---------- */
let meshL, meshR, texL, texR;
const loader = new THREE.TextureLoader();

let state = {
  width: parseFloat(size.value),
  distance: parseFloat(dist.value),
  L: { x: 0, y: 0, r: 0 },
  R: { x: 0, y: 0, r: 0 },
  swapped: false
};

// ====== Modo de anclaje ======
let lockToHead = false;         // false = anclado al mundo (recomendado)
const globalYOffset  = 0.12;    // ↑/↓
const globalTiltXdeg = 0.0;     // inclinar panel hacia ti
let   globalXOffset  = 0.10;    // ←/→ + a la DERECHA, - a la IZQUIERDA (en metros)
let placedOnce = false;

/* ---------- Playlist (edita a tu gusto) ---------- */
const playlist = [
  { label: 'Hulk',      L: 'img/left.jpeg',        R: 'img/right.jpeg' },
  { label: 'Pirámide',  L: 'img/piramideizq.jpeg', R: 'img/piramideder.jpeg' },
  { label: 'Gato',      L: 'img/gatoi.jpeg',       R: 'img/gatoder.jpeg' },
  { label: 'Persona',   L: 'img/foto1.jpeg',       R: 'img/foto2.jpeg' },
  { label: 'Dinosaurio',L: 'img/dinoi.jpeg',       R: 'img/dinord.jpeg' }
];
let current = 0;
let autoplay = false;
let autoplayTimer = null;
const AUTOPLAY_MS = 3500;

/* ---------- Three helpers ---------- */
function createPlanes() {
  const w = state.width;
  const h = w * 0.75;
  const geo = new THREE.PlaneGeometry(w, h);

  meshL = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: texL, toneMapped:false, side:THREE.DoubleSide }));
  meshL.layers.set(LAYER_LEFT);
  group.add(meshL);

  meshR = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: texR, toneMapped:false, side:THREE.DoubleSide }));
  meshR.layers.set(LAYER_RIGHT);
  group.add(meshR);

  updateAspectFromTextures();
}

function updateAspectFromTextures() {
  if (!meshL || !texL?.image) return;
  const imgW = texL.image.naturalWidth  || texL.image.width  || 1920;
  const imgH = texL.image.naturalHeight || texL.image.height || 1080;
  const targetW = state.width;
  const targetH = targetW * (imgH / imgW);
  const newGeo = new THREE.PlaneGeometry(targetW, targetH);
  meshL.geometry.dispose(); meshR.geometry.dispose();
  meshL.geometry = newGeo.clone(); meshR.geometry = newGeo.clone();
}

function applyPerEyeTransforms() {
  const r = Math.PI/180;
  meshL.position.set(state.L.x, state.L.y, meshL.position.z);
  meshR.position.set(state.R.x, state.R.y, meshR.position.z);
  meshL.rotation.set(0,0,state.L.r*r);
  meshR.rotation.set(0,0,state.R.r*r);
}

function applyPreviewSBS2D() {
  const dx = state.width * 0.55;
  meshL.position.set(-dx + state.L.x, 0 + state.L.y, -state.distance);
  meshR.position.set( dx + state.R.x, 0 + state.R.y, -state.distance);
}

const fwd   = new THREE.Vector3();
const right = new THREE.Vector3();

function placePanelInFront(xrCam) {
  // Frente a la mirada
  fwd.set(0,0,-1).applyQuaternion(xrCam.quaternion).normalize();
  group.position.copy(xrCam.position).addScaledVector(fwd, state.distance);

  // Offset lateral global (derecha/izquierda)
  right.set(1,0,0).applyQuaternion(xrCam.quaternion).normalize();
  group.position.addScaledVector(right, globalXOffset);

  // Que mire hacia el usuario
  group.lookAt(xrCam.position);

  // Ajustes globales
  group.position.y += globalYOffset;
  group.rotateX(THREE.MathUtils.degToRad(globalTiltXdeg));

  meshL.position.z = 0; meshR.position.z = 0;
  placedOnce = true;
}

/* ---------- WebXR layers ---------- */
renderer.xr.addEventListener('sessionstart', () => {
  const xrCam = renderer.xr.getCamera();
  const L = xrCam.cameras?.[0], R = xrCam.cameras?.[1];
  if (L && R) {
    L.layers.enable(LAYER_LEFT);  L.layers.disable(LAYER_RIGHT);
    R.layers.enable(LAYER_RIGHT); R.layers.disable(LAYER_LEFT);
  }
  placedOnce = false;
  const session = renderer.xr.getSession?.();
  if (session) session.addEventListener('select', () => placePanelInFront(renderer.xr.getCamera()));
});

/* ---------- Carga de texturas ---------- */
function loadTextures(L, R) {
  return Promise.all([
    new Promise((res, rej) => loader.load(L, t => res(t), undefined, rej)),
    new Promise((res, rej) => loader.load(R, t => res(t), undefined, rej)),
  ]);
}
async function setTextures(L, R) {
  const [tL, tR] = await loadTextures(L, R);
  [tL, tR].forEach(t => { t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; });
  texL = tL; texR = tR;
  if (!meshL || !meshR) createPlanes();
  meshL.material.map = texL; meshR.material.map = texR;
  meshL.material.needsUpdate = meshR.material.needsUpdate = true;
  updateAspectFromTextures();
  applyPerEyeTransforms();
}

/* ---------- Playlist helpers ---------- */
function populateSelect() {
  pairSelect.innerHTML = '';
  playlist.forEach((p, i) => {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = p.label || `Par ${i+1}`;
    pairSelect.appendChild(opt);
  });
  pairSelect.value = String(current);
}
async function loadCurrentPair() {
  const p = playlist[current];
  if (!p) return;
  await setTextures(p.L, p.R);
}
function nextPair() { current = (current + 1) % playlist.length; populateSelect(); loadCurrentPair(); }
function prevPair() { current = (current - 1 + playlist.length) % playlist.length; populateSelect(); loadCurrentPair(); }
function setAutoplay(on) {
  autoplay = on;
  playBtn.textContent = autoplay ? '⏸ Detener' : '▶ Auto';
  if (autoplayTimer) { clearInterval(autoplayTimer); autoplayTimer = null; }
  if (autoplay && playlist.length > 1) autoplayTimer = setInterval(nextPair, AUTOPLAY_MS);
}

/* ---------- Resize + cámara ---------- */
function resizeRendererToDisplaySize() {
  const w = canvas.clientWidth | 0;
  const h = canvas.clientHeight | 0;
  if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
  camera.aspect = (w && h) ? (w / h) : 1;
  camera.updateProjectionMatrix();
}

/* ---------- Eventos UI ---------- */
swapBtn.addEventListener('click', () => {
  state.swapped = !state.swapped;
  if (!meshL || !meshR) return;
  meshL.layers.set(state.swapped ? LAYER_RIGHT : LAYER_LEFT);
  meshR.layers.set(state.swapped ? LAYER_LEFT  : LAYER_RIGHT);
});

size.addEventListener('input', e => { state.width = +e.target.value; updateAspectFromTextures(); placedOnce = false; });
dist.addEventListener('input', e => { state.distance = +e.target.value; placedOnce = false; });
[lx,ly,lr,rx,ry,rr].forEach(el => el.addEventListener('input', () => applyPerEyeTransforms()));

prevBtn.addEventListener('click', () => { setAutoplay(false); prevPair(); });
nextBtn.addEventListener('click', () => { setAutoplay(false); nextPair(); });
playBtn.addEventListener('click', () => setAutoplay(!autoplay));
pairSelect.addEventListener('change', () => { setAutoplay(false); current = +pairSelect.value; loadCurrentPair(); });

// Teclado útil (incluye ajuste lateral en vivo con , y .)
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'arrowleft')  { setAutoplay(false); prevPair(); }
  if (k === 'arrowright') { setAutoplay(false); nextPair(); }
  if (k === ' ')          { setAutoplay(!autoplay); }
  if (k === 'h')          { lockToHead = !lockToHead; placedOnce = false; }
  if (k === 'r')          { placedOnce = false; } // recentrar
  if (k === ',')          { globalXOffset -= 0.02; placedOnce = false; console.log('globalXOffset', globalXOffset.toFixed(2)); }
  if (k === '.')          { globalXOffset += 0.02; placedOnce = false; console.log('globalXOffset', globalXOffset.toFixed(2)); }
});

window.addEventListener('resize', () => renderer.setSize(canvas.clientWidth, canvas.clientHeight, false));

/* ---------- Bucle ---------- */
renderer.setAnimationLoop(() => {
  resizeRendererToDisplaySize();

  if (meshL && meshR) {
    if (renderer.xr.isPresenting) {
      const xrCam = renderer.xr.getCamera();
      if (lockToHead) {
        // HUD: sigue cabeza + offset lateral
        const v = new THREE.Vector3(0,0,-1).applyQuaternion(xrCam.quaternion).normalize();
        const r = new THREE.Vector3(1,0,0).applyQuaternion(xrCam.quaternion).normalize();
        group.position.copy(xrCam.position).addScaledVector(v, state.distance);
        group.position.addScaledVector(r, globalXOffset);
        group.quaternion.copy(xrCam.quaternion);
        group.position.y += globalYOffset;
        group.rotateX(THREE.MathUtils.degToRad(globalTiltXdeg));
        meshL.position.z = 0; meshR.position.z = 0;
      } else {
        // Mundo-anclado: coloca una vez frente a ti con offset lateral global
        if (!placedOnce) placePanelInFront(xrCam);
      }
    } else {
      applyPreviewSBS2D();
      group.position.set(0,0,0);
      group.rotation.set(0,0,0);
      placedOnce = false;
    }
    applyPerEyeTransforms();
  }

  renderer.render(scene, camera);
});

/* ---------- Inicio ---------- */
populateSelect();
loadCurrentPair();
