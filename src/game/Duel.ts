import * as THREE from 'three';
import type { AnimationManager } from '../animation/AnimationManager.ts';
import type { Announcer } from '../audio/Announcer.ts';
import type { SoundEngine } from '../audio/SoundEngine.ts';
import type { EffectsManager } from '../effects/EffectsManager.ts';
import type { EmberField } from '../effects/EmberField.ts';
import type { WeaponTrail } from '../effects/WeaponTrail.ts';
import type { CameraController } from '../scene/CameraController.ts';
import type { SceneManager } from '../scene/SceneManager.ts';
import type { Piece, Skin } from '../skins/Skin.ts';
import { finisherName, pieceName, t } from '../ui/i18n.ts';
import type { Hud } from '../ui/Hud.ts';
import type { GameClock } from './GameClock.ts';

export interface DuelDeps {
  stage: SceneManager;
  effects: EffectsManager;
  embers: EmberField;
  trails: [WeaponTrail, WeaponTrail];
  camera: CameraController;
  announcer: Announcer;
  sound: SoundEngine;
  clock: GameClock;
  animation: AnimationManager;
  hud: Hud;
}

/**
 * Pojedynek przy biciu: plansza znika, walczący stają na arenie, wymieniają ciosy,
 * zwycięzca wykonuje egzekucję. Wygląd i ruchy postaci dostarcza skórka; tu jest scenariusz,
 * arena, kamera, napisy i lektor.
 */
export class Duel {
  /** walczący w trakcie pojedynku (null poza walką) */
  active: { A: Piece; V: Piece } | null = null;
  private firstBlood = false;
  private readonly deps: DuelDeps;

  constructor(deps: DuelDeps) { this.deps = deps; }

  /** Nowa partia: pierwsza walka znów ogłasza „pierwszą krew”. */
  reset() {
    this.active = null;
    this.firstBlood = false;
  }

  /**
   * A bije V. Kończy się, gdy szczątki V zniknęły, a A stoi z powrotem na swoim polu
   * (dalszy ruch na pole V robi już gra).
   */
  async fight(skin: Skin, A: Piece, V: Piece, fullFights: boolean) {
    const { stage, effects, embers, trails, camera, announcer, sound, clock, animation, hud } = this.deps;
    const wait = animation.wait.bind(animation);
    const home = A.position.clone(), target = V.position.clone();
    const midpoint = home.clone().add(target).multiplyScalar(.5).setY(0);
    const dir = target.clone().sub(home).setY(0).normalize();
    const duel = { midpoint, dir, side: new THREE.Vector3(-dir.z, 0, dir.x) };
    this.active = { A, V };
    clock.skip = false;

    // Na czas pojedynku widać tylko walczących, światła, żar i smugi.
    const snapshot = stage.scene.children.map(object => ({ object, visible: object.visible }));
    for (const { object } of snapshot) {
      if (object !== A && object !== V && !(object as THREE.Light).isLight && !object.userData.keepInCombat) object.visible = false;
    }
    const arena = this.createArena(midpoint);
    stage.setArenaFloor({ x: midpoint.x, z: midpoint.z, r: 3.15 });
    effects.arenaActive = true;
    embers.setCenter(midpoint.x, midpoint.z);

    trails[0].attach(A);
    trails[1].attach(V);
    hud.showCombatTitle(pieceName(A.userData.w, A.userData.t), pieceName(V.userData.w, V.userData.t));
    announcer.announce(this.firstBlood ? 'fight' : 'firstBlood');
    this.firstBlood = true;
    skin.arrange(A, V, duel);
    const bounds = skin.cameraBounds(A, V);
    camera.setCinematicShot(A.position, V.position, false, bounds);
    await skin.enterArena(A, V, duel);

    if (fullFights) {
      const techniques = skin.pickTechniques(A, V);
      for (let i = 0; i < techniques.length; i++) {
        camera.setCinematicShot(A.position, V.position, i % 2 === 1, bounds);
        await skin.playTechnique(techniques[i], A, V);
      }
    }
    await skin.finalStrike(A, V);

    const kind = skin.finishers[A.userData.t];
    camera.setCinematicShot(A.position, V.position, true, bounds);
    await wait(.22);
    hud.showBanner(t('execution'), finisherName(kind));
    announcer.announce(kind, { priority: 2 });
    sound.gong();
    await wait(.35);
    trails[1].detach();
    clock.slow(1.5);
    await skin.execute(kind, A, V, duel);
    await wait(.5);
    skin.release(V);
    await effects.removeFallenRemains(V);

    trails[0].detach();
    A.position.copy(home);
    skin.leaveArena(A);
    camera.cinematicShot = null;
    this.disposeArena(arena);
    stage.setArenaFloor(null);
    effects.arenaActive = false;
    effects.removeOffBoardArenaDecals();
    embers.setCenter(0, 0);
    for (const { object, visible } of snapshot) if (object !== V && object.parent) object.visible = visible;
    hud.hideCombatTitle();
    this.active = null;
    clock.skip = false;
  }

  /** Okrągły podest z pierścieniami i dwoma światłami; górna powierzchnia na y = 0 (krew ląduje na nim). */
  private createArena(center: THREE.Vector3) {
    const group = new THREE.Group();
    group.position.set(center.x, 0, center.z);
    // Podest z tego samego czarnego marmuru z krwistymi żyłkami co ciemne pola planszy.
    const platformMaterial = this.deps.stage.stoneMaterial('board-dark', 2, { color: 0xffffff, metalness: .1, envMapIntensity: 1.2 });
    const trimMaterial = new THREE.MeshStandardMaterial({ color: 0x6f171d, roughness: .28, metalness: .82, emissive: 0x260006, emissiveIntensity: .8 });
    const darkRingMaterial = new THREE.MeshStandardMaterial({ color: 0x171a22, roughness: .28, metalness: .88, emissive: 0x08070b, emissiveIntensity: .18 });
    const platform = new THREE.Mesh(new THREE.CylinderGeometry(3.15, 3.35, .24, 56), platformMaterial);
    platform.position.y = -.12;
    platform.receiveShadow = true;
    group.add(platform);
    for (const [radius, tube, material] of [[2.78, .045, trimMaterial], [3.12, .035, darkRingMaterial]] as const) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 64), material);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = .005;
      group.add(ring);
    }
    const redLight = new THREE.PointLight(0xff2638, 55, 9, 2);
    redLight.position.set(-2.2, 3.3, -1.6);
    const goldLight = new THREE.PointLight(0xffc27a, 70, 8, 2);
    goldLight.position.set(2.1, 2.8, 1.5);
    group.add(redLight, goldLight);
    this.deps.stage.scene.add(group);
    return group;
  }

  private disposeArena(arena: THREE.Group) {
    this.deps.stage.scene.remove(arena);
    arena.traverse((object: any) => {
      object.geometry?.dispose();
      if (object.material) [].concat(object.material).forEach((m: THREE.Material) => m.dispose());
    });
  }
}
