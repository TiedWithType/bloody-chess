import * as THREE from 'three';

/**
 * Skórka = komplet figur z ich animacjami: wygląd, chód, wymiana ciosów i egzekucje.
 * Plansza, arena, kamera, napisy, lektor i krew są wspólne — dostarcza je gra przez SkinContext.
 * Nowa skórka: klasa dziedzicząca po Skin + wpis w skins/index.ts (+ zasoby w public/skins/<id>/).
 */

export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

/** Figura w scenie. userData zawiera co najmniej to, czego potrzebuje gra. */
export interface Piece extends THREE.Object3D {
  userData: {
    /** symbol z silnika (wielka litera = białe) */
    p: string;
    t: PieceType;
    w: boolean;
    /** pole planszy (0–63) albo undefined poza planszą */
    sq?: number;
    /** punkt nad którym wiszą dymki */
    headAnchor: THREE.Object3D;
    /** to, w co celuje dotyk (niewidoczny cylinder albo cała figura) */
    hitbox: THREE.Object3D;
    /** koniec broni i jej grupa — do smug ostrza */
    tip: THREE.Object3D;
    wpn: THREE.Object3D;
    [key: string]: any;
  };
}

/** Wspólne usługi gry przekazywane skórkom. */
export interface SkinContext {
  scene: THREE.Scene;
  effects: any;
  sound: any;
  flash: THREE.PointLight & { level: number };
  clock: { hitStop(ms: number): void; slow(seconds: number): void; skip: boolean };
  ease: Record<'in' | 'out' | 'io' | 'lin', (k: number) => number>;
  tween(duration: number, update: (k: number) => void, easing?: (k: number) => number): Promise<void>;
  wait(seconds: number): Promise<void>;
  animateProperty(object: object, property: string, target: number, duration: number, easing?: (k: number) => number): Promise<void>;
  faceTowards(object: THREE.Object3D, point: THREE.Vector3, duration: number): Promise<void>;
  moveObject(object: THREE.Object3D, to: THREE.Vector3, duration: number, jump?: boolean): Promise<void>;
  shake(amount: number): void;
  /** iskry, rozbłysk, błysk światła, stop-klatka i brzęk */
  impact(position: THREE.Vector3, color?: number, strength?: number): void;
  random(a?: number, b?: number): number;
}

/** Ustawienie pojedynku: środek areny, kierunek od atakującego do obrońcy i bok. */
export interface Duel {
  midpoint: THREE.Vector3;
  dir: THREE.Vector3;
  side: THREE.Vector3;
}

export interface CameraBounds { width: number; height: number }

export abstract class Skin {
  /** identyfikator = nazwa katalogu w js/skins i public/skins */
  abstract readonly id: string;
  /** egzekucja każdej figury (klucze: nazwy w i18n `finisher` i rodzaje kwestii lektora) */
  abstract readonly finishers: Record<PieceType, string>;
  /** wymiany ciosów losowane przed egzekucją */
  abstract readonly techniques: readonly string[];

  protected readonly pieces = new Set<Piece>();
  protected readonly ctx: SkinContext;
  private lastCombo = '';

  // Bez skrótu `constructor(private ctx)`: Node uruchamia testy z samym usuwaniem typów.
  constructor(ctx: SkinContext) { this.ctx = ctx; }

  /** Wczytuje zasoby; onProgress dostaje 0–1. */
  async load(_onProgress: (progress: number) => void): Promise<void> {}

  abstract createPiece(code: string): Piece;

  /** Figura opuszcza grę (zbita i sprzątnięta albo zastąpiona przy awansie). */
  release(piece: Piece): void { this.pieces.delete(piece); }

  /** Co klatkę, czasem gry (z uwzględnieniem zwolnień). */
  update(_delta: number, _time: number): void {}

  /** Przejście figury na pole `to`. jump: skoczek przeskakuje nad innymi. */
  abstract travel(piece: Piece, to: THREE.Vector3, jump: boolean): Promise<void>;

  /** Ustawia walczących na arenie (od razu, przed ustawieniem kamery). */
  abstract arrange(A: Piece, V: Piece, duel: Duel): void;
  /** Wejście na arenę: dobiegnięcie, dobycie broni, wycelowanie… */
  abstract enterArena(A: Piece, V: Piece, duel: Duel): Promise<void>;
  /** Kadr kamery w walce (szerokość i wysokość obu figur). */
  cameraBounds(_A: Piece, _V: Piece): CameraBounds { return { width: 1.55, height: 1.25 }; }
  /** Jedna wymiana ciosów z listy `techniques`. */
  abstract playTechnique(name: string, A: Piece, V: Piece): Promise<void>;
  /** Ostatni, rozstrzygający cios przed egzekucją. */
  abstract finalStrike(A: Piece, V: Piece): Promise<void>;
  /** Egzekucja rodzaju `kind` (z `finishers`). */
  abstract execute(kind: string, A: Piece, V: Piece, duel: Duel): Promise<void>;
  /** Zwycięzca wraca do zwykłej pozy (pozycję na polu ustawia gra). */
  abstract leaveArena(A: Piece): void;
  /** Król ginie po macie. */
  abstract finishKing(king: Piece): Promise<void>;

  /** Losuje 2–3 różne wymiany; nie powtarza sekwencji z poprzedniej walki. Pusta lista = bez wymiany ciosów. */
  pickTechniques(_A?: Piece, _V?: Piece, random = Math.random): string[] {
    const pool = [...this.techniques];
    const draw = () => {
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      return pool.slice(0, 2 + Math.floor(random() * 2));
    };
    let combo = draw();
    for (let attempt = 0; combo.join('|') === this.lastCombo && attempt < 8; attempt++) combo = draw();
    if (combo.join('|') === this.lastCombo) combo[combo.length - 1] = this.techniques.find(name => !combo.includes(name))!;
    this.lastCombo = combo.join('|');
    return combo;
  }

  protected towards(from: THREE.Object3D, to: THREE.Object3D): THREE.Vector3 {
    return to.position.clone().sub(from.position).setY(0).normalize();
  }

  /** Odrzut celu od źródła i powrót. */
  protected knockback(target: Piece, source: Piece, amount: number, duration = .25): Promise<void> {
    const d = this.towards(source, target), p0 = target.position.clone();
    return this.ctx.tween(duration, k => {
      const s = Math.sin(k * Math.PI) * amount;
      target.position.set(p0.x + d.x * s, p0.y, p0.z + d.z * s);
    });
  }
}
