/**
 * Smuga za ostrzem podczas szybkich cięć: wstęga z pozycji końca broni i punktu
 * na ostrzu z ostatnich ~0,12 s. Rysowana addytywnie, wygasa przez przyciemnianie.
 */
import * as THREE from 'three';
import type { Piece } from '../skins/Skin.ts';

const MAX_AGE = .12;
const MIN_SPEED = 1.8; // j./s — wolniejszy ruch nie zostawia smugi

export class WeaponTrail {
  private readonly length: number;
  private readonly color: THREE.Color;
  private readonly samples: { tip: THREE.Vector3; mid: THREE.Vector3; time: number }[] = [];
  private target: Piece | null = null;
  private readonly positionArray: Float32Array;
  private readonly colorArray: Float32Array;
  private readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly tip = new THREE.Vector3();
  private readonly mid = new THREE.Vector3();
  private readonly lastTip = new THREE.Vector3();
  private hasLast = false;

  constructor(scene: THREE.Scene, color = 0x8a6a48, length = 12) {
    this.length = length;
    this.color = new THREE.Color(color);
    this.positionArray = new Float32Array(length * 2 * 3);
    this.colorArray = new Float32Array(length * 2 * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positionArray, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colorArray, 3));
    const index = [];
    for (let i = 0; i < length - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.userData.keepInCombat = true;
    scene.add(this.mesh);
  }

  attach(piece: Piece) { this.target = piece; this.samples.length = 0; this.hasLast = false; }
  detach() { this.target = null; }

  update(realDelta: number) {
    const now = performance.now() / 1000;
    if (this.target?.parent) {
      const { tip, wpn } = this.target.userData;
      tip.getWorldPosition(this.tip);
      this.mid.copy(tip.position).multiplyScalar(.6);
      wpn.localToWorld(this.mid);
      const speed = this.hasLast ? this.tip.distanceTo(this.lastTip) / Math.max(realDelta, 1e-3) : 0;
      this.lastTip.copy(this.tip);
      this.hasLast = true;
      if (speed > MIN_SPEED) this.samples.unshift({ tip: this.tip.clone(), mid: this.mid.clone(), time: now });
    }
    while (this.samples.length && (now - this.samples[this.samples.length - 1].time > MAX_AGE || this.samples.length > this.length)) this.samples.pop();
    this.rebuild(now);
  }

  private rebuild(now: number) {
    const n = this.samples.length;
    for (let i = 0; i < n; i++) {
      const sample = this.samples[i];
      const strength = Math.max(0, 1 - (now - sample.time) / MAX_AGE) ** 1.5;
      sample.mid.toArray(this.positionArray, i * 6);
      sample.tip.toArray(this.positionArray, i * 6 + 3);
      this.colorArray[i * 6] = this.color.r * strength * .2;
      this.colorArray[i * 6 + 1] = this.color.g * strength * .2;
      this.colorArray[i * 6 + 2] = this.color.b * strength * .2;
      this.colorArray[i * 6 + 3] = this.color.r * strength;
      this.colorArray[i * 6 + 4] = this.color.g * strength;
      this.colorArray[i * 6 + 5] = this.color.b * strength;
    }
    const geometry = this.mesh.geometry;
    geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
    this.mesh.visible = n > 1;
  }
}
