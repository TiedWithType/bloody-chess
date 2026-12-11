import * as THREE from 'three';
import { ChessEngine } from './chess/ChessEngine.js';
import { LEVELS } from './chess-engine.js';
import { AudioManager } from './audio/AudioManager.js';
import { SceneManager } from './scene/SceneManager.js';
import { AnimationManager } from './animation/AnimationManager.js';
import { GameUI } from './game/GameUI.js';
import { SKINS, SKIN_IDS, isSkinId } from './skins/index.ts';
import { EffectsManager } from './game/EffectsManager.js';
import { WeaponTrail } from './game/WeaponTrail.js';
import { CameraController } from './scene/CameraController.js';
import { EmberField } from './visual/EmberField.js';
import { Commentator } from './game/Commentator.js';
import { Bubbles } from './game/Bubbles.js';
import { t, randomReaction, applyToDocument, setLanguage, getLanguage, onLanguageChange } from './i18n.js';

// ===== Scena i usługi =====
const V3 = THREE.Vector3;
const randomBetween = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const $ = id => document.getElementById(id);

const sceneManager = new SceneManager(THREE, randomBetween);
const {
  renderer, composer, resize, scene, camera, flash, materials, squares, torches,
  squarePosition, floorHeightAt, setArenaFloor,
} = sceneManager.initialize();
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

// ===== Ustawienia gry z komputerem: poziom i kolor gracza (zapamiętane) =====
const SETTINGS_KEY = 'krwawe-szachy-settings';
const settings = { level: 'normal', side: 'w' };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}); } catch { /* brak pamięci */ }
if (!LEVELS[settings.level]) settings.level = 'normal';
if (settings.side !== 'b') settings.side = 'w';
/** Kolor gracza w bieżącej partii z komputerem (ustawiany na starcie partii). */
let humanSide = 'w';
const isComputerTurn = () => mode === 'ai' && !!state && state.turn !== humanSide;

const cameraController = new CameraController({
  THREE, camera, renderer, sound: S, squares,
  getPieces: () => objs.filter(Boolean).map(piece => piece.userData.hitbox),
  onSquareSelected: square => handleSquareClick(square),
});
const orbit = cameraController.orbit;

// ===== Skórki figur =====
/** Usługi gry dla skórek (patrz js/skins/Skin.ts). */
const skinContext = {
  scene, effects, sound: S, flash, clock, ease, tween, wait, animateProperty, faceTowards, moveObject, shake,
  impact: showImpact, random: randomBetween,
};
const SKIN_KEY = 'krwawe-szachy-skin';
let skinId = 'heroes';
try { const stored = localStorage.getItem(SKIN_KEY); if (isSkinId(stored)) skinId = stored; } catch { /* brak pamięci */ }
/** Bieżąca skórka; podmieniana w menu (patrz chooseSkin). */
let skin = null;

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
  setLabel($('bCom'), on ? 'aiOn' : 'aiOff');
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
// Opisy zdarzeń dla komentatora AI zostają po polsku; język odpowiedzi ustala prompt.
const PL_PIECES = { p: 'pion', n: 'skoczek', b: 'goniec', r: 'wieża', q: 'hetman', k: 'król' };
const PL_FINISHERS = { bisect: 'rozpłatanie', decap: 'dekapitacja', smash: 'zmiażdżenie', explode: 'rozerwanie', pierce: 'przeszycie', judgment: 'wyrok niebios', dismember: 'rzeź' };
const pieceName = piece => `${piece.userData.w ? 'biały' : 'czarny'} ${PL_PIECES[piece.userData.t]}`;
const squareName = sq => 'abcdefgh'[sq & 7] + ((sq >> 3) + 1);
function materialCount() {
  const value = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }, total = { w: 0, b: 0 };
  for (const p of state.b) if (p) total[p === p.toUpperCase() ? 'w' : 'b'] += value[p.toLowerCase()];
  return total;
}
function aiEvent(text, victimWhite) {
  return {
    text, language: getLanguage(), moveNumber: Math.ceil(history.length / 2), material: materialCount(),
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


function setStatus(text, check) {
  delete $('status').dataset.i18n;
  $('status').textContent = text;
  $('status').classList.toggle('chk', !!check);
  $('status').classList.remove('thinking');
}
function updateGameStatus() {
  if (over) return;
  const check = chess.isKingInCheck(state);
  clearMarkers(checkMarkers);
  if (check) addMarker(ringGeo, chkMat, chess.findKingSquare(state.b, state.turn === 'w'), .014, checkMarkers);
  setStatus(statusText(check), check);
  $('status').classList.toggle('thinking', isComputerTurn());
  $('bNew').disabled = busy;
}
function statusText(check) {
  if (isComputerTurn()) return t('thinking');
  return (check ? t('checkPrefix') : '') + t('turn', { side: t('side')[state.turn] });
}
/** Ustawia klucz etykiety przycisku (aria-label i title) — przetłumaczy się też po zmianie języka. */
function setLabel(button, key) {
  button.dataset.i18nLabel = key;
  button.setAttribute('aria-label', t(key));
  button.setAttribute('title', t(key));
}

function createPiece(p, sq) {
  const piece = skin.createPiece(p);
  piece.position.copy(squarePosition(sq));
  piece.rotation.y = homeAngle(piece);
  piece.userData.sq = sq;
  scene.add(piece);
  return piece;
}
function removePiece(piece) {
  skin.release(piece);
  effects.disposeObject(piece);
}
function placePieces() {
  objs.forEach(o => o && removePiece(o));
  objs = Array(64).fill(null);
  state.b.forEach((p, sq) => { if (p) objs[sq] = createPiece(p, sq); });
}

function startNewGame(newMode) {
  gameId++;
  mode = newMode || mode;
  humanSide = mode === 'ai' ? settings.side : 'w';
  over = busy = false;
  selected = null;
  combat = null;
  firstBlood = false;
  cameraController.cinematicShot = null;
  animation.tweens.length = 0;
  effects.clearAll();
  bubbles.clear();
  [markers, lastMoveMarkers, checkMarkers].forEach(clearMarkers);
  state = chess.createInitialPosition();
  history = [chess.positionKey(state)];
  placePieces();
  legalNow = chess.calculateLegalMoves(state);
  orbit.th = humanSide === 'b' ? Math.PI : 0;
  $('end').hidden = true;
  $('promo').hidden = true;
  $('menu').hidden = true;
  updateGameStatus();
  announcer.announce('title');
  // Gracz czarnymi: komputer zaczyna.
  scheduleComputerMove();
}

// ===== Wybór figur i promocja =====
async function handleSquareClick(sq) {
  if (busy || over || !state) return;
  if (isComputerTurn()) return;
  if (selected !== null) {
    const candidates = legalNow.filter(m => m.from === selected && m.to === sq);
    if (candidates.length) {
      clearSelection();
      // Przy awansie pion najpierw dochodzi (i walczy), a wybór figury pojawia się po ruchu.
      executeMove(candidates[0], candidates.length > 1 ? candidates : null);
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
/** Wybór figury po wykonanym ruchu piona. Nie da się go anulować: ruch już się odbył. */
function choosePromotion(candidates) {
  const overlay = $('promo');
  overlay.hidden = false;
  overlay.querySelector('button[data-promo="q"]')?.focus();
  return new Promise(resolve => {
    overlay.onclick = event => {
      const button = event.target.closest('button[data-promo]');
      const move = button && candidates.find(m => m.promo === button.dataset.promo);
      if (!move) return;
      overlay.hidden = true;
      overlay.onclick = null;
      resolve(move);
    };
  });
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
  const redLight = new THREE.PointLight(0xff2638, 55, 9, 2);
  redLight.position.set(-2.2, 3.3, -1.6);
  const goldLight = new THREE.PointLight(0xffc27a, 70, 8, 2);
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
  const name = piece => `${t('color')[piece.userData.w ? 'w' : 'b']} ${t('piece')[piece.userData.t]}`.toLocaleUpperCase(getLanguage());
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
  const duel = { midpoint, dir, side };
  trails[0].attach(A); trails[1].attach(V);
  showCombatTitle(A, V);
  announcer.announce(firstBlood ? 'fight' : 'firstBlood');
  firstBlood = true;
  cameraController.setCinematicShot(midpoint.clone().addScaledVector(dir, -.55), V.position.clone(), false, { width: 1.55, height: 1.25 });
  await skin.enterArena(A, V, duel);
  const bounds = skin.cameraBounds(A, V);

  if (fullFights) {
    const techniques = skin.pickTechniques();
    for (let i = 0; i < techniques.length; i++) {
      cameraController.setCinematicShot(A.position, V.position, i % 2 === 1, bounds);
      await skin.playTechnique(techniques[i], A, V);
    }
  }
  await skin.finalStrike(A, V);

  const kind = skin.finishers[A.userData.t];
  cameraController.setCinematicShot(A.position, V.position, true, bounds);
  await wait(.22);
  showBanner(t('execution'), t('finisher')[kind]);
  announcer.announce(kind, { priority: 2 });
  S.gong();
  await wait(.35);
  trails[1].detach();
  clock.slow(1.5);
  await skin.execute(kind, A, V, duel);
  await wait(.5);
  skin.release(V);
  await effects.removeFallenRemains(V);

  trails[0].detach();
  A.position.copy(ap);
  skin.leaveArena(A);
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

// ===== Ruchy =====
/** Przejście na pole; animację wybiera skórka. Skoczek przeskakuje nad innymi. */
async function travel(piece, toSq) {
  const to = squarePosition(toSq);
  if (piece.position.distanceTo(to) > .02) await skin.travel(piece, to, piece.userData.t === 'n');
  piece.position.copy(to);
}

async function executeMove(m, promotionChoices = null) {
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
    const kind = skin.finishers[A.userData.t];
    // Komentarz AI liczy się w tle, w czasie walki; po walce zwykle jest już gotowy.
    const aiRequest = commentator.comment(aiEvent(
      `${pieceName(A)} bije na polu ${squareName(m.capSq)} i ${pieceName(V)} ginie. Egzekucja: ${PL_FINISHERS[kind]}.`, victimWhite));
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
  if (promotionChoices) {
    m = await choosePromotion(promotionChoices);
    if (id !== gameId) return;
  }
  state = chess.applyMove(state, m);
  history.push(chess.positionKey(state));
  if (m.promo) {
    S.magic();
    effects.emitImpactSparks(A.position.clone().setY(.6), 40);
    effects.emitImpactBurst(A.position.clone().setY(.7), 0xffd27a, 1.6);
    announcer.announce('promotion');
    setTimeout(() => bubbles.show(objs[m.to], randomReaction('promotion'), { tone: 'attacker' }), 700);
    const promoted = createPiece(state.b[m.to], m.to);
    promoted.rotation.y = A.rotation.y;
    removePiece(A);
    objs[m.to] = promoted;
    moved[0] = promoted;
    await tween(.5, k => promoted.scale.setScalar(Math.max(.01, k)), ease.out);
  }
  await Promise.all(moved.map(o => rotateY(o, homeAngle(o), .25)));
  addMarker(lastGeo, lastMat, m.from, .004, lastMoveMarkers);
  addMarker(lastGeo, lastMat, m.to, .004, lastMoveMarkers);
  legalNow = chess.calculateLegalMoves(state);

  const winnerSide = state.turn === 'w' ? 'b' : 'w';
  const winner = winnerSide === 'w' ? 'Białe' : 'Czarne';
  if (!legalNow.length && chess.isKingInCheck(state)) {
    const king = objs[chess.findKingSquare(state.b, state.turn === 'w')];
    cameraController.setCinematicShot(objs[m.to].position, king.position, false);
    showBanner(t('mateBanner'), t('mateBannerSub'));
    announcer.announce(winnerSide === 'w' ? 'mateWhite' : 'mateBlack', { priority: 3 });
    commentator.comment(aiEvent(`Szach mat. ${winner} wygrywają, król przeciwnika ginie w magicznym wybuchu.`, winner !== 'Białe'))
      .then(ai => ai?.comment && showCommentary(ai.comment));
    S.gong();
    clock.slow(1.2);
    await skin.finishKing(king);
    skin.release(king);
    await wait(.6);
    cameraController.cinematicShot = null;
    return finishGame(t('mateTitle'), t('mateText', { winner: t('winner')[winnerSide] }));
  }
  const draw = !legalNow.length ? t('stalemate')
    : state.half >= 100 ? t('fiftyMoves')
    : history.filter(k => k === history[history.length - 1]).length >= 3 ? t('repetition')
    : chess.isInsufficientMaterial(state.b) ? t('material')
    : null;
  if (draw) {
    announcer.announce('draw', { priority: 3 });
    return finishGame(t('drawTitle'), draw);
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
let thinkingUntil = 0;
aiWorker.onmessage = async ({ data }) => {
  if (data.id !== gameId || !data.move || over) return;
  // Komputer „myśli” co najmniej tyle, ile przewiduje poziom — gracz widzi namysł, a nie natychmiastowy ruch.
  const left = thinkingUntil - performance.now();
  if (left > 0) await realDelay(left);
  if (data.id !== gameId || over) return;
  executeMove(data.move);
};
function scheduleComputerMove() {
  if (!isComputerTurn() || over) return;
  busy = true;
  updateGameStatus();
  const [min, max] = LEVELS[settings.level].think;
  thinkingUntil = performance.now() + (min + Math.random() * (max - min)) * 1000;
  aiWorker.postMessage({ id: gameId, position: state, level: settings.level });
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
    $('bAnimIcon').textContent = fullFights ? 'slow_motion_video' : 'fast_forward';
    setLabel($('bAnim'), fullFights ? 'fightsFull' : 'fightsQuick');
    $('bAnim').setAttribute('aria-pressed', String(fullFights));
  },
  toggleSound: () => {
    const on = !S.on;
    audio.setEnabled(on);
    $('bSndIcon').textContent = on ? 'volume_up' : 'volume_off';
    setLabel($('bSnd'), on ? 'soundOn' : 'soundOff');
    $('bSnd').setAttribute('aria-pressed', String(on));
  },
});
// Rozmiar okna: renderer, poświata i proporcje kamery.
const onResize = () => {
  resize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', onResize);
onResize();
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

// ===== Język =====
document.querySelectorAll('[data-lang]').forEach(button => { button.onclick = () => setLanguage(button.dataset.lang); });
$('bLang').onclick = () => setLanguage(getLanguage() === 'pl' ? 'en' : 'pl');
onLanguageChange(lang => {
  $('bLangText').textContent = lang.toUpperCase();
  announcer.setLanguage(lang);
  if (!loadingLabel.hidden && !loadingLabel.dataset.i18n) showLoading();
  if (state && !over && !$('status').dataset.i18n) {
    setStatus(statusText(chess.isKingInCheck(state)), chess.isKingInCheck(state));
    $('status').classList.toggle('thinking', isComputerTurn());
  }
});
applyToDocument();
$('bLangText').textContent = getLanguage().toUpperCase();
announcer.setLanguage(getLanguage());

// Każdy gest odblokowuje dźwięk i mowę; w czasie pojedynku dotknięcie przewija walkę.
addEventListener('pointerdown', () => {
  audio.unlock();
  if (combat && !clock.skip) {
    clock.skip = true;
    announcer.cancel();
  }
}, { capture: true });

// ===== Wczytanie skórki; do tego czasu przyciski startu czekają =====
const startButtons = ['bAI', 'b2P'].map($);
const loadingLabel = $('loading');
let loadingProgress = 0;
let skinRequest = 0;
const showLoading = () => { loadingLabel.textContent = t('loading', { p: Math.round(loadingProgress * 100) }); };
function markSkinButtons() {
  document.querySelectorAll('[data-skin]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.skin === skinId)));
}
/** Wczytuje skórkę i podmienia nią figury na planszy (stan partii zostaje). */
async function chooseSkin(id) {
  if (busy || !SKIN_IDS.includes(id)) return;
  const request = ++skinRequest;
  skinId = id;
  markSkinButtons();
  startButtons.forEach(button => { button.disabled = true; });
  loadingProgress = 0;
  delete loadingLabel.dataset.i18n;
  loadingLabel.hidden = false;
  showLoading();
  try {
    const next = await SKINS[id](skinContext, materials);
    await next.load(progress => { loadingProgress = progress; showLoading(); });
    if (request !== skinRequest || busy) return;
    objs.forEach(o => o && removePiece(o));
    objs = [];
    skin = next;
    try { localStorage.setItem(SKIN_KEY, id); } catch { /* brak pamięci */ }
    if (!state) {
      // Podgląd planszy za menu.
      state = chess.createInitialPosition();
      history = [chess.positionKey(state)];
    }
    placePieces();
    loadingLabel.hidden = true;
    startButtons.forEach(button => { button.disabled = false; });
  } catch (error) {
    console.error(error);
    if (request !== skinRequest) return;
    loadingLabel.dataset.i18n = 'loadFail';
    loadingLabel.textContent = t('loadFail');
  }
}
document.querySelectorAll('[data-skin]').forEach(button => { button.onclick = () => chooseSkin(button.dataset.skin); });

function markSettings() {
  document.querySelectorAll('[data-level]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.level === settings.level)));
  document.querySelectorAll('[data-side]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.side === settings.side)));
}
function changeSetting(key, value) {
  settings[key] = value;
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* brak pamięci */ }
  markSettings();
}
document.querySelectorAll('[data-level]').forEach(button => { button.onclick = () => changeSetting('level', button.dataset.level); });
document.querySelectorAll('[data-side]').forEach(button => { button.onclick = () => changeSetting('side', button.dataset.side); });
markSettings();
chooseSkin(skinId);
orbit.th = .5;

// ===== Jakość: na słabszych telefonach wyłączamy poświatę i obniżamy rozdzielczość =====
const quality = { bloom: true, frames: [], decided: false };
function sampleQuality(frameSeconds) {
  if (quality.decided || !$('menu').hidden || document.hidden) return;
  quality.frames.push(frameSeconds);
  if (quality.frames.length < 90) return;
  quality.decided = true;
  const sorted = [...quality.frames].sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1];
  if (median > 1 / 38) {
    quality.bloom = false;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
    onResize();
  }
}

// ===== Pętla renderowania =====
let previous = performance.now();
function renderFrame(now) {
  const frameSeconds = (now - previous) / 1000;
  const realDelta = Math.min(.05, frameSeconds);
  previous = now;
  sampleQuality(frameSeconds);
  const delta = realDelta * clock.scale;
  const time = now / 1000;
  animation.update(delta);
  effects.updateWorldPhysics(delta, time);
  embers.update(realDelta, time);
  skin?.update(delta, time);
  trails.forEach(trail => trail.update(realDelta));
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
  if (quality.bloom) composer.render(); else renderer.render(scene, camera);
  bubbles.update(!!combat);
  camera.position.copy(base);
  requestAnimationFrame(renderFrame);
}
requestAnimationFrame(renderFrame);

// Uchwyt do testów automatycznych — tylko w `npm run dev`, nie trafia do builda.
if (import.meta.env?.DEV) {
  window.__game = {
    get state() { return state; }, get busy() { return busy; }, get over() { return over; },
    legal: () => legalNow, play: executeMove, click: handleSquareClick, scene, effects, quality, renderer,
  };
}
