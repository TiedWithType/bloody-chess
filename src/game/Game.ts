import * as THREE from 'three';
import { AnimationManager } from '../animation/AnimationManager.ts';
import { AudioManager } from '../audio/AudioManager.ts';
import {
  applyMove, createInitialPosition, findKingSquare, generateLegalMoves, isInsufficientMaterial, isKingInCheck,
  positionKey, type Level, type Move, type Position, type Side,
} from '../chess/engine.ts';
import { EffectsManager } from '../effects/EffectsManager.ts';
import { EmberField } from '../effects/EmberField.ts';
import { WeaponTrail } from '../effects/WeaponTrail.ts';
import { CameraController } from '../scene/CameraController.ts';
import { QualityMonitor } from '../scene/QualityMonitor.ts';
import { SceneManager } from '../scene/SceneManager.ts';
import { SKINS, isSkinId, type SkinId } from '../skins/index.ts';
import type { Piece, Skin, SkinContext } from '../skins/Skin.ts';
import { Bubbles } from '../ui/Bubbles.ts';
import { Hud } from '../ui/Hud.ts';
import { getLanguage, onLanguageChange, randomReaction, setLanguage, t, texts } from '../ui/i18n.ts';
import { BoardMarkers } from './BoardMarkers.ts';
import { ComputerPlayer } from './ComputerPlayer.ts';
import { Duel } from './Duel.ts';
import { GameClock } from './GameClock.ts';
import { loadPreferences, savePreferences } from './Settings.ts';

const random = (a = 1, b?: number) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const homeAngle = (piece: Piece) => piece.userData.w ? Math.PI : 0;
const realDelay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Partia Krwawych szachów: stan gry, ruchy gracza i komputera, bicia (pojedynki), awans, koniec partii,
 * wybór skórki i pętla klatek. Rysowanie i dźwięk deleguje do wyspecjalizowanych klas.
 */
export class Game {
  // ===== Usługi =====
  private readonly stage = new SceneManager(random);
  private readonly audio = new AudioManager(random);
  private readonly sound = this.audio.sound;
  private readonly announcer = this.audio.announcer;
  private readonly animation = new AnimationManager(this.sound);
  private readonly clock = new GameClock();
  private readonly hud = new Hud();
  private readonly effects = new EffectsManager({
    scene: this.stage.scene, floorHeightAt: (x, z) => this.stage.floorHeightAt(x, z), random, animation: this.animation, sound: this.sound,
  });
  private readonly embers = new EmberField(this.stage.scene, this.effects.glowTexture);
  private readonly trails: [WeaponTrail, WeaponTrail] = [new WeaponTrail(this.stage.scene, 0x8a6a48), new WeaponTrail(this.stage.scene, 0x7a3a30)];
  private readonly bubbles = new Bubbles(this.stage.camera, this.hud.bubblesLayer);
  private readonly markers = new BoardMarkers(this.stage.scene, square => this.stage.squarePosition(square));
  private readonly computer = new ComputerPlayer();
  private readonly quality = new QualityMonitor(() => {
    this.stage.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
    this.resize();
  });
  private readonly camera = new CameraController({
    camera: this.stage.camera, renderer: this.stage.renderer, sound: this.sound, board: this.stage.board, squareAt: point => this.stage.squareAt(point),
    getPieces: () => this.pieces.filter(p => p !== null).map(p => p.userData.hitbox),
    onSquareSelected: square => this.handleSquareClick(square),
  });
  private readonly duel = new Duel({
    stage: this.stage, effects: this.effects, embers: this.embers, trails: this.trails, camera: this.camera,
    announcer: this.announcer, sound: this.sound, clock: this.clock, animation: this.animation, hud: this.hud,
  });
  /** usługi gry dla skórek (patrz skins/Skin.ts) */
  private readonly skinContext: SkinContext = {
    scene: this.stage.scene, effects: this.effects, sound: this.sound, flash: this.stage.flash, clock: this.clock,
    ease: this.animation.easing,
    tween: (d, update, easing) => this.animation.tween(d, update, easing),
    wait: s => this.animation.wait(s),
    animateProperty: (o, p, v, d, e) => this.animation.animateProperty(o as Record<string, number>, p, v, d, e),
    faceTowards: (o, point, d) => this.animation.faceTowards(o, point, d),
    moveObject: (o, to, d, jump) => this.animation.moveObject(o, to, d, jump),
    shake: amount => this.effects.addCameraShake(amount),
    impact: (position, color, strength) => this.impact(position, color, strength),
    random,
  };

  // ===== Stan =====
  private readonly preferences = loadPreferences();
  private skin: Skin | null = null;
  private readonly skinCache = new Map<SkinId, Promise<Skin>>();
  private skinRequest = 0;
  private state: Position | null = null;
  private history: string[] = [];
  /** figury w scenie wg pól planszy */
  private pieces: (Piece | null)[] = [];
  private legal: Move[] = [];
  private selected: number | null = null;
  private busy = false;
  private over = false;
  private mode: 'ai' | '2p' = 'ai';
  /** kolor gracza w bieżącej partii z komputerem */
  private humanSide: Side = 'w';
  private fullFights = true;
  /** zmienia się z każdą partią — przerwane animacje starej partii sprawdzają go po każdym await */
  private gameId = 0;
  private previousFrame = performance.now();

  start() {
    this.hud.bind({
      start: mode => { this.audio.unlock(); this.startNewGame(mode); },
      again: () => { this.audio.unlock(); this.startNewGame(this.mode); },
      openMenu: () => { if (!this.busy) this.hud.showMenu(); },
      toggleFights: () => {
        this.fullFights = !this.fullFights;
        this.clock.base = this.fullFights ? 1 : 1.7;
        this.hud.setFights(this.fullFights);
      },
      toggleSound: () => {
        const on = !this.sound.on;
        this.audio.setEnabled(on);
        this.hud.setSound(on);
      },
      chooseSkin: id => this.chooseSkin(id),
      chooseLevel: level => this.updatePreferences({ level }),
      chooseSide: side => this.updatePreferences({ side }),
      chooseLanguage: lang => setLanguage(lang),
    });
    onLanguageChange(lang => {
      this.hud.applyLanguage();
      this.announcer.setLanguage(lang);
      // Przed pierwszą partią w pasku stoi tytuł gry — zostaje.
      if (this.gameId > 0 && !this.over) this.refreshStatus();
    });
    this.hud.applyLanguage();
    this.hud.markOptions(this.preferences);
    this.announcer.setLanguage(getLanguage());

    // Każdy gest odblokowuje dźwięk i mowę; w czasie pojedynku dotknięcie przewija walkę.
    addEventListener('pointerdown', () => {
      this.audio.unlock();
      if (this.duel.active && !this.clock.skip) {
        this.clock.skip = true;
        this.announcer.stop();
      }
    }, { capture: true });
    addEventListener('resize', () => this.resize());
    this.resize();
    this.camera.orbit.th = .5;
    this.chooseSkin(this.preferences.skin);
    requestAnimationFrame(now => this.frame(now));
  }

  // ===== Ustawienia i skórki =====

  private updatePreferences(change: Partial<{ level: Level; side: Side; skin: SkinId }>) {
    Object.assign(this.preferences, change);
    savePreferences(this.preferences);
    this.hud.markOptions(this.preferences);
  }

  /** Wczytuje skórkę (raz — potem z pamięci) i podmienia nią figury na planszy; stan partii zostaje. */
  private async chooseSkin(id: SkinId) {
    if (this.busy || !isSkinId(id)) return;
    const request = ++this.skinRequest;
    this.updatePreferences({ skin: id });
    this.hud.showLoading(0);
    try {
      let loading = this.skinCache.get(id);
      if (!loading) {
        loading = SKINS[id](this.skinContext, this.stage.materials).then(async skin => {
          await skin.load(progress => { if (request === this.skinRequest) this.hud.showLoading(progress); });
          return skin;
        });
        this.skinCache.set(id, loading);
        loading.catch(() => this.skinCache.delete(id));
      }
      const skin = await loading;
      if (request !== this.skinRequest || this.busy) return;
      this.pieces.forEach(piece => piece && this.removePiece(piece));
      this.pieces = [];
      this.skin = skin;
      if (!this.state) {
        // Podgląd planszy za menu.
        this.state = createInitialPosition();
        this.history = [positionKey(this.state)];
      }
      this.placePieces();
      this.hud.loadingDone();
    } catch (error) {
      console.error(error);
      if (request === this.skinRequest) this.hud.loadingFailed();
    }
  }

  // ===== Figury =====

  private createPiece(code: string, square: number) {
    const piece = this.skin!.createPiece(code);
    piece.position.copy(this.stage.squarePosition(square));
    piece.rotation.y = homeAngle(piece);
    piece.userData.sq = square;
    this.stage.scene.add(piece);
    return piece;
  }

  private removePiece(piece: Piece) {
    this.skin?.release(piece);
    this.effects.disposeObject(piece);
  }

  private placePieces() {
    this.pieces.forEach(piece => piece && this.removePiece(piece));
    this.pieces = this.state!.b.map((code, square) => code ? this.createPiece(code, square) : null);
  }

  // ===== Partia =====

  private startNewGame(mode: 'ai' | '2p') {
    if (!this.skin) return;
    this.gameId++;
    this.computer.cancel();
    this.mode = mode;
    this.humanSide = mode === 'ai' ? this.preferences.side : 'w';
    this.over = this.busy = false;
    this.selected = null;
    this.duel.reset();
    this.camera.cinematicShot = null;
    this.animation.clear();
    this.effects.clearAll();
    this.bubbles.clear();
    this.markers.clearAll();
    this.state = createInitialPosition();
    this.history = [positionKey(this.state)];
    this.placePieces();
    this.legal = generateLegalMoves(this.state);
    this.camera.orbit.th = this.humanSide === 'b' ? Math.PI : 0;
    this.hud.hideOverlays();
    this.updateStatus();
    this.announcer.announce('title');
    // Gracz czarnymi: komputer zaczyna.
    this.scheduleComputerMove();
  }

  private isComputerTurn() { return this.mode === 'ai' && !!this.state && this.state.turn !== this.humanSide; }

  private statusText(check: boolean) {
    if (this.isComputerTurn()) return t('thinking');
    return (check ? t('checkPrefix') : '') + t('turn', { side: texts().side[this.state!.turn] });
  }

  /** Pasek stanu i pierścień szacha. */
  private updateStatus() {
    if (this.over || !this.state) return;
    const check = isKingInCheck(this.state);
    this.markers.showCheck(check ? findKingSquare(this.state.b, this.state.turn === 'w') : null);
    this.refreshStatus();
    this.hud.setBusy(this.busy);
  }

  private refreshStatus() {
    const check = isKingInCheck(this.state!);
    this.hud.setStatus(this.statusText(check), { check, thinking: this.isComputerTurn() });
  }

  private handleSquareClick(square: number) {
    const state = this.state;
    if (this.busy || this.over || !state || this.hud.menuOpen || this.isComputerTurn()) return;
    if (this.selected !== null) {
      const candidates = this.legal.filter(m => m.from === this.selected && m.to === square);
      if (candidates.length) {
        this.clearSelection();
        // Przy awansie pion najpierw dochodzi (i walczy), a wybór figury pojawia się po ruchu.
        this.executeMove(candidates[0], candidates.length > 1 ? candidates : null);
        return;
      }
    }
    const code = state.b[square];
    if (code && (code === code.toUpperCase()) === (state.turn === 'w') && square !== this.selected) {
      this.selectPiece(square);
      this.sound.select();
    } else this.clearSelection();
  }

  private selectPiece(square: number) {
    this.clearSelection();
    this.selected = square;
    this.markers.showSelection(square, this.legal);
    this.animation.animateProperty(this.pieces[square]!.position, 'y', .14, .12);
  }

  private clearSelection() {
    const piece = this.selected !== null ? this.pieces[this.selected] : null;
    if (piece && !this.busy) this.animation.animateProperty(piece.position, 'y', 0, .1);
    this.selected = null;
    this.markers.clearSelection();
  }

  /** Przejście na pole; animację wybiera skórka. Skoczek przeskakuje nad innymi. */
  private async travel(piece: Piece, square: number) {
    const to = this.stage.squarePosition(square);
    if (piece.position.distanceTo(to) > .02) await this.skin!.travel(piece, to, piece.userData.t === 'n');
    piece.position.copy(to);
  }

  private async executeMove(move: Move, promotionChoices: Move[] | null = null) {
    const skin = this.skin!;
    this.busy = true;
    this.updateStatus();
    const id = this.gameId;
    this.markers.clearLastMove();
    const A = this.pieces[move.from]!;
    A.position.y = 0;

    if (move.cap) {
      const V = this.pieces[move.capSq]!;
      this.pieces[move.capSq] = null;
      V.userData.sq = undefined;
      await this.duel.fight(skin, A, V, this.fullFights);
      if (id !== this.gameId) return;
      this.showCaptureReactions(A, V.userData.w, this.stage.squarePosition(move.capSq));
    }
    await this.travel(A, move.to);
    this.pieces[move.from] = null;
    this.pieces[move.to] = A;
    A.userData.sq = move.to;
    const moved = [A];
    if (move.castle) {
      const base = this.state!.turn === 'w' ? 0 : 56;
      const [from, to] = move.castle === 'K' ? [base + 7, base + 5] : [base, base + 3];
      const rook = this.pieces[from]!;
      await this.travel(rook, to);
      this.pieces[from] = null;
      this.pieces[to] = rook;
      rook.userData.sq = to;
      moved.push(rook);
    }
    if (promotionChoices) {
      move = await this.hud.choosePromotion(promotionChoices);
      if (id !== this.gameId) return;
    }
    this.state = applyMove(this.state!, move);
    this.history.push(positionKey(this.state));
    if (move.promo) moved[0] = await this.promote(A, move.to);
    await Promise.all(moved.map(piece => this.animation.rotateY(piece, homeAngle(piece), .25)));
    this.markers.showLastMove(move.from, move.to);
    this.legal = generateLegalMoves(this.state);
    if (await this.checkGameEnd(move)) return;
    this.busy = false;
    this.updateStatus();
    if (this.mode === '2p') await this.rotateCameraToSide(this.state.turn === 'w' ? 0 : Math.PI);
    this.scheduleComputerMove();
  }

  /** Pion zamienia się w wybraną figurę w złotym błysku. */
  private async promote(pawn: Piece, square: number) {
    this.sound.magic();
    this.effects.emitImpactSparks(pawn.position.clone().setY(.6), 40);
    this.effects.emitImpactBurst(pawn.position.clone().setY(.7), 0xffd27a, 1.6);
    this.announcer.announce('promotion');
    const promoted = this.createPiece(this.state!.b[square]!, square);
    promoted.rotation.y = pawn.rotation.y;
    this.removePiece(pawn);
    this.pieces[square] = promoted;
    setTimeout(() => this.bubbles.show(promoted, randomReaction('promotion'), { tone: 'attacker' }), 700);
    await this.animation.tween(.5, k => promoted.scale.setScalar(Math.max(.01, k)), this.animation.easing.out);
    return promoted;
  }

  /** Mat, remis albo szach po ruchu. Zwraca true, gdy partia się skończyła. */
  private async checkGameEnd(move: Move) {
    const state = this.state!;
    const winner: Side = state.turn === 'w' ? 'b' : 'w';
    if (!this.legal.length && isKingInCheck(state)) {
      const king = this.pieces[findKingSquare(state.b, state.turn === 'w')]!;
      this.camera.setCinematicShot(this.pieces[move.to]!.position, king.position, false);
      this.hud.showBanner(t('mateBanner'), t('mateBannerSub'));
      this.announcer.announce(winner === 'w' ? 'mateWhite' : 'mateBlack', { priority: 3 });
      this.sound.gong();
      this.clock.slow(1.2);
      await this.skin!.finishKing(king);
      this.skin!.release(king);
      await this.animation.wait(.6);
      this.camera.cinematicShot = null;
      this.finish(t('mateTitle'), t('mateText', { winner: texts().winner[winner] }));
      return true;
    }
    const repetitions = this.history.filter(key => key === this.history[this.history.length - 1]).length;
    const draw = !this.legal.length ? t('stalemate')
      : state.half >= 100 ? t('fiftyMoves')
      : repetitions >= 3 ? t('repetition')
      : isInsufficientMaterial(state.b) ? t('material')
      : null;
    if (draw) {
      this.announcer.announce('draw', { priority: 3 });
      this.finish(t('drawTitle'), draw);
      return true;
    }
    if (isKingInCheck(state)) {
      this.announcer.announce('check');
      const king = this.pieces[findKingSquare(state.b, state.turn === 'w')];
      this.bubbles.show(king, randomReaction('check'), { tone: 'victim', delay: .3 });
    }
    return false;
  }

  private finish(title: string, text: string) {
    this.over = true;
    this.busy = false;
    this.hud.showEnd(title, text);
    this.hud.setBusy(false);
  }

  private async scheduleComputerMove() {
    if (!this.isComputerTurn() || this.over) return;
    const id = this.gameId;
    this.busy = true;
    this.updateStatus();
    const move = await this.computer.think(this.state!, this.preferences.level);
    if (id === this.gameId && move && !this.over) this.executeMove(move);
  }

  private rotateCameraToSide(theta: number) {
    const orbit = this.camera.orbit, current = orbit.th;
    const diff = ((theta - current) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
    return this.animation.animateProperty(orbit, 'th', current + diff, .8);
  }

  /** Reakcje po walce: dwie figury strony ofiary i jedna strony zwycięzcy, najbliższe miejscu walki. */
  private showCaptureReactions(attacker: Piece, victimWhite: boolean, point: THREE.Vector3) {
    const nearest = (white: boolean, count: number, except?: Piece) => this.pieces
      .filter((p): p is Piece => !!p && p !== except && p.userData.w === white)
      .sort((a, b) => a.position.distanceTo(point) - b.position.distanceTo(point))
      .slice(0, count);
    nearest(victimWhite, 2).forEach((piece, i) => this.bubbles.show(piece, randomReaction('victim'), { tone: 'victim', delay: i * .6 }));
    const winner = nearest(!victimWhite, 1, attacker)[0] ?? attacker;
    this.bubbles.show(winner, randomReaction('attacker'), { tone: 'attacker', delay: 1.1 });
  }

  /** Trafienie: iskry, rozbłysk 3D, błysk światła, stop-klatka, brzęk. */
  private impact(position: THREE.Vector3, color = 0xffc36b, strength = 1) {
    const flash = this.stage.flash;
    this.effects.emitImpactSparks(position, Math.round(54 * strength));
    this.effects.emitImpactBurst(position, color, strength);
    flash.color.setHex(color);
    flash.position.copy(position);
    flash.level = Math.max(flash.level, 4.8 * strength);
    this.effects.addCameraShake(.11 * strength);
    this.clock.hitStop(55 + 30 * strength);
    this.sound.clang();
    this.sound.thud(.62 * strength);
  }

  // ===== Klatka =====

  private resize() { this.stage.resize(innerWidth, innerHeight); }

  private frame(now: number) {
    // Kolejna klatka jest zamówiona zawsze — błąd w jednej klatce nie może zatrzymać gry.
    requestAnimationFrame(next => this.frame(next));
    try { this.renderFrame(now); } catch (error) {
      if (!this.frameError) console.error(error);
      this.frameError = true;
    }
  }
  private frameError = false;

  private renderFrame(now: number) {
    const frameSeconds = (now - this.previousFrame) / 1000;
    const realDelta = Math.min(.05, frameSeconds);
    this.previousFrame = now;
    this.quality.sample(frameSeconds, !this.hud.menuOpen && !document.hidden);
    const delta = realDelta * this.clock.scale;
    const time = now / 1000;
    this.animation.update(delta);
    this.effects.updateWorldPhysics(delta, time);
    this.embers.update(realDelta, time);
    this.skin?.update(delta, time);
    this.trails.forEach(trail => trail.update(realDelta));

    const camera = this.stage.camera;
    const base = this.camera.update(realDelta * (this.clock.skip ? 3 : 1), this.hud.menuOpen);
    if (this.effects.shakeAmount > .001) {
      camera.position.add(new THREE.Vector3(random(-1, 1), random(-1, 1), random(-1, 1)).multiplyScalar(this.effects.shakeAmount * .35));
      this.effects.shakeAmount *= Math.exp(-realDelta * 7);
    }
    camera.lookAt(this.camera.lookTarget);
    this.stage.updateTorches(now);
    const flash = this.stage.flash;
    if (flash.level > 0) flash.level = Math.max(0, flash.level - realDelta * 10);
    this.stage.render(this.quality.level);
    this.bubbles.update(!!this.duel.active);
    camera.position.copy(base);
  }

  /** Uchwyt do testów automatycznych (tylko `npm run dev`). */
  debugHandle() {
    const game = this;
    return {
      get state() { return game.state; },
      get busy() { return game.busy; },
      get over() { return game.over; },
      get quality() { return game.quality; },
      get drawCalls() { return game.stage.renderer.info.render.calls; },
      legal: () => game.legal,
      play: (move: Move) => game.executeMove(move),
      click: (square: number) => game.handleSquareClick(square),
    };
  }
}
