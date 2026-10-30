// The lab bench: one part of the game at a time, on a real rig with the real code paths.
// Car fit — the voxel sculpt, the block rig it must match, and the profile lines both come from.
// Damage — the sim's own crash maths (sideOf, addDent) against the rig's own DamageRig.
import * as THREE from 'three';
import catalogue from '../data/catalogue.json';
import profilesJson from '../data/carprofiles.json';
import type { CatalogueItem } from '../../schemas/content.ts';
import { carProfileErrors, profileVsCar, type CarBodyProfile } from '../../schemas/carprofiles.ts';
import { CARS, REPAIR_RATE } from '../sim/economy.ts';
import { DAMAGE_FULL_MPS, sideOf, SIDES, type Side } from '../sim/car.ts';
import type { Driver } from '../save.ts';
import { buildCar, type CarRig } from '../view/carmesh.ts';
import { buildVoxelCar, voxelProfileFor } from '../view/voxelcar.ts';
import { DamageRig } from '../view/damage.ts';
import type { Lookup } from '../view/cockpit.ts';
import { carVoxels, voxelsFor } from '../view/voxels.ts';

const items = catalogue as CatalogueItem[];
const find: Lookup = (id) => (id ? items.find((c) => c.id === id) : undefined);
const driver: Driver = {};
const shippedProfiles = profilesJson as unknown as CarBodyProfile[];

const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
const scene = new THREE.Scene();
scene.background = new THREE.Color('#12141a');
scene.add(new THREE.HemisphereLight('#dfe8ff', '#3a3f4a', 1.1), new THREE.DirectionalLight('#fff', 1.6).translateX(6).translateY(12));
scene.add(new THREE.GridHelper(20, 20, '#2c3140', '#222633'));
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);

// Two ways to look around: orbit around the car, or free-look (pointer lock, WASD + QE to fly).
let mode: 'orbit' | 'free' = 'orbit';
let azim = 0.7, elev = 0.32, dist = 9, look = new THREE.Vector3(0, 0.7, 0);
let yaw = 0, pitch = 0;
camera.rotation.order = 'YXZ';

/** Yaw/pitch from wherever the orbit camera happens to be, so the switch doesn't jump. */
function toFree() {
  const d = camera.position.clone().sub(look);
  dist = d.length();
  yaw = Math.atan2(d.x, d.z);
  pitch = -Math.asin(THREE.MathUtils.clamp(d.y / dist, -1, 1)); // camera sits above the car, so it looks down from here
  mode = 'free';
}
function toOrbit() {
  const d = camera.position.clone().sub(look);
  azim = Math.atan2(d.x, d.z);
  elev = Math.asin(THREE.MathUtils.clamp(d.y / d.length(), -1, 1));
  dist = d.length();
  mode = 'orbit';
}
const camBtn = document.getElementById('cammode') as HTMLButtonElement;
const camHint = document.getElementById('camhint')!;
function setMode(next: 'orbit' | 'free') {
  if (next === mode) return;
  next === 'free' ? toFree() : toOrbit();
  camBtn.classList.toggle('on', mode === 'free');
  camBtn.textContent = mode === 'free' ? 'Orbit' : 'Free look';
  camHint.textContent = mode === 'free' ? 'click to capture the mouse · WASD move, QE up/down, Shift fast · Esc releases, F orbits' : 'drag to orbit · wheel to zoom · F switches to free look';
}
camBtn.onclick = () => setMode(mode === 'free' ? 'orbit' : 'free');

function aimCamera(dt: number) {
  if (mode === 'free') {
    const spd = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 7 : 2.6) * dt;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const r = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const push = (v: THREE.Vector3, d: number) => camera.position.addScaledVector(v, d);
    if (keys.has('KeyW') || keys.has('ArrowUp')) push(f, spd);
    if (keys.has('KeyS') || keys.has('ArrowDown')) push(f, -spd);
    if (keys.has('KeyD') || keys.has('ArrowRight')) push(r, spd);
    if (keys.has('KeyA') || keys.has('ArrowLeft')) push(r, -spd);
    if (keys.has('KeyE') || keys.has('Space')) push(new THREE.Vector3(0, 1, 0), spd);
    if (keys.has('KeyQ')) push(new THREE.Vector3(0, 1, 0), -spd);
    camera.rotation.set(pitch, yaw, 0);
    return;
  }
  camera.position.set(look.x + dist * Math.sin(azim) * Math.cos(elev), look.y + dist * Math.sin(elev), look.z + dist * Math.cos(azim) * Math.cos(elev));
  camera.lookAt(look);
}
let drag = 0;
const keys = new Set<string>();
addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement | null)?.tagName === 'TEXTAREA') return; // typing a profile, not flying
  keys.add(e.code);
  if (e.code === 'KeyF') setMode(mode === 'free' ? 'orbit' : 'free');
  if (e.code === 'Space' && mode === 'free') e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
canvas.onclick = () => { if (mode === 'free' && document.pointerLockElement !== canvas) canvas.requestPointerLock(); };
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  yaw -= e.movementX * 0.0025;
  pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0025, -1.5, 1.5);
});
canvas.onpointerdown = (e) => { if (mode !== 'orbit') return; drag = e.clientX; canvas.setPointerCapture(e.pointerId); };
canvas.onpointermove = (e) => { if (!drag || mode !== 'orbit') return; azim += (e.clientX - drag) * 0.008; drag = e.clientX; };
canvas.onpointerup = () => { drag = 0; };
canvas.onwheel = (e) => { dist = Math.max(1.5, Math.min(40, dist * (1 + Math.sign(e.deltaY) * 0.1))); };
addEventListener('resize', size);
function size() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

// Each lab draws into its own group and reports into the bench column; switching disposes the old one.
const bench = document.getElementById('bench')!;
let stage = new THREE.Group();
scene.add(stage);
function clearStage() {
  stage.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry?.dispose(); });
  scene.remove(stage);
  stage = new THREE.Group();
  scene.add(stage);
}
function wireBox(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0) {
  const line = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d)), new THREE.LineBasicMaterial({ color }));
  line.position.set(x, y, z);
  return line;
}
function sideLine(pts: [number, number][], color: string, x: number) {
  const g = new THREE.BufferGeometry().setFromPoints(pts.map(([zm, ym]) => new THREE.Vector3(x, ym, zm)));
  return new THREE.Line(g, new THREE.LineBasicMaterial({ color }));
}
const fmt = (n: number) => n.toFixed(2);

/* ------------------------------- the labs ------------------------------- */

type Lab = { name: string; build: () => void };

/** The lines of a profile, read at z — the same lerp the sculptor uses. */
const lineAt = (keys: { z: number; v: number }[], z: number) => {
  let lo = keys[0], hi = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) if (z >= keys[i].z && z <= keys[i + 1].z) { lo = keys[i]; hi = keys[i + 1]; break; }
  const t = hi.z === lo.z ? 0 : (z - lo.z) / (hi.z - lo.z);
  return lo.v + (hi.v - lo.v) * t;
};

function carFitLab(): Lab {
  let car = CARS[0], profile: CarBodyProfile | null = shippedProfiles.find((p) => p.id === car.id) ?? null;
  const rows: { id: string; label: string; block: number; voxel: number }[] = [];

  const build = () => {
    clearStage();
    const [len, tall, wide] = car.size;
    const rig: CarRig | null = profile ? buildVoxelCar(car, {}, driver, find) : buildCar(car, {}, driver, find);
    if (rig) stage.add(rig.root);

    stage.add(wireBox(len, tall, wide, '#4a5570', 0, tall / 2, 0)); // the economy sheet's metres
    if (profile) {
      const p = profile;
      const pts = Array.from({ length: 21 }, (_, i) => { const zf = i / 20; return [(zf - 0.5) * len, lineAt(p.panel, zf) * tall] as [number, number]; });
      for (const s of [-1, 1]) stage.add(sideLine(pts, '#57c07a', (s * wide) / 2 + 0.02)); // the panel line, both sides
      const cabLen = (p.cabin.front - p.cabin.back) * len, cabZ = ((p.cabin.front + p.cabin.back) / 2 - 0.5) * len;
      stage.add(wireBox(cabLen, (p.cabin.height - p.cabin.belt) * tall, p.cabin.width * wide, '#8fd0ea', 0, ((p.cabin.height + p.cabin.belt) / 2) * tall, cabZ));
      for (const az of [p.wheels.rear, p.wheels.front]) {
        const c = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 25 }, (_, i) => { const a = (i / 24) * Math.PI * 2; return new THREE.Vector3(0, Math.sin(a) * p.wheels.radius, (az - 0.5) * len + Math.cos(a) * p.wheels.radius); })), new THREE.LineBasicMaterial({ color: '#e0913f' }));
        c.position.x = (p.wheels.track * wide) / 2;
        stage.add(c);
      }
    }
    // The block body's own numbers, from carmesh.ts: floor, deck, cabin, and its fixed 0.34 m wheels.
    const floor = 0.32, deck = tall * 0.46;
    stage.add(wireBox(wide, deck, len, '#e4645b', 0, floor + deck / 2, 0));
    const pickup = car.id === 'pickup';
    const cabLen = (pickup ? 0.42 : 0.52) * len, cabZ = (pickup ? 0.1 : -0.04) * len, cabH = tall - floor - deck;
    stage.add(wireBox(wide * 0.86, cabH, cabLen * 0.9, '#e4645b', 0, floor + deck + cabH / 2, cabZ));

    rows.length = 0;
    if (profile) {
      const p = profile;
      const vCabLen = (p.cabin.front - p.cabin.back) * len, vCabZ = ((p.cabin.front + p.cabin.back) / 2 - 0.5) * len;
      const vs = Math.min(tall, wide) / 26, sculpt = carVoxels(p, car.size, '#888888');
      rows.push({ id: 'floor', label: 'floor / sill (m)', block: floor, voxel: p.sill });
      rows.push({ id: 'belt', label: 'dash top / belt line (m)', block: floor + deck, voxel: p.cabin.belt * tall });
      rows.push({ id: 'wheel', label: 'wheel radius (m)', block: 0.34, voxel: p.wheels.radius });
      rows.push({ id: 'axlef', label: 'front axle z (m)', block: len / 3.1, voxel: (p.wheels.front - 0.5) * len });
      rows.push({ id: 'axler', label: 'rear axle z (m)', block: -len / 3.1, voxel: (p.wheels.rear - 0.5) * len });
      rows.push({ id: 'cablen', label: 'cabin length (m)', block: cabLen, voxel: vCabLen });
      rows.push({ id: 'cabz', label: 'cabin centre z (m)', block: cabZ, voxel: vCabZ });
      rows.push({ id: 'roof', label: 'roof vs body height (m)', block: tall, voxel: p.cabin.height * tall });
      const grid = voxelsFor(wide, vs);
      bench.innerHTML = `
        <h2>Car fit — ${car.name}</h2>
        <p>The green line is the profile's panel line, blue the cabin box, orange the wheels; the red boxes are how carmesh.ts (the block body) lays out the same car; the grey box is the economy sheet's ${fmt(len)}×${fmt(tall)}×${fmt(wide)} m. A voxel is ${(Math.min(tall, wide) / 26).toFixed(3)} m here.</p>
        <label>Car</label><select id="car">${CARS.map((c) => `<option value="${c.id}" ${c.id === car.id ? 'selected' : ''}>${c.name}</option>`).join('')}</select>
        <label>Body profile (edit, then Apply — the validator judges it)</label>
        <textarea id="json" spellcheck="false">${JSON.stringify(profile ?? {}, null, 2)}</textarea>
        <div class="row"><button id="apply" class="on">Apply</button><button id="ship" class="ghost">Revert to shipped</button></div>
        <table><tr><th>piece</th><th class="n">block body</th><th class="n">voxel sculpt</th><th class="n">off</th></tr>
        ${rows.map((r) => { const d = r.voxel - r.block; return `<tr><td>${r.label}</td><td class="n">${fmt(r.block)}</td><td class="n">${fmt(r.voxel)}</td><td class="n ${Math.abs(d) > 0.1 ? 'bad' : 'good'}">${d >= 0 ? '+' : ''}${fmt(d)}</td></tr>`; }).join('')}</table>
        <p>${sculpt.body.count} body voxels on a ${grid}-voxel grid; wheels ${sculpt.wheels.length} × r${fmt(sculpt.wheelRadius)}.</p>
        ${(carProfileErrors(profile).length || profileVsCar(profile!, car.size).length) ? `<ul class="err">${[...carProfileErrors(profile), ...profileVsCar(profile!, car.size)].map((e) => `<li>${e}</li>`).join('')}</ul>` : '<p class="good">The profile passes the schema and the fit checks.</p>'}
        <p class="note">Tune here, then copy what passes into src/data/carprofiles.json (or regenerate it with tools/qwen-gen.ts).</p>`;
      bench.querySelector<HTMLSelectElement>('#car')!.onchange = (e) => {
        car = CARS.find((c) => c.id === (e.target as HTMLSelectElement).value)!;
        profile = shippedProfiles.find((p) => p.id === car.id) ?? null;
        build();
      };
      bench.querySelector<HTMLElement>('#apply')!.onclick = () => {
        let parsed: unknown;
        try { parsed = JSON.parse(bench.querySelector<HTMLTextAreaElement>('#json')!.value); } catch (err) { bench.insertAdjacentHTML('beforeend', `<ul class="err"><li>not JSON: ${(err as Error).message}</li></ul>`); return; }
        profile = parsed as CarBodyProfile;
        build();
      };
      bench.querySelector<HTMLElement>('#ship')!.onclick = () => { profile = shippedProfiles.find((p) => p.id === car.id) ?? null; build(); };
    } else {
      bench.innerHTML = `<h2>Car fit — ${car.name}</h2><p>No profile for this car (it fails the schema), so the game falls back to the block body. Red boxes are the block layout.</p>
        <label>Car</label><select id="car">${CARS.map((c) => `<option value="${c.id}" selected>${c.name}</option>`).join('')}</select>`;
      bench.querySelector<HTMLSelectElement>('#car')!.onchange = () => { car = CARS.find((c) => c.id === (bench.querySelector('#car') as HTMLSelectElement).value)!; profile = null; build(); };
    }
  };
  return { name: 'Car fit', build };
}

function damageLab(): Lab {
  let car = CARS[0], rig: CarRig | null = null, damage: DamageRig | null = null;
  const dents: Record<Side, number> = { front: 0, back: 0, left: 0, right: 0 };
  let speed = 40, angle = 0; // km/h, and the wall's direction in front of the nose (degrees, 90 = struck from the left)

  const crash = () => {
    const h = 0, f = { x: Math.sin(h), z: Math.cos(h) }, r = { x: f.z, z: -f.x };
    const t = (angle * Math.PI) / 180;
    const nx = -(Math.cos(t) * f.x + Math.sin(t) * r.x), nz = -(Math.cos(t) * f.z + Math.sin(t) * r.z); // the wall's normal pointing at the car
    const side = sideOf(nx, nz, h);
    dents[side] = Math.min(1, dents[side] + speed / 3.6 / DAMAGE_FULL_MPS);
    repaint();
  };
  const repaint = () => {
    damage?.set(dents);
    const total = Math.min(1, SIDES.reduce((n, s) => n + dents[s], 0) / 1.6); // the scalar damage the game carries, roughly: the worst side plus a little of the rest
    for (const s of SIDES) {
      const bar = bench.querySelector(`#bar-${s} i`) as HTMLElement;
      if (bar) { bar.style.width = `${Math.round(dents[s] * 100)}%`; bar.style.background = dents[s] >= 0.35 ? '#e4645b' : '#e0913f'; }
      const pct = bench.querySelector(`#pct-${s}`)!;
      pct.textContent = `${Math.round(dents[s] * 100)}%`;
    }
    const cost = Math.ceil(total * 100 * REPAIR_RATE);
    (bench.querySelector('#total')! as HTMLElement).textContent = `damage ${Math.round(total * 100)}% · repair ${cost} Points · ${total >= 0.55 ? 'smoking' : total >= 0.35 ? 'bits missing' : 'driving'}`;
  };

  const build = () => {
    clearStage();
    const useVoxel = !!voxelProfileFor(car);
    rig = useVoxel ? buildVoxelCar(car, {}, driver, find) : buildCar(car, {}, driver, find);
    damage = new DamageRig(rig);
    stage.add(rig.root);
    for (const s of SIDES) dents[s] = 0;
    bench.innerHTML = `
      <h2>Damage — ${car.name} (${useVoxel ? 'voxel' : 'block'})</h2>
      <p>Crash runs the game's own maths: <code>sideOf</code> picks the face, <code>addDent</code> leaves the level, and the real <code>DamageRig</code> caves the pad and pops bumpers and mirrors at 35%.</p>
      <label>Car</label><select id="car">${CARS.map((c) => `<option value="${c.id}" ${c.id === car.id ? 'selected' : ''}>${c.name}</option>`).join('')}</select>
      <label>Impact — <span id="sp">${speed}</span> km/h</label><input type="range" id="spd" min="5" max="110" value="${speed}" />
      <label>Direction — <span id="an">${angle}°</span> (0 = head-on, 90 = struck from the left, 180 = rear-ended)</label><input type="range" id="ang" min="0" max="359" value="${angle}" />
      <div class="row"><button id="crash" class="on">Crash</button><button id="mend">Mend to 0</button></div>
      <div class="row">
        ${SIDES.map((s) => `<button data-side="${s}">dent ${s}</button>`).join('')}
      </div>
      ${SIDES.map((s) => `<div class="kv"><span>${s}</span><small id="pct-${s}"></small></div><div class="bar" id="bar-${s}"><i style="width:0%"></i></div>`).join('')}
      <div class="kv"><span></span><span id="total">damage 0% · repair 0 Points · driving</span></div>
      <p class="note">Presets: full-frontal at 90+ ends a car (28 m/s); a bumper or mirror pops off its side at 35%.</p>`;
    bench.querySelector<HTMLSelectElement>('#car')!.onchange = (e) => { car = CARS.find((c) => c.id === (e.target as HTMLSelectElement).value)!; build(); };
    bench.querySelector<HTMLInputElement>('#spd')!.oninput = (e) => { speed = Number((e.target as HTMLInputElement).value); bench.querySelector('#sp')!.textContent = String(speed); };
    bench.querySelector<HTMLInputElement>('#ang')!.oninput = (e) => { angle = Number((e.target as HTMLInputElement).value); bench.querySelector('#an')!.textContent = `${angle}°`; };
    bench.querySelector<HTMLElement>('#crash')!.onclick = crash;
    bench.querySelector<HTMLElement>('#mend')!.onclick = () => { for (const s of SIDES) dents[s] = 0; repaint(); };
    for (const b of bench.querySelectorAll<HTMLElement>('[data-side]')) b.onclick = () => { dents[b.dataset.side as Side] = Math.min(1, dents[b.dataset.side as Side] + speed / 3.6 / DAMAGE_FULL_MPS); repaint(); };
    repaint();
  };
  return { name: 'Damage', build };
}

/* ------------------------------- the bench ------------------------------- */

const labs: Lab[] = [carFitLab(), damageLab()];
const nav = document.getElementById('labs')!;
function show(lab: Lab) {
  for (const b of nav.querySelectorAll('button')) b.classList.toggle('on', b.dataset.lab === lab.name);
  lab.build();
}
for (const lab of labs) {
  const b = document.createElement('button');
  b.textContent = lab.name;
  b.dataset.lab = lab.name;
  b.onclick = () => show(lab);
  nav.append(b);
}

size();
show(labs[0]);
let last = performance.now();
(function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  aimCamera(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
})(last);
