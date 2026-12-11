import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { LegacyPiece } from './PieceFactory.ts';

/**
 * Stojące figury klasycznej skórki rysowane tanio.
 *
 * Figura z ruchomymi częściami to 16–19 siatek (ok. 600 wywołań rysowania na pełnej planszy, ~1100 z cieniami).
 * Figura stojąca na polu nie rusza częściami, więc:
 *  1. każdy typ figury (np. biały pion) jest raz „wypiekany” w pozie spoczynku w jedną bryłę na rodzaj
 *     powierzchni — matową, metalową i świecącą — z kolorami w wierzchołkach;
 *  2. wszystkie stojące figury danego typu rysuje jedna siatka instancjonowana na rodzaj powierzchni.
 * Na całą planszę wychodzi ok. 30 wywołań. Figura, która idzie, walczy albo ginie, jest „budzona”:
 * pokazuje się jej wersja z ruchomymi częściami, a instancja znika — wygląd i animacje się nie zmieniają.
 *
 * Uśpiona figura zostaje w scenie (niewidoczna): dalej trafia w nią dotyk, kotwiczą się na niej dymki,
 * a gra może ją przesuwać i skalować — instancja co klatkę kopiuje jej macierz.
 */
type Surface = 'matte' | 'metal' | 'glow';
const SURFACES: Surface[] = ['matte', 'metal', 'glow'];
/** Ile instancji jednego typu może stać na planszy (8 pionów + awanse z zapasem). */
const CAPACITY = 12;

export class StaticPieces {
  /** grupa w scenie — chowana razem z planszą na czas pojedynku */
  readonly layer = new THREE.Group();
  private readonly meshes = new Map<string, Partial<Record<Surface, THREE.InstancedMesh>>>();
  private readonly sleeping = new Set<LegacyPiece>();
  private readonly materials: Record<Surface, THREE.Material> = {
    matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .06 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .3, metalness: .85, envMapIntensity: 1.2 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
  };
  private readonly build: (code: string) => LegacyPiece;

  /** build — tworzy świeżą figurę w pozie spoczynku (do wypieczenia). */
  constructor(scene: THREE.Scene, build: (code: string) => LegacyPiece) {
    this.build = build;
    scene.add(this.layer);
  }

  /** Figura stoi: chowa części, rysuje instancję. */
  sleep(piece: LegacyPiece) {
    this.ensure(piece.userData.p);
    piece.visible = false;
    this.sleeping.add(piece);
  }

  /** Figura się rusza: pokazuje części, instancja znika (od następnej synchronizacji). */
  wake(piece: LegacyPiece) {
    piece.visible = true;
    if (this.sleeping.delete(piece)) this.sync();
  }

  forget(piece: LegacyPiece) {
    if (this.sleeping.delete(piece)) this.sync();
  }

  /** Przepisuje macierze uśpionych figur do instancji (co klatkę: gra może je przesuwać i unosić). */
  sync() {
    const counts = new Map<string, number>();
    for (const piece of this.sleeping) {
      const code = piece.userData.p;
      const index = counts.get(code) ?? 0;
      if (index >= CAPACITY) continue;
      counts.set(code, index + 1);
      piece.updateMatrixWorld();
      for (const mesh of Object.values(this.meshes.get(code)!)) mesh.setMatrixAt(index, piece.matrixWorld);
    }
    for (const [code, set] of this.meshes) {
      for (const mesh of Object.values(set)) {
        mesh.count = counts.get(code) ?? 0;
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  /** Wypieka typ figury przy pierwszym użyciu: wszystkie widoczne siatki w pozie spoczynku, pogrupowane po powierzchni. */
  private ensure(code: string) {
    if (this.meshes.has(code)) return;
    const model = this.build(code);
    model.updateMatrixWorld(true);
    const parts: Record<Surface, THREE.BufferGeometry[]> = { matte: [], metal: [], glow: [] };
    model.traverse((object: any) => {
      if (!object.isMesh || !isVisible(object)) return;
      const material = object.material as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial;
      const surface: Surface = material.isMeshBasicMaterial || (material.emissiveIntensity ?? 0) > .5 ? 'glow'
        : (material.metalness ?? 0) >= .4 ? 'metal' : 'matte';
      const source = object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone();
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', source.attributes.position);
      geometry.setAttribute('normal', source.attributes.normal);
      geometry.applyMatrix4(object.matrixWorld);
      // Kolor materiału (dla świecących: kolor emisji) zapisany w wierzchołkach.
      // Części scalone wcześniej przez PieceFactory mają już kolory w wierzchołkach (materiał jest wtedy biały).
      const own = material.vertexColors ? source.attributes.color : null;
      const color = surface === 'glow' && material.emissive ? material.emissive.clone().multiplyScalar(material.emissiveIntensity).add(material.color) : material.color;
      const colors = new Float32Array(geometry.attributes.position.count * 3);
      for (let i = 0, v = 0; i < colors.length; i += 3, v++) {
        colors[i] = color.r * (own ? own.getX(v) : 1);
        colors[i + 1] = color.g * (own ? own.getY(v) : 1);
        colors[i + 2] = color.b * (own ? own.getZ(v) : 1);
      }
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      parts[surface].push(geometry);
    });
    const set: Partial<Record<Surface, THREE.InstancedMesh>> = {};
    for (const surface of SURFACES) {
      if (!parts[surface].length) continue;
      const mesh = new THREE.InstancedMesh(mergeGeometries(parts[surface]), this.materials[surface], CAPACITY);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = surface !== 'glow';
      mesh.receiveShadow = true;
      mesh.visible = false;
      this.layer.add(mesh);
      set[surface] = mesh;
    }
    this.meshes.set(code, set);
    model.traverse((object: any) => object.geometry?.dispose());
    parts.matte.concat(parts.metal, parts.glow).forEach(geometry => geometry.dispose());
  }
}

/** Siatka jest widoczna, gdy ona i wszyscy przodkowie są widoczni (zaślepki ran są ukryte). */
function isVisible(object: THREE.Object3D) {
  for (let o: THREE.Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}
