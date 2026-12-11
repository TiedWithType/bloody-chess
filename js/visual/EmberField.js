/**
 * Żarzące się drobiny unoszące się nad lochem. Zastępuje warstwę PixiJS:
 * to jeden obiekt THREE.Points w tej samej scenie, bez drugiego kontekstu WebGL.
 */
export class EmberField {
  constructor(THREE, scene, texture, { count = 150, radius = 9, height = 6 } = {}) {
    this.radius = radius;
    this.height = height;
    this.positions = new Float32Array(count * 3);
    this.meta = [];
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

  respawn(i, y = 0) {
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.sqrt(Math.random()) * this.radius;
    this.positions[i * 3] = Math.cos(angle) * distance;
    this.positions[i * 3 + 1] = y - .3;
    this.positions[i * 3 + 2] = Math.sin(angle) * distance;
  }

  /** Środek chmury drobin podąża za kadrem (plansza albo arena). */
  setCenter(x, z) { this.points.position.set(x, 0, z); }

  update(deltaTime, time) {
    const p = this.positions;
    for (let i = 0; i < this.meta.length; i++) {
      const m = this.meta[i];
      p[i * 3 + 1] += m.speed * deltaTime;
      p[i * 3] += Math.sin(time * .9 + m.phase) * m.sway * deltaTime;
      p[i * 3 + 2] += Math.cos(time * .7 + m.phase) * m.sway * deltaTime;
      if (p[i * 3 + 1] > this.height) this.respawn(i);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.material.opacity = .75 + Math.sin(time * 2.3) * .15;
  }
}
