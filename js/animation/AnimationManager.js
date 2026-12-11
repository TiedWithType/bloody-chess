/**
 * Centralny zegar animacji. Przechowuje tweeny i udostępnia metody
 * do płynnego zmieniania właściwości oraz przemieszczania modeli.
 */
export class AnimationManager {
  constructor(sound) {
    this.sound = sound;
    this.tweens = [];
    this.easing = {
      lin: t => t,
      io: t => t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2,
      out: t => 1 - (1 - t) ** 3,
      in: t => t ** 3,
    };
  }

  /** Rejestruje animację i zwraca Promise kończący się po jej zakończeniu. */
  animateOverTime(duration, update, easing = this.easing.io) {
    return new Promise(resolve => {
      this.tweens.push({ elapsed: 0, duration: Math.max(duration, 1e-4), update, easing, resolve });
      update(0);
    });
  }

  waitForAnimation(duration) { return this.animateOverTime(duration, () => {}); }

  /** Animuje pojedynczą właściwość obiektu od aktualnej do docelowej wartości. */
  animateProperty(object, property, target, duration, easing = this.easing.io) {
    const start = object[property];
    return this.animateOverTime(duration, progress => {
      object[property] = start + (target - start) * progress;
    }, easing);
  }

  /** Obraca figurę najkrótszą drogą do wskazanego kąta. */
  rotateY(object, angle, duration = 0.2) {
    const current = object.rotation.y;
    const difference = ((angle - current) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
    return this.animateProperty(object.rotation, 'y', current + difference, duration);
  }

  faceTowards(object, point, duration) {
    const angle = Math.atan2(point.x - object.position.x, point.z - object.position.z);
    return this.rotateY(object, angle, duration);
  }

  /** Przesuwa model po linii prostej; opcjonalnie dodaje podskok. */
  moveObject(object, destination, duration, jump = false) {
    const start = object.position.clone();
    const distance = start.distanceTo(destination);
    const steps = Math.max(1, Math.round(distance * 2.2));
    let previousStep = -1;

    return this.animateOverTime(duration, progress => {
      object.position.lerpVectors(start, destination, progress);
      if (jump) {
        object.position.y = Math.sin(progress * Math.PI) * (0.6 + distance * 0.15);
        if (progress >= 1) this.sound.thud(0.5);
        return;
      }
      object.position.y = Math.abs(Math.sin(progress * Math.PI * steps)) * 0.07;
      const currentStep = Math.floor(progress * steps * 2);
      if (currentStep !== previousStep) {
        previousStep = currentStep;
        this.sound.step();
      }
    }, jump ? this.easing.io : this.easing.lin);
  }

  /** Aktualizuje wszystkie aktywne animacje; wywoływane w pętli renderującej. */
  update(deltaTime) {
    for (let index = this.tweens.length - 1; index >= 0; index--) {
      const tween = this.tweens[index];
      tween.elapsed += deltaTime;
      const progress = Math.min(1, tween.elapsed / tween.duration);
      tween.update(tween.easing(progress));
      if (progress >= 1) {
        this.tweens.splice(index, 1);
        tween.resolve();
      }
    }
  }
}
