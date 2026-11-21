// The town's cat, drawn from primitives in metres, in the spirit of Cat Crates' cat: a ginger body, a cream muzzle, pink
// ears inside, a tail that wags. Sizes are judged for an adult domestic cat (a body about 0.45 m long, shoulders about
// 0.2 m up, from memory of cat measurements, not a checked source). Legs swing from the hip on the sim's walk phase, and
// the body drops when she sits.
import * as THREE from 'three';
import type { Cat } from '../sim/cat.ts';
import { CAT_WALK_MPS } from '../sim/cat.ts';

const FUR = 0xf7a24b, CREAM = 0xffe7c4, PINK = 0xff8fb8, DARK = 0x1a1020;
const HIP_Y = 0.19, LEG_M = 0.15, HIP_SWING = 0.5; // judged: how far a leg swings each way
const BLINK_EVERY_S = 3;

export class CatView {
  readonly root = new THREE.Group();
  private body = new THREE.Group(); // the torso, head and tail, which bob and drop as she walks and sits
  private tail = new THREE.Group();
  private legs: { pivot: THREE.Group; offset: number }[] = [];
  private eyes: THREE.Group[] = [];
  private clock = 0;
  private nextBlink = BLINK_EVERY_S;
  private blinkUntil = 0;

  constructor(scene: THREE.Scene) {
    const fur = new THREE.MeshLambertMaterial({ color: FUR });
    const cream = new THREE.MeshLambertMaterial({ color: CREAM });
    const pink = new THREE.MeshLambertMaterial({ color: PINK });
    const dark = new THREE.MeshLambertMaterial({ color: DARK });
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      return m;
    };

    const torso = mesh(new THREE.SphereGeometry(0.11, 20, 14), fur, 0, 0.2, 0);
    torso.scale.set(1, 0.9, 2);
    const belly = mesh(new THREE.SphereGeometry(0.075, 12, 8), cream, 0, 0.165, 0.06);
    belly.scale.set(1, 0.6, 1.6);
    const head = mesh(new THREE.SphereGeometry(0.07, 16, 12), fur, 0, 0.27, 0.25);
    const muzzle = mesh(new THREE.SphereGeometry(0.035, 10, 8), cream, 0, 0.245, 0.31);
    muzzle.scale.set(1.3, 0.8, 0.8);
    const nose = mesh(new THREE.SphereGeometry(0.012, 6, 5), pink, 0, 0.26, 0.345);
    this.body.add(torso, belly, head, muzzle, nose);

    for (const side of [-1, 1]) {
      // Each eye is a small group, so a blink squashes the eye.
      const eye = new THREE.Group();
      eye.position.set(side * 0.03, 0.285, 0.31);
      eye.add(mesh(new THREE.SphereGeometry(0.012, 8, 6), dark, 0, 0, 0));
      this.eyes.push(eye);
      this.body.add(eye);

      const ear = new THREE.Group();
      ear.position.set(side * 0.042, 0.33, 0.24);
      const outer = mesh(new THREE.ConeGeometry(0.025, 0.05, 4), fur, 0, 0.025, 0);
      outer.rotation.y = Math.PI / 4;
      const inner = mesh(new THREE.ConeGeometry(0.014, 0.03, 4), pink, 0, 0.018, 0.006);
      inner.rotation.y = Math.PI / 4;
      ear.add(outer, inner);
      this.body.add(ear);
    }

    // Four legs, each swinging from its hip. Diagonal pairs step together, as a walking cat's do.
    const legGeo = new THREE.CylinderGeometry(0.022, 0.02, LEG_M, 8);
    legGeo.translate(0, -LEG_M / 2, 0); // the top of the leg is the hip, so it swings from there
    for (const [x, z, offset] of [[-0.07, 0.15, 0], [0.07, 0.15, Math.PI], [-0.07, -0.13, Math.PI], [0.07, -0.13, 0]] as const) {
      const pivot = new THREE.Group();
      pivot.position.set(x, HIP_Y, z);
      pivot.add(mesh(legGeo, fur, 0, 0, 0));
      this.legs.push({ pivot, offset });
      this.root.add(pivot);
    }

    // The tail: a stick out of the back, which wags.
    const tailGeo = new THREE.CylinderGeometry(0.016, 0.02, 0.3, 8);
    tailGeo.translate(0, 0.15, 0);
    this.tail.position.set(0, 0.22, -0.2);
    this.tail.rotation.x = -0.9;
    this.tail.add(mesh(tailGeo, fur, 0, 0, 0));
    this.body.add(this.tail);

    this.root.add(this.body);
    this.root.traverse((o) => { o.castShadow = true; });
    scene.add(this.root);
  }

  /** Put her where the sim has her, and animate: the legs on the walk, the tail with her mood, the eyes blinking. */
  draw(cat: Cat, dt: number) {
    this.clock += dt;
    this.root.position.set(cat.x, 0, cat.z);
    this.root.rotation.y = cat.heading;

    const walk = cat.speed > 0 && !cat.sitting ? Math.min(1, cat.speed / CAT_WALK_MPS) : 0;
    for (const leg of this.legs) leg.pivot.rotation.x = Math.sin(cat.phase + leg.offset) * HIP_SWING * walk;
    this.body.position.y = cat.sitting ? -0.06 : Math.abs(Math.sin(cat.phase)) * 0.008 * walk;
    this.body.rotation.x = cat.sitting ? 0.25 : 0;

    // Tail: up and wagging when she bolts, a slow sway when she sits, and a lazy one otherwise.
    const wag = cat.bolting ? 0.5 : cat.sitting ? 0.35 : 0.2;
    this.tail.rotation.y = Math.sin(this.clock * (cat.bolting ? 14 : 2.5)) * wag;
    this.tail.rotation.x = cat.bolting ? -1.3 : -0.9;

    if (this.clock > this.nextBlink) {
      this.blinkUntil = this.clock + 0.12;
      this.nextBlink = this.clock + BLINK_EVERY_S + Math.random() * 3;
    }
    const eyeY = this.clock < this.blinkUntil ? 0.12 : 1;
    for (const eye of this.eyes) eye.scale.y = eyeY;
  }
}
