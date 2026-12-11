import * as THREE from 'three';
import type { SoundEngine } from '../audio/SoundEngine.ts';

/**
 * Obsługuje orbitowanie kamery, zoom dotykowy/myszką, wybór pola przez raycasting
 * oraz tymczasowe ujęcia kamery podczas ważnych zdarzeń gry.
 */
export interface CameraDeps {
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  sound: SoundEngine;
  /** plansza i przeliczenie punktu trafienia na pole */
  board: THREE.Object3D;
  squareAt: (point: THREE.Vector3) => number | null;
  /** obiekty, w które celuje dotyk (hitboxy figur) */
  getPieces: () => THREE.Object3D[];
  onSquareSelected: (square: number) => void;
}

export class CameraController {
  /** th – obrót wokół planszy, ph – nachylenie, zoom – mnożnik odległości */
  readonly orbit = { th: 0, ph: .92, zoom: 1 };
  /** ujęcie filmowe w czasie walk i mata; null = orbita */
  cinematicShot: { position: THREE.Vector3; lookAt: THREE.Vector3 } | null = null;
  readonly lookTarget = new THREE.Vector3();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly sound: SoundEngine;
  private readonly board: THREE.Object3D;
  private readonly squareAt: (point: THREE.Vector3) => number | null;
  private readonly getPieces: () => THREE.Object3D[];
  private readonly onSquareSelected: (square: number) => void;
  private readonly pointerPositions = new Map<number, { x: number; y: number }>();
  private drag: { x: number; y: number; moved: boolean; th: number; ph: number } | null = null;
  private pinch: { distance: number; zoom: number } | null = null;
  private readonly raycaster = new THREE.Raycaster();

  constructor({ camera, renderer, sound, board, squareAt, getPieces, onSquareSelected }: CameraDeps) {
    this.camera = camera;
    this.renderer = renderer;
    this.sound = sound;
    this.board = board;
    this.squareAt = squareAt;
    this.getPieces = getPieces;
    this.onSquareSelected = onSquareSelected;

    this.camera.position.copy(this.calculateOrbitCameraPosition());
    this.bindPointerControls();
  }

  calculateBaseCameraDistance() {
    const aspect = this.camera.aspect;
    const halfFovTangent = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return Math.min(26, Math.max(10.5, Math.max(5.6 / (halfFovTangent * aspect), 5.4 / halfFovTangent)));
  }

  calculateOrbitCameraPosition() {
    const radius = this.calculateBaseCameraDistance() * this.orbit.zoom;
    const { th, ph } = this.orbit;
    return new THREE.Vector3(
      radius * Math.sin(ph) * Math.sin(th),
      radius * Math.cos(ph),
      radius * Math.sin(ph) * Math.cos(th),
    );
  }

  /**
   * Wylicza kadr na podstawie rzeczywistych gabarytów obu modeli.
   * Dzięki temu ujęcie mieści całe figury także na wąskim ekranie telefonu.
   */
  setCinematicShot(firstPoint: THREE.Vector3, secondPoint: THREE.Vector3, closeUp: boolean, bounds: { width: number; height: number } | null = null) {
    const midpoint = firstPoint.clone().add(secondPoint).multiplyScalar(0.5);
    const direction = secondPoint.clone().sub(firstPoint).setY(0).normalize();
    const side = new THREE.Vector3(-direction.z, 0, direction.x);
    if (side.dot(this.camera.position.clone().sub(midpoint)) < 0) side.negate();

    const verticalFov = THREE.MathUtils.degToRad(this.camera.fov);
    const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * Math.max(0.25, this.camera.aspect));
    const figureHeight = Math.max(1.3, bounds?.height ?? 2.8);
    const figureWidth = Math.max(1.6, bounds?.width ?? 2.6);
    const fitHeight = figureHeight / (2 * Math.tan(verticalFov / 2));
    const fitWidth = figureWidth / (2 * Math.tan(horizontalFov / 2));
    // Nawet „zbliżenie” zachowuje bezpieczny margines wokół hełmów, broni i podstaw.
    const framingMargin = closeUp ? 1.06 : 1.24;
    const distance = Math.max(fitHeight, fitWidth) * framingMargin;
    const targetHeight = Math.max(0.5, Math.min(1.0, figureHeight * 0.45));
    const cameraLift = Math.max(0.35, distance * 0.1);

    this.cinematicShot = {
      position: midpoint.clone()
        .addScaledVector(side, distance)
        .addScaledVector(direction, -0.12)
        .setY(targetHeight + cameraLift),
      lookAt: midpoint.clone().setY(targetHeight),
    };
  }

  /** Podpina gesty obracania, powiększania i stuknięcia w planszę. */
  private bindPointerControls() {
    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', event => {
      canvas.setPointerCapture(event.pointerId);
      this.pointerPositions.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.pointerPositions.size === 1) {
        this.drag = { x: event.clientX, y: event.clientY, moved: false, th: this.orbit.th, ph: this.orbit.ph };
      }
      if (this.pointerPositions.size === 2) {
        const [first, second] = [...this.pointerPositions.values()];
        this.pinch = { distance: Math.hypot(first.x - second.x, first.y - second.y), zoom: this.orbit.zoom };
        if (this.drag) this.drag.moved = true;
      }
    });

    canvas.addEventListener('pointermove', event => {
      if (!this.pointerPositions.has(event.pointerId)) return;
      this.pointerPositions.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.pointerPositions.size === 2 && this.pinch) {
        const [first, second] = [...this.pointerPositions.values()];
        const distance = Math.hypot(first.x - second.x, first.y - second.y);
        this.orbit.zoom = Math.min(1.5, Math.max(0.5, this.pinch.zoom * this.pinch.distance / Math.max(20, distance)));
        return;
      }
      if (this.drag) {
        const deltaX = event.clientX - this.drag.x;
        const deltaY = event.clientY - this.drag.y;
        if (Math.hypot(deltaX, deltaY) > 9) this.drag.moved = true;
        if (this.drag.moved && this.pointerPositions.size === 1) {
          this.orbit.th = this.drag.th - deltaX * 0.008;
          this.orbit.ph = Math.min(1.32, Math.max(0.22, this.drag.ph - deltaY * 0.006));
        }
      }
    });

    const finishPointer = (event: PointerEvent) => {
      if (!this.pointerPositions.has(event.pointerId)) return;
      if (this.drag && !this.drag.moved && this.pointerPositions.size === 1) {
        this.handleCanvasTap(event.clientX, event.clientY);
      }
      this.pointerPositions.delete(event.pointerId);
      if (this.pointerPositions.size < 2) this.pinch = null;
      if (!this.pointerPositions.size) this.drag = null;
    };
    canvas.addEventListener('pointerup', finishPointer);
    canvas.addEventListener('pointercancel', event => {
      this.pointerPositions.delete(event.pointerId);
      if (!this.pointerPositions.size) this.drag = null;
      this.pinch = null;
    });
    canvas.addEventListener('wheel', event => {
      event.preventDefault();
      this.orbit.zoom = Math.min(1.5, Math.max(0.5, this.orbit.zoom * (event.deltaY > 0 ? 1.08 : 0.93)));
    }, { passive: false });
  }

  /** Zamienia współrzędne ekranu na promień 3D i rozpoznaje klikniętą figurę/pole. */
  private handleCanvasTap(clientX: number, clientY: number) {
    this.sound.init();
    const canvas = this.renderer.domElement;
    const bounds = canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(
      (clientX - bounds.left) / bounds.width * 2 - 1,
      -(clientY - bounds.top) / bounds.height * 2 + 1,
    ), this.camera);

    const pieces = this.getPieces().filter(Boolean);
    let hit = this.raycaster.intersectObjects(pieces, true)[0];
    if (hit) {
      let object: THREE.Object3D | null = hit.object;
      while (object && object.userData.sq === undefined) object = object.parent;
      if (object && object.userData.p) {
        this.onSquareSelected(object.userData.sq);
        return;
      }
    }
    hit = this.raycaster.intersectObject(this.board, true)[0];
    const square = hit ? this.squareAt(hit.point) : null;
    if (square !== null) this.onSquareSelected(square);
  }

  /** Płynnie przesuwa kamerę do celu; zwraca pozycję bazową przed potrząsaniem. */
  update(deltaTime: number, rotateWhileMenuOpen = false) {
    if (rotateWhileMenuOpen) this.orbit.th += deltaTime * 0.12;
    const targetPosition = this.cinematicShot ? this.cinematicShot.position : this.calculateOrbitCameraPosition();
    const targetLookAt = this.cinematicShot ? this.cinematicShot.lookAt : new THREE.Vector3();
    const smoothing = 1 - Math.exp(-deltaTime * 7);
    this.camera.position.lerp(targetPosition, smoothing);
    this.lookTarget.lerp(targetLookAt, smoothing);
    return this.camera.position.clone();
  }
}
