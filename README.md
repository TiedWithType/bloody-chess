# Krwawe szachy / Bloody Chess

Brutalne szachy 3D na telefon: każde bicie to pojedynek na arenie zakończony egzekucją.
Gra działa w przeglądarce (three.js, WebGL), po polsku i po angielsku.

Wersja produkcyjna: https://krwawe-szachy.vercel.app (każdy push na `main` wdraża się sam).

## Uruchomienie

```bash
npm install
npm run dev        # serwer deweloperski (też w sieci lokalnej — do testów na telefonie)
npm run build      # wersja produkcyjna w dist/
npm test           # reguły (perft), AI, teksty i nagrania obu języków, skórki
npm run typecheck  # TypeScript (tsc, bez emitowania plików)
```

## Struktura

```text
index.html, css/style.css       interfejs (menu, pasek, dymki, napisy walk)
src/
  main.ts                       start gry
  game/
    Game.ts                     partia: ruchy, bicia, awans, koniec, skórki, pętla klatek
    Duel.ts                     pojedynek przy biciu: arena, kamera, napisy, lektor
    ComputerPlayer.ts           komputer w osobnym wątku + czas namysłu
    BoardMarkers.ts, GameClock.ts, Settings.ts
  chess/
    engine.ts                   reguły szachów i AI (negamax z alfa-beta, poziomy trudności)
    ai.worker.ts                wątek AI
  skins/
    Skin.ts                     interfejs skórki (figury, chód, ciosy, egzekucje)
    index.ts                    rejestr skórek (ładowane leniwie)
    heroes/                     postacie ze szkieletem, gore po kościach
    legacy/                     pierwsze modele i walki („Klasyczne”); stojące figury jako
                                instancje wypieczonych brył (StaticPieces)
  scene/                        scena, kamera, jakość (poświata na mocnych telefonach)
  effects/                      krew, szczątki, iskry, smugi ostrzy, żar
  audio/                        efekty (WebAudio), lektor z nagrań
  ui/                           Hud (DOM), dymki, i18n (PL/EN)
public/
  skins/heroes/*.glb            modele postaci
  skins/heroes/textures/        mapy PBR postaci (kolor 1024, normalne, szorstkość/metal)
  textures/                     marmur planszy i płyty posadzki (kolor, normalne, szorstkość)
  audio/voice/<język>/<rodzaj>/<n>.mp3   nagrania lektora
voice/<język>/<rodzaj>/<n>.txt  teksty kwestii — patrz voice/README.md
tools/
  voice/gen.py, voice/gemini.mjs   generowanie nagrań (Piper offline / Gemini TTS)
  characters/                      konwersja postaci FBX → GLB, mapy PBR (pbr_maps.py)
  textures/generate.py             proceduralne tekstury kamienia (numpy, powtarzalne)
  preview.html, gore-preview.html  podgląd modeli i cięć (npm run dev)
tests/
```

## Skórki

W menu „Styl figur”: **Bohaterowie** (animowane postacie) albo **Klasyczne** (pierwsze modele z brył).
Wybór jest zapamiętany; figury podmieniają się w trakcie partii.

Nowa skórka:
1. katalog `src/skins/<id>/` z klasą dziedziczącą po `Skin` (`createPiece`, `travel`, `arrange`, `enterArena`,
   `playTechnique`, `finalStrike`, `execute`, `leaveArena`, `finishKing`);
2. wpis w `src/skins/index.ts` i przycisk `data-skin="<id>"` w `index.html` (+ nazwa w `src/ui/i18n.ts`);
3. zasoby w `public/skins/<id>/`;
4. każda nowa egzekucja: nazwa w `i18n.ts` (`finisher`) i kwestie w `voice/<język>/<egzekucja>/`.

Bohaterowie: król — wojownik (miecz), hetman — kleryczka, wieża — łuczniczka, goniec — czarodziej,
skoczek — mnich, pion — łotrzyk. Łuczniczka i czarodziej atakują z dystansu i z zaskoczenia (bez wymiany ciosów,
nagła śmierć), a jako obrońcy kontrują strzałą albo pociskiem magii.

## Grafika

- Materiały PBR: postacie mają mapy normalnych, szorstkości i metalu wyliczone z malowanych tekstur
  (zbroje i ostrza odbijają otoczenie), plansza to marmur z fazowanymi płytami, posadzka z kamiennych płyt.
- Miękkie cienie (VSM), okluzja otoczenia (GTAO, połowa rozdzielczości), poświata, wygładzanie krawędzi (MSAA).
- Jakość dobiera się sama: gdy telefon nie trzyma ~38 kl./s, najpierw wyłącza okluzję, potem poświatę
  i obniża rozdzielczość (`QualityMonitor`).
- Ruch bohaterów: tempo klipów chodu i biegu dopasowane do prędkości (stopy się nie ślizgają), rozpędzanie
  i hamowanie, wypady przy ciosach, sprężyste odgięcie tułowia po trafieniu, głowa śledzi przeciwnika,
  każda figura oddycha we własnym tempie.

## Przeciwnik komputerowy

Poziomy w menu: łatwy (płytka analiza, częste pomyłki), średni, trudny (głębsza analiza, pogłębiana, gdy telefon
nadąża). Komputer zawsze „myśli” przez chwilę (1–4 s zależnie od poziomu). Gracz wybiera kolor; czarnymi zaczyna komputer.

## Licencje zasobów

- Postacie: Quaternius, „RPG Characters – Nov 2020” — CC0.
- Lektor PL: Piper `pl_PL-darkman-medium` — CC0. Lektor EN: Piper `en_US-john-medium` — domena publiczna.
