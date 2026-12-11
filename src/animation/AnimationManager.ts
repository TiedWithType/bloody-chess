import type * as THREE from 'three';
import type { SoundEngine } from '../audio/SoundEngine.ts';

export type Easing = (t: number) => number;
interface Tween { elapsed: number; duration: number; update: (k: number) => void; easing: Easing; resolve: () => void }

/**
 * Zegar animacji gry. Każda animacja (tween) to Promise kończący się po czasie gry —
 * zwolnienia, stop-klatki i przewijanie walki działają na wszystkie naraz.
 */
export class AnimationManager {
  readonly easing = {
    lin: (t: number) => t,
    io: (t: number) => t < .5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2,
    out: (t: number) => 1 - (1 - t) ** 3,
    in: (t: number) => t ** 3,
  };
  private tweens: Tween[] = [];
  private readonly sound: SoundEngine;

  constructor(sound: SoundEngine) { this.sound = sound; }

  /** Rejestruje animację; Promise kończy się po `duration` sekundach czasu gry. */
  tween(duration: number, update: (k: number) => void, easing: Easing = this.easing.io): Promise<void> {
    return new Promise(resolve => {
      this.tweens.push({ elapsed: 0, duration: Math.max(duration, 1e-4), update, easing, resolve });
      update(0);
    });
  }

  wait(duration: number) { return this.tween(duration, () => {}); }

  /** Animuje liczbową właściwość obiektu od bieżącej wartości do docelowej. */
  animateProperty<T extends object>(object: T, property: keyof T & string, target: number, duration: number, easing: Easing = this.easing.io) {
    const record = object as Record<string, number>;
    const start = record[property];
    return this.tween(duration, k => { record[property] = start + (target - start) * k; }, easing);
  }

  /** Obraca obiekt najkrótszą drogą do kąta. */
  rotateY(object: THREE.Object3D, angle: number, duration = .2) {
    const current = object.rotation.y;
    const difference = ((angle - current) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
    return this.animateProperty(object.rotation, 'y', current + difference, duration);
  }

  faceTowards(object: THREE.Object3D, point: THREE.Vector3, duration: number) {
    return this.rotateY(object, Math.atan2(point.x - object.position.x, point.z - object.position.z), duration);
  }

  /** Przesuwa obiekt po prostej z krokami (lekkie podskoki i dźwięk) albo jednym skokiem. */
  moveObject(object: THREE.Object3D, destination: THREE.Vector3, duration: number, jump = false) {
    const start = object.position.clone();
    const distance = start.distanceTo(destination);
    const steps = Math.max(1, Math.round(distance * 2.2));
    let previousStep = -1;
    return this.tween(duration, k => {
      object.position.lerpVectors(start, destination, k);
      if (jump) {
        object.position.y = Math.sin(k * Math.PI) * (.6 + distance * .15);
        if (k >= 1) this.sound.thud(.5);
        return;
      }
      object.position.y = Math.abs(Math.sin(k * Math.PI * steps)) * .07;
      const step = Math.floor(k * steps * 2);
      if (step !== previousStep) {
        previousStep = step;
        this.sound.step();
      }
    }, jump ? this.easing.io : this.easing.lin);
  }

  /** Porzuca wszystkie animacje (nowa partia). Ich Promise nigdy się nie kończą — kod czekający sprawdza gameId. */
  clear() { this.tweens = []; }

  update(deltaTime: number) {
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tween = this.tweens[i];
      tween.elapsed += deltaTime;
      const progress = Math.min(1, tween.elapsed / tween.duration);
      tween.update(tween.easing(progress));
      if (progress >= 1) {
        this.tweens.splice(i, 1);
        tween.resolve();
      }
    }
  }
}
