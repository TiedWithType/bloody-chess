import * as THREE from 'three';
import type { AnimationManager } from '../animation/AnimationManager.ts';
import type { SoundEngine } from '../audio/SoundEngine.ts';

/**
 * Zarządza krótkotrwałymi efektami świata: cząsteczkami, śladami na podłożu,
 * odłączonymi elementami modeli oraz ich prostą fizyką.
 */
/** Kropla krwi (b = 1) albo iskra (b = 0, z czasem życia). */
interface Drop { p: THREE.Vector3; v: THREE.Vector3; s: number; b: number; life?: number }
/** Plama na podłożu; grow 0–1 rośnie przy kałużach. */
interface Decal { x: number; y: number; z: number; angle: number; sx: number; sy: number; grow: number; arena: boolean }

const MAX_BLOOD = 560;
const MAX_SPARKS = 240;
const MAX_DECALS = 400;
const scratch = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), s: new THREE.Vector3() };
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
  private decals: Decal[] = [];
  /** Wszystkie krople, iskry i plamy rysowane są instancjami — po jednym wywołaniu rysowania na rodzaj. */
  private readonly bloodMesh: THREE.InstancedMesh;
  private readonly sparkMesh: THREE.InstancedMesh;
  /** plamy na planszy (chowane w czasie pojedynku razem z planszą) i na podeście areny */
  private readonly boardDecals: THREE.InstancedMesh;
  private readonly arenaDecals: THREE.InstancedMesh;
  private decalsDirty = false;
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

    const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number) => {
      const mesh = new THREE.InstancedMesh(geometry, material, capacity);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.userData.keepInCombat = true;
      scene.add(mesh);
      return mesh;
    };
    this.bloodMesh = instanced(this.dropGeometry, this.particleMaterial, MAX_BLOOD);
    this.bloodMesh.castShadow = true;
    this.sparkMesh = instanced(this.dropGeometry, this.sparkMaterial, MAX_SPARKS);
    this.boardDecals = instanced(this.decalGeometry, this.decalMaterial, MAX_DECALS);
    this.boardDecals.userData.keepInCombat = false;
    this.arenaDecals = instanced(this.decalGeometry, this.decalMaterial, MAX_DECALS);
    this.boardDecals.receiveShadow = this.arenaDecals.receiveShadow = true;

    this.glowTexture = EffectsManager.createRadialTexture(false);
    this.ringTexture = EffectsManager.createRadialTexture(true);
  }

  /** Dodaje porcję kropli krwi lecących w zadanym kierunku. */
  emitBloodParticles(position: THREE.Vector3, direction: THREE.Vector3, count: number, speed: number, spread = .6, size = 1) {
    let blood = this.drops.reduce((n, d) => n + d.b, 0);
    for (let index = 0; index < count && blood < MAX_BLOOD; index++, blood++) {
      const velocity = new THREE.Vector3(
        direction.x + this.randomBetween(-spread, spread),
        direction.y + this.randomBetween(-spread, spread),
        direction.z + this.randomBetween(-spread, spread),
      ).normalize().multiplyScalar(speed * this.randomBetween(.35, 1.2));
      this.drops.push({ p: position.clone(), v: velocity, s: (.018 + this.randomBetween(.035)) * size, b: 1 });
    }
  }

  /** Iskry przy kontakcie broni. */
  emitImpactSparks(position: THREE.Vector3, count: number) {
    // Limit chroni płynność na telefonach podczas kilku trafień w krótkiej sekwencji.
    const available = MAX_SPARKS - this.drops.filter(d => !d.b).length;
    for (let index = 0; index < Math.min(count, available); index++) {
      this.drops.push({
        p: position.clone(),
        v: new THREE.Vector3(this.randomBetween(-1, 1), this.randomBetween(-.2, 1.3), this.randomBetween(-1, 1)).multiplyScalar(this.randomBetween(2, 5)),
        s: .018,
        b: 0,
        life: this.randomBetween(.2, .45),
      });
    }
  }

  /** Płaski ślad na podłożu, opcjonalnie powiększający się (kałuża). */
  createGroundDecal(x: number, y: number, z: number, radius: number, growDuration?: number) {
    const aspect = this.randomBetween(.6, 1.4);
    const decal: Decal = {
      x, y: y + .002 + (this.decalSequence++ % 12) * .0004, z,
      angle: this.randomBetween(6.3), sx: radius, sy: radius * aspect, grow: growDuration ? .2 : 1, arena: this.arenaActive,
    };
    this.decals.push(decal);
    if (this.decals.length > MAX_DECALS) this.decals.shift();
    this.decalsDirty = true;
    if (growDuration) {
      this.animation.tween(growDuration, progress => {
        decal.grow = .2 + .8 * progress;
        this.decalsDirty = true;
      }, this.animation.easing.out);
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
    this.decals = this.decals.filter(decal => !(decal.arena && (Math.abs(decal.x) > 4.5 || Math.abs(decal.z) > 4.5)));
    // Krew z areny, która spadła na pola planszy, zostaje na planszy do końca partii.
    this.decals.forEach(decal => { decal.arena = false; });
    this.decalsDirty = true;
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
    this.decalsDirty = true;
    this.debris.length = this.drops.length = this.decals.length = this.emitters.length = 0;
    this.shakeAmount = 0;
  }

  addCameraShake(amount: number) { this.shakeAmount = Math.max(this.shakeAmount, amount); }

  /** Aktualizuje ruch cząsteczek, odłączonych modeli i aktywnych emiterów. */
  updateWorldPhysics(deltaTime: number, elapsedTime: number) {
    let blood = 0, sparks = 0;
    for (let index = this.drops.length - 1; index >= 0; index--) {
      const particle = this.drops[index];
      particle.v.y -= 9.8 * deltaTime;
      particle.p.addScaledVector(particle.v, deltaTime);
      if (particle.b) {
        const floor = this.floorHeightAt(particle.p.x, particle.p.z);
        if (particle.p.y <= floor) {
          this.createGroundDecal(particle.p.x, floor, particle.p.z, particle.s * this.randomBetween(1.6, 4.5));
          this.drops.splice(index, 1);
          continue;
        }
        // Kropla wydłuża się w locie (rozmycie ruchu bez kosztu).
        const stretch = 1 + Math.min(2.5, particle.v.length() * .12);
        scratch.q.setFromUnitVectors(this.up, scratch.s.copy(particle.v).normalize());
        this.bloodMesh.setMatrixAt(blood++, scratch.m.compose(particle.p, scratch.q, scratch.s.set(particle.s, particle.s * stretch, particle.s)));
      } else {
        particle.life = (particle.life ?? 0) - deltaTime;
        if (particle.life <= 0) {
          this.drops.splice(index, 1);
          continue;
        }
        const size = Math.max(.001, particle.s * particle.life * 3);
        this.sparkMesh.setMatrixAt(sparks++, scratch.m.compose(particle.p, scratch.q.identity(), scratch.s.setScalar(size)));
      }
    }
    this.bloodMesh.count = blood;
    this.sparkMesh.count = sparks;
    this.bloodMesh.instanceMatrix.needsUpdate = this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (this.decalsDirty) this.writeDecals();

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

  private writeDecals() {
    this.decalsDirty = false;
    const scale = new THREE.Vector3();
    let board = 0, arena = 0;
    for (const d of this.decals) {
      scratch.q.setFromEuler(scratch.e.set(-Math.PI / 2, 0, d.angle));
      scratch.m.compose(scratch.s.set(d.x, d.y, d.z), scratch.q, scale.set(d.sx * d.grow, d.sy * d.grow, 1));
      if (d.arena) this.arenaDecals.setMatrixAt(arena++, scratch.m);
      else this.boardDecals.setMatrixAt(board++, scratch.m);
    }
    this.boardDecals.count = board;
    this.arenaDecals.count = arena;
    this.boardDecals.instanceMatrix.needsUpdate = this.arenaDecals.instanceMatrix.needsUpdate = true;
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
