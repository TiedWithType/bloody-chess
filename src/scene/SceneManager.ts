import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TEXTURE_URL = (name: string) => `${import.meta.env?.BASE_URL ?? '/'}textures/${name}.jpg`;

/** Światło błysku trafień; `level` 0–9 (od braku do eksplozji) przeliczane na kandele. */
export class FlashLight extends THREE.PointLight {
  static readonly CANDELA = .9;
  get level() { return this.intensity / FlashLight.CANDELA; }
  set level(value: number) { this.intensity = value * FlashLight.CANDELA; }
}

export type SharedMaterials = Record<'w' | 'b' | 'steel' | 'wood' | 'gold' | 'orb' | 'holy' | 'gore', THREE.Material>;
interface Torch { light: THREE.PointLight; flame: THREE.Mesh; phase: number; base: number }

/**
 * Scena 3D: renderer z zarządzaniem kolorem i fizycznymi światłami, mapa otoczenia do odbić metalu,
 * poświata (bloom), kamera, loch, szachownica i pochodnie. Nie zarządza przebiegiem partii.
 */
export class SceneManager {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(48, 1, .1, 100);
  readonly flash = new FlashLight(0xff2010, 0, 9, 2);
  readonly materials: SharedMaterials;
  /** szachownica — w nią celuje dotyk (pole liczone z punktu trafienia) */
  readonly board!: THREE.Group;
  readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly ao: GTAOPass;
  private readonly torches: Torch[] = [];
  /** podest areny w czasie pojedynku (zastępuje podłogę) */
  private arena: { x: number; z: number; r: number } | null = null;

  constructor(random: (a?: number, b?: number) => number) {
    const V3 = THREE.Vector3;
    const renderer = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    // Cienie wariancyjne: miękkie, rozmyte krawędzie jak przy świetle pochodni (PCFSoft zniknął w r187).
    renderer.shadowMap.type = THREE.VSMShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    document.body.prepend(renderer.domElement);

    const scene = this.scene;
    scene.background = new THREE.Color(0x060509);
    scene.fog = new THREE.Fog(0x060509, 16, 40);
    // Mapa otoczenia z wbudowanego „pokoju”: daje metalowi i kamieniowi odbicia bez plików HDR.
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
    scene.environmentIntensity = .32;
    pmrem.dispose();

    const camera = this.camera;
    scene.add(new THREE.HemisphereLight(0x8d97c4, 0x2a1210, 1.6));
    const sunlight = new THREE.DirectionalLight(0xc8d0ff, 3);
    sunlight.position.set(4, 11, 3);
    sunlight.castShadow = true;
    sunlight.shadow.mapSize.set(2048, 2048);
    sunlight.shadow.radius = 5;
    sunlight.shadow.blurSamples = 12;
    Object.assign(sunlight.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 30 });
    sunlight.shadow.bias = -0.0005;
    sunlight.shadow.normalBias = 0.02;
    scene.add(sunlight);
    // Błysk trafień. Kod walk steruje nim przez `flash.level` (0–9: od braku do eksplozji).
    const flash = this.flash;
    scene.add(flash);
    // Niskie czerwone światło konturowe wydobywa sylwetki z mroku.
    const crimsonRim = new THREE.PointLight(0xb0142a, 45, 18, 2);
    crimsonRim.position.set(-5, 3.2, -1.5);
    scene.add(crimsonRim);

    // Materiały współdzielone przez efekty, rekwizyty i szczątki.
    this.materials = {
      w: new THREE.MeshStandardMaterial({ color: 0xe9e0cc, roughness: 0.45, metalness: 0.05 }),
      b: new THREE.MeshStandardMaterial({ color: 0x2a2730, roughness: 0.35, metalness: 0.4 }),
      steel: new THREE.MeshStandardMaterial({ color: 0xc0c4cc, roughness: 0.24, metalness: 0.95 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.8 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xe0a83c, roughness: 0.25, metalness: 1 }),
      orb: new THREE.MeshStandardMaterial({ color: 0xff5a2a, emissive: 0xff3010, emissiveIntensity: 2, roughness: 0.2 }),
      holy: new THREE.MeshBasicMaterial({ color: 0xfff1c0 }),
      gore: new THREE.MeshStandardMaterial({ color: 0x5a0308, roughness: 0.28, metalness: 0.15, emissive: 0x1a0002 }),
    };

    // Podłoże z kamiennych płyt i rama podtrzymująca szachownicę.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), this.stoneMaterial('floor', 20, { color: 0xb8aeb4, metalness: 0, envMapIntensity: .5 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.3; floor.receiveShadow = true; scene.add(floor);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(9, 0.3, 9), new THREE.MeshStandardMaterial({ color: 0x1a141c, roughness: 0.35, metalness: 0.6 }));
    frame.position.y = -0.16; frame.receiveShadow = true; scene.add(frame);

    // Jasne pola: postarzały marmur koloru kości; ciemne: czarny marmur z krwistymi żyłkami, wypolerowany.
    // Wszystkie 64 pola to jedna siatka na kolor (2 wywołania rysowania zamiast 64); każde pole losuje
    // jedną z 16 płyt tekstury i jej obrót, więc żadne dwa nie są identyczne.
    const tiles: Record<'light' | 'dark', THREE.BufferGeometry[]> = { light: [], dark: [] };
    const rng = mulberry32(7);
    for (let square = 0; square < 64; square++) {
      const geometry = new THREE.BoxGeometry(1, .2, 1);
      const cell = Math.floor(rng() * 16), turns = Math.floor(rng() * 4);
      const uv = geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        let u = uv.getX(i) - .5, v = uv.getY(i) - .5;
        for (let k = 0; k < turns; k++) [u, v] = [-v, u];
        // Margines 2%: fazowana krawędź płyty w teksturze wypada na krawędzi pola.
        uv.setXY(i, ((cell & 3) + .5 + u * .98) / 4, ((cell >> 2) + .5 + v * .98) / 4);
      }
      const position = this.squarePosition(square);
      geometry.translate(position.x, -.1, position.z);
      tiles[((square & 7) + (square >> 3)) % 2 ? 'light' : 'dark'].push(geometry);
    }
    const board = new THREE.Group();
    board.add(
      new THREE.Mesh(mergeGeometries(tiles.light), this.stoneMaterial('board-light', 1, { color: 0xb6a898, metalness: .02, envMapIntensity: .8 })),
      new THREE.Mesh(mergeGeometries(tiles.dark), this.stoneMaterial('board-dark', 1, { color: 0xffffff, metalness: .1, envMapIntensity: 1.3 })),
    );
    board.children.forEach(mesh => { mesh.receiveShadow = true; });
    scene.add(board);
    this.board = board;

    // Cztery pochodnie: ciepłe, pulsujące światło (natężenie w kandelach, zanik 1/d²).
    const pillarMaterial = new THREE.MeshStandardMaterial({ color: 0x2c2522, roughness: 0.85 });
    const flameMaterial = new THREE.MeshBasicMaterial({ color: 0xffa040 });
    flameMaterial.color.multiplyScalar(3); // jaśniejsze niż biel — łapie się na poświatę
    for (const [x, z] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 4, 12), pillarMaterial);
      pillar.position.set(x, 1.7, z); pillar.castShadow = true; pillar.receiveShadow = true; scene.add(pillar);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 10), flameMaterial);
      flame.position.set(x, 3.95, z); scene.add(flame);
      const base = 55;
      const light = new THREE.PointLight(0xff7a2a, base, 18, 2);
      light.position.set(x, 4.2, z); scene.add(light);
      this.torches.push({ light, flame, phase: random(9), base });
    }

    // Poświata: tylko jasne elementy (płomienie, iskry, zaklęcia) świecą; liczona w połowie rozdzielczości.
    // Własny cel renderowania z MSAA: bez niego poświata wyłączała wygładzanie krawędzi (antialias działa tylko na płótnie).
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    // Okluzja otoczenia: zagłębienia fałd, pachy, miejsce styku stóp z podłożem ciemnieją jak w rzeczywistości.
    // Liczona w połowie rozdzielczości (i tylko na wydajnych telefonach — patrz QualityMonitor).
    this.ao = new GTAOPass(scene, camera, 256, 256);
    this.ao.updateGtaoMaterial({ radius: .35, distanceExponent: 1.6, thickness: 1.2, scale: 1.1, samples: 12 });
    this.ao.blendIntensity = .85;
    const aoSetSize = this.ao.setSize.bind(this.ao);
    this.ao.setSize = (width: number, height: number) => aoSetSize(Math.ceil(width / 2), Math.ceil(height / 2));
    this.composer.addPass(this.ao);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .6, .45, 1.15);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

  }

  /** Pole planszy pod punktem (null poza planszą). */
  squareAt(point: THREE.Vector3): number | null {
    const file = Math.floor(point.x + 4), rank = Math.floor(4 - point.z);
    return file >= 0 && file < 8 && rank >= 0 && rank < 8 ? rank * 8 + file : null;
  }

  private readonly textures = new Map<string, THREE.Texture>();

  /**
   * Materiał kamienia z mapami PBR z public/textures (tools/textures/generate.py).
   * Tekstury są w pamięci podręcznej (np. podest areny przy każdej walce) — zwolnienie materiału ich nie usuwa.
   */
  stoneMaterial(name: string, repeat: number, params: THREE.MeshStandardMaterialParameters) {
    const load = (kind: string, color = false) => {
      const key = `${name}-${kind}:${repeat}`;
      let texture = this.textures.get(key);
      if (!texture) {
        texture = new THREE.TextureLoader().load(TEXTURE_URL(`${name}-${kind}`), loaded => { loaded.needsUpdate = true; });
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(repeat, repeat);
        texture.anisotropy = 8;
        texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        this.textures.set(key, texture);
      }
      return texture;
    };
    return new THREE.MeshStandardMaterial({
      ...params, map: load('color', true), normalMap: load('normal'), roughnessMap: load('rough'), roughness: 1,
    });
  }

  squarePosition(square: number) { return new THREE.Vector3((square & 7) - 3.5, 0, 3.5 - (square >> 3)); }

  /** Podczas pojedynku podest areny (górna powierzchnia na y = 0) zastępuje podłogę. */
  setArenaFloor(arena: { x: number; z: number; r: number } | null) { this.arena = arena; }

  floorHeightAt(x: number, z: number) {
    const arena = this.arena;
    if (arena && (x - arena.x) ** 2 + (z - arena.z) ** 2 < arena.r ** 2) return 0;
    return Math.abs(x) < 4.5 && Math.abs(z) < 4.5 ? 0 : -.3;
  }

  resize(width: number, height: number) {
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
    this.bloom.resolution.set(width / 2, height / 2);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Migotanie pochodni (co klatkę). */
  updateTorches(now: number) {
    for (const torch of this.torches) {
      const k = .85 + .15 * Math.sin(now * .013 + torch.phase) + .1 * Math.sin(now * .031 + torch.phase * 2);
      torch.light.intensity = torch.base * k;
      torch.flame.scale.set(1, k, 1);
    }
  }

  /** Poziom jakości: 2 – poświata i okluzja, 1 – sama poświata, 0 – bez efektów (wolne telefony). */
  render(quality: number) {
    // Statystyki (wywołania rysowania) liczone za całą klatkę, nie za ostatni przebieg composera.
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    this.ao.enabled = quality >= 2;
    if (quality >= 1) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}

/** Mały, powtarzalny generator liczb losowych (ten sam układ płyt przy każdym uruchomieniu). */
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
