// The Three.js view: draws the town once, then follows the simulation each frame. It reads the game and
// never changes it, so the rules stay testable without a browser.
import * as THREE from 'three';
import type { Design, Driver } from '../save.ts';
import { breadcrumbs, type Game } from '../sim/game.ts';
import { dist, ROAD_W, SIZE, type Plot, type Town, type Vec } from '../sim/town.ts';
import { buildCar, disposeCar, type CarRig, type Lookup } from './carmesh.ts';

export const CAMERA_NAMES = ['Chase near', 'Chase far', 'Side', 'Cockpit'] as const;
const BLEND_S = 0.25;

function quad(pos: number[], a: Vec, b: Vec, half: number, y: number) {
  const len = dist(a, b), nx = (-(b.z - a.z) / len) * half, nz = ((b.x - a.x) / len) * half;
  pos.push(a.x + nx, y, a.z + nz, b.x + nx, y, b.z + nz, b.x - nx, y, b.z - nz, a.x + nx, y, a.z + nz, b.x - nx, y, b.z - nz, a.x - nx, y, a.z - nz);
}
const flat = (pos: number[], color: string) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
};

function windowTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#a9b8c9';
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) g.fillRect(4 + x * 15, 4 + y * 15, 10, 10);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildTown(scene: THREE.Scene, town: Town) {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(SIZE + 1200, SIZE + 1200), new THREE.MeshBasicMaterial({ color: '#8cc97a' }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(SIZE / 2, -0.05, SIZE / 2);
  scene.add(ground);

  const road: number[] = [], line: number[] = [];
  for (const e of town.edges) {
    const a = town.nodes[e.a], b = town.nodes[e.b];
    quad(road, a, b, ROAD_W / 2, 0.02);
    const dashes = Math.floor(e.len / 14);
    for (let i = 2; i < dashes - 2; i += 2) {
      const t0 = i / dashes, t1 = (i + 1) / dashes;
      quad(line, { x: a.x + (b.x - a.x) * t0, z: a.z + (b.z - a.z) * t0 }, { x: a.x + (b.x - a.x) * t1, z: a.z + (b.z - a.z) * t1 }, 0.16, 0.05);
    }
  }
  const walk: number[] = [];
  for (const e of town.edges) quad(walk, town.nodes[e.a], town.nodes[e.b], ROAD_W / 2 + 3, 0.005);
  scene.add(flat(walk, '#cfccc2'), flat(road, '#585d68'), flat(line, '#f4efd8'));
  const disc = new THREE.CircleGeometry(ROAD_W * 0.72, 16);
  disc.rotateX(-Math.PI / 2);
  const joints = new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ color: '#585d68' }), town.nodes.length);
  const m = new THREE.Matrix4();
  town.nodes.forEach((n, i) => joints.setMatrixAt(i, m.makeTranslation(n.x, 0.03, n.z)));
  scene.add(joints);

  const geo = new THREE.BoxGeometry(1, 1, 1);
  const blocks = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ map: windowTexture() }), town.boxes.length);
  const col = new THREE.Color();
  town.boxes.forEach((b, i) => {
    m.makeScale(b.hx * 2, b.h, b.hz * 2).setPosition(b.x, b.h / 2, b.z);
    blocks.setMatrixAt(i, m);
    blocks.setColorAt(i, col.setHSL(b.hue * 0.17 + (b.hue > 0.5 ? 0.5 : 0), 0.45, 0.72));
  });
  const roofs = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#8d8f98' }), town.boxes.length);
  town.boxes.forEach((b, i) => {
    m.makeScale(b.hx * 2 + 1, 0.8, b.hz * 2 + 1).setPosition(b.x, b.h + 0.4, b.z);
    roofs.setMatrixAt(i, m);
  });
  scene.add(blocks, roofs);

  const cone = new THREE.ConeGeometry(2.6, 7, 7);
  cone.translate(0, 5.5, 0);
  const trunk = new THREE.CylinderGeometry(0.35, 0.45, 2.4, 6);
  trunk.translate(0, 1.2, 0);
  const leaves = new THREE.InstancedMesh(cone, new THREE.MeshLambertMaterial({ color: '#3f9a57' }), town.trees.length);
  const stems = new THREE.InstancedMesh(trunk, new THREE.MeshLambertMaterial({ color: '#7a5637' }), town.trees.length);
  town.trees.forEach((t, i) => { m.makeTranslation(t.x, 0, t.z); leaves.setMatrixAt(i, m); stems.setMatrixAt(i, m); });
  scene.add(leaves, stems);

  const pad = (p: Plot, r: number, color: string) => {
    const d = new THREE.Mesh(new THREE.CircleGeometry(r, 20), new THREE.MeshBasicMaterial({ color }));
    d.rotation.x = -Math.PI / 2;
    d.position.set(p.x, 0.02, p.z);
    scene.add(d);
  };
  const part = (w: number, h: number, l: number, color: string, x: number, y: number, z: number, parent: THREE.Object3D = scene) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), new THREE.MeshLambertMaterial({ color }));
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  for (const s of town.stations) {
    pad(s, 22, '#6d7380');
    part(16, 0.6, 9, '#e8483f', s.x, 6, s.z);
    for (const dx of [-6, 6]) { part(0.5, 6, 0.5, '#f4f4f4', s.x + dx, 3, s.z); part(1, 2, 0.7, '#ffd23e', s.x + dx / 2, 1, s.z); }
    part(0.6, 12, 0.6, '#f4f4f4', s.x + 12, 6, s.z + 8);
    part(4, 3, 0.5, '#e8483f', s.x + 12, 12, s.z + 8);
  }
  const h = town.home;
  pad(h, 24, '#c9b48f');
  part(16, 7, 12, '#f2e3c6', h.x, 3.5, h.z);
  part(18, 1.2, 14, '#b4533c', h.x, 7.6, h.z);
  part(8, 5, 0.4, '#6b4a33', h.x + (h.road.x - h.x) * 0.2, 2.5, h.z + (h.road.z - h.z) * 0.2);
}

export class View {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.1, 1400);
  rig!: CarRig;
  index = 0;
  private inGarage = false;
  private game: Game;
  private find: Lookup;
  private beacon: THREE.Mesh;
  private crumbs: THREE.InstancedMesh;
  private blend = 1;
  private from = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
  private look = new THREE.Vector3();
  private crumbClock = 0;
  private dashClock = 0;
  private spin = 0;
  private orbit = 0;

  constructor(canvas: HTMLCanvasElement, game: Game, find: Lookup) {
    this.game = game;
    this.find = find;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene.background = new THREE.Color('#a8dcf5');
    this.scene.fog = new THREE.Fog('#a8dcf5', 220, 900);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#88a080', 2.1));
    const sun = new THREE.DirectionalLight('#fff2d8', 1.8);
    sun.position.set(0.5, 1, 0.3);
    this.scene.add(sun);
    buildTown(this.scene, game.town);

    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 60, 20, 1, true), new THREE.MeshBasicMaterial({ color: '#ffd23e', transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }));
    this.beacon.visible = false;
    this.scene.add(this.beacon);

    const chevron = new THREE.BufferGeometry();
    chevron.setAttribute('position', new THREE.Float32BufferAttribute([-2.4, 0, -1.2, 0, 0, 1.8, 0, 0, 0.2, -2.4, 0, -1.2, 0, 0, 0.2, -2.4, 0, -2.8, 2.4, 0, -1.2, 0, 0, 0.2, 0, 0, 1.8, 2.4, 0, -1.2, 2.4, 0, -2.8, 0, 0, 0.2], 3));
    this.crumbs = new THREE.InstancedMesh(chevron, new THREE.MeshBasicMaterial({ color: '#35e0c2', side: THREE.DoubleSide, transparent: true, opacity: 0.9 }), 16);
    this.crumbs.frustumCulled = false;
    this.crumbs.count = 0;
    this.scene.add(this.crumbs);
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    const { innerWidth: w, innerHeight: h } = window;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setCar(design: Design, driver: Driver) {
    if (this.rig) { this.scene.remove(this.rig.root); disposeCar(this.rig); }
    this.rig = buildCar(this.game.player.car, design, driver, this.find);
    this.scene.add(this.rig.root);
    this.applyRig();
  }

  private applyRig() {
    const cockpit = this.index === 3 && !this.inGarage;
    this.rig.body.visible = !cockpit;
    for (const w of this.rig.wheels) w.visible = !cockpit;
    this.rig.dash.visible = cockpit;
  }

  /** The garage orbits the car, with the scene shifted so the shop panel does not cover it. */
  setGarage(on: boolean, panelPx = 0) {
    this.inGarage = on;
    if (on) this.camera.setViewOffset(innerWidth, innerHeight, panelPx / 2, 0, innerWidth, innerHeight);
    else this.camera.clearViewOffset();
    this.applyRig();
  }

  nextCamera() {
    this.setCamera((this.index + 1) % CAMERA_NAMES.length);
    return this.index;
  }
  setCamera(i: number) {
    this.from.pos.copy(this.camera.position);
    this.from.look.copy(this.look);
    this.blend = 0;
    this.index = i;
    this.applyRig();
  }

  private blocked(p: Vec, side: Vec, d: number) {
    return this.game.town.boxAt(p.x + side.x * d, p.z + side.z * d, 1.5) !== null;
  }

  /** Each rig's camera position and look target for this frame. */
  private rigPose(pos: THREE.Vector3, look: THREE.Vector3) {
    const p = this.game.player, town = this.game.town;
    const f = p.dir, r = { x: -f.z, z: f.x };
    const speedK = Math.min(1, Math.abs(p.speed) / p.vMax);
    if (this.inGarage) {
      this.orbit += 0.004;
      pos.set(p.x + Math.sin(this.orbit) * 7.5, 2.6, p.z + Math.cos(this.orbit) * 7.5);
      look.set(p.x, 0.9, p.z);
    } else if (this.index === 0 || this.index === 1) {
      const far = this.index === 1;
      let back = far ? 13 + speedK * 5 : 6.2;
      for (let d = 2; d <= back; d += 1.5) if (town.boxAt(p.x - f.x * d, p.z - f.z * d, 1) !== null) { back = Math.max(2.5, d - 1.5); break; } // pull in when a wall is behind
      pos.set(p.x - f.x * back, far ? 5.5 : 2.6, p.z - f.z * back);
      look.set(p.x + f.x * 5, 1.1, p.z + f.z * 5);
    } else if (this.index === 2) {
      const side = this.blocked(p, r, 8) ? -1 : 1; // swap sides to stay on the road
      pos.set(p.x + r.x * 8 * side - f.x * 1.5, 1.7, p.z + r.z * 8 * side - f.z * 1.5);
      look.set(p.x + f.x * 1.5, 1, p.z + f.z * 1.5);
    } else {
      const e = this.rig.eye;
      pos.set(p.x - r.x * e.x + f.x * e.z, e.y, p.z - r.z * e.x + f.z * e.z);
      look.set(pos.x + f.x * 20, e.y - 1, pos.z + f.z * 20);
    }
  }

  private drawDash() {
    const c = this.rig.dashCanvas, g = c.getContext('2d')!, p = this.game.player;
    g.fillStyle = '#10131a';
    g.fillRect(0, 0, 256, 96);
    g.fillStyle = '#eaf2ff';
    g.font = '700 44px system-ui';
    g.fillText(`${Math.round(p.kmh)}`, 12, 54);
    g.font = '16px system-ui';
    g.fillText('km/h', 12, 80);
    const pct = p.fuel / p.car.tank;
    g.fillStyle = '#333a48';
    g.fillRect(130, 56, 112, 18);
    g.fillStyle = pct < 0.1 ? '#ff4d4d' : pct < 0.25 ? '#ffb02e' : '#3ddc97';
    g.fillRect(130, 56, 112 * pct, 18);
    g.fillStyle = '#eaf2ff';
    g.fillText('FUEL', 130, 44);
    this.rig.dashTex.needsUpdate = true;
  }

  frame(dt: number, steer: number) {
    const g = this.game, p = g.player, rig = this.rig;
    rig.root.position.set(p.x, 0, p.z);
    rig.root.rotation.y = p.heading;
    this.spin += (p.speed / 0.34) * dt;
    for (const w of rig.wheels) w.rotation.x = this.spin;
    for (const w of rig.front) w.rotation.y = -steer * 0.45;
    rig.hands.rotation.z = -steer * 0.8;

    const quest = g.quest;
    const target = quest?.target ?? g.waypoint;
    this.beacon.visible = !!target;
    if (target) this.beacon.position.set(target.x, 30, target.z);

    if ((this.crumbClock -= dt) <= 0) {
      this.crumbClock = 0.25;
      const m = new THREE.Matrix4(), points = breadcrumbs(g);
      this.crumbs.count = points.length;
      points.forEach((q, i) => {
        const n = points[i + 1] ?? points[i - 1] ?? q;
        const a = i + 1 < points.length ? Math.atan2(n.x - q.x, n.z - q.z) : Math.atan2(q.x - n.x, q.z - n.z);
        m.makeRotationY(a).setPosition(q.x, 0.25, q.z);
        this.crumbs.setMatrixAt(i, m);
      });
      this.crumbs.instanceMatrix.needsUpdate = true;
    }
    if (this.index === 3 && (this.dashClock -= dt) <= 0) { this.dashClock = 0.15; this.drawDash(); }

    const pos = new THREE.Vector3(), look = new THREE.Vector3();
    this.rigPose(pos, look);
    this.blend = Math.min(1, this.blend + dt / BLEND_S);
    this.camera.position.lerpVectors(this.from.pos, pos, this.blend);
    this.look.lerpVectors(this.from.look, look, this.blend);
    this.camera.lookAt(this.look);
    this.camera.fov = this.index === 3 ? 72 : this.index < 2 && !this.inGarage ? 60 + Math.min(1, p.kmh / 150) * 12 : 62;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }
}
