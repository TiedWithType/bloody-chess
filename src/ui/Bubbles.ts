/**
 * Dymki z reakcjami figur. Każdy dymek to element HTML przyklejony do głowy figury:
 * co klatkę rzutujemy jej pozycję 3D na ekran.
 */
import * as THREE from 'three';
import type { Piece } from '../skins/Skin.ts';

// Teksty reakcji leżą w i18n.ts (randomReaction).
const MAX_BUBBLES = 4;
export type BubbleTone = 'victim' | 'attacker' | 'neutral';
interface Bubble { el: HTMLElement; piece: Piece; until: number }

export class Bubbles {
  private readonly items: Bubble[] = [];
  private readonly point = new THREE.Vector3();
  private readonly camera: THREE.Camera;
  private readonly container: HTMLElement;

  constructor(camera: THREE.Camera, container: HTMLElement) {
    this.camera = camera;
    this.container = container;
  }

  /** tone: 'victim' | 'attacker' | 'neutral'; tekst trafia przez textContent. */
  show(piece: Piece | null | undefined, text: string | undefined, { tone = 'neutral' as BubbleTone, delay = 0, duration = 4.2 } = {}) {
    if (!piece || !text) return;
    setTimeout(() => {
      if (!piece.parent) return;
      while (this.items.length >= MAX_BUBBLES) this.remove(this.items[0]);
      const el = document.createElement('div');
      el.className = `bubble ${tone}`;
      el.textContent = text;
      this.container.appendChild(el);
      const item: Bubble = { el, piece, until: performance.now() + duration * 1000 };
      this.items.push(item);
      requestAnimationFrame(() => el.classList.add('in'));
    }, delay * 1000);
  }

  private remove(item: Bubble) {
    item.el.remove();
    this.items.splice(this.items.indexOf(item), 1);
  }

  clear() { [...this.items].forEach(item => this.remove(item)); }

  /** Wywoływane co klatkę po ustawieniu kamery. */
  update(hidden: boolean) {
    const now = performance.now();
    const width = innerWidth, height = innerHeight;
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    for (const item of [...this.items]) {
      if (now > item.until || !item.piece.parent) {
        item.el.classList.remove('in');
        if (now > item.until + 300 || !item.piece.parent) this.remove(item);
        continue;
      }
      // Dymek nad głową postaci, niezależnie od animacji (punkt podaje skórka).
      (item.piece.userData.headAnchor || item.piece).getWorldPosition(this.point);
      this.point.y += .32;
      this.point.project(this.camera);
      const visible = !hidden && this.point.z < 1;
      item.el.style.visibility = visible ? 'visible' : 'hidden';
      if (!visible) continue;
      const x = Math.min(width - 90, Math.max(90, (this.point.x * .5 + .5) * width));
      let y = (-this.point.y * .5 + .5) * height;
      // Dymki, które by się nałożyły, przesuwamy w górę nad poprzednie.
      const w = item.el.offsetWidth, h = item.el.offsetHeight;
      for (let moved = true, guard = 0; moved && guard < 6; guard++) {
        moved = false;
        for (const r of placed) {
          if (Math.abs(r.x - x) < (r.w + w) / 2 + 4 && y > r.y - r.h - 4 && y - h < r.y + 4) { y = r.y - r.h - 8; moved = true; }
        }
      }
      placed.push({ x, y, w, h });
      item.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    }
  }
}
