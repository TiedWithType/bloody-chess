/**
 * Teksty gry w dwóch językach. Domyślny język wynika z ustawień telefonu,
 * wybór gracza zapamiętujemy w localStorage.
 * W HTML: data-i18n="klucz" (textContent), data-i18n-label="klucz" (aria-label i title).
 */
import type { PieceType } from '../skins/Skin.ts';

const STORAGE_KEY = 'krwawe-szachy-lang';
export const LANGUAGES = ['pl', 'en'] as const;
export type Language = typeof LANGUAGES[number];

const pl = {
    title: 'Krwawe szachy',
    age: '18+ · brutalna przemoc fantasy',
    intro: 'Każde bicie to pojedynek na śmierć. Zwycięzca kończy rywala egzekucją, a krew zostaje na planszy do końca partii.',
    loading: 'Wczytywanie wojowników… {p}%',
    loadFail: 'Nie udało się wczytać modeli. Odśwież stronę.',
    playAI: 'Graj z komputerem',
    level: 'Poziom', levelEasy: 'Łatwy', levelNormal: 'Średni', levelHard: 'Trudny',
    sideLabel: 'Grasz', sideWhite: 'Białymi', sideBlack: 'Czarnymi',
    play2P: 'Dwóch graczy na jednym telefonie',
    tip: 'Dotknij figurę, potem pole. Przeciągnij palcem, żeby obrócić kamerę, uszczypnij, żeby przybliżyć. Podczas walki dotknij ekranu, żeby ją przewinąć.',
    promoTitle: 'Awans piona',
    promoText: 'Wybierz, kim pion wróci na pole bitwy.',
    promoQ: 'Hetman', promoR: 'Wieża', promoB: 'Goniec', promoN: 'Skoczek',
    again: 'Jeszcze raz',
    newGame: 'Nowa gra',
    language: 'Język: polski (zmień na angielski)',
    languageLabel: 'Język',
    skin: 'Styl figur', skinHeroes: 'Bohaterowie', skinLegacy: 'Klasyczne',
    combatKicker: 'POJEDYNEK NA ŚMIERĆ I ŻYCIE',
    combatSub: 'ARENA KRWI · DOTKNIJ, BY PRZEWINĄĆ',
    fightsFull: 'Walki: pełne', fightsQuick: 'Walki: szybkie',
    soundOn: 'Dźwięk: włączony', soundOff: 'Dźwięk: wyłączony',
    thinking: 'Komputer myśli',
    turn: 'Ruch: {side}',
    checkPrefix: 'Szach! ',
    side: { w: 'białe', b: 'czarne' },
    winner: { w: 'Białe', b: 'Czarne' },
    color: { w: 'biały', b: 'czarny' },
    piece: { p: 'pion', n: 'skoczek', b: 'goniec', r: 'wieża', q: 'hetman', k: 'król' },
    finisher: { bisect: 'Rozpłatanie', decap: 'Dekapitacja', smash: 'Zmiażdżenie', explode: 'Rozerwanie', pierce: 'Przeszycie', judgment: 'Wyrok niebios', dismember: 'Rzeź' },
    execution: 'EGZEKUCJA',
    mateBanner: 'SZACH MAT', mateBannerSub: 'Król pochłonięty przez magię',
    mateTitle: 'Szach mat', mateText: '{winner} wygrywają. Król przeciwnika skończył w kawałkach.',
    drawTitle: 'Remis',
    stalemate: 'Pat. Król nie ma dokąd uciec, ale nikt go nie dobił.',
    fiftyMoves: 'Zasada 50 ruchów. Nikt nie zginął w tej rundzie.',
    repetition: 'Trzykrotne powtórzenie pozycji.',
    material: 'Nikt nie ma już czym dać mata.',
    reactions: {
      victim: ['Nieee! Brat!', 'Pomścimy cię!', 'To mógł być każdy z nas…', 'Kto to posprząta?', 'Nie patrzcie tam!',
        'Za co?!', 'Zapamiętam to!', 'Mam krew na butach…', 'Odwrót? Jaki odwrót?!', 'Był taki młody…'],
      attacker: ['Ha! Następny!', 'Czysta robota.', 'Ładnie, szefie!', 'Kto następny?', 'Chwała zwycięzcy!',
        'Ooo, to musiało boleć.', 'Jeszcze raz!', 'Plansza jest nasza!'],
      check: ['Straże! STRAŻE!', 'Ktoś mnie osłoni?!', 'To tylko zadrapanie…', 'Spokojnie, mam plan.'],
      promotion: ['Patrzcie, awansowałem!', 'Nareszcie ktoś mnie doceni.', 'Teraz porozmawiamy.'],
    },
};

/** Kształt tekstów (z polskiej wersji); angielska musi mieć dokładnie te same klucze. */
type Texts = {
  [K in keyof typeof pl]: typeof pl[K] extends string ? string
    : typeof pl[K] extends Record<string, string> ? Record<keyof typeof pl[K], string>
    : { [R in keyof typeof pl[K]]: string[] };
};

const en: Texts = {
    title: 'Bloody Chess',
    age: '18+ · brutal fantasy violence',
    intro: 'Every capture is a duel to the death. The winner finishes the rival with an execution, and the blood stays on the board until the game ends.',
    loading: 'Summoning the warriors… {p}%',
    loadFail: 'Could not load the models. Refresh the page.',
    playAI: 'Play the computer',
    level: 'Level', levelEasy: 'Easy', levelNormal: 'Normal', levelHard: 'Hard',
    sideLabel: 'You play', sideWhite: 'White', sideBlack: 'Black',
    play2P: 'Two players on one phone',
    tip: 'Tap a piece, then a square. Drag to rotate the camera, pinch to zoom. Tap the screen during a fight to skip it.',
    promoTitle: 'Pawn promotion',
    promoText: 'Choose who the pawn returns to the battlefield as.',
    promoQ: 'Queen', promoR: 'Rook', promoB: 'Bishop', promoN: 'Knight',
    again: 'Play again',
    newGame: 'New game',
    language: 'Language: English (switch to Polish)',
    languageLabel: 'Language',
    skin: 'Piece style', skinHeroes: 'Heroes', skinLegacy: 'Classic',
    combatKicker: 'A DUEL TO THE DEATH',
    combatSub: 'BLOOD ARENA · TAP TO SKIP',
    fightsFull: 'Fights: full', fightsQuick: 'Fights: quick',
    soundOn: 'Sound: on', soundOff: 'Sound: off',
    thinking: 'The computer is thinking',
    turn: '{side} to move',
    checkPrefix: 'Check! ',
    side: { w: 'White', b: 'Black' },
    winner: { w: 'White', b: 'Black' },
    color: { w: 'white', b: 'black' },
    piece: { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' },
    finisher: { bisect: 'Cleaved', decap: 'Decapitation', smash: 'Crushed', explode: 'Torn apart', pierce: 'Skewered', judgment: 'Divine judgment', dismember: 'Butchery' },
    execution: 'EXECUTION',
    mateBanner: 'CHECKMATE', mateBannerSub: 'The king is consumed by magic',
    mateTitle: 'Checkmate', mateText: '{winner} wins. The enemy king ended up in pieces.',
    drawTitle: 'Draw',
    stalemate: 'Stalemate. The king has nowhere to run, but nobody finished him off.',
    fiftyMoves: 'Fifty-move rule. Nobody died this round.',
    repetition: 'Threefold repetition.',
    material: 'Nobody has enough left to deliver mate.',
    reactions: {
      victim: ['Nooo! Brother!', 'We will avenge you!', 'It could have been any of us…', 'Who cleans this up?', 'Don\'t look!',
        'What for?!', 'I\'ll remember this!', 'Blood on my boots…', 'Retreat? What retreat?!', 'He was so young…'],
      attacker: ['Ha! Next!', 'Clean work.', 'Nice one, boss!', 'Who\'s next?', 'Glory to the victor!',
        'Ooh, that had to hurt.', 'Again!', 'The board is ours!'],
      check: ['Guards! GUARDS!', 'Someone cover me?!', 'Just a scratch…', 'Relax, I have a plan.'],
      promotion: ['Look, I got promoted!', 'Finally, some respect.', 'Now we talk.'],
    },
};

export const TEXT: Record<Language, Texts> = { pl, en };
type StringKey = { [K in keyof Texts]: Texts[K] extends string ? K : never }[keyof Texts];


const isLanguage = (value: unknown): value is Language => LANGUAGES.includes(value as Language);

function initialLanguage(): Language {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isLanguage(stored)) return stored;
  } catch { /* brak pamięci */ }
  const preferred = typeof navigator !== 'undefined' ? (navigator.languages?.[0] || navigator.language || '') : '';
  return /^pl\b/i.test(preferred) ? 'pl' : 'en';
}

let current: Language = initialLanguage();
const listeners = new Set<(lang: Language) => void>();

export const getLanguage = () => current;

/** Tekst w bieżącym języku; {nazwa} zastępuje wartością z params. */
export function t(key: StringKey, params?: Record<string, string | number>): string {
  const value = TEXT[current][key] ?? TEXT.pl[key] ?? key;
  return params ? value.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? '')) : value;
}

/** Wszystkie teksty bieżącego języka — dla słowników (strony, figury, egzekucje). */
export const texts = () => TEXT[current];

/** Nazwa figury z kolorem, np. „biały skoczek” / „white knight”. */
export const pieceName = (white: boolean, type: PieceType) => `${texts().color[white ? 'w' : 'b']} ${texts().piece[type]}`;

/** Nazwa egzekucji; nieznany klucz (nowa skórka bez tłumaczenia) zostaje jak jest. */
export const finisherName = (kind: string) => (texts().finisher as Record<string, string>)[kind] ?? kind;

export const randomReaction = (kind: keyof Texts['reactions']) => {
  const list = texts().reactions[kind];
  return list[Math.floor(Math.random() * list.length)];
};

/** Przepisuje teksty statyczne w dokumencie (data-i18n i data-i18n-label). */
export function applyToDocument(root: ParentNode = document) {
  document.documentElement.lang = current;
  document.title = TEXT[current].title;
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n as StringKey); });
  root.querySelectorAll<HTMLElement>('[data-i18n-label]').forEach(el => {
    const label = t(el.dataset.i18nLabel as StringKey);
    el.setAttribute('aria-label', label);
    el.setAttribute('title', label);
  });
  root.querySelectorAll<HTMLElement>('[data-lang]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.lang === current)));
}

export function setLanguage(lang: string | undefined) {
  if (!isLanguage(lang) || lang === current) return;
  current = lang;
  try { localStorage.setItem(STORAGE_KEY, lang); } catch { /* brak pamięci */ }
  applyToDocument();
  listeners.forEach(listener => listener(lang));
}

export const onLanguageChange = (listener: (lang: Language) => void) => { listeners.add(listener); };
