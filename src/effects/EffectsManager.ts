import * as THREE from 'three';
import type { AnimationManager } from '../animation/AnimationManager.ts';
import type { SoundEngine } from '../audio/SoundEngine.ts';

/**
 * Zarządza krótkotrwałymi efektami świata: cząsteczkami, śladami na podłożu,
 * odłączonymi elementami modeli oraz ich prostą fizyką.
 */
interface Drop { m: THREE.Mesh; v: THREE.Vector3; s: number; b: number; life?: number }
interface Debris { o: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; tag: unknown; r: number; sink?: boolean }
interface Emitter { o: THREE.Object3D; local: THREE.Vector3; dur: number; rate: number; spd: number; tag: unknown; acc: number }

export interface EffectsDeps {
  scene: THREE.Scene;
  floorHeightAt: (x: number, z: number) => number;
  random: (a?: number, b?: number) => number;
  animation: AnimationManager;
  sound: SoundEngine;
}

export class EffectsManager {
  readonly glowTexture: THREE.CanvasTexture;
  readonly up = new THREE.Vector3(0, 1, 0);
  /** krew rozlana w czasie pojedynku ląduje na podeście areny */
  arenaActive = false;
  shakeAmount = 0;
  private readonly scene: THREE.Scene;
  private readonly floorHeightAt: (x: number, z: number) => number;
  private readonly randomBetween: (a?: number, b?: number) => number;
  private readonly animation: AnimationManager;
  private readonly sound: SoundEngine;
  private readonly dropGeometry = new THREE.SphereGeometry(1, 6, 4);
  private readonly particleMaterial = new THREE.MeshStandardMaterial({ color: 0x8a0303, roughness: .2, metalness: .1 });
  private readonly sparkMaterial = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  private readonly decalGeometry = new THREE.CircleGeometry(1, 14);
  private readonly decalMaterial: THREE.MeshStandardMaterial;
  private readonly ringTexture: THREE.CanvasTexture;
  private drops: Drop[] = [];
  private decals: THREE.Mesh[] = [];
  private debris: Debris[] = [];
  private emitters: Emitter[] = [];
  private decalSequence = 0;

  constructor({ scene, floorHeightAt, random, animation, sound }: EffectsDeps) {
    this.scene = scene;
    this.floorHeightAt = floorHeightAt;
    this.randomBetween = random;
    this.animation = animation;
    this.sound = sound;

    this.decalMaterial = new THREE.MeshStandardMaterial({
      color: 0x420000, roughness: 0.12, metalness: 0.25, transparent: true,
      opacity: 0.93, depthWrite: false, polygonOffset: true,
      polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });

    this.glowTexture = EffectsManager.createRadialTexture(false);
    this.ringTexture = EffectsManager.createRadialTexture(true);
  }

  /** Dodaje porcję cząsteczek poruszających się w zadanym kierunku. */
  emitBloodParticles(position: THREE.Vector3, direction: THREE.Vector3, count: number, speed: number, spread = .6, size = 1) {
    for (let index = 0; index < count && this.drops.length < 520; index++) {
      const mesh = new THREE.Mesh(this.dropGeometry, this.particleMaterial);
      const scale = (0.018 + this.randomBetween(0.035)) * size;
      mesh.scale.setScalar(scale);
      mesh.position.copy(position);
      this.scene.add(mesh);
      const velocity = new THREE.Vector3(
        direction.x + this.randomBetween(-spread, spread),
        direction.y + this.randomBetween(-spread, spread),
        direction.z + this.randomBetween(-spread, spread),
      ).normalize().multiplyScalar(speed * this.randomBetween(0.35, 1.2));
      this.drops.push({ m: mesh, v: velocity, s: scale, b: 1 });
    }
  }

  /** Dodaje świetlne drobiny używane przy kontakcie modeli. */
  emitImpactSparks(position: THREE.Vector3, count: number) {
    // Limit chroni płynność na telefonach podczas kilku trafień w krótkiej sekwencji.
    const available = Math.max(0, 620 - this.drops.length);
    for (let index = 0; index < Math.min(count, available); index++) {
      const mesh = new THREE.Mesh(this.dropGeometry, this.sparkMaterial);
      mesh.scale.setScalar(0.018);
      mesh.position.copy(position);
      this.scene.add(mesh);
      this.drops.push({
        m: mesh,
        v: new THREE.Vector3(this.randomBetween(-1, 1), this.randomBetween(-0.2, 1.3), this.randomBetween(-1, 1)).multiplyScalar(this.randomBetween(2, 5)),
        s: 0.018,
        b: 0,
        life: this.randomBetween(0.2, 0.45),
      });
    }
  }

  /** Tworzy płaski ślad na podłożu i opcjonalnie animuje jego powiększanie. */
  createGroundDecal(x: number, y: number, z: number, radius: number, growDuration?: number) {
    const mesh = new THREE.Mesh(this.decalGeometry, this.decalMaterial);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = this.randomBetween(6.3);
    mesh.position.set(x, y + 0.002 + (this.decalSequence++ % 12) * 0.0004, z);
    mesh.receiveShadow = true;
    mesh.userData.arena = this.arenaActive;
    const aspect = this.randomBetween(0.6, 1.4);
    mesh.scale.set(radius, radius * aspect, 1);
    this.scene.add(mesh);
    this.decals.push(mesh);

    if (growDuration) {
      mesh.scale.set(radius * 0.2, radius * 0.2 * aspect, 1);
      this.animation.tween(growDuration, progress => {
        const scale = 0.2 + 0.8 * progress;
        mesh.scale.set(radius * scale, radius * aspect * scale, 1);
      }, this.animation.easing.out);
    }

    if (this.decals.length > 380) {
      const oldest = this.decals.shift()!;
      this.scene.remove(oldest);
    }
  }

  /** Miękka tekstura świecącej kropki albo pierścienia, rysowana na canvasie. */
  static createRadialTexture(ring: boolean) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    if (ring) {
      gradient.addColorStop(0, 'rgba(255,255,255,0)');
      gradient.addColorStop(.62, 'rgba(255,255,255,0)');
      gradient.addColorStop(.8, 'rgba(255,255,255,1)');
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
    } else {
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(.35, 'rgba(255,255,255,.55)');
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(canvas);
  }

  /** Rozbłysk trafienia w 3D: błysk i rozszerzający się pierścień, zawsze zwrócone do kamery. */
  emitImpactBurst(position: THREE.Vector3, color = 0xffb45c, strength = 1) {
    const make = (map: THREE.Texture, opacity: number) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
      sprite.position.copy(position);
      this.scene.add(sprite);
      return sprite;
    };
    const glow = make(this.glowTexture, .55);
    const ring = make(this.ringTexture, .7);
    const remove = (sprite: THREE.Sprite) => { this.scene.remove(sprite); sprite.material.dispose(); };
    this.animation.tween(.18, k => { glow.scale.setScalar((.35 + k * .35) * strength); glow.material.opacity = .55 * (1 - k); }, this.animation.easing.out).then(() => remove(glow));
    this.animation.tween(.34, k => { ring.scale.setScalar((.2 + k * 1.1) * strength); ring.material.opacity = .7 * (1 - k); }, this.animation.easing.out).then(() => remove(ring));
  }

  /** Po pojedynku usuwa plamy, które powstały na podeście poza obszarem planszy. */
  removeOffBoardArenaDecals() {
    this.decals = this.decals.filter(decal => {
      const off = decal.userData.arena && (Math.abs(decal.position.x) > 4.5 || Math.abs(decal.position.z) > 4.5);
      if (off) this.scene.remove(decal);
      return !off;
    });
  }

  createGroundPool(position: THREE.Vector3, radius: number, growDuration = 2) {
    this.createGroundDecal(position.x, this.floorHeightAt(position.x, position.z), position.z, radius, growDuration);
  }

  /** Odłącza element modelu od rodzica i rejestruje go w symulacji fizyki. */
  detachAsDebris(object: THREE.Object3D, velocity: THREE.Vector3, angularVelocity: THREE.Vector3 | null, owner: unknown, radius = .13) {
    this.scene.attach(object);
    this.debris.push({ o: object, v: velocity, w: angularVelocity || new THREE.Vector3(), tag: owner, r: radius });
  }

  createParticleEmitter(object: THREE.Object3D, localPosition: THREE.Vector3, duration: number, rate: number, speed: number, owner: unknown) {
    this.emitters.push({ o: object, local: localPosition, dur: duration, rate, spd: speed, tag: owner, acc: 0 });
  }

  /** Usuwa obiekt ze sceny i zwalnia jego geometrie (materiały są współdzielone). */
  disposeObject(object: THREE.Object3D) {
    object.parent?.remove(object);
    object.traverse((child: any) => {
      if (child.geometry && child.geometry !== this.dropGeometry && !child.geometry.userData.shared) child.geometry.dispose();
    });
  }

  /** Czyści wszystkie efekty przed nową partią. */
  clearAll() {
    for (const piece of this.debris) this.disposeObject(piece.o);
    for (const drop of this.drops) this.scene.remove(drop.m);
    for (const decal of this.decals) this.scene.remove(decal);
    this.debris.length = this.drops.length = this.decals.length = this.emitters.length = 0;
    this.shakeAmount = 0;
  }

  addCameraShake(amount: number) { this.shakeAmount = Math.max(this.shakeAmount, amount); }

  /** Aktualizuje ruch cząsteczek, odłączonych modeli i aktywnych emiterów. */
  updateWorldPhysics(deltaTime: number, elapsedTime: number) {
    for (let index = this.drops.length - 1; index >= 0; index--) {
      const particle = this.drops[index];
      particle.v.y -= 9.8 * deltaTime;
      particle.m.position.addScaledVector(particle.v, deltaTime);
      if (particle.b) {
        const floor = this.floorHeightAt(particle.m.position.x, particle.m.position.z);
        if (particle.m.position.y <= floor) {
          this.createGroundDecal(particle.m.position.x, floor, particle.m.position.z, particle.s * this.randomBetween(1.6, 4.5));
          this.scene.remove(particle.m);
          this.drops.splice(index, 1);
        }
      } else {
        particle.life = (particle.life ?? 0) - deltaTime;
        particle.m.scale.setScalar(Math.max(.001, particle.s * particle.life * 3));
        if (particle.life <= 0) {
          this.scene.remove(particle.m);
          this.drops.splice(index, 1);
        }
      }
    }

    for (const piece of this.debris) {
      if (piece.sink) continue;
      piece.v.y -= 9.8 * deltaTime;
      piece.o.position.addScaledVector(piece.v, deltaTime);
      piece.o.rotation.x += piece.w.x * deltaTime;
      piece.o.rotation.y += piece.w.y * deltaTime;
      piece.o.rotation.z += piece.w.z * deltaTime;
      const floor = this.floorHeightAt(piece.o.position.x, piece.o.position.z) + piece.r;
      if (piece.o.position.y < floor) {
        piece.o.position.y = floor;
        if (piece.v.y < -1.5) {
          this.sound.thud(0.25);
          this.emitBloodParticles(piece.o.position, this.up, 4, 1.5, 0.9);
        }
        if (piece.v.y < 0) piece.v.y *= -0.28;
        piece.v.x *= 0.7;
        piece.v.z *= 0.7;
        piece.w.multiplyScalar(0.7);
      }
    }

    for (let index = this.emitters.length - 1; index >= 0; index--) {
      const emitter = this.emitters[index];
      emitter.dur -= deltaTime;
      if (emitter.dur <= 0 || !emitter.o.parent) {
        this.emitters.splice(index, 1);
        continue;
      }
      emitter.acc += deltaTime * emitter.rate;
      const position = emitter.o.localToWorld(emitter.local.clone());
      const direction = this.up.clone().transformDirection(emitter.o.matrixWorld);
      const pulse = 0.45 + 0.55 * Math.max(0, Math.sin(elapsedTime * 11));
      while (emitter.acc >= 1) {
        emitter.acc--;
        this.emitBloodParticles(position, direction, 1, emitter.spd * pulse, 0.22);
      }
    }
  }

  /** Wygasza emitery i usuwa elementy należące do zakończonego starcia. */
  removeFallenRemains(owner: THREE.Object3D) {
    const ownedDebris = this.debris.filter(piece => piece.tag === owner);
    ownedDebris.forEach(piece => { piece.sink = true; });
    this.emitters.forEach(emitter => {
      if (emitter.tag === owner) emitter.dur = Math.min(emitter.dur, 0.4);
    });
    const objects = [owner, ...ownedDebris.map(piece => piece.o)];
    const initialHeights = objects.map(object => object.position.y);
    return this.animation.tween(1.8, progress => {
      objects.forEach((object, index) => { object.position.y = initialHeights[index] - progress * 1.3; });
    }, this.animation.easing.in).then(() => {
      objects.forEach(object => this.disposeObject(object));
      ownedDebris.forEach(piece => this.debris.splice(this.debris.indexOf(piece), 1));
    });
  }
}
