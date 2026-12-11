# Kwestie lektora

Każda kwestia to osobny plik: `voice/<język>/<rodzaj>/<n>.txt`. Gra wczytuje je sama przy budowaniu,
a nagranie bierze z `public/audio/voice/<język>/<rodzaj>/<n>.mp3`.

- **Zmiana tekstu:** popraw plik `.txt`, potem wygeneruj nagranie (niżej). Bez nowego mp3 gra odtworzy stare nagranie.
- **Nowa kwestia:** dodaj kolejny plik, np. `voice/pl/fight/5.txt`. Lektor losuje spośród wszystkich plików danego rodzaju.
  Jeśli nagrania jeszcze nie ma, kwestię czyta synteza mowy telefonu.
- **Własne nagranie:** wrzuć mp3 pod tę samą nazwę co plik tekstowy.

Rodzaje: `fight`, `firstBlood`, `execution`, egzekucje (`decap`, `smash`, `explode`, `pierce`, `judgment`, `dismember`),
`check`, `promotion`, `mateWhite`, `mateBlack`, `draw`, `title`.

Głosy (`voices.json`):

```bash
# Piper, offline (modele .onnx w podanym katalogu)
python3 tools/voice/gen.py ~/piper-voices pl en
python3 tools/voice/gen.py ~/piper-voices pl --only fight/2 decap/1

# Gemini TTS, głos Fenrir (klucz z Google AI Studio)
GEMINI_API_KEY=... node tools/voice/gemini.mjs pl en          # dogrywa brakujące i zmienione kwestie
GEMINI_API_KEY=... node tools/voice/gemini.mjs pl --only fight/2
```

Gemini na darmowym kluczu nagrywa ok. 10 kwestii dziennie na model (skrypt sam przechodzi przez
3 modele). Nagrania zbiera w `voice/.gemini/<język>/` i kopiuje do gry dopiero, gdy cały język jest
gotowy — w grze nie mieszają się dwa głosy. Wystarczy uruchamiać skrypt raz dziennie.
