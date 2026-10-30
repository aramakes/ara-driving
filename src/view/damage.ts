// The dents a crash leaves on the rig. The sim keeps one damage number per car; this spreads it over the four
// faces, so a car waiting at the pump still looks like the one that just hit the bakery.
import { DAMAGE_FULL_MPS } from '../sim/car.ts';
import type { CarRig, Side } from './carmesh.ts';

export const SIDES: Side[] = ['front', 'back', 'left', 'right'];
const OFF_AT = 0.35; // a bumper or mirror on a side this bent comes off

/** Which face took the blow, from the wall normal pointing at the car and the car's heading. */
export function sideOf(nx: number, nz: number, heading: number): Side {
  const f = { x: Math.sin(heading), z: Math.cos(heading) }, r = { x: f.z, z: -f.x };
  const along = nx * f.x + nz * f.z, across = nx * r.x + nz * r.z;
  if (Math.abs(along) >= Math.abs(across)) return along < 0 ? 'front' : 'back';
  return across < 0 ? 'right' : 'left';
}

export class DamageRig {
  private rig: CarRig;
  private level: Record<Side, number> = { front: 0, back: 0, left: 0, right: 0 };
  private total: number;

  /** `total` is damage the car arrived with; an old dent goes on the nose, which is where it usually came from. */
  constructor(rig: CarRig, total = 0) {
    this.rig = rig;
    this.total = total;
    if (total > 0) this.level.front = Math.min(1, total);
    this.apply();
  }

  hit(side: Side, speed: number) {
    const at = Math.abs(speed) / DAMAGE_FULL_MPS;
    this.level[side] = Math.min(1, this.level[side] + at);
    this.total = Math.min(1, this.total + at);
    this.apply();
  }

  /** The sim mends the car at the pump; thin the sides in the same proportion. */
  sync(total: number) {
    if (total >= this.total - 1e-6) return;
    const k = this.total > 0 ? total / this.total : 0;
    for (const s of SIDES) this.level[s] *= k;
    this.total = total;
    this.apply();
  }

  /** The worst side, 0..1 — enough heat and the engine smokes. */
  get heat() { return Math.max(...SIDES.map((s) => this.level[s])); }

  private apply() {
    for (const s of SIDES) {
      const level = this.level[s], pad = this.rig.crush[s];
      pad.visible = level > 0.05;
      const deep = 0.6 + level * 2.4; // the bruise swells inward as the side caves in
      if (s === 'front' || s === 'back') pad.scale.set(1, 1, deep);
      else pad.scale.set(deep, 1, 1);
    }
    for (const f of this.rig.fragile) f.mesh.visible = this.level[f.side] < OFF_AT;
  }
}
