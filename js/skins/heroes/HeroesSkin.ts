import * as THREE from 'three';
import { Skin, type Duel, type Piece, type PieceType, type SkinContext } from '../Skin.ts';
import { CharacterFactory, playClip } from './CharacterFactory.js';
import { Dismemberment, keepCollapsed } from './Dismemberment.js';
import { HeroFinishers, createArrow } from './finishers.js';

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
  private readonly materials: Record<string, THREE.Material>;
  /** łuczniczka i czarodziej strzelają z dystansu i atakują z zaskoczenia */
  private ranged(piece: Piece) { return piece.userData.style !== 'melee'; }

  constructor(ctx: SkinContext, materials: Record<string, THREE.Material>) {
    super(ctx);
    this.characters = new CharacterFactory(materials);
    this.dismember = new Dismemberment({ scene: ctx.scene, goreMaterial: materials.gore });
    this.fx = new HeroFinishers({
      effects: ctx.effects, dismember: this.dismember, sound: ctx.sound, flash: ctx.flash, shake: ctx.shake,
      tween: ctx.tween, wait: ctx.wait, ease: ctx.ease, scene: ctx.scene, materials, hitStop: (ms: number) => ctx.clock.hitStop(ms),
    });
    this.materials = materials;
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

  /**
   * Wręcz: obaj stoją blisko, atakujący zaraz wbiegnie. Strzelec: stoi daleko, a ofiara
   * stoi bokiem w spoczynku — niczego się nie spodziewa.
   */
  arrange(A: Piece, V: Piece, { midpoint, dir }: Duel) {
    this.setPedestal(A, false);
    this.setPedestal(V, false);
    const ranged = this.ranged(A);
    A.position.copy(midpoint).addScaledVector(dir, ranged ? -1.3 : -.55).setY(0);
    V.position.copy(midpoint).addScaledVector(dir, ranged ? 1.1 : .55).setY(0);
    A.rotation.y = Math.atan2(dir.x, dir.z);
    V.rotation.y = ranged ? Math.atan2(dir.z, -dir.x) : Math.atan2(-dir.x, -dir.z);
    if (ranged) { playClip(V, 'Idle', { fade: .1 }); playClip(A, 'Idle', { fade: .1 }); } else this.stance(V);
  }

  cameraBounds(A: Piece) { return this.ranged(A) ? { width: 3.1, height: 1.35 } : { width: 1.55, height: 1.25 }; }

  async enterArena(A: Piece, V: Piece, { dir }: Duel) {
    const { tween, wait, ease, sound } = this.ctx;
    if (this.ranged(A)) {
      // Strzelec wyłania się z cienia: bez kroków, bez okrzyku.
      A.scale.setScalar(.001);
      await tween(.25, k => A.scale.setScalar(Math.max(.001, k)), ease.out);
      await wait(.3);
      return;
    }
    // Atakujący wbiega na arenę, obrońca czeka w postawie bojowej.
    const to = A.position.clone(), from = to.clone().addScaledVector(dir, -1.4);
    A.position.copy(from);
    playClip(A, 'Run', { fade: .1 });
    let lastStep = -1;
    await tween(.55, k => {
      A.position.lerpVectors(from, to, k);
      const n = Math.floor(k * 5);
      if (n !== lastStep) { lastStep = n; sound.step(); }
    }, ease.lin);
    this.stance(A);
    await wait(.35);
  }

  /** Strzelec atakuje z zaskoczenia — bez wymiany ciosów. */
  pickTechniques(A?: Piece, V?: Piece, random = Math.random) {
    return A && this.ranged(A) ? [] : super.pickTechniques(A, V, random);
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

  /** Wręcz: rozstrzygający cios. Strzelec: cisza przed strzałem — napina łuk albo skupia zaklęcie. */
  async finalStrike(A: Piece, V: Piece) {
    if (!this.ranged(A)) return this.strike(A, V, 'hit', 0);
    const { wait, sound, effects } = this.ctx;
    if (A.userData.style === 'bow') {
      playClip(A, 'Bow_Attack_Draw', { once: true, fade: .1 });
      sound.select();
      await wait(.9);
    } else {
      playClip(A, 'Spell1', { once: true, fade: .1, timeScale: .8 });
      sound.magic();
      const hand = A.userData.tip;
      for (let i = 0; i < 6; i++) {
        effects.emitImpactSparks(hand.getWorldPosition(new THREE.Vector3()), 4);
        await wait(.1);
      }
    }
    void V;
  }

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

  /**
   * Lot strzały albo pocisku magii do tułowia obrońcy. Strzała trafiająca utkwi w ciele;
   * zablokowana albo chybiona znika.
   */
  private async projectile(attacker: Piece, defender: Piece, outcome: string) {
    const { scene, tween, ease } = this.ctx;
    const bow = attacker.userData.style === 'bow';
    const from = attacker.userData.tip.getWorldPosition(new THREE.Vector3());
    const target = this.torso(defender);
    if (outcome === 'dodge') target.add(this.towards(attacker, defender).multiplyScalar(1.5));
    const missile: THREE.Object3D = bow ? createArrow(this.materials) : this.createBolt();
    scene.add(missile);
    missile.position.copy(from);
    missile.lookAt(target);
    this.ctx.sound.whoosh(bow ? 1.7 : .9);
    await tween(bow ? .1 : .18, k => missile.position.lerpVectors(from, target, k), ease.lin);
    const sticks = bow && (outcome === 'hit' || outcome === 'graze');
    if (sticks) (defender.userData.bones.Torso || defender).attach(missile);
    else {
      scene.remove(missile);
      missile.traverse((o: any) => { o.geometry?.dispose(); if (!bow) o.material?.dispose(); });
    }
  }

  /** Kula magii — jaśniejsza niż biel, więc łapie poświatę. */
  private createBolt() {
    const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9a6bff).multiplyScalar(5) });
    return new THREE.Mesh(new THREE.SphereGeometry(.07, 12, 8), material);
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
    const ranged = this.ranged(attacker);
    playClip(attacker, clip, { once: true, fade: .08, timeScale: ranged ? 1.4 : 1 });
    S.whoosh(1.1);
    const dodging = outcome === 'dodge' ? wait(length * .15).then(() => this.dodge(defender, attacker)) : null;
    if (ranged) {
      // Strzała albo pocisk magii z bliska: lot zamiast kontaktu ostrza.
      await wait(length * .25);
      await this.projectile(attacker, defender, outcome);
    } else await wait(length * .5);
    if (outcome === 'block') {
      playClip(defender, 'RecieveHit_Attacking', { once: true, fade: .05 });
      impact(ranged ? this.torso(defender) : a.tip.getWorldPosition(new THREE.Vector3()), ranged && a.style === 'spell' ? 0x9a6bff : 0xffd27a, .8);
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
