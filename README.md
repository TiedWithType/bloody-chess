# Krwawe szachy — modularna wersja po refaktoringu

Kod został rozdzielony na mniejsze moduły i uporządkowany wokół klas o jasno określonych odpowiedzialnościach. Refaktoring zachowuje dotychczasowe reguły szachowe, wygląd sceny, modele figur, animacje, sterowanie i parametry rozgrywki.

## Struktura projektu

```text
.
├── index.html
├── package.json
├── css/
│   └── style.css
├── tests/
│   ├── chess-engine.test.js
│   └── animation-manager.test.js
└── js/
    ├── game.js                  # punkt wejścia i koordynacja partii
    ├── i18n.js                  # teksty PL/EN i przełącznik języka
    ├── chess-engine.js          # algorytmy i reguły szachowe
    ├── chess/
    │   └── ChessEngine.js       # obiektowe API silnika
    ├── scene/
    │   ├── SceneManager.js      # scena, światła, podłoga i szachownica
    │   ├── CameraController.js  # kamera, gesty, zoom i raycasting
    │   └── CharacterFactory.js  # figury-wojownicy ze szkieletem (GLB)
    ├── animation/
    │   └── AnimationManager.js  # animacje i przemieszczanie modeli
    ├── ai-worker.js             # AI w osobnym wątku (Web Worker)
    ├── audio/
    │   ├── AudioManager.js      # efekty dźwiękowe + lektor
    │   ├── Announcer.js         # lektor z nagrań PL/EN
    │   └── voice-lines.js       # lista kwestii (generowana)
    ├── visual/
    │   └── EmberField.js        # żarzące się drobiny (THREE.Points)
    └── game/
        ├── EffectsManager.js    # cząsteczki, ślady i fizyka efektów
        ├── CombatEffects.js     # egzekucje (finiszery)
        ├── Dismemberment.js     # odcinanie części ciała po kościach
        ├── WeaponTrail.js       # smugi za ostrzem
        └── GameUI.js            # przyciski i dopasowanie rozmiaru
```

## Odpowiedzialności klas

- **SceneManager** — inicjalizuje renderer, kamerę, oświetlenie, planszę i materiały.
- **CameraController** — obsługuje orbitowanie, przybliżanie, gesty dotykowe, raycasting i ujęcia kamery.
- **CharacterFactory** — klonuje postacie ze szkieletem, dodaje cokół, koronę i hitbox, odtwarza klipy animacji.
- **AnimationManager** — zarządza kolejką animacji i aktualizuje ją w pętli renderowania.
- **EffectsManager** — zarządza efektami cząsteczkowymi, ich fizyką oraz sprzątaniem obiektów.
- **CombatEffects** — przechowuje osobne sekwencje animacji wykorzystywane podczas starć.
- **ChessEngine** — udostępnia czytelne metody do generowania legalnych ruchów, wykonywania ruchów, sprawdzania szacha i wyboru ruchu AI.
- **AudioManager** — udostępnia generator dźwięków i komunikaty głosowe.
- **GameUI** — podpina przyciski i obsługuje zmianę rozmiaru okna.
- **game.js** — łączy klasy i koordynuje przebieg partii.

Dodano komentarze po polsku opisujące odpowiedzialność klas i najważniejsze operacje. Nazwy metod i funkcji zostały rozwinięte, aby wskazywały, co dana operacja wykonuje.

## Uruchomienie

Projekt używa Vite i three.js z npm.

```bash
npm install
npm run dev      # serwer deweloperski (też w sieci lokalnej, np. do testów na telefonie)
npm run build    # wersja produkcyjna w dist/
npm run preview  # podgląd builda
npm test         # testy silnika szachowego i animacji
```

Nagrania lektora leżą w `public/audio/voice/<język>/`, modele w `public/models/` (Vite kopiuje je bez zmian). Podgląd modeli: `/tools/preview.html?clip=Walk`, podgląd odcinania: `/tools/gore-preview.html?cut=Head`.

## Weryfikacja

- składnia wszystkich plików JavaScript sprawdzona przez `node --check`;
- pozycja startowa generuje 20 legalnych ruchów;
- AI wybiera ruch należący do listy ruchów legalnych;
- wykonanie ruchu zmienia stronę na przeciwnika i nie modyfikuje poprzedniej pozycji;
- `AnimationManager` poprawnie kończy animację i usuwa ją z kolejki;
- wszystkie lokalne importy i zasoby wskazane w HTML istnieją.

Testy uruchomisz poleceniem `npm test`. Nie udało się dokończyć automatycznego testu renderowania w przeglądarce bezpośrednio w tym środowisku, dlatego nie deklaruję pełnego testu wizualnego.


## Filmowe pojedynki

Podczas bicia plansza przechodzi w tryb pojedynku: pozostałe figury i elementy szachownicy zostają tymczasowo ukryte, a dwie walczące figury trafiają na osobną, mroczną arenę z metalowym podestem, pierścieniami i światłami konturowymi. Po zakończeniu starcia widok planszy wraca, a atakująca figura kontynuuje zwykły ruch na zdobyte pole.

- pasek filmowy i podpis wskazujący obie walczące figury;
- naprzemienne szersze i bliższe kadry kamery;
- mocniejsze, wielowarstwowe rozbłyski i iskry 3D;
- limit aktywnych iskier, aby ograniczyć skoki obciążenia na urządzeniach mobilnych;
- dotychczasowe animacje kończące starcie z wersji bazowej V2 pozostają zachowane.


## Dopracowanie kamery i typografii V5

- Ujęcia walki są wyliczane z obwiedni 3D obu modeli oraz pionowego i poziomego pola widzenia kamery.
- Ujęcie bliskie zachowuje margines na hełmy, broń i podstawy; na ekranach portretowych automatycznie zwiększa dystans.
- Przejście kamery jest szybsze, a przed kolejną techniką dostaje krótki czas na ustabilizowanie kadru.
- Interfejs pojedynków używa kroju Orbitron, a pozostałe elementy czytelnego Rajdhani; zachowany jest gotycki charakter gry z chłodnym, cybernetycznym akcentem.


## Interfejs Material Symbols i otwarta arena
- Przyciski nowej gry, trybu walk oraz dźwięku korzystają z ikon Material Symbols Rounded; opisy są dostępne przez `aria-label` i podpowiedź `title`.
- Arena pojedynku nie ma już pionowych pylonów ani ozdobnych słupków, które mogły zasłaniać walczące figury. Pozostawiono niski podest, pierścienie i oświetlenie.


## Wersja 6 — wydajność, walki, lektor, zasady

- **Modele:** cokół o profilu figury szachowej, nogi albo szata, napierśnik, peleryna, tarcze (pion, skoczek, wieża), świecące wizjery, broń niesiona na ramieniu poza walką. Statyczne elementy każdej ruchomej grupy są scalane według materiału (stal/złoto i tkanina/krew mają wspólne materiały z kolorem w wierzchołkach): z ok. 1700 do ok. 590 siatek na planszy, a cień rzucają tylko korpusy (ok. 190).
- **Walki:** postawa bojowa, kroki do przodu i w tył, uniki z kontrą, zasłona tarczą, stop-klatka przy trafieniach, rozbłyski 3D i smugi broni. Dotknięcie ekranu w czasie pojedynku przewija walkę. Tryb „szybki” pomija wymianę ciosów.
- **PixiJS usunięte:** żar i rozbłyski są rysowane w scenie Three.js, więc nie ma drugiego kontekstu WebGL ani mieszania warstw `mix-blend-mode`.
- **Arena:** górna powierzchnia podestu leży na y = 0 i fizyka krwi o niej wie. Plamy, które powstały poza planszą, znikają po walce.
- **Lektor:** czeka na `voiceschanged`, wybiera polski głos (najchętniej męski, sieciowy), odblokowuje mowę przy pierwszym dotknięciu, nie przerywa ważnych kwestii mniej ważnymi i ścisza efekty, gdy mówi. Kwestie są losowane.
- **Zasady:** wybór figury przy promocji, remis przez trzykrotne powtórzenie pozycji i przez brak materiału do mata.
- **Testy:** perft dla czterech pozycji referencyjnych, w tym wszystkich promocji. `tools/preview.html` pokazuje wszystkie modele obok siebie.


## Wersja 7 — lektor, komentator AI, dymki

- **Nazwa:** Krwawe szachy.
- **Lektor z nagrań:** 24 okrzyki areny (`audio/voice/*.mp3`) wygenerowane offline otwartym modelem Piper, głos `pl_PL-darkman-medium` (licencja CC0), i obrobione ffmpeg-iem (niższy głos, kompresja, echo, normalizacja głośności). Działa u każdego, bez sieci i bez zależności od głosów systemu. Wymowę sprawdzono modelem rozpoznawania mowy Whisper; zbyt krótkie słowa zastąpiono pełnymi frazami. Skrypt i lista kwestii: `tools/gen.py`, `tools/lines.json`.
- **Komentator AI (opcjonalny, przycisk z robotem):** po biciu, szachu i macie strona pyta Claude'a (możliwość `sample` artefaktu) o jedno zdanie komentarza i okrzyki figur. Komentarz pojawia się u dołu ekranu i jest czytany głosem Claude'a (możliwość `tts`). Pierwsze włączenie prosi o zgodę. Dla widzów spoza organizacji te możliwości są niedostępne: przycisk się nie pokazuje, a gra korzysta z gotowych tekstów.
- **Dymki:** po walce dwie figury strony ofiary i jedna strony zwycięzcy reagują w dymkach przyklejonych do głów. Król reaguje na szacha, a promowana figura na awans. Teksty pochodzą od komentatora AI albo z gotowej puli (`js/game/Bubbles.js`).

## Wersja 8 — Vercel i dźwięk bez trzasków

- Repozytorium `TiedWithType/bloody-chess`, wdrożenie na Vercelu (projekt `krwawe-szachy`).
- Lektor wyłącznie z nagrań (Piper, CC0); komentator AI zostaje tylko w artefakcie Claude.
- Dźwięk bez trzasków: planowanie z wyprzedzeniem 35 ms, minimalne narastanie 6 ms, kompresor + limiter na końcu toru (także dla lektora), limit 40 jednoczesnych głosów, dławienie kroków i uderzeń, krótszy pogłos, płynne wyciszanie.

## Wersja 9 — Vite i three.js 0.187

- Vite 8 zamiast ładowania skryptów z CDN; three.js 0.187 z npm (wcześniej r128).
- Wygląd zachowany: `ColorManagement.enabled = false` (kolory hex jak w r128), a natężenia świateł przeliczone na fizyczne jednostki funkcją `legacyPointIntensity` (`js/scene/SceneManager.js`). Błysk walk ustawia się przez `flash.level` w dawnych jednostkach.
- `PCFSoftShadowMap` (usunięty w nowym three.js) zastąpiony `PCFShadowMap`; scalanie geometrii figur przez `BufferGeometryUtils.mergeGeometries`.
- Wątek AI budowany przez Vite (`worker.format: 'es'`).
- Na Vercelu: preset Vite (`npm run build`, katalog `dist`).

## Wersja 10 — postacie ze szkieletem, natywny three.js, PL/EN

- **Figury to animowane postacie** z paczki Quaternius „RPG Characters” (CC0): król — wojownik, hetman — kleryczka, wieża — łuczniczka, goniec — czarodziej, skoczek — mnich, pion — łotrzyk. Chodzą, biegają, skoczek przeskakuje przewrotem, walczą klipami ataku, bloku i uniku. Modele przekonwertowane z FBX do GLB skryptem `tools/characters/` (przeglądarkowy FBXLoader + GLTFExporter, tekstury JPEG, odchudzone ścieżki animacji): 3,2 MB na sześć postaci.
- **Gore po kościach:** `Dismemberment` wycina z pozy w danej chwili trójkąty należące do kości (głowa, ręce, nogi, tułów), zwija tę kość w szkielecie i wyrzuca odciętą część z raną na kikucie. Hetman przecina na pół płaszczyzną.
- **Egzekucje:** dekapitacja (pion), zmiażdżenie skokiem (skoczek), rozerwanie zaklęciem (goniec), przeszycie strzałami (wieża), wyrok niebios — promień światła i cięcie na pół (hetman), rzeź kawałek po kawałku (król).
- **Natywny three.js 0.187:** zarządzanie kolorem, fizyczne jednostki świateł, mapa otoczenia (RoomEnvironment), tone mapping ACES i poświata (UnrealBloom). Na słabszym telefonie gra sama wyłącza poświatę i obniża rozdzielczość, gdy klatka trwa dłużej niż ~26 ms.
- **Polski i angielski:** cały interfejs, dymki i lektor. Język domyślnie wynika z ustawień telefonu; przełącznik w menu i przycisk PL/EN w górnym pasku (wybór zapamiętany). Angielski lektor: Piper `en_US-john-medium`. Kwestie obu języków: `tools/voice/lines.json`, generator: `python3 tools/voice/gen.py <katalog z modelami .onnx>`. Każde nagranie sprawdzone modelem Whisper.

## Licencje zasobów

- Postacie: Quaternius, „RPG Characters – Nov 2020” — CC0 (quaternius.com).
- Głos polski: Piper `pl_PL-darkman-medium` — CC0.
- Głos angielski: Piper `en_US-john-medium` — domena publiczna (nagrania LibriVox).
