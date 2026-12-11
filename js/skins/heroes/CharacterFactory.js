import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

/**
 * Figury jako postacie ze szkieletem (Quaternius „RPG Characters”, CC0).
 * Każda figura to klon modelu z własnym mikserem animacji, ustawiony na cokole
 * w kolorze strony. Struktura:
 *
 * root (pozycja i obrót na planszy; przód = +Z)
 *  └ rig
 *     ├ pedestal – cokół (biały marmur / obsydian)
 *     └ model    – postać ze szkieletem (skalowana do wysokości figury)
 */
export const PIECE_CHARACTERS = { k: 'Warrior', q: 'Cleric', r: 'Ranger', b: 'Wizard', n: 'Monk', p: 'Rogue' };
/** Wysokość postaci (bez cokołu) w jednostkach planszy: król najwyższy, pion najniższy. */
const HEIGHT = { p: .92, n: 1, b: 1.08, r: 1.04, q: 1.1, k: 1.2 };
const PEDESTAL_HEIGHT = .1;
const PEDESTAL = [[0, 0], [.34, 0], [.35, .025], [.31, .05], [.28, .075], [.3, .09], [.26, .1], [0, .1]];
/** Klipy ciosu każdej postaci: [główny, alternatywny]. */
export const ATTACK_CLIPS = {
  Warrior: ['Sword_Attack', 'Sword_AttackFast'], Cleric: ['Staff_Attack', 'Punch'], Ranger: ['Bow_Attack_Shoot', 'Bow_Attack_Shoot'],
  Wizard: ['Spell1', 'Spell2'], Monk: ['Attack', 'Attack2'], Rogue: ['Dagger_Attack', 'Dagger_Attack2'],
};
/** Sposób walki: wręcz albo na dystans (strzała, pocisk magii). Strzelcy atakują z zaskoczenia. */
export const FIGHT_STYLE = { Warrior: 'melee', Cleric: 'melee', Ranger: 'bow', Wizard: 'spell', Monk: 'melee', Rogue: 'melee' };
const WEAPON_MESH = /Sword|Staff|Dagger|Bow/;
/** Wysokość korony nad punktem obrotu kości głowy (w jednostkach planszy). */
const CROWN_OFFSET = { Warrior: .27, Cleric: .24 };
const MODEL_URL = name => `${import.meta.env?.BASE_URL ?? '/'}skins/heroes/${name}.glb`;

export class CharacterFactory {
  constructor(materials) {
    this.materials = materials;
    this.templates = {};
    this.sideMaterials = new Map();
    this.pedestalGeometry = new THREE.LatheGeometry(PEDESTAL.map(([x, y]) => new THREE.Vector2(x, y)), 28);
    this.ringGeometry = new THREE.TorusGeometry(.3, .014, 6, 28);
    this.hitGeometry = new THREE.CylinderGeometry(.34, .34, 1, 10);
    this.hitGeometry.translate(0, .5, 0);
    this.hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
    for (const g of [this.pedestalGeometry, this.ringGeometry, this.hitGeometry]) g.userData.shared = true;
    this.pedestalMaterials = {
      w: new THREE.MeshStandardMaterial({ color: 0xb9b0a2, roughness: .4, metalness: .05 }),
      b: new THREE.MeshStandardMaterial({ color: 0x15141a, roughness: .25, metalness: .55 }),
      ringW: new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: .3, metalness: .9 }),
      ringB: new THREE.MeshStandardMaterial({ color: 0x9e0c14, roughness: .3, metalness: .4, emissive: 0x3a0004, emissiveIntensity: .6 }),
    };
  }

  /** Wczytuje modele wszystkich postaci; onProgress(0..1). */
  async load(onProgress = () => {}) {
    const loader = new GLTFLoader();
    const names = [...new Set(Object.values(PIECE_CHARACTERS))];
    let done = 0;
    await Promise.all(names.map(async name => {
      const gltf = await loader.loadAsync(MODEL_URL(name));
      // Geometrie są współdzielone przez wszystkie klony — nie wolno ich zwalniać razem z figurą.
      gltf.scene.traverse(o => { if (o.geometry) o.geometry.userData.shared = true; });
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const size = box.getSize(new THREE.Vector3());
      this.templates[name] = { scene: gltf.scene, clips: gltf.animations, height: size.y, minY: box.min.y };
      onProgress(++done / names.length);
    }));
  }

  /** Materiał postaci dla strony: białe zostają jasne, czarne są przyciemnione i chłodniejsze. */
  materialFor(source, white) {
    const key = `${source.uuid}:${white}`;
    if (!this.sideMaterials.has(key)) {
      const material = source.clone();
      if (white) {
        material.color.set(0xfff4e6);
      } else {
        material.color.set(0x5c5664);
        material.emissive = new THREE.Color(0x12030a);
        material.roughness = .6;
        material.metalness = .25;
      }
      this.sideMaterials.set(key, material);
    }
    return this.sideMaterials.get(key);
  }

  createPiece(p) {
    const t = p.toLowerCase();
    const w = p === p.toUpperCase();
    const character = PIECE_CHARACTERS[t];
    const template = this.templates[character];
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const rig = new THREE.Group();
    root.add(rig);

    const pedestal = new THREE.Mesh(this.pedestalGeometry, this.pedestalMaterials[w ? 'w' : 'b']);
    pedestal.castShadow = pedestal.receiveShadow = true;
    const ring = new THREE.Mesh(this.ringGeometry, this.pedestalMaterials[w ? 'ringW' : 'ringB']);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = .085;
    pedestal.add(ring);
    rig.add(pedestal);

    const model = SkeletonUtils.clone(template.scene);
    const scale = HEIGHT[t] / template.height;
    model.scale.multiplyScalar(scale);
    model.position.y = PEDESTAL_HEIGHT - template.minY * scale;
    rig.add(model);

    const bones = {};
    let weapon = null;
    const meshes = [];
    model.traverse(object => {
      if (object.isBone) bones[object.name] = object;
      if (!object.isMesh) return;
      object.material = this.materialFor(object.material, w);
      object.castShadow = true;
      object.receiveShadow = true;
      // Kości przesuwają wierzchołki poza zapisany zakres siatki; bez tego postać potrafi znikać.
      object.frustumCulled = false;
      if (WEAPON_MESH.test(object.name)) weapon = object;
      meshes.push(object);
    });

    // Punkt końca broni (albo pięści): iskry przy blokach i smuga za ostrzem.
    const tip = new THREE.Object3D();
    tip.name = 'tip';
    if (weapon) {
      weapon.geometry.computeBoundingBox();
      const box = weapon.geometry.boundingBox;
      const size = box.getSize(new THREE.Vector3()).toArray();
      const axis = size.indexOf(Math.max(...size));
      const center = box.getCenter(new THREE.Vector3());
      tip.position.copy(center).setComponent(axis, Math.abs(box.max.getComponent(axis)) > Math.abs(box.min.getComponent(axis)) ? box.max.getComponent(axis) : box.min.getComponent(axis));
      weapon.add(tip);
    } else {
      (bones.FistR || bones.Head || model).add(tip);
    }

    // Niewidzialna bryła do wybierania figury dotknięciem (zamiast liczenia trafień w animowaną siatkę).
    const hitbox = new THREE.Mesh(this.hitGeometry, this.hitMaterial);
    hitbox.scale.y = HEIGHT[t] + PEDESTAL_HEIGHT;
    root.add(hitbox);

    if ((t === 'k' || t === 'q') && bones.Head) {
      // Kość głowy ma skalę całego łańcucha kości; korona dostaje skalę odwrotną, żeby mieć wymiary w jednostkach planszy.
      model.updateMatrixWorld(true);
      const headScale = bones.Head.getWorldScale(new THREE.Vector3()).x;
      const crown = this.createCrown(t === 'k', w);
      crown.scale.setScalar(1 / headScale);
      crown.position.y = CROWN_OFFSET[character] / headScale;
      bones.Head.add(crown);
    }

    const mixer = new THREE.AnimationMixer(model);
    const actions = {};
    for (const clip of template.clips) actions[clip.name] = mixer.clipAction(clip);
    const idle = actions.Idle;
    idle.play();
    idle.time = Math.random() * idle.getClip().duration;

    root.userData = {
      p, t, w, character, rig, model, pedestal, mixer, actions, bones, weapon, meshes, tip, wpn: tip.parent, hitbox,
      pedestalHeight: PEDESTAL_HEIGHT,
      current: idle, height: HEIGHT[t] + PEDESTAL_HEIGHT, scale, collapsed: [],
      attackClips: ATTACK_CLIPS[character], style: FIGHT_STYLE[character],
    };
    return root;
  }

  /** Korona króla albo diadem hetmana (wymiary w jednostkach planszy). */
  createCrown(king, white) {
    const group = new THREE.Group();
    const gold = this.materials.gold;
    const gem = white ? this.materials.orb : this.materials.gore;
    const r = king ? .125 : .1;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r, r * .92, king ? .07 : .035, 16, 1, true), gold);
    group.add(band);
    const spikes = king ? 5 : 7;
    for (let i = 0; i < spikes; i++) {
      const a = i / spikes * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(king ? .022 : .012, king ? .07 : .045, 6), gold);
      spike.position.set(Math.sin(a) * r, king ? .065 : .035, Math.cos(a) * r);
      group.add(spike);
    }
    const jewel = new THREE.Mesh(new THREE.SphereGeometry(king ? .022 : .018, 10, 8), gem);
    jewel.position.set(0, king ? .02 : .015, r + .005);
    group.add(jewel);
    group.traverse(o => { if (o.isMesh) o.castShadow = true; });
    return group;
  }
}

/** Płynne przejście do klipu; zwraca akcję. once: zagraj raz i zatrzymaj na ostatniej klatce. */
export function playClip(piece, name, { fade = .15, once = false, timeScale = 1 } = {}) {
  const u = piece.userData;
  const next = u.actions[name];
  if (!next) return null;
  next.reset();
  next.timeScale = timeScale;
  next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
  next.clampWhenFinished = once;
  next.enabled = true;
  if (u.current && u.current !== next) next.crossFadeFrom(u.current, fade, false);
  next.play();
  u.current = next;
  return next;
}
