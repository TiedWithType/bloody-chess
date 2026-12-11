import type { Level, Move, Side } from '../chess/engine.ts';
import type { SkinId } from '../skins/index.ts';
import { applyToDocument, getLanguage, t } from './i18n.ts';

type TextKey = Parameters<typeof t>[0];
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface HudActions {
  start(mode: 'ai' | '2p'): void;
  again(): void;
  openMenu(): void;
  toggleFights(): void;
  toggleSound(): void;
  chooseSkin(id: SkinId): void;
  chooseLevel(level: Level): void;
  chooseSide(side: Side): void;
  chooseLanguage(lang: string): void;
}

/**
 * Interfejs w HTML: pasek stanu, przyciski, menu z ustawieniami, wybór figury przy awansie,
 * plansza końca partii, napisy pojedynku i baner egzekucji. Nie zna reguł gry —
 * wywołuje akcje przekazane przez Game.
 */
export class Hud {
  readonly bubblesLayer = byId('bubbles');
  private readonly status = byId('status');
  private readonly menu = byId('menu');
  private readonly loading = byId('loading');
  private readonly startButtons = [byId<HTMLButtonElement>('bAI'), byId<HTMLButtonElement>('b2P')];
  private readonly promo = byId('promo');
  private readonly end = byId('end');
  private loadingProgress: number | null = 0;

  bind(actions: HudActions) {
    byId('bAI').onclick = () => actions.start('ai');
    byId('b2P').onclick = () => actions.start('2p');
    byId('bAgain').onclick = () => actions.again();
    byId('bNew').onclick = () => actions.openMenu();
    byId('bAnim').onclick = () => actions.toggleFights();
    byId('bSnd').onclick = () => actions.toggleSound();
    byId('bLang').onclick = () => actions.chooseLanguage(getLanguage() === 'pl' ? 'en' : 'pl');
    this.onEach('[data-skin]', el => () => actions.chooseSkin(el.dataset.skin as SkinId));
    this.onEach('[data-level]', el => () => actions.chooseLevel(el.dataset.level as Level));
    this.onEach('[data-side]', el => () => actions.chooseSide(el.dataset.side as Side));
    this.onEach('[data-lang]', el => () => actions.chooseLanguage(el.dataset.lang!));
  }

  /** Teksty w bieżącym języku (statyczne z data-i18n i te zależne od stanu). */
  applyLanguage() {
    applyToDocument();
    byId('bLangText').textContent = getLanguage().toUpperCase();
    if (this.loadingProgress !== null && !this.loading.hidden) this.showLoading(this.loadingProgress);
  }

  // ===== Pasek stanu =====

  setStatus(text: string, { check = false, thinking = false } = {}) {
    delete this.status.dataset.i18n;
    this.status.textContent = text;
    this.status.classList.toggle('chk', check);
    this.status.classList.toggle('thinking', thinking);
  }

  /** W trakcie ruchu nie da się otworzyć menu (gra czeka na koniec animacji). */
  setBusy(busy: boolean) { byId<HTMLButtonElement>('bNew').disabled = busy; }

  setFights(full: boolean) {
    byId('bAnimIcon').textContent = full ? 'slow_motion_video' : 'fast_forward';
    this.setLabel(byId('bAnim'), full ? 'fightsFull' : 'fightsQuick');
    byId('bAnim').setAttribute('aria-pressed', String(full));
  }

  setSound(on: boolean) {
    byId('bSndIcon').textContent = on ? 'volume_up' : 'volume_off';
    this.setLabel(byId('bSnd'), on ? 'soundOn' : 'soundOff');
    byId('bSnd').setAttribute('aria-pressed', String(on));
  }

  // ===== Menu =====

  get menuOpen() { return !this.menu.hidden; }
  showMenu() { this.menu.hidden = false; }
  hideOverlays() { this.menu.hidden = this.end.hidden = this.promo.hidden = true; }

  markOptions(options: { skin: SkinId; level: Level; side: Side }) {
    const mark = (selector: string, key: string, value: string) =>
      document.querySelectorAll<HTMLElement>(selector).forEach(el => el.setAttribute('aria-pressed', String(el.dataset[key] === value)));
    mark('[data-skin]', 'skin', options.skin);
    mark('[data-level]', 'level', options.level);
    mark('[data-side]', 'side', options.side);
  }

  /** Wczytywanie skórki: przyciski startu czekają, napis pokazuje postęp. */
  showLoading(progress: number) {
    this.loadingProgress = progress;
    delete this.loading.dataset.i18n;
    this.loading.hidden = false;
    this.loading.textContent = t('loading', { p: Math.round(progress * 100) });
    this.startButtons.forEach(button => { button.disabled = true; });
  }

  loadingDone() {
    this.loadingProgress = null;
    this.loading.hidden = true;
    this.startButtons.forEach(button => { button.disabled = false; });
  }

  loadingFailed() {
    this.loadingProgress = null;
    this.loading.dataset.i18n = 'loadFail';
    this.loading.textContent = t('loadFail');
  }

  // ===== Awans i koniec partii =====

  /** Wybór figury po wykonanym ruchu piona. Nie da się go anulować: ruch już się odbył. */
  choosePromotion(candidates: Move[]): Promise<Move> {
    this.promo.hidden = false;
    this.promo.querySelector<HTMLElement>('button[data-promo="q"]')?.focus();
    return new Promise(resolve => {
      this.promo.onclick = event => {
        const button = (event.target as HTMLElement).closest<HTMLElement>('button[data-promo]');
        const move = button && candidates.find(m => m.promo === button.dataset.promo);
        if (!move) return;
        this.promo.hidden = true;
        this.promo.onclick = null;
        resolve(move);
      };
    });
  }

  showEnd(title: string, text: string) {
    this.setStatus(title);
    byId('endT').textContent = title;
    byId('endS').textContent = text;
    setTimeout(() => { this.end.hidden = false; }, 900);
  }

  // ===== Pojedynek =====

  showCombatTitle(left: string, right: string) {
    const lang = getLanguage();
    byId('combat-left').textContent = left.toLocaleUpperCase(lang);
    byId('combat-right').textContent = right.toLocaleUpperCase(lang);
    this.restartAnimation(byId('combat-title'), 'show');
    document.body.classList.add('combat-mode');
  }

  hideCombatTitle() {
    document.body.classList.remove('combat-mode');
    byId('combat-title').classList.remove('show');
  }

  /** Wielki napis na środku (EGZEKUCJA / SZACH MAT) z czerwoną winietą. */
  showBanner(title: string, subtitle = '') {
    byId('fxT').textContent = title;
    byId('fxS').textContent = subtitle;
    this.restartAnimation(byId('fx'), 'on');
    byId('vig').classList.add('on');
    setTimeout(() => byId('vig').classList.remove('on'), 1700);
  }

  private restartAnimation(el: HTMLElement, className: string) {
    el.classList.remove(className);
    void el.offsetWidth;
    el.classList.add(className);
  }

  /** Etykieta przycisku (aria-label i title) z kluczem — przetłumaczy się też po zmianie języka. */
  private setLabel(button: HTMLElement, key: TextKey) {
    button.dataset.i18nLabel = key;
    button.setAttribute('aria-label', t(key));
    button.setAttribute('title', t(key));
  }

  private onEach(selector: string, handler: (el: HTMLElement) => () => void) {
    document.querySelectorAll<HTMLElement>(selector).forEach(el => { el.onclick = handler(el); });
  }
}
