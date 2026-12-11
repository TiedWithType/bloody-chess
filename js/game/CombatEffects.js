import * as THREE from 'three';
import { playClip } from '../scene/CharacterFactory.js';

/**
 * Egzekucje kończące pojedynek. Każda figura ma własną, dopasowaną do broni:
 *  pion (łotrzyk, sztylet)   – dekapitacja
 *  skoczek (mnich, pięści)   – zmiażdżenie skokiem
 *  goniec (czarodziej)       – rozerwanie zaklęciem
 *  wieża (łuczniczka)        – przeszycie salwą strzał
 *  hetman (kleryczka)        – wyrok niebios: promień światła rozcina wpół
 *  król (wojownik, miecz)    – rzeź: ręka, głowa, tułów
 */
export const FINISHER = { p: 'decap', n: 'smash', b: 'explode', r: 'pierce', q: 'judgment', k: 'dismember' };

/**
 * Wymiany ciosów w pełnym pojedynku (przed egzekucją):
 *  block   – atak zablokowany (iskry), counter – blok i natychmiastowa kontra obrońcy,
 *  dodge   – obrońca robi przewrót w bok, atak trafia w powietrze,
 *  feint   – szybki, krótki cios i odskok, clash – obaj tną jednocześnie, ostrza się zderzają.
 */
export const COMBAT_TECHNIQUES = ['block', 'counter', 'dodge', 'feint', 'clash'];

/** Losuje 2–3 różne wymiany i unika identycznej sekwencji jak w poprzednim starciu. */
export function selectRandomTechniques(random = Math.random, previousKey = null) {
  const draw = () => {
    const pool = [...COMBAT_TECHNIQUES];
    for (let index = pool.length - 1; index > 0; index--) {
      const swap = Math.floor(random() * (index + 1));
      [pool[index], pool[swap]] = [pool[swap], pool[index]];
    }
    const techniques = pool.slice(0, 2 + Math.floor(random() * 2));
    return { techniques, key: techniques.join('|') };
  };
  let combo = draw();
  for (let attempt = 0; combo.key === previousKey && attempt < 8; attempt++) combo = draw();
  if (combo.key === previousKey) {
    combo.techniques[combo.techniques.length - 1] = COMBAT_TECHNIQUES.find(name => !combo.techniques.includes(name));
    combo.key = combo.techniques.join('|');
  }
  return combo;
}

const V3 = THREE.Vector3;
const up = new V3(0, 1, 0);
const rnd = (a, b) => a + Math.random() * (b - a);
const spin = s => new V3(rnd(-s, s), rnd(-s, s), rnd(-s, s));

export class CombatEffects {
  constructor({ effects, dismember, sound, flash, shake, tween, wait, ease, scene, materials }) {
    const S = sound;
    const blood = (...args) => effects.emitBloodParticles(...args);
    const fling = (part, velocity, angular, owner) => effects.detachAsDebris(part.object, velocity, angular, owner, part.radius);
    const spurt = (bone, duration, rate, speed, owner) => effects.createParticleEmitter(bone, new V3(), duration, rate, speed, owner);
    const pool = (position, radius, grow = 2) => effects.createGroundPool(position, radius, grow);
    const torso = piece => (piece.userData.bones.Torso || piece.userData.model).getWorldPosition(new V3());
    const head = piece => (piece.userData.bones.Head || piece.userData.model).getWorldPosition(new V3());

    /** Klip ciosu: czeka do chwili trafienia (ułamek `hit` klipu), zwraca Promise końca klipu. */
    const swing = async (piece, clip, hit = .5, timeScale = 1) => {
      const action = playClip(piece, clip, { once: true, timeScale });
      const duration = action ? action.getClip().duration / timeScale : .6;
      await wait(duration * hit);
      return wait(duration * (1 - hit));
    };
    const die = victim => playClip(victim, 'Death', { once: true, fade: .1 });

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

      async explode(A, V) {
        if (A) playClip(A, 'Spell1', { once: true });
        S.magic(); S.rise(V.userData.w);
        const center = V.position.clone().setY(.7);
        flash.color.setHex(0x6a3cff); flash.position.copy(center);
        const p0 = V.position.clone();
        playClip(V, 'RecieveHit', { timeScale: 1.6 });
        await tween(1.3, k => {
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
      },

      async pierce(A, V, dir, side) {
        const bow = A.userData.tip;
        playClip(A, 'Bow_Attack_Draw', { once: true });
        S.select();
        await wait(.8);
        const targets = [['Torso', .0], ['Abdomen', .06], ['Head', 0]];
        for (let i = 0; i < targets.length; i++) {
          const [boneName, offset] = targets[i];
          playClip(A, 'Bow_Attack_Shoot', { once: true, fade: .05 });
          await wait(.12);
          S.whoosh(1.6);
          const bone = V.userData.bones[boneName] || V.userData.model;
          const from = bow.getWorldPosition(new V3());
          const to = bone.getWorldPosition(new V3()).addScaledVector(side, rnd(-.05, .05)).setY(bone.getWorldPosition(new V3()).y + offset);
          const arrow = createArrow(materials);
          scene.add(arrow);
          arrow.position.copy(from);
          arrow.lookAt(to);
          await tween(.11, k => arrow.position.lerpVectors(from, to.clone().addScaledVector(dir, -.12), k), ease.lin);
          bone.attach(arrow);
          blood(to, dir.clone().setY(.4), 22, 3, .5);
          S.thud(.6); S.splat(.5); shake(.15);
          if (i < targets.length - 1) {
            playClip(V, 'RecieveHit', { once: true, fade: .05 });
            S.grunt(V.userData.w);
            await wait(.45);
            playClip(A, 'Bow_Attack_Draw', { once: true, timeScale: 1.6 });
            await wait(.35);
          } else {
            // Ostatnia strzała zrywa głowę razem z grotem.
            const part = dismember.sever(V, 'Head', { capRadius: .05 });
            if (part) {
              fling(part, dir.clone().multiplyScalar(3.2).setY(2.6), spin(14), V);
              spurt(part.stumpBone, 2.2, 70, 3.4, V);
              blood(part.joint, dir, 40, 4.5, .6);
            }
            S.slice(); S.scream(V.userData.w); shake(.35);
            die(V);
          }
        }
        playClip(A, 'Idle_Attacking');
        await wait(1.4);
        pool(V.position.clone().addScaledVector(dir, .5), .8, 2.5);
      },

      async judgment(A, V, dir, side) {
        playClip(A, 'Spell2', { once: true });
        S.magic(); S.rise(V.userData.w);
        const beam = createBeam(materials);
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
        const cut = async (clip, boneName, velocity, scream) => {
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
    this.finishKing = king => this.finishers.explode(null, king);
  }
}

/** Prosta strzała: drzewce, grot i lotki; przód = +Z (dla lookAt). */
function createArrow(materials) {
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
  arrow.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return arrow;
}

/** Słup światła z nieba (jaśniejszy niż biel — łapie poświatę). */
function createBeam() {
  const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff1c8).multiplyScalar(4), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.32, .45, 8, 24, 1, true), material);
  beam.geometry.translate(0, 4, 0);
  return beam;
}
