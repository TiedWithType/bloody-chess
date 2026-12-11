import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { Piece, PieceType } from '../Skin.ts';
import type { SharedMaterials } from '../../scene/SceneManager.ts';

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
export type Character = 'Warrior' | 'Cleric' | 'Ranger' | 'Wizard' | 'Monk' | 'Rogue';
export type FightStyle = 'melee' | 'bow' | 'spell';
export const PIECE_CHARACTERS: Record<PieceType, Character> = { k: 'Warrior', q: 'Cleric', r: 'Ranger', b: 'Wizard', n: 'Monk', p: 'Rogue' };
/** Wysokość postaci (bez cokołu) w jednostkach planszy: król najwyższy, pion najniższy. */
const HEIGHT: Record<PieceType, number> = { p: .92, n: 1, b: 1.08, r: 1.04, q: 1.1, k: 1.2 };
const PEDESTAL_HEIGHT = .1;
const PEDESTAL = [[0, 0], [.34, 0], [.35, .025], [.31, .05], [.28, .075], [.3, .09], [.26, .1], [0, .1]];
/** Klipy ciosu każdej postaci: [główny, alternatywny]. */
export const ATTACK_CLIPS: Record<Character, [string, string]> = {
  Warrior: ['Sword_Attack', 'Sword_AttackFast'], Cleric: ['Staff_Attack', 'Punch'], Ranger: ['Bow_Attack_Shoot', 'Bow_Attack_Shoot'],
  Wizard: ['Spell1', 'Spell2'], Monk: ['Attack', 'Attack2'], Rogue: ['Dagger_Attack', 'Dagger_Attack2'],
};
/** Sposób walki: wręcz albo na dystans (strzała, pocisk magii). Strzelcy atakują z zaskoczenia. */
export const FIGHT_STYLE: Record<Character, FightStyle> = { Warrior: 'melee', Cleric: 'melee', Ranger: 'bow', Wizard: 'spell', Monk: 'melee', Rogue: 'melee' };
const WEAPON_MESH = /Sword|Staff|Dagger|Bow/;
/** Wysokość korony nad punktem obrotu kości głowy (w jednostkach planszy). */
const CROWN_OFFSET: Partial<Record<Character, number>> = { Warrior: .27, Cleric: .24 };
/** Mapy PBR materiałów (tools/characters/pbr_maps.py): kolor w pełnej rozdzielczości, normalne i ORM. */
const TEXTURE_URL = (material: string, kind: 'color' | 'normal' | 'orm') =>
  `${import.meta.env?.BASE_URL ?? '/'}skins/heroes/textures/${material}.${kind}.jpg`;
const MODEL_URL = (name: string) => `${import.meta.env?.BASE_URL ?? '/'}skins/heroes/${name}.glb`;

interface Template {
  scene: THREE.Object3D; clips: THREE.AnimationClip[]; height: number; minY: number;
  /** prędkość ciała przy tempie 1 klipu Walk/Run (jednostki modelu na sekundę) — z ruchu stopy */
  gait: Record<'Walk' | 'Run', number>;
}
type StandardMaterial = THREE.MeshStandardMaterial;

/** Dane postaci w piece.userData (oprócz pól wspólnych dla wszystkich skórek). */
export interface HeroData {
  character: Character; style: FightStyle; rig: THREE.Group; model: THREE.Object3D; pedestal: THREE.Mesh;
  mixer: THREE.AnimationMixer; actions: Record<string, THREE.AnimationAction>; current: THREE.AnimationAction;
  bones: Record<string, THREE.Bone>; meshes: THREE.SkinnedMesh[]; weapon: THREE.Mesh | null;
  pedestalHeight: number; height: number; scale: number;
  /** kości odciętych części — trzymane w skali ~0 po każdej klatce animacji */
  collapsed: THREE.Bone[];
  attackClips: [string, string];
  /** prędkość chodu/biegu tej figury przy tempie 1 (jednostki planszy na sekundę) */
  gait: Record<'Walk' | 'Run', number>;
  /** indywidualne tempo animacji (0,92–1,08): figury nie oddychają i nie chodzą w idealnym unisono */
  tempo: number;
  /** sprężyste odchylenie tułowia po trafieniu (rad, rad/s) */
  flinch: { angle: number; velocity: number };
  /** cel spojrzenia (np. przeciwnik w pojedynku); null = głowa podąża za animacją */
  lookTarget: THREE.Object3D | null;
}
export type HeroPiece = Piece & { userData: Piece['userData'] & HeroData };

export class CharacterFactory {
  private readonly materials: SharedMaterials;
  private readonly templates: Partial<Record<Character, Template>> = {};
  private readonly sideMaterials = new Map<string, THREE.Material>();
  private readonly pedestalGeometry: THREE.LatheGeometry;
  private readonly ringGeometry: THREE.TorusGeometry;
  private readonly hitGeometry: THREE.CylinderGeometry;
  private readonly hitMaterial: THREE.MeshBasicMaterial;
  private readonly pedestalMaterials: Record<'w' | 'b' | 'ringW' | 'ringB', THREE.Material>;

  constructor(materials: SharedMaterials) {
    this.materials = materials;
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
  async load(onProgress: (progress: number) => void = () => {}) {
    const loader = new GLTFLoader();
    const names = [...new Set(Object.values(PIECE_CHARACTERS))];
    let done = 0;
    await Promise.all(names.map(async name => {
      const gltf = await loader.loadAsync(MODEL_URL(name));
      // Geometrie są współdzielone przez wszystkie klony — nie wolno ich zwalniać razem z figurą.
      gltf.scene.traverse((o: any) => { if (o.geometry) o.geometry.userData.shared = true; });
      await this.upgradeMaterials(gltf.scene);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const size = box.getSize(new THREE.Vector3());
      this.templates[name] = { scene: gltf.scene, clips: gltf.animations, height: size.y, minY: box.min.y, gait: measureGait(gltf.scene, gltf.animations) };
      onProgress(++done / names.length);
    }));
  }

  private readonly textureLoader = new THREE.TextureLoader();
  private readonly pbrCache = new Map<string, Promise<{ color: THREE.Texture; normal: THREE.Texture; orm: THREE.Texture } | null>>();

  /**
   * Podmienia płaskie materiały z GLB na PBR: kolor 1024 px, mapa normalnych (wypukłości pociągnięć pędzla
   * i krawędzi), szorstkość i metal (zbroje i ostrza odbijają otoczenie). Brak plików = zostaje wersja z GLB.
   */
  private async upgradeMaterials(scene: THREE.Object3D) {
    const materials = new Set<StandardMaterial>();
    scene.traverse((o: any) => { if (o.isMesh) materials.add(o.material); });
    await Promise.all([...materials].map(async material => {
      const maps = await this.loadPbr(material.name);
      if (!maps) return;
      material.map = maps.color;
      material.normalMap = maps.normal;
      // Bez atrybutu stycznych three liczy je z pochodnych; przy teksturach glTF (flipY = false) oś Y jest odwrócona.
      material.normalScale.set(.8, -.8);
      material.roughnessMap = material.metalnessMap = maps.orm;
      material.roughness = material.metalness = 1;
      material.envMapIntensity = 1.4;
      material.needsUpdate = true;
    }));
  }

  private loadPbr(name: string) {
    if (!this.pbrCache.has(name)) {
      const load = (kind: 'color' | 'normal' | 'orm') => this.textureLoader.loadAsync(TEXTURE_URL(name, kind)).then(texture => {
        texture.flipY = false;
        texture.colorSpace = kind === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        texture.anisotropy = 4;
        return texture;
      });
      this.pbrCache.set(name, Promise.all([load('color'), load('normal'), load('orm')])
        .then(([color, normal, orm]) => ({ color, normal, orm }))
        .catch(() => null));
    }
    return this.pbrCache.get(name)!;
  }

  /** Materiał postaci dla strony: białe zostają jasne, czarne są przyciemnione i chłodniejsze. */
  private materialFor(source: THREE.Material, white: boolean) {
    const key = `${source.uuid}:${white}`;
    if (!this.sideMaterials.has(key)) {
      const material = source.clone() as StandardMaterial;
      if (white) {
        material.color.set(0xfff4e6);
      } else {
        // Czarni: ciemniejsi i chłodniejsi, z mniejszą szorstkością (jak oksydowana stal i czarna skóra).
        material.color.set(0x5c5664);
        material.emissive = new THREE.Color(0x12030a);
        if (material.roughnessMap) {
          material.roughness = .8;
        } else {
          material.roughness = .6;
          material.metalness = .25;
        }
      }
      this.sideMaterials.set(key, material);
    }
    return this.sideMaterials.get(key)!;
  }

  createPiece(p: string): HeroPiece {
    const t = p.toLowerCase() as PieceType;
    const w = p === p.toUpperCase();
    const character = PIECE_CHARACTERS[t];
    const template = this.templates[character]!;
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

    const bones: Record<string, THREE.Bone> = {};
    let weapon: THREE.Mesh | null = null as THREE.Mesh | null;
    const meshes: THREE.SkinnedMesh[] = [];
    model.traverse((object: any) => {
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
      const box = weapon.geometry.boundingBox!;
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
      crown.position.y = (CROWN_OFFSET[character] ?? .25) / headScale;
      bones.Head.add(crown);
    }

    const mixer = new THREE.AnimationMixer(model);
    const actions: Record<string, THREE.AnimationAction> = {};
    for (const clip of template.clips) actions[clip.name] = mixer.clipAction(clip);
    const tempo = .92 + Math.random() * .16;
    const idle = actions.Idle;
    idle.timeScale = tempo;
    idle.play();
    idle.time = Math.random() * idle.getClip().duration;

    const data: Piece['userData'] & HeroData = {
      p, t, w, character, rig, model, pedestal, mixer, actions, bones, weapon, meshes, tip, wpn: tip.parent!, hitbox,
      headAnchor: bones.Head || root,
      pedestalHeight: PEDESTAL_HEIGHT,
      current: idle, height: HEIGHT[t] + PEDESTAL_HEIGHT, scale, collapsed: [],
      attackClips: ATTACK_CLIPS[character], style: FIGHT_STYLE[character],
      gait: { Walk: template.gait.Walk * scale, Run: template.gait.Run * scale },
      tempo, flinch: { angle: 0, velocity: 0 }, lookTarget: null,
    };
    root.userData = data;
    return root as unknown as HeroPiece;
  }

  /** Korona króla albo diadem hetmana (wymiary w jednostkach planszy). */
  private createCrown(king: boolean, white: boolean) {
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
    group.traverse((o: any) => { if (o.isMesh) o.castShadow = true; });
    return group;
  }
}

/** Płynne przejście do klipu; zwraca akcję. once: zagraj raz i zatrzymaj na ostatniej klatce. */
/**
 * Prędkość ciała w klipach chodu i biegu (klipy są „w miejscu”): stopa w fazie podporu cofa się
 * z prędkością ciała, więc zakres jej ruchu w przód–tył to długość kroku, a cykl ma dwa kroki.
 * Dzięki temu tempo klipu można dopasować do rzeczywistej prędkości — stopy nie ślizgają się.
 */
function measureGait(scene: THREE.Object3D, clips: THREE.AnimationClip[]): Record<'Walk' | 'Run', number> {
  const clone = SkeletonUtils.clone(scene);
  const mixer = new THREE.AnimationMixer(clone);
  const foot = clone.getObjectByName('FootL');
  const speed = (name: 'Walk' | 'Run', fallback: number) => {
    const clip = clips.find(c => c.name === name);
    if (!clip || !foot) return fallback;
    const action = mixer.clipAction(clip).play();
    let min = Infinity, max = -Infinity;
    const p = new THREE.Vector3();
    for (let i = 0; i < 48; i++) {
      mixer.setTime(clip.duration * i / 48);
      clone.updateMatrixWorld(true);
      foot.getWorldPosition(p);
      min = Math.min(min, p.z);
      max = Math.max(max, p.z);
    }
    action.stop();
    return (max - min) * 2 / clip.duration || fallback;
  };
  return { Walk: speed('Walk', 1.2), Run: speed('Run', 3.5) };
}

export function playClip(piece: HeroPiece, name: string, { fade = .15, once = false, timeScale = 1 } = {}) {
  const u = piece.userData;
  const next = u.actions[name];
  if (!next) return null;
  next.reset();
  // Zapętlone klipy (oddech, postawa) startują w losowej fazie i we własnym tempie figury.
  if (!once) next.time = Math.random() * next.getClip().duration;
  next.timeScale = timeScale * (once ? 1 : u.tempo);
  next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
  next.clampWhenFinished = once;
  next.enabled = true;
  if (u.current && u.current !== next) next.crossFadeFrom(u.current, fade, false);
  next.play();
  u.current = next;
  return next;
}
