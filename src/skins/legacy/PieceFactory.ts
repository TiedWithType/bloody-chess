import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import type { Piece, PieceType } from '../Skin.ts';

/**
 * Buduje modele figur-wojowników. Każda figura ma ten sam szkielet części
 * (lower / upper / head / arm / arm2 / wpn), bo animacje walki i egzekucje
 * odczepiają i obracają właśnie te grupy.
 *
 * root (pozycja i obrót na planszy)
 *  └ rig (skala zależna od rangi figury)
 *     ├ lower  – cokół, nogi lub szata
 *     └ upper  – tors, peleryna, head, arm (broń), arm2 (tarcza / wolna ręka)
 */
const SCALE: Record<PieceType, number> = { p: .86, n: .96, b: 1, r: .98, q: 1.06, k: 1.12 };
const WIDTH: Record<PieceType, number> = { p: .9, n: 1, b: .95, r: 1.12, q: .98, k: 1.05 };
const RANK: Record<PieceType, number> = { p: .5, n: .62, b: .68, r: .62, q: .75, k: .8 };
/** Kąt broni niesionej na ramieniu; w walce broń wraca do osi ręki (0). */
export const CARRY_ANGLE = -2.2;
const PEDESTAL = [[0, 0], [.34, 0], [.35, .025], [.31, .055], [.28, .085], [.3, .105], [.25, .135], [0, .14]];

/** Części figury, którymi poruszają animacje walki i egzekucje (patrz opis na górze). */
export interface LegacyData {
  rig: THREE.Group; lower: THREE.Group; upper: THREE.Group; head: THREE.Group; arm: THREE.Group; arm2: THREE.Group;
  /** zaślepki ran: talia (dół/góra) i szyja (tułów/głowa) */
  caps: Record<'wcL' | 'wcU' | 'ncU' | 'ncH', THREE.Mesh>;
  H: number; wd: number; waist: number; neck: number; armPos: THREE.Vector3; scale: number;
}
export type LegacyPiece = Piece & { userData: Piece['userData'] & LegacyData };
export type LegacyMaterials = Record<string, THREE.Material>;

export class PieceFactory {
  private readonly materials: LegacyMaterials;
  private readonly pedestal: THREE.Vector2[];
  private readonly bucketOf: Map<THREE.Material, THREE.Material>;

  constructor(materials: LegacyMaterials) {
    this.materials = materials;
    this.pedestal = PEDESTAL.map(([x, y]) => new THREE.Vector2(x, y));
    // Wspólne materiały z kolorem w wierzchołkach: stal, czerń i złoto idą do jednej siatki,
    // tkanina, drewno i krew do drugiej. Mniej siatek = mniej wywołań rysowania na telefonie.
    const M = materials;
    const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .26, metalness: .9 });
    const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .62, metalness: .12, emissive: 0x120002, emissiveIntensity: .4 });
    this.bucketOf = new Map([[M.steel, metal], [M.blackSteel, metal], [M.gold, metal], [M.cloth, matte], [M.wood, matte], [M.gore, matte], [M.mane, matte]]);
  }

  createPiece(p: string): LegacyPiece {
    const M = this.materials;
    const t = p.toLowerCase() as PieceType;
    const w = p === p.toUpperCase();
    const mat = w ? M.w : M.b;
    const eye = w ? M.eyeW : M.eyeB;
    const wd = WIDTH[t];
    const H = RANK[t];
    const s = SCALE[t];

    const g = (name: string) => { const o = new THREE.Group(); o.name = name; return o; };
    const root = g('root'), rig = g('rig'), lower = g('lower'), upper = g('upper');
    const head = g('head'), arm = g('arm'), arm2 = g('arm2'), wpn = g('weapon');
    root.rotation.order = 'YXZ';
    root.add(rig);
    rig.scale.setScalar(s);
    rig.add(lower, upper);

    const add = (geo: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const cyl = (a: number, b: number, h: number, seg = 14, open = false, ts = 0, tl = Math.PI * 2) => new THREE.CylinderGeometry(a, b, h, seg, 1, open, ts, tl);
    const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
    const sph = (r: number, ws = 14, hs = 10) => new THREE.SphereGeometry(r, ws, hs);
    const cone = (r: number, h: number, seg = 12) => new THREE.ConeGeometry(r, h, seg);
    const torus = (r: number, tube: number, arc = Math.PI * 2) => new THREE.TorusGeometry(r, tube, 6, 24, arc);

    // ===== Cokół: klasyczny profil figury szachowej z krwawym pierścieniem =====
    add(new THREE.LatheGeometry(this.pedestal, 28), mat, lower);
    add(torus(.295, .014), M.gore, lower, 0, .1, 0, Math.PI / 2);

    // ===== Nogi albo szata =====
    const hip = .44;
    if (t === 'b' || t === 'q') {
      add(cyl(.15 * wd, .27, hip - .13, 20), mat, lower, 0, (hip + .13) / 2, 0);
      add(torus(.262, .018), M.gold, lower, 0, .15, 0, Math.PI / 2);
      add(box(.07, hip - .16, .02), M.cloth, lower, 0, (hip + .15) / 2, .2 * wd, -.17);
    } else {
      for (const side of [-1, 1]) {
        const x = side * .09 * wd;
        add(cyl(.072, .06, .15), mat, lower, x, .37, 0);
        add(sph(.058), M.steel, lower, x, .29, .015);
        add(cyl(.058, .05, .12), M.steel, lower, x, .22, 0);
        add(box(.1, .055, .17), M.blackSteel, lower, x, .165, .025);
      }
    }

    // ===== Tors =====
    const waist = hip;
    upper.position.y = waist;
    const torsoH = .26 + H * .15;
    add(cyl(.2 * wd, .15 * wd, torsoH, 16), mat, upper, 0, torsoH / 2, 0);
    const chest = add(sph(.2 * wd, 16, 10), M.steel, upper, 0, torsoH * .58, .035);
    chest.scale.set(1, torsoH * 2.4, .62);
    add(box(.03, torsoH * .55, .02), M.gold, upper, 0, torsoH * .58, .155);
    add(torus(.155 * wd, .025), M.blackSteel, upper, 0, .02, 0, Math.PI / 2);
    add(sph(.03), M.gore, upper, 0, .02, .17);
    for (const x of [-.09, 0, .09]) add(box(.085 * wd, .09, .025), x ? M.blackSteel : M.gore, upper, x * wd, -.05, .13, .12);
    // Peleryna (goniec i hetman mają szatę, więc pelerynę krótszą).
    const capeH = t === 'b' || t === 'q' ? torsoH + .12 : torsoH + .28;
    add(box(.3 * wd, capeH, .02), M.cloth, upper, 0, torsoH - capeH / 2, -.16 * wd, .12);
    add(sph(.04), M.gold, upper, .12 * wd, torsoH * .92, .1);
    add(sph(.04), M.gold, upper, -.12 * wd, torsoH * .92, .1);

    // ===== Szyja i ukryte zaślepki ran (pokazywane przy cięciach) =====
    const neck = torsoH + .02;
    head.position.y = neck;
    upper.add(head);
    const wcL = add(cyl(.15 * wd, .15 * wd, .025), M.gore, lower, 0, waist, 0);
    const wcU = add(cyl(.15 * wd, .15 * wd, .025), M.gore, upper, 0, 0, 0);
    const ncU = add(cyl(.065, .065, .025), M.gore, upper, 0, neck, 0);
    const ncH = add(cyl(.065, .065, .025), M.gore, head, 0, 0, 0);
    [wcL, wcU, ncU, ncH].forEach(part => { part.visible = false; part.name = 'cap'; });
    add(cyl(.06, .07, .07), mat, head, 0, .03, 0);

    // ===== Ręce =====
    arm.position.set(.25 * wd, torsoH * .85, 0);
    arm2.position.set(-.25 * wd, torsoH * .85, 0);
    upper.add(arm, arm2);
    for (const limb of [arm, arm2]) {
      add(sph(.105), M.blackSteel, limb, 0, .01, 0).scale.set(1.05, .75, 1);
      add(torus(.085, .012, Math.PI), M.gold, limb, 0, .03, 0, 0, Math.PI / 2);
      add(cyl(.05, .045, .15), mat, limb, 0, -.085, 0);
      add(sph(.05), M.steel, limb, 0, -.17, 0);
      add(cyl(.047, .052, .13), M.steel, limb, 0, -.24, 0);
      add(sph(.055), M.blackSteel, limb, 0, -.31, 0);
    }
    arm.rotation.x = -.35;
    arm2.rotation.x = -.3;
    wpn.position.y = -.32;
    wpn.rotation.x = CARRY_ANGLE;
    arm.add(wpn);

    // ===== Tarcza na wolnej ręce (pion, skoczek, wieża) =====
    if (t === 'p' || t === 'n') {
      const shield = g('shield');
      shield.position.set(-.02, -.24, .08);
      arm2.add(shield);
      add(cyl(.17, .17, .03, 22), mat, shield, 0, 0, 0, Math.PI / 2);
      add(torus(.17, .016), M.gold, shield);
      add(sph(.045), M.steel, shield, 0, 0, .02);
      add(box(.04, .26, .01), M.gore, shield, 0, 0, .017);
      add(box(.26, .04, .01), M.gore, shield, 0, 0, .017);
    } else if (t === 'r') {
      const shield = g('shield');
      shield.position.set(-.02, -.22, .09);
      arm2.add(shield);
      add(box(.28, .4, .035), mat, shield);
      add(box(.3, .03, .04), M.gold, shield, 0, .19, 0);
      add(box(.3, .03, .04), M.gold, shield, 0, -.19, 0);
      add(box(.05, .3, .01), M.gore, shield, 0, 0, .02);
    }

    // ===== Głowy =====
    const slit = (y: number, z: number, wdt = .12) => add(box(wdt, .022, .02), eye, head, 0, y, z);
    if (t === 'p') {
      add(sph(.122), M.blackSteel, head, 0, .14, 0);
      add(cyl(.123, .112, .11, 16), M.blackSteel, head, 0, .09, 0);
      slit(.135, .118);
      add(box(.02, .085, .02), M.steel, head, 0, .1, .122);
      add(box(.025, .06, .2), M.gore, head, 0, .27, -.01);
    } else if (t === 'r') {
      add(cyl(.13, .12, .21, 16), M.steel, head, 0, .14, 0);
      add(cyl(.155, .145, .05, 16), mat, head, 0, .27, 0);
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2;
        add(box(.06, .07, .05), mat, head, Math.sin(a) * .125, .325, Math.cos(a) * .125, 0, a, 0);
      }
      slit(.17, .128, .15);
      for (const x of [-.03, 0, .03]) add(sph(.01), M.blackSteel, head, x, .1, .126);
    } else if (t === 'n') {
      add(cyl(.075, .1, .22), mat, head, 0, .11, -.01, .28);
      add(box(.13, .14, .18), mat, head, 0, .27, .02);
      add(box(.1, .1, .21), mat, head, 0, .23, .16, .38);
      add(box(.11, .025, .19), M.steel, head, 0, .3, .12, .3);
      add(sph(.018), M.gore, head, .03, .18, .25);
      add(sph(.018), M.gore, head, -.03, .18, .25);
      add(cone(.028, .1), mat, head, .04, .38, -.02, -.15);
      add(cone(.028, .1), mat, head, -.04, .38, -.02, -.15);
      for (let i = 0; i < 6; i++) add(box(.035, .07, .05), M.cloth, head, 0, .07 + i * .055, -.075 - Math.sin(i / 5 * Math.PI) * .02, -.25);
      add(sph(.02), eye, head, .067, .3, .07);
      add(sph(.02), eye, head, -.067, .3, .07);
    } else if (t === 'b') {
      add(sph(.115, 16, 12), M.cloth, head, 0, .13, -.01);
      add(sph(.09), M.blackSteel, head, 0, .12, .03);
      add(sph(.018), eye, head, .035, .14, .11);
      add(sph(.018), eye, head, -.035, .14, .11);
      const mitre = add(cone(.115, .34, 18), mat, head, 0, .36, 0);
      mitre.scale.z = .78;
      add(cyl(.118, .118, .035, 18), M.gold, head, 0, .21, 0).scale.z = .8;
      add(box(.018, .2, .19), M.blackSteel, head, 0, .38, 0, 0, 0, .5);
      add(sph(.03), M.gold, head, 0, .54, 0);
    } else if (t === 'q') {
      add(sph(.112), mat, head, 0, .13, 0);
      slit(.14, .1, .1);
      add(cyl(.125, .105, .08, 16), M.gold, head, 0, .23, 0);
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2;
        add(cone(.022, .12), M.gold, head, Math.sin(a) * .115, .32, Math.cos(a) * .115);
        add(sph(.02), M.gore, head, Math.sin(a) * .115, .385, Math.cos(a) * .115);
      }
      add(sph(.04), M.orb, head, 0, .3, 0);
    } else {
      add(sph(.12), M.steel, head, 0, .13, 0);
      add(cyl(.122, .118, .08, 16), M.steel, head, 0, .08, 0);
      slit(.14, .115, .13);
      add(cyl(.145, .125, .12, 16), M.gold, head, 0, .25, 0);
      for (let i = 0; i < 4; i++) {
        const a = i / 4 * Math.PI * 2 + Math.PI / 4;
        add(cone(.03, .11), M.gold, head, Math.sin(a) * .13, .35, Math.cos(a) * .13);
      }
      add(box(.04, .22, .04), M.gold, head, 0, .44, 0);
      add(box(.15, .04, .04), M.gold, head, 0, .48, 0);
      add(sph(.03), M.gore, head, 0, .48, .025);
    }

    // ===== Broń (wzdłuż -Y ręki; ostrze prowadzi stroną -Z) =====
    const tip = g('tip');
    wpn.add(tip);
    if (t === 'p') {
      add(sph(.025), M.gold, wpn, 0, .05, 0);
      add(cyl(.018, .018, .1), M.wood, wpn, 0, -.01, 0);
      add(box(.16, .025, .035), M.gold, wpn, 0, -.07, 0);
      add(box(.045, .4, .012), M.steel, wpn, 0, -.28, 0);
      add(cone(.0225, .07, 4), M.steel, wpn, 0, -.515, 0, Math.PI);
      tip.position.y = -.55;
    } else if (t === 'n') {
      add(cyl(.02, .02, .74), M.wood, wpn, 0, -.25, 0);
      add(cyl(.14, .14, .02, 16, false, Math.PI / 2, Math.PI), M.steel, wpn, 0, -.54, -.01, 0, 0, Math.PI / 2);
      add(cone(.03, .12), M.steel, wpn, 0, -.54, .07, Math.PI / 2);
      add(cone(.025, .08), M.steel, wpn, 0, -.65, 0, Math.PI);
      tip.position.set(0, -.54, -.15);
    } else if (t === 'r') {
      add(cyl(.026, .026, .62), M.wood, wpn, 0, -.24, 0);
      add(box(.14, .16, .32), M.steel, wpn, 0, -.56, 0);
      add(box(.15, .03, .33), M.gold, wpn, 0, -.49, 0);
      add(box(.15, .03, .33), M.gold, wpn, 0, -.63, 0);
      tip.position.set(0, -.56, -.16);
    } else if (t === 'b') {
      add(cyl(.02, .02, .82), M.wood, wpn, 0, -.29, 0);
      add(torus(.09, .014, Math.PI), M.gold, wpn, 0, -.74, 0, 0, 0, Math.PI);
      add(sph(.065), M.orb, wpn, 0, -.72, 0);
      tip.position.y = -.75;
    } else {
      const k = t === 'k';
      const len = k ? .7 : .6;
      add(sph(.028), M.gold, wpn, 0, .07, 0);
      add(cyl(.02, .02, k ? .16 : .12), M.wood, wpn, 0, 0, 0);
      add(box(k ? .24 : .18, .03, .045), M.gold, wpn, 0, -.08, 0);
      add(box(k ? .07 : .045, len, .014), M.steel, wpn, 0, -.1 - len / 2, 0);
      add(box(.012, len * .8, .018), M.blackSteel, wpn, 0, -.1 - len * .45, 0);
      add(cone(k ? .035 : .0225, .08, 4), M.steel, wpn, 0, -.14 - len, 0, Math.PI);
      tip.position.y = -.18 - len;
    }

    // Scal statyczne elementy każdej ruchomej grupy według materiału: z ~55 siatek
    // na figurę robi się kilkanaście, co ma duże znaczenie dla telefonów (plus przebieg cieni).
    root.traverse((object: any) => { if (object.isGroup) mergeByMaterial(object, this.bucketOf); });
    // Cień rzucają tylko korpusy; drobne elementy nie zmieniają kształtu cienia, a kosztują drugi przebieg.
    root.traverse((object: any) => { if (object.isMesh) object.castShadow = object.parent === lower || object.parent === upper; });

    const caps = { wcL, wcU, ncU, ncH };
    root.userData = {
      p, t, w, rig, headAnchor: head, hitbox: root, lower, upper, head, arm, arm2, wpn, tip, caps, H, wd,
      // waist jest w układzie roota (już przeskalowany), neck i armPos w układzie upper.
      waist: waist * s, neck, armPos: arm.position.clone(), scale: s,
    };
    return root as unknown as LegacyPiece;
  }
}

/** Zastępuje bezpośrednie dzieci-siatki grupy jedną siatką na materiał (zaślepki ran zostają osobno). */
function mergeByMaterial(group: THREE.Group, bucketOf: Map<THREE.Material, THREE.Material>) {
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const child of [...group.children] as any[]) {
    if (!child.isMesh || child.name === 'cap') continue;
    child.updateMatrix();
    const geometry = child.geometry.index ? child.geometry.clone() : indexed(child.geometry.clone());
    geometry.applyMatrix4(child.matrix);
    const material = bucketOf.get(child.material) || child.material;
    if (material.vertexColors) geometry.userData.color = child.material.color;
    if (!buckets.has(material)) buckets.set(material, []);
    buckets.get(material)!.push(geometry);
    group.remove(child);
    child.geometry.dispose();
  }
  for (const [material, geometries] of buckets) {
    const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
}
function indexed(geometry: THREE.BufferGeometry) {
  const count = geometry.attributes.position.count;
  geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: count }, (_, i) => i), 1));
  return geometry;
}
/** Scala geometrie jednej grupy; wspólny materiał z kolorem w wierzchołkach dostaje atrybut `color`. */
function mergeGeometries(geometries: THREE.BufferGeometry[]) {
  const colored = geometries.some(g => g.userData.color);
  if (colored) {
    for (const g of geometries) {
      const c = g.userData.color;
      const count = g.attributes.position.count;
      const color = new Float32Array(count * 3);
      for (let v = 0; v < count; v++) c.toArray(color, v * 3);
      g.setAttribute('color', new THREE.BufferAttribute(color, 3));
    }
  }
  const merged = BufferGeometryUtils.mergeGeometries(geometries);
  geometries.forEach(g => g.dispose());
  merged.computeBoundingSphere();
  return merged;
}
