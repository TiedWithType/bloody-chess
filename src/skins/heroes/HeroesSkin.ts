import * as THREE from 'three';
import { Skin, type Duel, type PieceType, type SkinContext } from '../Skin.ts';
import { CharacterFactory, playClip, type HeroPiece } from './CharacterFactory.ts';
import type { SharedMaterials } from '../../scene/SceneManager.ts';
import { Dismemberment, keepCollapsed } from './Dismemberment.ts';
import { HeroFinishers, createArrow } from './finishers.ts';


/**
 * Bohaterowie: animowane postacie ze szkieletem (Quaternius „RPG Characters”, CC0).
 * Modele: public/skins/heroes/*.glb. Walka na klipach animacji, gore po kościach.
 */
export class HeroesSkin extends Skin<HeroPiece> {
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
  private readonly materials: SharedMaterials;
  /** łuczniczka i czarodziej strzelają z dystansu i atakują z zaskoczenia */
  private ranged(piece: HeroPiece) { return piece.userData.style !== 'melee'; }

  constructor(ctx: SkinContext, materials: SharedMaterials) {
    super(ctx);
    this.characters = new CharacterFactory(materials);
    this.dismember = new Dismemberment({ scene: ctx.scene, goreMaterial: materials.gore });
    this.fx = new HeroFinishers(ctx, this.dismember, materials);
    this.materials = materials;
  }

  load(onProgress: (progress: number) => void) { return this.characters.load(onProgress); }

  createPiece(code: string): HeroPiece {
    const piece = this.characters.createPiece(code);
    this.pieces.add(piece);
    return piece;
  }

  update(delta: number) {
    for (const piece of this.pieces) {
      const u = piece.userData;
      u.mixer.update(delta);
      if (u.collapsed.length) keepCollapsed(piece);
      // Warstwy proceduralne nad animacją: sprężyste odchylenie po trafieniu i spojrzenie na cel.
      this.applyFlinch(piece, delta);
      if (u.lookTarget) this.applyLook(piece);
    }
  }

  /**
   * Przejście na pole jak żywa postać: obrót w drodze, przyspieszenie, stała prędkość i hamowanie;
   * tempo klipu chodu/biegu nadąża za prędkością (stopy nie ślizgają się), na końcu płynnie przechodzi w spoczynek.
   * Skoczek (mnich) przeskakuje przeszkody przewrotem w powietrzu.
   */
  async travel(piece: HeroPiece, to: THREE.Vector3, jump: boolean) {
    const { tween, ease, sound } = this.ctx;
    const u = piece.userData;
    const from = piece.position.clone();
    const dist = from.distanceTo(to);
    const heading = Math.atan2(to.x - from.x, to.z - from.z);
    if (jump) {
      await this.ctx.faceTowards(piece, to, .18);
      playClip(piece, 'Roll', { once: true, fade: .1, timeScale: .9 });
      await this.ctx.moveObject(piece, to, .5 + dist * .32, true);
      playClip(piece, 'Idle', { fade: .25 });
      return;
    }
    const run = dist > 1.8;
    const gait = run ? 'Run' : 'Walk';
    // Prędkości dobrane do klipów (ok. 2× ich naturalnego tempa — szybciej stopy by się ślizgały).
    const top = run ? 2.4 : 1.2, accel = run ? 6 : 3.5;
    // Profil trapezowy (albo trójkątny na krótkim dystansie): rozpędzanie, marsz, hamowanie.
    let rampTime = top / accel, rampDist = accel * rampTime * rampTime / 2, peak = top;
    if (rampDist * 2 > dist) { rampTime = Math.sqrt(dist / accel); peak = accel * rampTime; rampDist = dist / 2; }
    const cruise = (dist - rampDist * 2) / peak;
    const total = rampTime * 2 + cruise;
    const action = playClip(piece, gait, { fade: .18 });
    const startAngle = piece.rotation.y;
    const turn = ((heading - startAngle) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
    let settling = false, lastCycle = -1;
    await tween(total, k => {
      const t = k * total;
      let s: number, v: number;
      if (t < rampTime) { s = accel * t * t / 2; v = accel * t; }
      else if (t < rampTime + cruise) { s = rampDist + peak * (t - rampTime); v = peak; }
      else { const r = total - t; s = dist - accel * r * r / 2; v = accel * r; }
      piece.position.lerpVectors(from, to, Math.min(1, s / dist));
      piece.rotation.y = startAngle + turn * ease.out(Math.min(1, t / .3));
      if (action && !settling) action.timeScale = THREE.MathUtils.clamp(v / u.gait[gait], .35, 2.2);
      // Odgłos kroku co pół cyklu klipu.
      if (action) {
        const cycle = Math.floor(action.time / (action.getClip().duration / 2));
        if (cycle !== lastCycle) { lastCycle = cycle; sound.step(); }
      }
      if (!settling && total - t < .28) { settling = true; playClip(piece, 'Idle', { fade: .3 }); }
    }, ease.lin);
    if (!settling) playClip(piece, 'Idle', { fade: .25 });
  }

  /**
   * Wręcz: obaj stoją blisko, atakujący zaraz wbiegnie. Strzelec: stoi daleko, a ofiara
   * stoi bokiem w spoczynku — niczego się nie spodziewa.
   */
  arrange(A: HeroPiece, V: HeroPiece, { midpoint, dir }: Duel) {
    this.setPedestal(A, false);
    this.setPedestal(V, false);
    const ranged = this.ranged(A);
    A.position.copy(midpoint).addScaledVector(dir, ranged ? -1.3 : -.55).setY(0);
    V.position.copy(midpoint).addScaledVector(dir, ranged ? 1.1 : .55).setY(0);
    A.rotation.y = Math.atan2(dir.x, dir.z);
    V.rotation.y = ranged ? Math.atan2(dir.z, -dir.x) : Math.atan2(-dir.x, -dir.z);
    // Walczący nie spuszczają się z oczu; ofiara strzelca niczego nie widzi.
    A.userData.lookTarget = V.userData.bones.Head || V;
    V.userData.lookTarget = ranged ? null : A.userData.bones.Head || A;
    if (ranged) { playClip(V, 'Idle', { fade: .1 }); playClip(A, 'Idle', { fade: .1 }); } else this.stance(V);
  }

  cameraBounds(A: HeroPiece) { return this.ranged(A) ? { width: 3.1, height: 1.35 } : { width: 1.55, height: 1.25 }; }

  async enterArena(A: HeroPiece, V: HeroPiece, { dir }: Duel) {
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
  pickTechniques(A?: HeroPiece, V?: HeroPiece, random = Math.random) {
    return A && this.ranged(A) ? [] : super.pickTechniques(A, V, random);
  }

  async playTechnique(name: string, A: HeroPiece, V: HeroPiece) {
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
  async finalStrike(A: HeroPiece, V: HeroPiece) {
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

  execute(kind: string, A: HeroPiece, V: HeroPiece, { dir, side }: Duel): Promise<void> {
    return this.fx.finishers[kind](A, V, dir, side);
  }

  release(piece: HeroPiece) {
    super.release(piece);
    piece.userData.lookTarget = null;
  }

  leaveArena(A: HeroPiece) {
    A.userData.lookTarget = null;
    A.scale.setScalar(1);
    this.setPedestal(A, true);
    playClip(A, 'Idle', { fade: .2 });
  }

  finishKing(king: HeroPiece) { return this.fx.finishKing(king); }

  // ===== Pomocnicze =====

  private stance(piece: HeroPiece) { playClip(piece, 'Idle_Attacking', { fade: .2 }); }
  private clipLength(piece: HeroPiece, name: string): number { return piece.userData.actions[name]?.getClip().duration ?? .7; }
  private torso(piece: HeroPiece) { return (piece.userData.bones.Torso || piece.userData.model).getWorldPosition(new THREE.Vector3()); }

  /** Na czas walki figura schodzi z cokołu (stoi na podeście areny). */
  private setPedestal(piece: HeroPiece, on: boolean) {
    const u = piece.userData;
    u.pedestal.visible = on;
    u.rig.position.y = on ? 0 : -u.pedestalHeight;
  }

  /**
   * Lot strzały albo pocisku magii do tułowia obrońcy. Strzała trafiająca utkwi w ciele;
   * zablokowana albo chybiona znika.
   */
  private async projectile(attacker: HeroPiece, defender: HeroPiece, outcome: string) {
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

  /** Krok do przodu w pierwszej połowie ciosu i powrót w drugiej (zasięg ostrza do celu). */
  private lunge(attacker: HeroPiece, defender: HeroPiece, length: number) {
    const forward = this.towards(attacker, defender);
    const start = attacker.position.clone();
    return this.ctx.tween(length * .95, k => {
      const reach = k < .45 ? this.ctx.ease.out(k / .45) : 1 - this.ctx.ease.io((k - .45) / .55);
      attacker.position.copy(start).addScaledVector(forward, reach * .32);
    }, this.ctx.ease.lin);
  }

  /** Impuls odchylenia tułowia (rad/s) — gaśnie jak tłumiona sprężyna. */
  private flinch(piece: HeroPiece, strength: number) {
    piece.userData.flinch.velocity += strength * 6;
  }

  private readonly axisX = new THREE.Vector3(1, 0, 0);
  private readonly look = { q: new THREE.Quaternion(), parent: new THREE.Quaternion(), head: new THREE.Vector3(), target: new THREE.Vector3(), forward: new THREE.Vector3() };

  /** Tłumiona sprężyna: tułów odgina się do tyłu po trafieniu i wraca z lekkim przeregulowaniem. */
  private applyFlinch(piece: HeroPiece, delta: number) {
    const f = piece.userData.flinch;
    if (Math.abs(f.angle) < 1e-4 && Math.abs(f.velocity) < 1e-3) return;
    const stiffness = 140, damping = 13;
    f.velocity += (-stiffness * f.angle - damping * f.velocity) * delta;
    f.angle += f.velocity * delta;
    const spine = piece.userData.bones.Abdomen;
    if (!spine || piece.userData.collapsed.includes(spine)) return;
    spine.quaternion.multiply(this.look.q.setFromAxisAngle(this.axisX, -f.angle));
    const head = piece.userData.bones.Head;
    if (head && !piece.userData.collapsed.includes(head)) head.quaternion.multiply(this.look.q.setFromAxisAngle(this.axisX, f.angle * .6));
  }

  /** Głowa obraca się w stronę celu (do 55° od kierunku ciała), nałożona na animację. */
  private applyLook(piece: HeroPiece) {
    const head = piece.userData.bones.Head;
    const target = piece.userData.lookTarget;
    if (!head || !target || piece.userData.collapsed.includes(head)) return;
    const { q, parent, head: headPos, target: targetPos, forward } = this.look;
    head.updateWorldMatrix(true, false);
    head.getWorldPosition(headPos);
    target.getWorldPosition(targetPos);
    const wanted = targetPos.sub(headPos).normalize();
    forward.set(0, 0, 1).applyQuaternion(piece.quaternion);
    const angle = forward.angleTo(wanted);
    if (angle < 1e-3) return;
    q.setFromUnitVectors(forward, wanted);
    // Ograniczenie kąta i waga 0,8 — postać patrzy, ale nie łamie karku.
    const limited = new THREE.Quaternion().slerp(q, Math.min(1, THREE.MathUtils.degToRad(55) / angle) * .8);
    head.parent!.getWorldQuaternion(parent);
    const world = head.getWorldQuaternion(new THREE.Quaternion()).premultiply(limited);
    head.quaternion.copy(parent.invert().multiply(world));
  }

  /** Przewrót w bok (klip „Roll”) i powrót na miejsce. */
  private dodge(defender: HeroPiece, attacker: HeroPiece) {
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
  private async strike(attacker: HeroPiece, defender: HeroPiece, outcome: 'block' | 'hit' | 'dodge' | 'graze', clipIndex = 0) {
    const { wait, sound: S, effects, impact, shake, clock } = this.ctx;
    const a = attacker.userData;
    const clip = a.attackClips[clipIndex % a.attackClips.length];
    const length = this.clipLength(attacker, clip);
    const ranged = this.ranged(attacker);
    playClip(attacker, clip, { once: true, fade: .08, timeScale: ranged ? 1.4 : 1 });
    S.whoosh(1.1);
    // Wypad: wręcz atakujący przenosi ciężar do przodu w zamachu i wraca po ciosie.
    const lunge = ranged ? null : this.lunge(attacker, defender, length);
    const dodging = outcome === 'dodge' ? wait(length * .15).then(() => this.dodge(defender, attacker)) : null;
    if (ranged) {
      // Strzała albo pocisk magii z bliska: lot zamiast kontaktu ostrza.
      await wait(length * .25);
      await this.projectile(attacker, defender, outcome);
    } else await wait(length * .5);
    if (outcome === 'block') {
      this.flinch(defender, .25);
      playClip(defender, 'RecieveHit_Attacking', { once: true, fade: .05 });
      impact(ranged ? this.torso(defender) : a.tip.getWorldPosition(new THREE.Vector3()), ranged && a.style === 'spell' ? 0x9a6bff : 0xffd27a, .8);
      this.knockback(defender, attacker, .12);
    } else if (outcome === 'hit' || outcome === 'graze') {
      this.flinch(defender, outcome === 'hit' ? .9 : .5);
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
    if (lunge) await lunge;
    this.stance(attacker);
    this.stance(defender);
    await wait(.12);
  }
}
