import * as THREE from 'three';
import { Skin, type Duel, type Piece, type PieceType, type SkinContext } from '../Skin.ts';
import { CharacterFactory, playClip } from './CharacterFactory.js';
import { Dismemberment, keepCollapsed } from './Dismemberment.js';
import { HeroFinishers } from './finishers.js';

type Finisher = (A: Piece, V: Piece, dir: THREE.Vector3, side: THREE.Vector3) => Promise<void>;

/**
 * Bohaterowie: animowane postacie ze szkieletem (Quaternius „RPG Characters”, CC0).
 * Modele: public/skins/heroes/*.glb. Walka na klipach animacji, gore po kościach.
 */
export class HeroesSkin extends Skin {
  readonly id = 'heroes';
  readonly finishers: Record<PieceType, string> = { p: 'decap', n: 'smash', b: 'explode', r: 'pierce', q: 'judgment', k: 'dismember' };
  /**
   * block – atak zablokowany, counter – blok i kontra, dodge – przewrót w bok,
   * feint – szybki cios i odskok, clash – obaj tną jednocześnie.
   */
  readonly techniques = ['block', 'counter', 'dodge', 'feint', 'clash'] as const;

  private readonly characters: CharacterFactory;
  private readonly dismember: Dismemberment;
  private readonly fx: HeroFinishers;

  constructor(ctx: SkinContext, materials: Record<string, THREE.Material>) {
    super(ctx);
    this.characters = new CharacterFactory(materials);
    this.dismember = new Dismemberment({ scene: ctx.scene, goreMaterial: materials.gore });
    this.fx = new HeroFinishers({
      effects: ctx.effects, dismember: this.dismember, sound: ctx.sound, flash: ctx.flash, shake: ctx.shake,
      tween: ctx.tween, wait: ctx.wait, ease: ctx.ease, scene: ctx.scene, materials,
    });
  }

  // CharacterFactory jest jeszcze w JS — typy z inferencji są zbyt wąskie.
  load(onProgress: (progress: number) => void): Promise<void> { return (this.characters as any).load(onProgress); }

  createPiece(code: string): Piece {
    const piece = this.characters.createPiece(code) as unknown as Piece;
    piece.userData.headAnchor = piece.userData.bones.Head || piece;
    this.pieces.add(piece);
    return piece;
  }

  update(delta: number) {
    for (const piece of this.pieces) {
      piece.userData.mixer.update(delta);
      if (piece.userData.collapsed.length) keepCollapsed(piece);
    }
  }

  async travel(piece: Piece, to: THREE.Vector3, jump: boolean) {
    const dist = piece.position.distanceTo(to);
    await this.ctx.faceTowards(piece, to, .15);
    const run = dist > 2.5;
    playClip(piece, jump ? 'Roll' : run ? 'Run' : 'Walk', { fade: .12, timeScale: jump ? .9 : 1 });
    await this.ctx.moveObject(piece, to, (jump ? .5 : run ? .16 : .3) + dist * (run ? .18 : .32), jump);
    playClip(piece, 'Idle', { fade: .2 });
  }

  /** Atakujący wbiega na arenę, obrońca czeka w postawie bojowej. */
  async enterArena(A: Piece, V: Piece, { midpoint, dir }: Duel) {
    const { tween, wait, ease, sound } = this.ctx;
    const gap = .55;
    this.setPedestal(A, false);
    this.setPedestal(V, false);
    A.position.copy(midpoint).addScaledVector(dir, -gap - 1.4).setY(0);
    V.position.copy(midpoint).addScaledVector(dir, gap).setY(0);
    A.rotation.y = Math.atan2(dir.x, dir.z);
    V.rotation.y = Math.atan2(-dir.x, -dir.z);
    this.stance(V);
    playClip(A, 'Run', { fade: .1 });
    const from = A.position.clone(), to = midpoint.clone().addScaledVector(dir, -gap);
    let lastStep = -1;
    await tween(.55, k => {
      A.position.lerpVectors(from, to, k);
      const n = Math.floor(k * 5);
      if (n !== lastStep) { lastStep = n; sound.step(); }
    }, ease.lin);
    this.stance(A);
    await wait(.35);
  }

  async playTechnique(name: string, A: Piece, V: Piece) {
    if (name === 'block') return this.strike(A, V, 'block', 0);
    if (name === 'counter') { await this.strike(A, V, 'block', 1); return this.strike(V, A, 'block', 0); }
    if (name === 'dodge') { await this.strike(A, V, 'dodge', 1); return this.strike(V, A, 'graze', 0); }
    if (name === 'feint') return this.strike(A, V, 'graze', 1);
    // clash: obaj tną jednocześnie, ostrza zderzają się w połowie drogi.
    const { wait, sound, impact } = this.ctx;
    const clipA = A.userData.attackClips[0], clipV = V.userData.attackClips[0];
    playClip(A, clipA, { once: true, fade: .08 });
    playClip(V, clipV, { once: true, fade: .08 });
    sound.whoosh(1.2);
    await wait(Math.min(this.clipLength(A, clipA), this.clipLength(V, clipV)) * .5);
    impact(A.position.clone().lerp(V.position, .5).setY(.75), 0xffb34d, 1.3);
    this.knockback(A, V, .14);
    this.knockback(V, A, .14);
    await wait(.45);
    this.stance(A); this.stance(V);
    await wait(.15);
  }

  finalStrike(A: Piece, V: Piece) { return this.strike(A, V, 'hit', 0); }

  execute(kind: string, A: Piece, V: Piece, { dir, side }: Duel): Promise<void> {
    return (this.fx.finishers as Record<string, Finisher>)[kind](A, V, dir, side);
  }

  leaveArena(A: Piece) {
    A.scale.setScalar(1);
    this.setPedestal(A, true);
    playClip(A, 'Idle', { fade: .2 });
  }

  finishKing(king: Piece) { return this.fx.finishKing(king); }

  // ===== Pomocnicze =====

  private stance(piece: Piece) { playClip(piece, 'Idle_Attacking', { fade: .2 }); }
  private clipLength(piece: Piece, name: string): number { return piece.userData.actions[name]?.getClip().duration ?? .7; }
  private torso(piece: Piece) { return (piece.userData.bones.Torso || piece.userData.model).getWorldPosition(new THREE.Vector3()); }

  /** Na czas walki figura schodzi z cokołu (stoi na podeście areny). */
  private setPedestal(piece: Piece, on: boolean) {
    const u = piece.userData;
    u.pedestal.visible = on;
    u.rig.position.y = on ? 0 : -u.pedestalHeight;
  }

  /** Przewrót w bok (klip „Roll”) i powrót na miejsce. */
  private dodge(defender: Piece, attacker: Piece) {
    const forward = this.towards(attacker, defender);
    const side = new THREE.Vector3(-forward.z, 0, forward.x).multiplyScalar(Math.random() < .5 ? 1 : -1);
    const p0 = defender.position.clone();
    const angle = defender.rotation.y;
    defender.rotation.y = Math.atan2(side.x, side.z);
    playClip(defender, 'Roll', { once: true, timeScale: 1.4, fade: .05 });
    this.ctx.sound.whoosh(.6);
    return this.ctx.tween(.7, k => {
      defender.position.copy(p0).addScaledVector(side, Math.sin(k * Math.PI) * .55);
      if (k > .55) defender.rotation.y = angle;
    }, this.ctx.ease.io);
  }

  /**
   * Jeden cios z klipu postaci. outcome: block | hit | dodge | graze.
   * Kontakt w połowie klipu; potem obie postacie wracają do postawy bojowej.
   */
  private async strike(attacker: Piece, defender: Piece, outcome: 'block' | 'hit' | 'dodge' | 'graze', clipIndex = 0) {
    const { wait, sound: S, effects, impact, shake, clock } = this.ctx;
    const a = attacker.userData;
    const clip = a.attackClips[clipIndex % a.attackClips.length];
    const length = this.clipLength(attacker, clip);
    playClip(attacker, clip, { once: true, fade: .08 });
    S.whoosh(1.1);
    const dodging = outcome === 'dodge' ? wait(length * .15).then(() => this.dodge(defender, attacker)) : null;
    await wait(length * .5);
    if (outcome === 'block') {
      playClip(defender, 'RecieveHit_Attacking', { once: true, fade: .05 });
      impact(a.tip.getWorldPosition(new THREE.Vector3()), 0xffd27a, .8);
      this.knockback(defender, attacker, .12);
    } else if (outcome === 'hit' || outcome === 'graze') {
      playClip(defender, 'RecieveHit', { once: true, fade: .05 });
      effects.emitBloodParticles(this.torso(defender), this.towards(attacker, defender).setY(.5), outcome === 'hit' ? 30 : 14, 3.2, .5);
      S.thud(.7); S.splat(.6); S.grunt(defender.userData.w); shake(.15); clock.hitStop(90);
      this.knockback(defender, attacker, outcome === 'hit' ? .18 : .1);
      if (outcome === 'hit') effects.createGroundPool(defender.position, .35, 1.5);
    } else {
      S.whoosh(.9);
    }
    await wait(length * .5);
    if (dodging) await dodging;
    this.stance(attacker);
    this.stance(defender);
    await wait(.12);
  }
}
