import * as THREE from 'three';
import { Skin, type CameraBounds, type Duel, type PieceType, type SkinContext } from '../Skin.ts';
import type { SharedMaterials } from '../../scene/SceneManager.ts';
import { PieceFactory, CARRY_ANGLE, type LegacyPiece } from './PieceFactory.ts';
import { LegacyFinishers } from './finishers.ts';
import { StaticPieces } from './StaticPieces.ts';


/**
 * Legacy: pierwsze modele figur (budowane z brył w kodzie) i walka na obrotach części ciała.
 * Nie potrzebuje żadnych plików — wczytuje się natychmiast.
 */
export class LegacySkin extends Skin<LegacyPiece> {
  readonly id = 'legacy';
  readonly finishers: Record<PieceType, string> = { p: 'decap', n: 'bisect', r: 'smash', b: 'explode', q: 'dismember', k: 'smash' };
  readonly techniques = ['wideSlash', 'quickThrust', 'spinningCut', 'pommelStrike', 'shoulderRush'] as const;

  private readonly factory: PieceFactory;
  private readonly fx: LegacyFinishers;
  /** walczący: lekko sprężynują i kołyszą tułowiem */
  private readonly fighters = new Set<LegacyPiece>();
  /** stojące figury jako instancje wypieczonych brył (patrz StaticPieces) */
  private readonly statics: StaticPieces;

  constructor(ctx: SkinContext, shared: SharedMaterials) {
    super(ctx);
    const materials = { ...shared, ...createLegacyMaterials() };
    this.factory = new PieceFactory(materials);
    this.statics = new StaticPieces(ctx.scene, code => this.factory.createPiece(code));
    const { effects } = ctx;
    this.fx = new LegacyFinishers({
      THREE, V3: THREE.Vector3, randomBetween: ctx.random,
      animateProperty: ctx.animateProperty, animateOverTime: ctx.tween, waitForAnimation: ctx.wait,
      ease: ctx.ease, S: ctx.sound, up: new THREE.Vector3(0, 1, 0), shake: ctx.shake, flash: ctx.flash,
      G: { box: (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d) }, M: materials, scene: ctx.scene,
      detachAsDebris: effects.detachAsDebris.bind(effects),
      emitBloodParticles: effects.emitBloodParticles.bind(effects),
      createParticleEmitter: effects.createParticleEmitter.bind(effects),
      createGroundPool: effects.createGroundPool.bind(effects),
      emitImpactSparks: effects.emitImpactSparks.bind(effects),
      emitImpactBurst: effects.emitImpactBurst.bind(effects),
      restoreFighterPose: (piece: LegacyPiece, duration: number) => this.restorePose(piece, duration),
    });
  }

  createPiece(code: string): LegacyPiece {
    const piece = this.factory.createPiece(code);
    this.pieces.add(piece);
    this.statics.sleep(piece);
    return piece;
  }

  release(piece: LegacyPiece) {
    super.release(piece);
    this.fighters.delete(piece);
    this.statics.forget(piece);
  }

  update(_delta: number, time: number) {
    this.statics.sync();
    for (const piece of this.fighters) {
      const u = piece.userData, phase = u.w ? 0 : 1.7;
      u.rig.position.y = Math.abs(Math.sin(time * 5 + phase)) * .025;
      u.upper.rotation.z = Math.sin(time * 2.6 + phase) * .05;
      u.arm2.rotation.z = Math.sin(time * 3.1 + phase) * .08;
    }
  }

  async travel(piece: LegacyPiece, to: THREE.Vector3, jump: boolean) {
    const dist = piece.position.distanceTo(to);
    this.statics.wake(piece);
    await this.ctx.faceTowards(piece, to, .15);
    await this.ctx.moveObject(piece, to, .22 + dist * .17, jump);
    // Po dojściu figura znów stoi — wraca do tańszej, wypieczonej postaci.
    if (!this.fighters.has(piece)) this.statics.sleep(piece);
  }

  arrange(A: LegacyPiece, V: LegacyPiece, { midpoint, dir }: Duel) {
    this.statics.wake(A);
    this.statics.wake(V);
    A.position.copy(midpoint).addScaledVector(dir, -.62).setY(0);
    V.position.copy(midpoint).addScaledVector(dir, .62).setY(0);
  }

  async enterArena(A: LegacyPiece, V: LegacyPiece) {
    await Promise.all([
      this.ctx.faceTowards(A, V.position, .2), this.ctx.faceTowards(V, A.position, .2),
      this.drawWeapon(A, true), this.drawWeapon(V, true),
    ]);
    this.fighters.add(A);
    this.fighters.add(V);
    await this.ctx.wait(.72);
  }

  cameraBounds(A: LegacyPiece, V: LegacyPiece): CameraBounds {
    const size = new THREE.Box3().setFromObject(A).union(new THREE.Box3().setFromObject(V)).getSize(new THREE.Vector3());
    return { width: Math.max(size.x, size.z) + .3, height: size.y + .2 };
  }

  /** Najpierw dwa zablokowane ciosy (atak i odpowiedź), potem losowe techniki. */
  pickTechniques(A?: LegacyPiece, V?: LegacyPiece, random = Math.random) { return ['opening', ...super.pickTechniques(A, V, random)]; }

  async playTechnique(name: string, A: LegacyPiece, V: LegacyPiece) {
    if (name === 'opening') {
      this.ctx.sound.grunt(A.userData.w);
      await this.strike(A, V, true);
      return this.strike(V, A, true);
    }
    const { wait, sound, impact } = this.ctx;
    await wait(.2);
    const forward = this.towards(A, V);
    const hit = A.position.clone().lerp(V.position, .56).setY(.72);
    // Co czwarty cios obrońca próbuje uniku i od razu kontruje.
    const dodging = name !== 'spinningCut' && Math.random() < .25;
    const dodgeMove = dodging ? wait(.05).then(() => this.dodge(V, A)) : null;
    sound.whoosh(name === 'shoulderRush' ? .72 : 1.15);
    const contact = async (color: number, strength: number, knock: number) => {
      if (dodging) { sound.whoosh(.9); return; }
      impact(hit, color, strength);
      await Promise.all([this.knockback(V, A, knock, .22), this.ctx.animateProperty(V.rotation, 'z', (Math.random() - .5) * .3, .12)]);
    };
    await this.moves[name](A.userData, A, contact, forward);
    if (dodgeMove) await dodgeMove;
    await this.restorePose(A, .14);
    await Promise.all([this.ctx.animateProperty(V.rotation, 'x', 0, .14), this.ctx.animateProperty(V.rotation, 'z', 0, .14)]);
    if (dodging) await this.strike(V, A, true);
  }

  finalStrike(A: LegacyPiece, V: LegacyPiece) { return this.strike(A, V, false); }

  execute(kind: string, A: LegacyPiece, V: LegacyPiece, { dir, side }: Duel): Promise<void> {
    this.fighters.delete(V);
    this.resetStance(V);
    return this.fx.finishers[kind](A, V, dir, side);
  }

  leaveArena(A: LegacyPiece) {
    this.fighters.delete(A);
    this.resetStance(A);
    this.restorePose(A, .2);
    this.drawWeapon(A, false);
  }

  finishKing(king: LegacyPiece) {
    this.statics.wake(king);
    return this.fx.finishKing(king);
  }

  // ===== Ruchy części ciała =====

  private restorePose(piece: LegacyPiece, duration = .2) {
    const u = piece.userData, set = this.ctx.animateProperty;
    return Promise.all([
      set(u.arm.rotation, 'x', -.35, duration), set(u.arm2.rotation, 'x', -.3, duration),
      set(u.upper.rotation, 'y', 0, duration), set(piece.rotation, 'x', 0, duration), set(piece.rotation, 'z', 0, duration),
    ]);
  }
  private resetStance(piece: LegacyPiece) {
    const u = piece.userData;
    u.rig.position.y = 0;
    u.upper.rotation.z = 0;
    u.arm2.rotation.z = 0;
  }
  private drawWeapon(piece: LegacyPiece, drawn: boolean, duration = .25) {
    return this.ctx.animateProperty(piece.userData.wpn.rotation, 'x', drawn ? 0 : CARRY_ANGLE, duration);
  }
  private hasShield(piece: LegacyPiece) { return !!piece.userData.arm2.getObjectByName('shield'); }

  /** Krótki krok do przodu (dist > 0) albo w tył. */
  private step(piece: LegacyPiece, direction: THREE.Vector3, dist: number, duration = .14) {
    const origin = piece.position.clone();
    this.ctx.sound.step();
    return this.ctx.tween(duration, k => piece.position.copy(origin).addScaledVector(direction, dist * k), this.ctx.ease.out);
  }

  /** Unik w bok i powrót; obrońca odchyla też tułów. */
  private dodge(defender: LegacyPiece, attacker: LegacyPiece) {
    const forward = this.towards(attacker, defender);
    const side = new THREE.Vector3(-forward.z, 0, forward.x).multiplyScalar(Math.random() < .5 ? 1 : -1);
    const p0 = defender.position.clone();
    this.ctx.sound.whoosh(.6);
    return this.ctx.tween(.34, k => {
      const s = Math.sin(k * Math.PI);
      defender.position.copy(p0).addScaledVector(side, .34 * s).addScaledVector(forward, .12 * s);
      defender.rotation.z = side.x * .25 * s;
    }, this.ctx.ease.io);
  }

  private async strike(attacker: LegacyPiece, defender: LegacyPiece, blocked: boolean) {
    const { animateProperty: set, sound: S, effects, impact, shake, clock, ease } = this.ctx;
    const a = attacker.userData, d = defender.userData;
    const forward = this.towards(attacker, defender);
    if (blocked) {
      if (this.hasShield(defender)) set(d.arm2.rotation, 'x', -1.45, .15);
      else set(d.arm.rotation, 'x', -2.1, .15);
      set(d.upper.rotation, 'y', -.4, .15);
    }
    await Promise.all([set(a.arm.rotation, 'x', -3.5, .22, ease.out), set(a.upper.rotation, 'y', .4, .22), this.step(attacker, forward, .12, .22)]);
    S.whoosh();
    await Promise.all([set(a.arm.rotation, 'x', -1.5, .1, ease.in), set(a.upper.rotation, 'y', -.25, .1)]);
    const hit = attacker.position.clone().lerp(defender.position, .55).setY(.72);
    if (blocked) {
      impact(hit, 0xffd27a, .8);
      await Promise.all([set(a.arm.rotation, 'x', -2.3, .12), this.knockback(defender, attacker, .12, .22), this.step(attacker, forward, -.12, .2)]);
    } else {
      effects.emitBloodParticles(hit, forward.clone().setY(.5), 30, 3.2, .5);
      S.thud(.7); S.splat(.6); S.grunt(d.w); shake(.15); clock.hitStop(90);
      await Promise.all([
        this.knockback(defender, attacker, .16, .22), set(defender.rotation, 'x', -.22, .2),
        set(d.arm.rotation, 'x', -.1, .25), set(d.head.rotation, 'x', -.45, .12), this.step(attacker, forward, -.12, .22),
      ]);
      set(d.head.rotation, 'x', 0, .3);
      effects.createGroundPool(defender.position, .35, 1.5);
    }
    await Promise.all([
      set(a.arm.rotation, 'x', -.35, .18), set(a.upper.rotation, 'y', 0, .18),
      set(d.arm.rotation, 'x', -.35, .18), set(d.arm2.rotation, 'x', -.3, .18), set(d.upper.rotation, 'y', 0, .18),
    ]);
  }

  /** Techniki ciosów; `contact()` wywołują w chwili kontaktu ostrza z celem. */
  private readonly moves: Record<string, (a: any, attacker: LegacyPiece, contact: (c: number, s: number, k: number) => Promise<void>, forward: THREE.Vector3) => Promise<void>> = {
    wideSlash: async (a, _attacker, contact) => {
      const set = this.ctx.animateProperty, ease = this.ctx.ease;
      await Promise.all([set(a.arm.rotation, 'x', -2.85, .16, ease.out), set(a.upper.rotation, 'y', .95, .18)]);
      await Promise.all([set(a.arm.rotation, 'x', -1.25, .09, ease.in), set(a.upper.rotation, 'y', -.72, .09, ease.in)]);
      await contact(0xffb34d, 1.25, .19);
    },
    quickThrust: async (a, attacker, contact, forward) => {
      const set = this.ctx.animateProperty, ease = this.ctx.ease;
      await set(a.arm.rotation, 'x', -2.95, .13, ease.out);
      await Promise.all([set(a.arm.rotation, 'x', -1.4, .075, ease.in), this.step(attacker, forward, .18, .075)]);
      await contact(0xffe6a1, .9, .13);
      await this.step(attacker, forward, -.18, .15);
    },
    spinningCut: async (a, attacker, contact) => {
      const start = attacker.rotation.y;
      await this.ctx.tween(.28, k => {
        attacker.rotation.y = start + Math.PI * 2 * k;
        a.arm.rotation.x = -.9 - Math.sin(k * Math.PI) * 2;
        a.upper.rotation.y = Math.sin(k * Math.PI * 2) * .8;
      }, this.ctx.ease.io);
      attacker.rotation.y = start;
      await contact(0xff8a42, 1.35, .22);
    },
    pommelStrike: async (a, attacker, contact, forward) => {
      const set = this.ctx.animateProperty, ease = this.ctx.ease;
      await Promise.all([set(a.arm.rotation, 'x', -1.8, .12), set(a.upper.rotation, 'y', .3, .12)]);
      await Promise.all([set(a.upper.rotation, 'y', -.25, .07, ease.in), this.step(attacker, forward, .1, .07)]);
      await contact(0xffdf8a, .85, .1);
      await this.step(attacker, forward, -.1, .15);
    },
    shoulderRush: async (_a, attacker, contact, forward) => {
      const set = this.ctx.animateProperty;
      await set(attacker.rotation, 'x', .18, .1);
      await this.step(attacker, forward, .24, .16);
      await contact(0xff6a36, 1.4, .25);
      await Promise.all([this.step(attacker, forward, -.24, .2), set(attacker.rotation, 'x', 0, .2)]);
    },
  };
}

/** Materiały pierwszych modeli (stal, czerń, tkanina, oczy) — tylko dla tej skórki. */
function createLegacyMaterials() {
  return {
    w: new THREE.MeshStandardMaterial({ color: 0xe9e0cc, roughness: .45, metalness: .05 }),
    b: new THREE.MeshStandardMaterial({ color: 0x24252c, roughness: .32, metalness: .45 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xc0c4cc, roughness: .24, metalness: .92, envMapIntensity: 1.15 }),
    blackSteel: new THREE.MeshStandardMaterial({ color: 0x171a22, roughness: .28, metalness: .88, envMapIntensity: 1.25 }),
    cloth: new THREE.MeshStandardMaterial({ color: 0x35090d, roughness: .92, metalness: .02, side: THREE.DoubleSide }),
    wood: new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: .8 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: .3, metalness: .9 }),
    mane: new THREE.MeshStandardMaterial({ color: 0x7a1010, roughness: .7 }),
    orb: new THREE.MeshStandardMaterial({ color: 0xff321e, emissive: 0x9e0714, emissiveIntensity: 1.25, roughness: .22, metalness: .25 }),
    eyeW: new THREE.MeshBasicMaterial({ color: 0xffb18a }),
    eyeB: new THREE.MeshBasicMaterial({ color: 0xff2418 }),
    gore: new THREE.MeshStandardMaterial({ color: 0x65070d, roughness: .3, metalness: .24, emissive: 0x240004, emissiveIntensity: .18 }),
  };
}
