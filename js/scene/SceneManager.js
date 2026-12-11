/**
 * Tworzy bazową scenę 3D: renderer, kamerę, oświetlenie, podłogę,
 * szachownicę i pochodnie. Nie zarządza przebiegiem partii.
 */
/**
 * Przelicza natężenie światła punktowego ze starych jednostek three.js (r128, „legacy lights”:
 * zanik (1 - d/zasięg)^decay, bez mnożnika π) na fizyczne jednostki z r155+ (zanik 1/d²
 * z miękkim obcięciem na zasięgu). Dobieramy je tak, by w typowej odległości `distance`
 * światło oświetlało scenę tak samo jak przed migracją.
 */
export function legacyPointIntensity(intensity, distance, range) {
  const legacy = (1 - Math.min(distance / range, 1)) ** 2;
  const window = (1 - (distance / range) ** 4) ** 2;
  return intensity * Math.PI * distance * distance * legacy / window;
}

export class SceneManager {
  constructor(THREE, random) {
    this.THREE = THREE;
    this.random = random;
  }

  /** Inicjalizuje zasoby sceny i zwraca je jako jawny zestaw zależności. */
  initialize() {
    const THREE = this.THREE;
    const rnd = this.random;
    const V3 = THREE.Vector3;
    // Kolory hex jak w r128 (bez konwersji sRGB→liniowe): paleta gry była strojona pod ten tryb.
    THREE.ColorManagement.enabled = false;
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    document.body.prepend(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x07060a);
    scene.fog = new THREE.Fog(0x07060a, 18, 42);
    const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 100);
    // Światła kierunkowe i otoczenia: stare natężenie × π (dawny mnożnik „legacy lights”).
    scene.add(new THREE.HemisphereLight(0x8a94b8, 0x2a1010, 0.55 * Math.PI));
    const sunlight = new THREE.DirectionalLight(0xc4ccff, 1.05 * Math.PI);
    sunlight.position.set(4, 11, 3);
    sunlight.castShadow = true;
    sunlight.shadow.mapSize.set(1024, 1024);
    Object.assign(sunlight.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 30 });
    sunlight.shadow.bias = -0.0008;
    scene.add(sunlight);
    // Błysk trafień: kod walk ustawia `flash.level` w dawnych jednostkach (0–9),
    // a natężenie liczymy dla typowej odległości błysku od figur (~1 j.).
    const flash = new THREE.PointLight(0xff2010, 0, 9, 2);
    const flashScale = legacyPointIntensity(1, 1, 9);
    Object.defineProperty(flash, 'level', {
      get() { return this.intensity / flashScale; },
      set(value) { this.intensity = value * flashScale; },
    });
    scene.add(flash);
    // Niskie czerwone światło konturowe wydobywa krawędzie ciemnych pancerzy.
    const crimsonRim = new THREE.PointLight(0x9d1020, legacyPointIntensity(1.15, 6, 18), 18, 2);
    crimsonRim.position.set(-5, 3.2, -1.5);
    scene.add(crimsonRim);

    // Materiały są współdzielone przez wszystkie modele figur.
    const materials = {
      w: new THREE.MeshStandardMaterial({ color: 0xe9e0cc, roughness: 0.45, metalness: 0.05 }),
      b: new THREE.MeshStandardMaterial({ color: 0x24252c, roughness: 0.32, metalness: 0.45 }),
      steel: new THREE.MeshStandardMaterial({ color: 0xc0c4cc, roughness: 0.24, metalness: 0.92, envMapIntensity: 1.15 }),
      blackSteel: new THREE.MeshStandardMaterial({ color: 0x171a22, roughness: 0.28, metalness: 0.88, envMapIntensity: 1.25 }),
      cloth: new THREE.MeshStandardMaterial({ color: 0x35090d, roughness: 0.92, metalness: 0.02, side: THREE.DoubleSide }),
      wood: new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.8 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.3, metalness: 0.9 }),
      mane: new THREE.MeshStandardMaterial({ color: 0x7a1010, roughness: 0.7 }),
      orb: new THREE.MeshStandardMaterial({ color: 0xff321e, emissive: 0x9e0714, emissiveIntensity: 1.25, roughness: 0.22, metalness: 0.25 }),
      eyeW: new THREE.MeshBasicMaterial({ color: 0xffb18a }),
      eyeB: new THREE.MeshBasicMaterial({ color: 0xff2418 }),
      gore: new THREE.MeshStandardMaterial({ color: 0x65070d, roughness: 0.3, metalness: 0.24, emissive: 0x240004, emissiveIntensity: 0.18 }),
    };

    // Podłoże i rama podtrzymująca szachownicę.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x100d12, roughness: 0.94, metalness: 0.06 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.3; floor.receiveShadow = true; scene.add(floor);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(9, 0.3, 9), new THREE.MeshStandardMaterial({ color: 0x17131b, roughness: 0.42, metalness: 0.48 }));
    frame.position.y = -0.16; frame.receiveShadow = true; scene.add(frame);

    const squarePosition = square => new V3((square & 7) - 3.5, 0, 3.5 - (square >> 3));
    const squares = [];
    const lightSquare = new THREE.MeshStandardMaterial({ color: 0x8e8175, roughness: 0.58, metalness: 0.12 });
    const darkSquare = new THREE.MeshStandardMaterial({ color: 0x21161c, roughness: 0.34, metalness: 0.32 });
    const squareGeometry = new THREE.BoxGeometry(1, 0.2, 1);
    for (let square = 0; square < 64; square++) {
      const tile = new THREE.Mesh(squareGeometry, ((square & 7) + (square >> 3)) % 2 ? lightSquare : darkSquare);
      tile.position.copy(squarePosition(square)).setY(-0.1);
      tile.receiveShadow = true; tile.userData.sq = square;
      scene.add(tile); squares.push(tile);
    }

    // Cztery pochodnie dające ciepłe, lekko pulsujące światło.
    const torches = [];
    for (const [x, z] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 4, 10), new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.9 }));
      pillar.position.set(x, 1.7, z); pillar.castShadow = true; scene.add(pillar);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 8), new THREE.MeshBasicMaterial({ color: 0xffa030 }));
      flame.position.set(x, 3.95, z); scene.add(flame);
      const base = legacyPointIntensity(1.3, 8, 16);
      const light = new THREE.PointLight(0xff7a2a, base, 16, 2);
      light.position.set(x, 4.2, z); scene.add(light);
      torches.push({ L: light, fl: flame, ph: rnd(9), base });
    }

    // Podczas pojedynku podest areny (górna powierzchnia na y = 0) zastępuje podłogę.
    let arena = null;
    const setArenaFloor = value => { arena = value; };
    const floorHeightAt = (x, z) => {
      if (arena && (x - arena.x) ** 2 + (z - arena.z) ** 2 < arena.r ** 2) return 0;
      return Math.abs(x) < 4.5 && Math.abs(z) < 4.5 ? 0 : -0.3;
    };
    return { renderer, scene, camera, flash, materials, squares, torches, squarePosition, floorHeightAt, setArenaFloor };
  }
}
