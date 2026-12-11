import * as THREE from 'three';
import { playClip, type HeroPiece } from './CharacterFactory.ts';
import type { Dismemberment, SeveredPart } from './Dismemberment.ts';
import type { SkinContext } from '../Skin.ts';
import type { SharedMaterials } from '../../scene/SceneManager.ts';

/** Egzekucja: A – zwycięzca, V – ofiara, dir – od A do V, side – w bok. */
export type HeroFinisher = (A: HeroPiece, V: HeroPiece, dir: THREE.Vector3, side: THREE.Vector3) => Promise<void>;

/**
 * Egzekucje kończące pojedynek. Każda figura ma własną, dopasowaną do broni:
 *  pion (łotrzyk, sztylet)   – dekapitacja
 *  skoczek (mnich, pięści)   – zmiażdżenie skokiem
 *  goniec (czarodziej)       – rozerwanie zaklęciem
 *  wieża (łuczniczka)        – przeszycie salwą strzał
 *  hetman (kleryczka)        – wyrok niebios: promień światła rozcina wpół
 *  król (wojownik, miecz)    – rzeź: ręka, głowa, tułów
 * Mapa figura → egzekucja: HeroesSkin.finishers.
 */
const V3 = THREE.Vector3;
const up = new V3(0, 1, 0);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const spin = (s: number) => new V3(rnd(-s, s), rnd(-s, s), rnd(-s, s));

export class HeroFinishers {
  readonly finishers: Record<string, HeroFinisher>;
  readonly finishKing: (king: HeroPiece) => Promise<void>;

  constructor(ctx: SkinContext, dismember: Dismemberment, materials: SharedMaterials) {
    const { effects, sound: S, flash, shake, tween, wait, ease, scene } = ctx;
    const clockHitStop = (ms: number) => ctx.clock.hitStop(ms);
    const blood = effects.emitBloodParticles.bind(effects);
    const fling = (part: { object: THREE.Object3D; radius: number }, velocity: THREE.Vector3, angular: THREE.Vector3, owner: HeroPiece) =>
      effects.detachAsDebris(part.object, velocity, angular, owner, part.radius);
    const spurt = (bone: THREE.Object3D, duration: number, rate: number, speed: number, owner: HeroPiece) =>
      effects.createParticleEmitter(bone, new V3(), duration, rate, speed, owner);
    const pool = (position: THREE.Vector3, radius: number, grow = 2) => effects.createGroundPool(position, radius, grow);

    /** Klip ciosu: czeka do chwili trafienia (ułamek `hit` klipu), zwraca Promise końca klipu. */
    const swing = async (piece: HeroPiece, clip: string, hit = .5, timeScale = 1) => {
      const action = playClip(piece, clip, { once: true, timeScale });
      const duration = action ? action.getClip().duration / timeScale : .6;
      await wait(duration * hit);
      return wait(duration * (1 - hit));
    };
    const die = (victim: HeroPiece) => playClip(victim, 'Death', { once: true, fade: .1 });

  /** Rozerwanie zaklęciem; A = null przy macie (król wybucha sam). */
  const explodeVictim = async (A: HeroPiece | null, V: HeroPiece) => {
      if (A) playClip(A, 'Spell1', { once: true });
      S.magic(); S.rise(V.userData.w);
      const center = V.position.clone().setY(.7);
      flash.color.setHex(0x6a3cff); flash.position.copy(center);
      const p0 = V.position.clone();
      playClip(V, 'RecieveHit', { timeScale: 1.6 });
      // Zaklęcie gońca działa z zaskoczenia i szybko; mat króla trwa dłużej.
      await tween(A ? .8 : 1.3, k => {
        V.position.set(p0.x + rnd(-.04, .04) * k, k * 1.1, p0.z + rnd(-.04, .04) * k);
        V.scale.setScalar(1 + k * .25);
        flash.level = k * 5;
        if (Math.random() < .25) effects.emitImpactSparks(center.clone().setY(V.position.y + .6), 3);
      }, ease.io);
      flash.color.setHex(0xff2010); flash.level = 9;
      S.boom(); S.splat(2); S.crunch(); shake(.8);
      effects.emitImpactBurst(V.position.clone().setY(V.position.y + .6), 0xff3a2a, 2.2);
      const cc = V.position.clone().setY(V.position.y + .55);
      for (const part of dismember.explode(V)) {
        const d = part.object.position.clone().sub(cc).normalize();
        fling(part, d.multiplyScalar(rnd(3, 6.5)).setY(rnd(1.5, 4.5)), spin(14), V);
      }
      blood(cc, up, 90, 6.5, 1.2, 1.2);
      for (let i = 0; i < 6; i++) {
        const a = rnd(0, 6.3);
        pool(p0.clone().add(new V3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(rnd(.3, 1.6))), rnd(.3, .7), 1.5);
      }
      if (A) playClip(A, 'Idle_Attacking');
      await wait(1.1);
    };

    this.finishers = {
      async decap(A, V, dir, side) {
        const rest = await swing(A, A.userData.attackClips[1], .55);
        const part = dismember.sever(V, 'Head', { capRadius: .05 });
        if (part) {
          fling(part, dir.clone().multiplyScalar(1.6).addScaledVector(side, -1.3).setY(4.3), spin(12), V);
          blood(part.joint, up, 45, 4, .8);
          spurt(part.stumpBone, 2.6, 75, 3.6, V);
        }
        S.slice(); S.splat(); S.scream(V.userData.w); shake(.3);
        die(V);
        await rest;
        playClip(A, 'Idle_Attacking');
        await wait(1.3);
        pool(V.position.clone().addScaledVector(dir, .5), .75, 2.5);
      },

      async smash(A, V, dir) {
        playClip(A, 'Attack2', { once: true, timeScale: .8 });
        S.grunt(A.userData.w);
        const start = A.position.clone();
        const target = V.position.clone().addScaledVector(dir, -.35);
        await tween(.34, k => { A.position.lerpVectors(start, target, k); A.position.y = Math.sin(k * Math.PI) * 1.1; }, ease.io);
        A.position.y = 0;
        S.boom(); S.crunch(); S.splat(1.6); shake(.7);
        flash.color.setHex(0xff2010); flash.position.copy(V.position).setY(.6); flash.level = 7;
        const p0 = V.position.clone().setY(.15);
        await tween(.07, k => { V.scale.set(1 + k * .55, 1 - k * .88, 1 + k * .55); }, ease.in);
        for (let i = 0; i < 10; i++) {
          const a = i / 10 * Math.PI * 2;
          blood(p0, new V3(Math.cos(a), .35, Math.sin(a)), 13, 5.5, .35, 1.2);
        }
        blood(p0, up, 40, 5, 1.1);
        // Z ciała tryskają kawałki: dłonie i głowa odpadają przy uderzeniu.
        for (const name of ['Head', 'LowerArmL', 'LowerArmR']) {
          const part = dismember.sever(V, name, { capRadius: .04 });
          if (part) fling(part, new V3(rnd(-3, 3), rnd(2.5, 5), rnd(-3, 3)), spin(10), V);
        }
        pool(V.position, 1.05, 1.8);
        playClip(A, 'Idle_Attacking');
        await wait(1);
      },

      explode: (A, V) => explodeVictim(A, V),

      /**
       * Strzał z zaskoczenia: łuczniczka (już wycelowana w finalStrike) puszcza cięciwę,
       * strzała przebija głowę na wylot, ofiara pada natychmiast.
       */
      async pierce(A, V, dir) {
        playClip(A, 'Bow_Attack_Shoot', { once: true, fade: .03, timeScale: 1.3 });
        await wait(.08);
        S.whoosh(1.8);
        const head = V.userData.bones.Head || V.userData.model;
        const from = A.userData.tip.getWorldPosition(new V3());
        const to = head.getWorldPosition(new V3());
        const arrow = createArrow(materials);
        scene.add(arrow);
        arrow.position.copy(from);
        arrow.lookAt(to);
        await tween(.09, k => arrow.position.lerpVectors(from, to, k), ease.lin);
        // Grot wychodzi potylicą: strzała tkwi w głowie, krew tryska do tyłu.
        arrow.position.copy(to).addScaledVector(dir, .06);
        head.attach(arrow);
        blood(to, dir.clone().setY(.25), 55, 5.5, .5, 1.1);
        blood(to, dir.clone().negate().setY(.6), 14, 2, .4);
        spurt(head, 1.6, 60, 2.6, V);
        S.crunch(); S.splat(1.2); shake(.3);
        clockHitStop?.(120);
        playClip(V, 'Death', { once: true, fade: .02, timeScale: 1.7 });
        await wait(.25);
        playClip(A, 'Idle', { fade: .3 });
        await wait(1.1);
        S.thud();
        pool(V.position.clone().addScaledVector(dir, .55), .75, 2.5);
        await wait(.4);
      },

      async judgment(A, V, dir, side) {
        playClip(A, 'Spell2', { once: true });
        S.magic(); S.rise(V.userData.w);
        const beam = createBeam();
        beam.position.copy(V.position);
        scene.add(beam);
        flash.color.setHex(0xfff0c0); flash.position.copy(V.position).setY(1.4);
        playClip(V, 'RecieveHit', { timeScale: 1.4 });
        const p0 = V.position.clone();
        await tween(1.05, k => {
          beam.scale.set(.2 + k * .8, 1, .2 + k * .8);
          beam.material.opacity = Math.min(1, k * 1.6);
          V.position.y = p0.y + k * .35;
          flash.level = k * 6;
        }, ease.io);
        S.boom(); S.slice(); S.splat(1.8); shake(.7);
        flash.level = 9;
        const halves = dismember.splitByPlane(V, V.position.clone().setY(V.position.y + .5), side);
        for (const half of halves) {
          fling(half, side.clone().multiplyScalar(half.side * rnd(1.2, 1.8)).setY(1.2), new V3(0, 0, half.side * rnd(2, 4)).applyAxisAngle(up, Math.atan2(dir.x, dir.z)), V);
        }
        const middle = V.position.clone().setY(V.position.y + .6);
        blood(middle, up, 70, 5, 1.1, 1.1);
        blood(middle, side, 30, 4, .5);
        blood(middle, side.clone().negate(), 30, 4, .5);
        await tween(.6, k => { beam.material.opacity = 1 - k; beam.scale.x = beam.scale.z = 1 - k * .8; }, ease.out);
        scene.remove(beam);
        beam.geometry.dispose(); beam.material.dispose();
        pool(V.position.clone().setY(0), 1, 2.2);
        playClip(A, 'Idle_Attacking');
        await wait(.9);
      },

      async dismember(A, V, dir, side) {
        const [heavy, fast] = A.userData.attackClips;
        const cut = async (clip: string, boneName: string, velocity: THREE.Vector3, scream: boolean) => {
          const rest = await swing(A, clip, .5);
          const part = dismember.sever(V, boneName, { capRadius: .05 });
          if (part) {
            fling(part, velocity, spin(10), V);
            blood(part.joint, velocity.clone().normalize(), 35, 3.5, .6);
            spurt(part.stumpBone, 2.2, 55, 2.8, V);
          }
          S.slice(); S.splat(.9); shake(.25);
          if (scream) S.scream(V.userData.w);
          return rest;
        };
        await cut(heavy, 'UpperArmR', side.clone().multiplyScalar(-2).setY(2.8), true);
        playClip(V, 'RecieveHit', { once: true, fade: .05 });
        await cut(fast, 'Head', dir.clone().multiplyScalar(1.4).addScaledVector(side, 1.2).setY(4.4), false);
        await cut(heavy, 'Abdomen', dir.clone().multiplyScalar(1.6).setY(2), false);
        S.splat(1.4); shake(.45);
        die(V);
        playClip(A, 'Idle_Attacking');
        await wait(1.2);
        pool(V.position.clone().addScaledVector(dir, .4), .95, 2.5);
      },
    };

    /** Mat: król przegranej strony unosi się i rozpada w magicznym wybuchu. */
    this.finishKing = king => explodeVictim(null, king);
  }
}

/** Prosta strzała: drzewce, grot i lotki; przód = +Z (dla lookAt). */
export function createArrow(materials: SharedMaterials) {
  const arrow = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(.008, .008, .5, 6), materials.wood);
  shaft.rotation.x = Math.PI / 2;
  arrow.add(shaft);
  const tipMesh = new THREE.Mesh(new THREE.ConeGeometry(.02, .07, 6), materials.steel);
  tipMesh.rotation.x = Math.PI / 2;
  tipMesh.position.z = .28;
  arrow.add(tipMesh);
  for (const angle of [0, Math.PI / 2]) {
    const fletch = new THREE.Mesh(new THREE.BoxGeometry(.05, .002, .08), materials.gore);
    fletch.rotation.z = angle;
    fletch.position.z = -.22;
    arrow.add(fletch);
  }
  arrow.traverse((o: any) => { if (o.isMesh) o.castShadow = true; });
  return arrow;
}

/** Słup światła z nieba (jaśniejszy niż biel — łapie poświatę). */
function createBeam() {
  const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff1c8).multiplyScalar(4), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.32, .45, 8, 24, 1, true), material);
  beam.geometry.translate(0, 4, 0);
  return beam;
}
