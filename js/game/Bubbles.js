/**
 * Dymki z reakcjami figur. Każdy dymek to element HTML przyklejony do głowy figury:
 * co klatkę rzutujemy jej pozycję 3D na ekran.
 */
export const REACTIONS = {
  victim: ['Nieee! Brat!', 'Pomścimy cię!', 'To mógł być każdy z nas…', 'Kto to posprząta?', 'Nie patrzcie tam!',
    'Za co?!', 'Zapamiętam to!', 'Mam krew na butach…', 'Odwrót? Jaki odwrót?!', 'Był taki młody…'],
  attacker: ['Ha! Następny!', 'Czysta robota.', 'Ładnie, szefie!', 'Kto następny?', 'Chwała zwycięzcy!',
    'Ooo, to musiało boleć.', 'Jeszcze raz!', 'Plansza jest nasza!'],
  check: ['Straże! STRAŻE!', 'Ktoś mnie osłoni?!', 'To tylko zadrapanie…', 'Spokojnie, mam plan.'],
  promotion: ['Patrzcie, awansowałem!', 'Nareszcie ktoś mnie doceni.', 'Teraz porozmawiamy.'],
};
export const randomReaction = kind => REACTIONS[kind][Math.floor(Math.random() * REACTIONS[kind].length)];

const MAX_BUBBLES = 4;

export class Bubbles {
  constructor(THREE, camera, container) {
    this.camera = camera;
    this.container = container;
    this.items = [];
    this.point = new THREE.Vector3();
  }

  /** tone: 'victim' | 'attacker' | 'neutral'; tekst trafia przez textContent. */
  show(piece, text, { tone = 'neutral', delay = 0, duration = 4.2 } = {}) {
    if (!piece || !text) return;
    setTimeout(() => {
      if (!piece.parent) return;
      while (this.items.length >= MAX_BUBBLES) this.remove(this.items[0]);
      const el = document.createElement('div');
      el.className = `bubble ${tone}`;
      el.textContent = text;
      this.container.appendChild(el);
      const item = { el, piece, until: performance.now() + duration * 1000 };
      this.items.push(item);
      requestAnimationFrame(() => el.classList.add('in'));
    }, delay * 1000);
  }

  remove(item) {
    item.el.remove();
    this.items.splice(this.items.indexOf(item), 1);
  }

  clear() { [...this.items].forEach(item => this.remove(item)); }

  /** Wywoływane co klatkę po ustawieniu kamery. */
  update(hidden) {
    const now = performance.now();
    const width = innerWidth, height = innerHeight;
    const placed = [];
    for (const item of [...this.items]) {
      if (now > item.until || !item.piece.parent) {
        item.el.classList.remove('in');
        if (now > item.until + 300 || !item.piece.parent) this.remove(item);
        continue;
      }
      item.piece.userData.head.getWorldPosition(this.point);
      this.point.y += .45 * item.piece.userData.scale;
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
