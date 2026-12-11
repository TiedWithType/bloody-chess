import * as THREE from 'three';

/** Żarzące się drobiny unoszące się nad lochem — jeden obiekt THREE.Points w scenie. */
export class EmberField {
  private readonly radius: number;
  private readonly height: number;
  private readonly positions: Float32Array;
  private readonly meta: { speed: number; phase: number; sway: number }[] = [];
  private readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;

  constructor(scene: THREE.Scene, texture: THREE.Texture, { count = 150, radius = 9, height = 6 } = {}) {
    this.radius = radius;
    this.height = height;
    this.positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.meta.push({ speed: .18 + Math.random() * .45, phase: Math.random() * Math.PI * 2, sway: .1 + Math.random() * .25 });
      this.respawn(i, Math.random() * height);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    const material = new THREE.PointsMaterial({
      size: .09, map: texture, color: 0xff6a2a, transparent: true, opacity: .9,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.userData.keepInCombat = true;
    scene.add(this.points);
  }

  /** Środek chmury drobin podąża za kadrem (plansza albo arena). */
  setCenter(x: number, z: number) { this.points.position.set(x, 0, z); }

  update(deltaTime: number, time: number) {
    const p = this.positions;
    this.meta.forEach((m, i) => {
      p[i * 3 + 1] += m.speed * deltaTime;
      p[i * 3] += Math.sin(time * .9 + m.phase) * m.sway * deltaTime;
      p[i * 3 + 2] += Math.cos(time * .7 + m.phase) * m.sway * deltaTime;
      if (p[i * 3 + 1] > this.height) this.respawn(i);
    });
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.material.opacity = .75 + Math.sin(time * 2.3) * .15;
  }

  private respawn(i: number, y = 0) {
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.sqrt(Math.random()) * this.radius;
    this.positions[i * 3] = Math.cos(angle) * distance;
    this.positions[i * 3 + 1] = y - .3;
    this.positions[i * 3 + 2] = Math.sin(angle) * distance;
  }
}
