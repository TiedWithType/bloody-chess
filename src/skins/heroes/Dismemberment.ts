import * as THREE from 'three';
import type { HeroPiece } from './CharacterFactory.ts';

type Triangle = [number, number, number];
interface CapturedPart { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }
/** Odcięta część: obiekt w scenie (współrzędne świata) i promień do fizyki szczątków. */
export interface SeveredPart { object: THREE.Group; radius: number; joint: THREE.Vector3; stumpBone: THREE.Object3D }

/**
 * Cięcia postaci ze szkieletem (SkinnedMesh), bez modyfikowania wspólnej geometrii modeli.
 *
 * Odcięcie części: trójkąty, których dominującą kością jest wskazana kość lub jej potomek,
 * kopiujemy w aktualnej pozie animacji do zwykłej (statycznej) siatki — to odlatujący kawałek.
 * Samą kość w żywym modelu zwijamy do zera (skala ~0), więc część znika z ciała,
 * a reszta postaci dalej się animuje (np. pada w klipie „Death”).
 *
 * Kopiujemy tylko trójkąty jeszcze nieodciętych kości, więc kolejne cięcia się nie dublują.
 */
const COLLAPSED = 1e-4;
const vertex = new THREE.Vector3();

/** Dominująca kość (indeks w szkielecie) każdego wierzchołka siatki — liczona raz na geometrię. */
const dominantCache = new WeakMap<THREE.BufferGeometry, Uint16Array>();
function dominantBones(mesh: THREE.SkinnedMesh) {
  const geometry = mesh.geometry;
  if (!dominantCache.has(geometry)) {
    const indices = geometry.attributes.skinIndex, weights = geometry.attributes.skinWeight;
    const result = new Uint16Array(indices.count);
    for (let i = 0; i < indices.count; i++) {
      let best = 0, bestWeight = -1;
      for (let k = 0; k < 4; k++) {
        const w = weights.getComponent(i, k);
        if (w > bestWeight) { bestWeight = w; best = indices.getComponent(i, k); }
      }
      result[i] = best;
    }
    dominantCache.set(geometry, result);
  }
  return dominantCache.get(geometry)!;
}

const descendantsOf = (bone: THREE.Bone) => { const set = new Set<THREE.Object3D>(); bone.traverse((o: any) => { if (o.isBone) set.add(o); }); return set; };

/**
 * Kopiuje zapozowane trójkąty skinned meshy postaci do siatek statycznych (współrzędne świata).
 * select(boneA, boneB, boneC) → czy trójkąt brać. Zwraca listę { geometry, material }.
 */
function capturePosed(
  piece: HeroPiece,
  select: (a: THREE.Bone, b: THREE.Bone, c: THREE.Bone) => boolean,
  triangleFilter: ((a: Triangle, b: Triangle, c: Triangle) => boolean) | null = null,
) {
  const u = piece.userData;
  const severed: Set<THREE.Object3D> = u.severed || (u.severed = new Set());
  const out: CapturedPart[] = [];
  piece.updateMatrixWorld(true);
  for (const mesh of u.meshes) {
    if (!mesh.isSkinnedMesh || !mesh.parent) continue;
    mesh.skeleton.update();
    const geometry = mesh.geometry;
    const position = geometry.attributes.position, uv = geometry.attributes.uv;
    const bones = mesh.skeleton.bones;
    const dominant = dominantBones(mesh);
    const index = geometry.index ? geometry.index.array : null;
    const count = index ? index.length : position.count;
    const positions: number[] = [], uvs: number[] = [];
    const posed = new Map<number, Triangle>();
    const posedVertex = (i: number): Triangle => {
      if (!posed.has(i)) {
        vertex.fromBufferAttribute(position, i);
        mesh.applyBoneTransform(i, vertex);
        vertex.applyMatrix4(mesh.matrixWorld);
        posed.set(i, vertex.toArray() as Triangle);
      }
      return posed.get(i)!;
    };
    for (let t = 0; t < count; t += 3) {
      const a = index ? index[t] : t, b = index ? index[t + 1] : t + 1, c = index ? index[t + 2] : t + 2;
      const ba = bones[dominant[a]], bb = bones[dominant[b]], bc = bones[dominant[c]];
      // Trójkąty już odciętych kości są zwinięte w punkt — pomijamy je.
      if (severed.has(ba) && severed.has(bb) && severed.has(bc)) continue;
      if (!select(ba, bb, bc)) continue;
      const pa = posedVertex(a), pb = posedVertex(b), pc = posedVertex(c);
      if (triangleFilter && !triangleFilter(pa, pb, pc)) continue;
      positions.push(...pa, ...pb, ...pc);
      if (uv) uvs.push(uv.getX(a), uv.getY(a), uv.getX(b), uv.getY(b), uv.getX(c), uv.getY(c));
    }
    if (!positions.length) continue;
    const part = new THREE.BufferGeometry();
    part.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (uv) part.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    part.computeVertexNormals();
    out.push({ geometry: part, material: mesh.material });
  }
  return out;
}

/** Składa przechwycone części w grupę ze środkiem w środku ciężkości (potrzebne fizyce szczątków). */
function assemble(parts: CapturedPart[], scene: THREE.Scene) {
  const box = new THREE.Box3();
  for (const { geometry } of parts) { geometry.computeBoundingBox(); box.union(geometry.boundingBox!); }
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const group = new THREE.Group();
  group.position.copy(center);
  for (const { geometry, material } of parts) {
    geometry.translate(-center.x, -center.y, -center.z);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    group.add(mesh);
  }
  scene.add(group);
  group.updateMatrixWorld(true);
  return { group, radius: Math.max(.04, Math.min(size.x, size.y, size.z) * .5), center };
}

/** Rana: spłaszczona, ciemnoczerwona elipsa przypięta do obiektu, w jednostkach świata. */
function woundCap(material: THREE.Material, radius: number) {
  const cap = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), material);
  cap.scale.y = .35;
  return cap;
}

export class Dismemberment {
  private readonly scene: THREE.Scene;
  private readonly goreMaterial: THREE.Material;

  constructor({ scene, goreMaterial }: { scene: THREE.Scene; goreMaterial: THREE.Material }) {
    this.scene = scene;
    this.goreMaterial = goreMaterial;
  }

  /**
   * Odcina kość `boneName` z potomkami. Zwraca { object, radius, joint } — object jest już w scenie
   * (współrzędne świata), albo null, gdy nie ma czego ciąć.
   */
  sever(piece: HeroPiece, boneName: string, { capRadius = .06 } = {}): SeveredPart | null {
    const u = piece.userData;
    const bone = u.bones[boneName];
    if (!bone || u.severed?.has(bone)) return null;
    const set = descendantsOf(bone);
    const parts = capturePosed(piece, (a, b, c) => Number(set.has(a)) + Number(set.has(b)) + Number(set.has(c)) >= 2);
    const joint = bone.getWorldPosition(new THREE.Vector3());
    if (!parts.length) return null;
    const { group, radius } = assemble(parts, this.scene);
    // Sztywne elementy przypięte do odciętych kości (twarz, broń, korona, strzały) lecą razem z częścią.
    for (const b of set) {
      for (const child of [...b.children]) if (!(child as THREE.Bone).isBone) group.attach(child);
    }
    for (const b of set) u.severed.add(b);
    bone.scale.setScalar(COLLAPSED);
    u.collapsed.push(bone);
    // Rany: na kikucie (przy kości-rodzicu) i na odciętej części.
    const stump = woundCap(this.goreMaterial, capRadius);
    this.scene.add(stump);
    stump.position.copy(joint);
    bone.parent!.attach(stump);
    const cut = woundCap(this.goreMaterial, capRadius * .9);
    cut.position.copy(joint);
    this.scene.add(cut);
    group.attach(cut);
    return { object: group, radius, joint, stumpBone: bone.parent! };
  }

  /**
   * Rozcina całą postać płaszczyzną (normalna `normal`, przez punkt `point`).
   * Ukrywa żywy model i zwraca dwie połówki [{ object, radius, side }].
   */
  splitByPlane(piece: HeroPiece, point: THREE.Vector3, normal: THREE.Vector3) {
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal.clone().normalize(), point);
    const centroid = new THREE.Vector3();
    const sideOf = (a: Triangle, b: Triangle, c: Triangle) => {
      centroid.set((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3);
      return plane.distanceToPoint(centroid);
    };
    const halves = [1, -1].map(sign => {
      const parts = capturePosed(piece, () => true, (a, b, c) => sideOf(a, b, c) * sign >= 0);
      if (!parts.length) return null;
      const assembled = assemble(parts, this.scene);
      // Płaszczyzna cięcia jako krwawa „ściana” połówki.
      const cap = new THREE.Mesh(new THREE.CircleGeometry(.16, 18), this.goreMaterial);
      cap.scale.set(.9, 2.6, 1);
      const capPosition = plane.projectPoint(assembled.group.position, new THREE.Vector3());
      cap.position.copy(capPosition).setY(assembled.group.position.y);
      cap.lookAt(capPosition.clone().addScaledVector(plane.normal, -sign));
      this.scene.add(cap);
      assembled.group.attach(cap);
      return { ...assembled, side: sign };
    }).filter(h => h !== null);
    // Rekwizyty (broń, korona) odpadają osobno — przypinamy je do bliższej połówki.
    const props: THREE.Object3D[] = [];
    piece.userData.model.traverse((object: any) => {
      if (object.isMesh && !object.isSkinnedMesh) props.push(object);
      else if (!object.isMesh && !object.isBone && object.parent?.isBone && object.children.length) props.push(object);
    });
    for (const prop of props) {
      const p = prop.getWorldPosition(new THREE.Vector3());
      const half = halves.find(h => Math.sign(plane.distanceToPoint(p) || 1) === h.side) || halves[0];
      half?.group.attach(prop);
    }
    piece.userData.model.visible = false;
    return halves.map(h => ({ object: h.group, radius: h.radius, side: h.side }));
  }

  /** Rozrywa postać na kawałki: od dłoni i stóp do tułowia. Zwraca listę kawałków. */
  explode(piece: HeroPiece) {
    const order = ['LowerArmL', 'LowerArmR', 'UpperArmL', 'UpperArmR', 'Head', 'LowerLegL', 'LowerLegR',
      'UpperLegL', 'UpperLegR', 'Torso', 'Abdomen', 'Hips'];
    const chunks: SeveredPart[] = [];
    for (const name of order) {
      const part = this.sever(piece, name, { capRadius: .045 });
      if (part) chunks.push(part);
    }
    piece.userData.model.visible = false;
    return chunks;
  }
}

/** Po każdym kroku miksera: zwinięte kości muszą zostać zwinięte (animacja nadpisuje skalę). */
export function keepCollapsed(piece: HeroPiece) {
  for (const bone of piece.userData.collapsed) bone.scale.setScalar(COLLAPSED);
}
