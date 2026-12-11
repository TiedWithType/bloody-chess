import * as THREE from 'three';
import { ChessEngine } from './chess/ChessEngine.js';
import { AudioManager } from './audio/AudioManager.js';
import { PieceFactory, CARRY_ANGLE } from './scene/PieceFactory.js';
import { SceneManager, legacyPointIntensity } from './scene/SceneManager.js';
import { AnimationManager } from './animation/AnimationManager.js';
import { GameUI } from './game/GameUI.js';
import { CombatEffects, selectRandomTechniques } from './game/CombatEffects.js';
import { EffectsManager } from './game/EffectsManager.js';
import { WeaponTrail } from './game/WeaponTrail.js';
import { CameraController } from './scene/CameraController.js';
import { EmberField } from './visual/EmberField.js';
import { Commentator } from './game/Commentator.js';
import { Bubbles, randomReaction } from './game/Bubbles.js';

// ===== Scena i usługi =====
const V3 = THREE.Vector3;
const randomBetween = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const $ = id => document.getElementById(id);

const sceneManager = new SceneManager(THREE, randomBetween);
const {
  renderer, scene, camera, flash, materials, squares, torches,
  squarePosition, floorHeightAt, setArenaFloor,
} = sceneManager.initialize();
const pieceFactory = new PieceFactory(THREE, materials);
const chess = new ChessEngine();
const audio = new AudioManager(randomBetween);
const S = audio.sound;
const announcer = audio.announcer;
const animation = new AnimationManager(S);
const ease = animation.easing;
const tween = animation.animateOverTime.bind(animation);
const wait = animation.waitForAnimation.bind(animation);
const animateProperty = animation.animateProperty.bind(animation);
const rotateY = animation.rotateY.bind(animation);
const faceTowards = animation.faceTowards.bind(animation);
const moveObject = animation.moveObject.bind(animation);
const effects = new EffectsManager({
  THREE, Vector3: V3, scene, floorHeightAt, randomBetween,
  animateOverTime: tween, easing: ease, sound: S,
});
const up = effects.up;
const shake = amount => effects.addCameraShake(amount);
const embers = new EmberField(THREE, scene, effects.glowTexture);
const trails = [new WeaponTrail(THREE, scene, 0x8a6a48), new WeaponTrail(THREE, scene, 0x7a3a30)];
const G = { box: (width, height, depth) => new THREE.BoxGeometry(width, height, depth) };
const homeAngle = piece => piece.userData.w ? Math.PI : 0;
const bubbles = new Bubbles(THREE, camera, $('bubbles'));

// ===== Zegar gry: zwolnienia, stop-klatki i pomijanie walki =====
const clock = {
  base: 1, slowUntil: 0, stopUntil: 0, skip: false,
  get scale() {
    if (this.skip) return 6;
    const now = performance.now();
    if (now < this.stopUntil) return .05;
    return now < this.slowUntil ? this.base * .33 : this.base;
  },
  slow(seconds) { this.slowUntil = performance.now() + seconds * 1000; },
  hitStop(ms) { if (!this.skip) this.stopUntil = performance.now() + ms; },
};

// ===== Znaczniki na planszy =====
const markers = [], lastMoveMarkers = [], checkMarkers = [];
const ringGeo = new THREE.RingGeometry(.36, .46, 32), dotGeo = new THREE.CircleGeometry(.13, 20);
const capGeo = new THREE.RingGeometry(.38, .47, 4), lastGeo = new THREE.PlaneGeometry(.98, .98);
const markerMaterial = color => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .75, depthWrite: false });
const selMat = markerMaterial(0xf0c050), dotMat = markerMaterial(0xe8dcc0), capMat = markerMaterial(0xff2a1a), chkMat = markerMaterial(0xff1a0a);
const lastMat = new THREE.MeshBasicMaterial({ color: 0xc89a2a, transparent: true, opacity: .22, depthWrite: false });
function addMarker(geo, mat, sq, y = .012, list = markers) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  if (geo === capGeo) mesh.rotation.z = Math.PI / 4;
  mesh.position.copy(squarePosition(sq)).setY(y);
  scene.add(mesh);
  list.push(mesh);
}
const clearMarkers = list => { list.forEach(m => scene.remove(m)); list.length = 0; };

// ===== Stan partii =====
let state = null, history = [], objs = [], legalNow = [], selected = null;
let busy = false, over = false, mode = 'ai', fullFights = true, gameId = 0, firstBlood = false;
let combat = null; // { A, V } w trakcie pojedynku
const fighters = new Set();

const cameraController = new CameraController({
  THREE, camera, renderer, sound: S, squares,
  getPieces: () => objs,
  onSquareSelected: square => handleSquareClick(square),
});
const orbit = cameraController.orbit;

const combatEffects = new CombatEffects({
  THREE, V3, randomBetween, animateProperty, animateOverTime: tween, waitForAnimation: wait,
  ease, S, up, shake, flash, G, M: materials, scene,
  detachAsDebris: effects.detachAsDebris.bind(effects),
  emitBloodParticles: effects.emitBloodParticles.bind(effects),
  createParticleEmitter: effects.createParticleEmitter.bind(effects),
  createGroundPool: effects.createGroundPool.bind(effects),
  emitImpactSparks: effects.emitImpactSparks.bind(effects),
  emitImpactBurst: effects.emitImpactBurst.bind(effects),
  restoreFighterPose: (piece, duration) => restoreFighterPose(piece, duration),
});

// ===== Komentator AI, napisy i dymki =====
let storedCommentator = null;
try { storedCommentator = localStorage.getItem('krwawe-szachy-ai'); } catch { /* brak pamięci */ }
const commentator = new Commentator({
  onAvailability: available => {
    $('bCom').hidden = !available;
    syncCommentator();
  },
});
function syncCommentator() {
  const on = commentator.enabled && commentator.available;
  announcer.aiVoice = on ? commentator.tts : null;
  $('bCom').setAttribute('aria-pressed', String(on));
  const label = on ? 'Komentator AI: włączony' : 'Komentator AI: wyłączony';
  $('bCom').setAttribute('aria-label', label);
  $('bCom').setAttribute('title', label);
}
let commentaryTimer = 0;
function showCommentary(text) {
  if (!text) return;
  const box = $('commentary');
  $('commentaryText').textContent = text;
  box.classList.add('on');
  clearTimeout(commentaryTimer);
  commentaryTimer = setTimeout(() => box.classList.remove('on'), 6500);
  announcer.sayText(text);
}
const pieceName = piece => `${piece.userData.w ? 'biały' : 'czarny'} ${PIECE_LABELS[piece.userData.t].toLowerCase()}`;
const squareName = sq => 'abcdefgh'[sq & 7] + ((sq >> 3) + 1);
function materialCount() {
  const value = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }, total = { w: 0, b: 0 };
  for (const p of state.b) if (p) total[p === p.toUpperCase() ? 'w' : 'b'] += value[p.toLowerCase()];
  return total;
}
function aiEvent(text, victimWhite) {
  return {
    text, moveNumber: Math.ceil(history.length / 2), material: materialCount(),
    victimLabel: victimWhite ? 'białych' : 'czarnych', attackerLabel: victimWhite ? 'czarnych' : 'białych',
  };
}
/** Pieces of a colour sorted by distance to a point (kings included). */
function nearestPieces(white, point, count, except) {
  return objs.filter(o => o && o !== except && o.userData.w === white)
    .sort((a, b) => a.position.distanceTo(point) - b.position.distanceTo(point)).slice(0, count);
}
/** Reakcje po walce: dwie figury strony ofiary i jedna strony zwycięzcy. */
function showCaptureReactions(attacker, victimWhite, point, ai) {
  const victims = nearestPieces(victimWhite, point, 2);
  const winners = nearestPieces(!victimWhite, point, 1, attacker).concat(attacker);
  victims.forEach((piece, i) => bubbles.show(piece, ai?.victim?.[i] || randomReaction('victim'), { tone: 'victim', delay: i * .6 }));
  bubbles.show(winners[0], ai?.attacker?.[0] || randomReaction('attacker'), { tone: 'attacker', delay: 1.1 });
}
const realDelay = ms => new Promise(resolve => setTimeout(resolve, ms));

const NAMES = { w: 'białe', b: 'czarne' };
const PIECE_LABELS = { p: 'PION', n: 'SKOCZEK', b: 'GONIEC', r: 'WIEŻA', q: 'HETMAN', k: 'KRÓL' };
const FINISHER = { p: 'decap', n: 'bisect', r: 'smash', b: 'explode', q: 'dismember', k: 'smash' };
const FINISHER_NAME = { decap: 'Dekapitacja', bisect: 'Rozpłatanie', smash: 'Zmiażdżenie', explode: 'Rozerwanie', dismember: 'Rzeź' };

function setStatus(text, check) {
  $('status').textContent = text;
  $('status').classList.toggle('chk', !!check);
}
function updateGameStatus() {
  if (over) return;
  const check = chess.isKingInCheck(state);
  clearMarkers(checkMarkers);
  if (check) addMarker(ringGeo, chkMat, chess.findKingSquare(state.b, state.turn === 'w'), .014, checkMarkers);
  if (mode === 'ai' && state.turn === 'b') setStatus('Komputer szykuje cios…', check);
  else setStatus((check ? 'Szach! ' : '') + 'Ruch: ' + NAMES[state.turn], check);
  $('bNew').disabled = busy;
}

function placePieces() {
  objs.forEach(o => o && effects.disposeObject(o));
  objs = Array(64).fill(null);
  state.b.forEach((p, sq) => {
    if (!p) return;
    const piece = pieceFactory.createPiece(p);
    piece.position.copy(squarePosition(sq));
    piece.rotation.y = homeAngle(piece);
    piece.userData.sq = sq;
    scene.add(piece);
    objs[sq] = piece;
  });
}

function startNewGame(newMode) {
  gameId++;
  mode = newMode || mode;
  over = busy = false;
  selected = null;
  combat = null;
  firstBlood = false;
  fighters.clear();
  cameraController.cinematicShot = null;
  animation.tweens.length = 0;
  effects.clearAll();
  bubbles.clear();
  [markers, lastMoveMarkers, checkMarkers].forEach(clearMarkers);
  state = chess.createInitialPosition();
  history = [chess.positionKey(state)];
  placePieces();
  legalNow = chess.calculateLegalMoves(state);
  orbit.th = 0;
  $('end').hidden = true;
  $('menu').hidden = true;
  updateGameStatus();
  announcer.announce('title');
}

// ===== Wybór figur i promocja =====
async function handleSquareClick(sq) {
  if (busy || over || !state) return;
  if (mode === 'ai' && state.turn !== 'w') return;
  if (selected !== null) {
    const candidates = legalNow.filter(m => m.from === selected && m.to === sq);
    if (candidates.length) {
      clearSelection();
      const move = candidates.length > 1 ? await choosePromotion(candidates) : candidates[0];
      if (move) executeMove(move);
      return;
    }
  }
  const p = state.b[sq];
  if (p && (p === p.toUpperCase()) === (state.turn === 'w') && sq !== selected) {
    selectPiece(sq);
    S.select();
  } else clearSelection();
}
function selectPiece(sq) {
  clearSelection();
  selected = sq;
  addMarker(ringGeo, selMat, sq);
  for (const m of legalNow) {
    if (m.from !== sq || (m.promo && m.promo !== 'q')) continue;
    if (m.cap) addMarker(capGeo, capMat, m.to); else addMarker(dotGeo, dotMat, m.to);
  }
  animateProperty(objs[sq].position, 'y', .14, .12);
}
function clearSelection() {
  if (selected !== null && objs[selected] && !busy) animateProperty(objs[selected].position, 'y', 0, .1);
  selected = null;
  clearMarkers(markers);
}
/** Pokazuje wybór figury przy promocji; zwraca wybrany ruch albo null po anulowaniu. */
function choosePromotion(candidates) {
  const overlay = $('promo');
  overlay.hidden = false;
  return new Promise(resolve => {
    const finish = move => { overlay.hidden = true; overlay.onclick = null; resolve(move); };
    overlay.onclick = event => {
      const button = event.target.closest('button[data-promo]');
      if (button) finish(candidates.find(m => m.promo === button.dataset.promo));
      else if (event.target === overlay) finish(null);
    };
  });
}

// ===== Pojedynek: postawa, ciosy, uniki =====
function restoreFighterPose(piece, duration = .2) {
  const u = piece.userData;
  return Promise.all([
    animateProperty(u.arm.rotation, 'x', -.35, duration),
    animateProperty(u.arm2.rotation, 'x', -.3, duration),
    animateProperty(u.upper.rotation, 'y', 0, duration),
    animateProperty(piece.rotation, 'x', 0, duration),
    animateProperty(piece.rotation, 'z', 0, duration),
  ]);
}
const hasShield = piece => !!piece.userData.arm2.getObjectByName('shield');
const setWeaponDrawn = (piece, drawn, duration = .25) => animateProperty(piece.userData.wpn.rotation, 'x', drawn ? 0 : CARRY_ANGLE, duration);
function towards(from, to) { return to.position.clone().sub(from.position).setY(0).normalize(); }

/** Krótki krok do przodu (dist > 0) albo w tył; zwraca Promise ruchu. */
function step(piece, direction, dist, duration = .14) {
  const origin = piece.position.clone();
  S.step();
  return tween(duration, k => piece.position.copy(origin).addScaledVector(direction, dist * k), ease.out);
}
function applyKnockback(target, source, amount) {
  const d = towards(source, target), p0 = target.position.clone();
  return tween(.22, k => {
    const s = Math.sin(k * Math.PI) * amount;
    target.position.set(p0.x + d.x * s, p0.y, p0.z + d.z * s);
  });
}
/** Unik w bok i powrót; obrońca odchyla też tułów. */
function dodge(defender, attacker) {
  const forward = towards(attacker, defender);
  const side = new V3(-forward.z, 0, forward.x).multiplyScalar(Math.random() < .5 ? 1 : -1);
  const p0 = defender.position.clone();
  S.whoosh(.6);
  return tween(.34, k => {
    const s = Math.sin(k * Math.PI);
    defender.position.copy(p0).addScaledVector(side, .34 * s).addScaledVector(forward, .12 * s);
    defender.rotation.z = side.x * .25 * s;
  }, ease.io);
}
/** Trafienie: iskry, rozbłysk 3D, błysk światła, stop-klatka. */
function showImpact(position, color = 0xffc36b, strength = 1) {
  effects.emitImpactSparks(position, Math.round(54 * strength));
  effects.emitImpactBurst(position, color, strength);
  flash.color.setHex(color);
  flash.position.copy(position);
  flash.level = Math.max(flash.level, 4.8 * strength);
  shake(.11 * strength);
  clock.hitStop(55 + 30 * strength);
  S.clang();
  S.thud(.62 * strength);
}
async function performStrike(attacker, defender, blocked) {
  const a = attacker.userData, d = defender.userData;
  const forward = towards(attacker, defender);
  if (blocked) {
    if (hasShield(defender)) animateProperty(d.arm2.rotation, 'x', -1.45, .15);
    else animateProperty(d.arm.rotation, 'x', -2.1, .15);
    animateProperty(d.upper.rotation, 'y', -.4, .15);
  }
  await Promise.all([
    animateProperty(a.arm.rotation, 'x', -3.5, .22, ease.out),
    animateProperty(a.upper.rotation, 'y', .4, .22),
    step(attacker, forward, .12, .22),
  ]);
  S.whoosh();
  await Promise.all([animateProperty(a.arm.rotation, 'x', -1.5, .1, ease.in), animateProperty(a.upper.rotation, 'y', -.25, .1)]);
  const hit = attacker.position.clone().lerp(defender.position, .55).setY(.72);
  if (blocked) {
    showImpact(hit, 0xffd27a, .8);
    await Promise.all([animateProperty(a.arm.rotation, 'x', -2.3, .12), applyKnockback(defender, attacker, .12), step(attacker, forward, -.12, .2)]);
  } else {
    effects.emitBloodParticles(hit, forward.clone().setY(.5), 30, 3.2, .5);
    S.thud(.7); S.splat(.6); S.grunt(d.w); shake(.15); clock.hitStop(90);
    await Promise.all([
      applyKnockback(defender, attacker, .16),
      animateProperty(defender.rotation, 'x', -.22, .2),
      animateProperty(d.arm.rotation, 'x', -.1, .25),
      animateProperty(d.head.rotation, 'x', -.45, .12),
      step(attacker, forward, -.12, .22),
    ]);
    animateProperty(d.head.rotation, 'x', 0, .3);
    effects.createGroundPool(defender.position, .35, 1.5);
  }
  await Promise.all([
    animateProperty(a.arm.rotation, 'x', -.35, .18), animateProperty(a.upper.rotation, 'y', 0, .18),
    animateProperty(d.arm.rotation, 'x', -.35, .18), animateProperty(d.arm2.rotation, 'x', -.3, .18),
    animateProperty(d.upper.rotation, 'y', 0, .18),
  ]);
}

/** Techniki ciosów. `contact()` zostaje wywołane w chwili kontaktu ostrza z celem. */
const TECHNIQUES = {
  async wideSlash(a, attacker, contact) {
    await Promise.all([animateProperty(a.arm.rotation, 'x', -2.85, .16, ease.out), animateProperty(a.upper.rotation, 'y', .95, .18)]);
    await Promise.all([animateProperty(a.arm.rotation, 'x', -1.25, .09, ease.in), animateProperty(a.upper.rotation, 'y', -.72, .09, ease.in)]);
    await contact(0xffb34d, 1.25, .19);
  },
  async quickThrust(a, attacker, contact, forward) {
    await animateProperty(a.arm.rotation, 'x', -2.95, .13, ease.out);
    await Promise.all([animateProperty(a.arm.rotation, 'x', -1.4, .075, ease.in), step(attacker, forward, .18, .075)]);
    await contact(0xffe6a1, .9, .13);
    await step(attacker, forward, -.18, .15);
  },
  async spinningCut(a, attacker, contact) {
    const start = attacker.rotation.y;
    await tween(.28, k => {
      attacker.rotation.y = start + Math.PI * 2 * k;
      a.arm.rotation.x = -.9 - Math.sin(k * Math.PI) * 2;
      a.upper.rotation.y = Math.sin(k * Math.PI * 2) * .8;
    }, ease.io);
    attacker.rotation.y = start;
    await contact(0xff8a42, 1.35, .22);
  },
  async pommelStrike(a, attacker, contact, forward) {
    await Promise.all([animateProperty(a.arm.rotation, 'x', -1.8, .12), animateProperty(a.upper.rotation, 'y', .3, .12)]);
    await Promise.all([animateProperty(a.upper.rotation, 'y', -.25, .07, ease.in), step(attacker, forward, .1, .07)]);
    await contact(0xffdf8a, .85, .1);
    await step(attacker, forward, -.1, .15);
  },
  async shoulderRush(a, attacker, contact, forward) {
    await animateProperty(attacker.rotation, 'x', .18, .1);
    await step(attacker, forward, .24, .16);
    await contact(0xff6a36, 1.4, .25);
    await Promise.all([step(attacker, forward, -.24, .2), animateProperty(attacker.rotation, 'x', 0, .2)]);
  },
};
async function playTechnique(name, attacker, defender) {
  const a = attacker.userData;
  const forward = towards(attacker, defender);
  const hit = attacker.position.clone().lerp(defender.position, .56).setY(.72);
  // Co czwarty cios obrońca próbuje uniku i od razu kontruje.
  const dodging = name !== 'spinningCut' && Math.random() < .25;
  const dodgeMove = dodging ? wait(.05).then(() => dodge(defender, attacker)) : null;
  S.whoosh(name === 'shoulderRush' ? .72 : 1.15);
  const contact = async (color, strength, knockback) => {
    if (dodging) { S.whoosh(.9); return; }
    showImpact(hit, color, strength);
    await Promise.all([applyKnockback(defender, attacker, knockback), animateProperty(defender.rotation, 'z', (Math.random() - .5) * .3, .12)]);
  };
  await TECHNIQUES[name](a, attacker, contact, forward);
  if (dodgeMove) await dodgeMove;
  await restoreFighterPose(attacker, .14);
  await Promise.all([animateProperty(defender.rotation, 'x', 0, .14), animateProperty(defender.rotation, 'z', 0, .14)]);
  if (dodging) await performStrike(defender, attacker, true);
}

// ===== Arena =====
function createArena(center) {
  const group = new THREE.Group();
  group.position.set(center.x, 0, center.z);
  const platformMaterial = new THREE.MeshStandardMaterial({ color: 0x100d14, roughness: .32, metalness: .72 });
  const trimMaterial = new THREE.MeshStandardMaterial({ color: 0x6f171d, roughness: .28, metalness: .82, emissive: 0x260006, emissiveIntensity: .8 });
  const darkRingMaterial = new THREE.MeshStandardMaterial({ color: 0x171a22, roughness: .28, metalness: .88, emissive: 0x08070b, emissiveIntensity: .18 });
  // Górna powierzchnia podestu leży na y = 0, tak jak plansza — krew ląduje na nim, a nie pod nim.
  const platform = new THREE.Mesh(new THREE.CylinderGeometry(3.15, 3.35, .24, 56), platformMaterial);
  platform.position.y = -.12;
  platform.receiveShadow = true;
  group.add(platform);
  for (const [radius, tube, material] of [[2.78, .045, trimMaterial], [3.12, .035, darkRingMaterial]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 64), material);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = .005;
    group.add(ring);
  }
  const redLight = new THREE.PointLight(0xff2638, legacyPointIntensity(2.4, 3.9, 9), 9, 2);
  redLight.position.set(-2.2, 3.3, -1.6);
  const goldLight = new THREE.PointLight(0xffb35a, legacyPointIntensity(2.1, 3.5, 8), 8, 2);
  goldLight.position.set(2.1, 2.8, 1.5);
  group.add(redLight, goldLight);
  scene.add(group);
  return group;
}
function disposeArena(arena) {
  scene.remove(arena);
  arena.traverse(object => {
    object.geometry?.dispose();
    if (object.material) [].concat(object.material).forEach(m => m.dispose());
  });
}

function showCombatTitle(attacker, defender) {
  const name = piece => `${piece.userData.w ? 'BIAŁY' : 'CZARNY'} ${PIECE_LABELS[piece.userData.t]}`;
  $('combat-left').textContent = name(attacker);
  $('combat-right').textContent = name(defender);
  const root = $('combat-title');
  root.classList.remove('show');
  void root.offsetWidth;
  root.classList.add('show');
  document.body.classList.add('combat-mode');
}
function hideCombatTitle() {
  document.body.classList.remove('combat-mode');
  $('combat-title').classList.remove('show');
}
function showBanner(title, subtitle) {
  const fx = $('fx');
  $('fxT').textContent = title;
  $('fxS').textContent = subtitle || '';
  fx.classList.remove('on');
  void fx.offsetWidth;
  fx.classList.add('on');
  $('vig').classList.add('on');
  setTimeout(() => $('vig').classList.remove('on'), 1700);
}

let previousComboKey = null;
async function resolveCaptureCombat(A, V) {
  const ap = A.position.clone(), vp = V.position.clone();
  const midpoint = ap.clone().add(vp).multiplyScalar(.5).setY(0);
  const dir = vp.clone().sub(ap).setY(0).normalize();
  const side = new V3(-dir.z, 0, dir.x);
  combat = { A, V };
  clock.skip = false;

  // Na czas pojedynku widać tylko walczących, światła, żar i smugi.
  const snapshot = scene.children.map(object => ({ object, visible: object.visible }));
  for (const { object } of snapshot) {
    if (object !== A && object !== V && !object.isLight && !object.userData.keepInCombat) object.visible = false;
  }
  const arena = createArena(midpoint);
  setArenaFloor({ x: midpoint.x, z: midpoint.z, r: 3.15 });
  effects.arenaActive = true;
  embers.setCenter(midpoint.x, midpoint.z);
  A.position.copy(midpoint).addScaledVector(dir, -.62).setY(0);
  V.position.copy(midpoint).addScaledVector(dir, .62).setY(0);
  await Promise.all([faceTowards(A, V.position, .2), faceTowards(V, A.position, .2), setWeaponDrawn(A, true), setWeaponDrawn(V, true)]);
  fighters.add(A); fighters.add(V);
  trails[0].attach(A); trails[1].attach(V);

  const box = new THREE.Box3().setFromObject(A).union(new THREE.Box3().setFromObject(V));
  const size = box.getSize(new V3());
  const bounds = { width: Math.max(size.x, size.z) + .3, height: size.y + .2 };
  showCombatTitle(A, V);
  announcer.announce(firstBlood ? 'fight' : 'firstBlood');
  firstBlood = true;
  cameraController.setCinematicShot(A.position, V.position, false, bounds);
  await wait(.72);

  if (fullFights) {
    S.grunt(A.userData.w);
    await performStrike(A, V, true);
    await performStrike(V, A, true);
    const combo = selectRandomTechniques(Math.random, previousComboKey);
    previousComboKey = combo.key;
    for (let i = 0; i < combo.techniques.length; i++) {
      cameraController.setCinematicShot(A.position, V.position, i % 2 === 1, bounds);
      await wait(.2);
      await playTechnique(combo.techniques[i], A, V);
    }
  }
  await performStrike(A, V, false);

  const kind = FINISHER[A.userData.t];
  cameraController.setCinematicShot(A.position, V.position, true, bounds);
  await wait(.22);
  showBanner('EGZEKUCJA', FINISHER_NAME[kind]);
  announcer.announce(kind, { priority: 2 });
  S.gong();
  await wait(.35);
  fighters.delete(V);
  resetStance(V);
  trails[1].detach();
  clock.slow(1.5);
  await combatEffects.finishers[kind](A, V, dir, side);
  await wait(.5);
  await effects.removeFallenRemains(V);

  fighters.delete(A);
  resetStance(A);
  trails[0].detach();
  A.position.copy(ap);
  await Promise.all([restoreFighterPose(A, .2), setWeaponDrawn(A, false)]);
  cameraController.cinematicShot = null;
  disposeArena(arena);
  setArenaFloor(null);
  effects.arenaActive = false;
  effects.removeOffBoardArenaDecals();
  embers.setCenter(0, 0);
  for (const { object, visible } of snapshot) if (object !== V && object.parent) object.visible = visible;
  hideCombatTitle();
  combat = null;
  clock.skip = false;
}
function resetStance(piece) {
  const u = piece.userData;
  u.rig.position.y = 0;
  u.upper.rotation.z = 0;
  u.arm2.rotation.z = 0;
}

// ===== Ruchy =====
async function travel(piece, toSq) {
  const to = squarePosition(toSq), dist = piece.position.distanceTo(to);
  if (dist < .02) { piece.position.copy(to); return; }
  await faceTowards(piece, to, .15);
  await moveObject(piece, to, .22 + dist * .17, piece.userData.t === 'n');
  piece.position.copy(to);
}

async function executeMove(m) {
  busy = true;
  updateGameStatus();
  const id = gameId;
  clearMarkers(lastMoveMarkers);
  const A = objs[m.from];
  A.position.y = 0;
  if (m.cap) {
    const V = objs[m.capSq];
    objs[m.capSq] = null;
    V.userData.sq = undefined;
    const victimWhite = V.userData.w;
    const kind = FINISHER[A.userData.t];
    // Komentarz AI liczy się w tle, w czasie walki; po walce zwykle jest już gotowy.
    const aiRequest = commentator.comment(aiEvent(
      `${pieceName(A)} bije na polu ${squareName(m.capSq)} i ${pieceName(V)} ginie. Egzekucja: ${FINISHER_NAME[kind].toLowerCase()}.`, victimWhite));
    await resolveCaptureCombat(A, V);
    if (id !== gameId) return;
    const ai = await Promise.race([aiRequest, realDelay(1200).then(() => null)]);
    showCaptureReactions(A, victimWhite, squarePosition(m.capSq), ai);
    if (ai?.comment) showCommentary(ai.comment);
    else aiRequest.then(late => late?.comment && showCommentary(late.comment));
  }
  await travel(A, m.to);
  objs[m.from] = null;
  objs[m.to] = A;
  A.userData.sq = m.to;
  const moved = [A];
  if (m.castle) {
    const base = state.turn === 'w' ? 0 : 56;
    const [rf, rt] = m.castle === 'K' ? [base + 7, base + 5] : [base, base + 3];
    const rook = objs[rf];
    await travel(rook, rt);
    objs[rf] = null; objs[rt] = rook; rook.userData.sq = rt;
    moved.push(rook);
  }
  state = chess.applyMove(state, m);
  history.push(chess.positionKey(state));
  if (m.promo) {
    S.magic();
    effects.emitImpactSparks(A.position.clone().setY(.6), 40);
    effects.emitImpactBurst(A.position.clone().setY(.7), 0xffd27a, 1.6);
    announcer.announce('promotion');
    setTimeout(() => bubbles.show(objs[m.to], randomReaction('promotion'), { tone: 'attacker' }), 700);
    const promoted = pieceFactory.createPiece(state.b[m.to]);
    promoted.position.copy(A.position);
    promoted.rotation.y = A.rotation.y;
    promoted.userData.sq = m.to;
    effects.disposeObject(A);
    scene.add(promoted);
    objs[m.to] = promoted;
    moved[0] = promoted;
    await tween(.5, k => promoted.scale.setScalar(Math.max(.01, k)), ease.out);
  }
  await Promise.all(moved.map(o => rotateY(o, homeAngle(o), .25)));
  addMarker(lastGeo, lastMat, m.from, .004, lastMoveMarkers);
  addMarker(lastGeo, lastMat, m.to, .004, lastMoveMarkers);
  legalNow = chess.calculateLegalMoves(state);

  const winner = state.turn === 'w' ? 'Czarne' : 'Białe';
  if (!legalNow.length && chess.isKingInCheck(state)) {
    const king = objs[chess.findKingSquare(state.b, state.turn === 'w')];
    cameraController.setCinematicShot(objs[m.to].position, king.position, false);
    showBanner('SZACH MAT', 'Król pochłonięty przez magię');
    announcer.announce(winner === 'Białe' ? 'mateWhite' : 'mateBlack', { priority: 3 });
    commentator.comment(aiEvent(`Szach mat. ${winner} wygrywają, król przeciwnika ginie w magicznym wybuchu.`, winner !== 'Białe'))
      .then(ai => ai?.comment && showCommentary(ai.comment));
    S.gong();
    clock.slow(1.2);
    await combatEffects.finishKing(king);
    await wait(.6);
    cameraController.cinematicShot = null;
    return finishGame('Szach mat', `${winner} wygrywają. Król przeciwnika skończył w kawałkach.`);
  }
  const draw = !legalNow.length ? 'Pat. Król nie ma dokąd uciec, ale nikt go nie dobił.'
    : state.half >= 100 ? 'Zasada 50 ruchów. Nikt nie zginął w tej rundzie.'
    : history.filter(k => k === history[history.length - 1]).length >= 3 ? 'Trzykrotne powtórzenie pozycji.'
    : chess.isInsufficientMaterial(state.b) ? 'Nikt nie ma już czym dać mata.'
    : null;
  if (draw) {
    announcer.announce('draw', { priority: 3 });
    return finishGame('Remis', draw);
  }
  if (chess.isKingInCheck(state)) {
    announcer.announce('check');
    S.gong();
    const king = objs[chess.findKingSquare(state.b, state.turn === 'w')];
    bubbles.show(king, randomReaction('check'), { tone: 'victim', delay: .3 });
    if (!m.cap) commentator.comment(aiEvent(`${pieceName(objs[m.to])} daje szacha ${state.turn === 'w' ? 'białemu' : 'czarnemu'} królowi.`, state.turn === 'w'))
      .then(ai => ai?.comment && showCommentary(ai.comment));
  }
  busy = false;
  updateGameStatus();
  if (mode === '2p') await rotateCameraToSide(state.turn === 'w' ? 0 : Math.PI);
  scheduleComputerMove();
}
function rotateCameraToSide(theta) {
  const current = orbit.th;
  const diff = ((theta - current) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
  return animateProperty(orbit, 'th', current + diff, .8);
}

// AI liczy w osobnym wątku, żeby animacje nie zamarzały na telefonie.
const aiWorker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
aiWorker.onmessage = ({ data }) => {
  if (data.id !== gameId || !data.move || over) return;
  executeMove(data.move);
};
function scheduleComputerMove() {
  if (mode !== 'ai' || state.turn !== 'b' || over) return;
  busy = true;
  updateGameStatus();
  aiWorker.postMessage({ id: gameId, position: state, depth: 4 });
}
function finishGame(title, text) {
  over = true;
  busy = false;
  setStatus(title);
  $('endT').textContent = title;
  $('endS').textContent = text;
  setTimeout(() => { $('end').hidden = false; }, 900);
  $('bNew').disabled = false;
}

// ===== Interfejs =====
const ui = new GameUI();
ui.bindControls({
  startAgainstComputer: () => { audio.unlock(); startNewGame('ai'); },
  startTwoPlayer: () => { audio.unlock(); startNewGame('2p'); },
  restart: () => { audio.unlock(); startNewGame(); },
  openMenu: () => { if (!busy) $('menu').hidden = false; },
  toggleAnimation: () => {
    fullFights = !fullFights;
    clock.base = fullFights ? 1 : 1.7;
    const label = fullFights ? 'Walki: pełne' : 'Walki: szybkie';
    $('bAnimIcon').textContent = fullFights ? 'slow_motion_video' : 'fast_forward';
    $('bAnim').setAttribute('aria-label', label);
    $('bAnim').setAttribute('title', label);
    $('bAnim').setAttribute('aria-pressed', String(fullFights));
  },
  toggleSound: () => {
    const on = !S.on;
    audio.setEnabled(on);
    const label = on ? 'Dźwięk: włączony' : 'Dźwięk: wyłączony';
    $('bSndIcon').textContent = on ? 'volume_up' : 'volume_off';
    $('bSnd').setAttribute('aria-label', label);
    $('bSnd').setAttribute('title', label);
    $('bSnd').setAttribute('aria-pressed', String(on));
  },
});
ui.bindResize(renderer, camera);
$('bCom').onclick = async () => {
  audio.unlock();
  commentator.enabled = !commentator.enabled;
  syncCommentator();
  try { localStorage.setItem('krwawe-szachy-ai', commentator.enabled ? '1' : '0'); } catch { /* brak pamięci */ }
  // Pierwsze wywołanie na kliknięcie: tu pojawia się prośba o zgodę.
  if (commentator.enabled) {
    const ai = await commentator.comment(aiEvent('Komentator wchodzi na arenę i wita widzów przed walką na szachownicy.', false));
    if (ai?.comment) showCommentary(ai.comment);
  } else announcer.cancel();
};
commentator.enabled = storedCommentator === '1';

// Każdy gest odblokowuje dźwięk i mowę; w czasie pojedynku dotknięcie przewija walkę.
addEventListener('pointerdown', () => {
  audio.unlock();
  if (combat && !clock.skip) {
    clock.skip = true;
    announcer.cancel();
  }
}, { capture: true });

// Podgląd planszy za menu.
state = chess.createInitialPosition();
history = [chess.positionKey(state)];
placePieces();
orbit.th = .5;

// ===== Pętla renderowania =====
let previous = performance.now();
function renderFrame(now) {
  const realDelta = Math.min(.05, (now - previous) / 1000);
  previous = now;
  const delta = realDelta * clock.scale;
  const time = now / 1000;
  animation.update(delta);
  effects.updateWorldPhysics(delta, time);
  embers.update(realDelta, time);
  trails.forEach(trail => trail.update(realDelta));
  // Postawa bojowa: lekkie sprężynowanie i kołysanie tułowia walczących.
  for (const piece of fighters) {
    const u = piece.userData, phase = u.w ? 0 : 1.7;
    u.rig.position.y = Math.abs(Math.sin(time * 5 + phase)) * .025;
    u.upper.rotation.z = Math.sin(time * 2.6 + phase) * .05;
    u.arm2.rotation.z = Math.sin(time * 3.1 + phase) * .08;
  }
  const base = cameraController.update(realDelta * (clock.skip ? 3 : 1), !$('menu').hidden);
  if (effects.shakeAmount > .001) {
    camera.position.add(new V3(randomBetween(-1, 1), randomBetween(-1, 1), randomBetween(-1, 1)).multiplyScalar(effects.shakeAmount * .35));
    effects.shakeAmount *= Math.exp(-realDelta * 7);
  }
  camera.lookAt(cameraController.lookTarget);
  for (const t of torches) {
    const f = .85 + .15 * Math.sin(now * .013 + t.ph) + .1 * Math.sin(now * .031 + t.ph * 2);
    t.L.intensity = t.base * f;
    t.fl.scale.set(1, f, 1);
  }
  if (flash.level > 0) flash.level = Math.max(0, flash.level - realDelta * 10);
  renderer.render(scene, camera);
  bubbles.update(!!combat);
  camera.position.copy(base);
  requestAnimationFrame(renderFrame);
}
requestAnimationFrame(renderFrame);

// Uchwyt do testów automatycznych — tylko w `npm run dev`, nie trafia do builda.
if (import.meta.env?.DEV) {
  window.__game = {
    get state() { return state; }, get busy() { return busy; }, get over() { return over; },
    legal: () => legalNow, play: executeMove, scene, effects,
  };
}
