import * as THREE from 'three';
import type { Move } from '../chess/engine.ts';

/** Znaczniki na planszy: zaznaczona figura, możliwe ruchy i bicia, ostatni ruch, szach. */
export class BoardMarkers {
  private readonly scene: THREE.Scene;
  private readonly squarePosition: (square: number) => THREE.Vector3;
  private readonly selection: THREE.Mesh[] = [];
  private readonly lastMove: THREE.Mesh[] = [];
  private readonly check: THREE.Mesh[] = [];
  private readonly ring = new THREE.RingGeometry(.36, .46, 32);
  private readonly dot = new THREE.CircleGeometry(.13, 20);
  private readonly captureRing = new THREE.RingGeometry(.38, .47, 4);
  private readonly tile = new THREE.PlaneGeometry(.98, .98);
  private readonly selectedMaterial = BoardMarkers.material(0xf0c050);
  private readonly moveMaterial = BoardMarkers.material(0xe8dcc0);
  private readonly captureMaterial = BoardMarkers.material(0xff2a1a);
  private readonly checkMaterial = BoardMarkers.material(0xff1a0a);
  private readonly lastMaterial = new THREE.MeshBasicMaterial({ color: 0xc89a2a, transparent: true, opacity: .22, depthWrite: false });

  constructor(scene: THREE.Scene, squarePosition: (square: number) => THREE.Vector3) {
    this.scene = scene;
    this.squarePosition = squarePosition;
  }

  private static material(color: number) {
    return new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .75, depthWrite: false });
  }

  /** Zaznacza figurę i jej ruchy (z awansów pokazuje jeden znacznik na pole). */
  showSelection(square: number, moves: Move[]) {
    this.clearSelection();
    this.add(this.ring, this.selectedMaterial, square, this.selection);
    for (const m of moves) {
      if (m.from !== square || (m.promo && m.promo !== 'q')) continue;
      this.add(m.cap ? this.captureRing : this.dot, m.cap ? this.captureMaterial : this.moveMaterial, m.to, this.selection);
    }
  }

  clearSelection() { this.clear(this.selection); }

  showLastMove(from: number, to: number) {
    this.clear(this.lastMove);
    this.add(this.tile, this.lastMaterial, from, this.lastMove, .004);
    this.add(this.tile, this.lastMaterial, to, this.lastMove, .004);
  }

  clearLastMove() { this.clear(this.lastMove); }

  /** Czerwony pierścień pod szachowanym królem; null = brak szacha. */
  showCheck(kingSquare: number | null) {
    this.clear(this.check);
    if (kingSquare !== null) this.add(this.ring, this.checkMaterial, kingSquare, this.check, .014);
  }

  clearAll() { [this.selection, this.lastMove, this.check].forEach(list => this.clear(list)); }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material, square: number, list: THREE.Mesh[], y = .012) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    if (geometry === this.captureRing) mesh.rotation.z = Math.PI / 4;
    mesh.position.copy(this.squarePosition(square)).setY(y);
    this.scene.add(mesh);
    list.push(mesh);
  }

  private clear(list: THREE.Mesh[]) {
    list.forEach(mesh => this.scene.remove(mesh));
    list.length = 0;
  }
}
