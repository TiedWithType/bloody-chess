"""Nagrania lektora offline: Piper + obróbka ffmpeg w stylu areny.

Teksty: voice/<język>/<rodzaj>/<n>.txt (każda kwestia w osobnym pliku), głosy: voice/voices.json.
Użycie: python3 tools/voice/gen.py <katalog z modelami .onnx> [pl|en ...] [--only rodzaj/n ...]
Wynik: public/audio/voice/<język>/<rodzaj>/<n>.mp3
"""
import glob, json, os, subprocess, sys, tempfile, wave
from piper import PiperVoice
from piper.config import SynthesisConfig

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
VOICES = json.load(open(os.path.join(ROOT, 'voice', 'voices.json')))
# Niższy głos, kompresja, echo areny i wyrównanie głośności (LUFS -14). Ten sam łańcuch co w gemini.mjs.
FILTER = open(os.path.join(ROOT, 'tools', 'voice', 'arena.filter')).read().strip()

def lines(lang, only):
    for path in sorted(glob.glob(os.path.join(ROOT, 'voice', lang, '*', '*.txt'))):
        line_id = os.path.relpath(path, os.path.join(ROOT, 'voice', lang))[:-4]
        if not only or line_id in only:
            yield line_id, open(path, encoding='utf-8').read().strip()

def generate(models, lang, only):
    voice = PiperVoice.load(os.path.join(models, VOICES[lang]['piper'] + '.onnx'))
    config = SynthesisConfig(length_scale=1.12 if lang == 'pl' else 1.05, noise_scale=.55, noise_w_scale=.5)
    with tempfile.TemporaryDirectory() as tmp:
        for line_id, text in lines(lang, only):
            raw = os.path.join(tmp, 'line.wav')
            with wave.open(raw, 'wb') as w:
                voice.synthesize_wav(text, w, syn_config=config)
            out = os.path.join(ROOT, 'public', 'audio', 'voice', lang, line_id + '.mp3')
            os.makedirs(os.path.dirname(out), exist_ok=True)
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', raw, '-af', FILTER, '-ac', '1', '-ar', '44100', '-b:a', '64k', out], check=True)
            print(lang, line_id, text)

if __name__ == '__main__':
    args = sys.argv[2:]
    only = set(args[args.index('--only') + 1:]) if '--only' in args else set()
    langs = [a for a in args[:args.index('--only')] if '--only' in args] if '--only' in args else args
    for lang in langs or VOICES.keys():
        generate(os.path.abspath(sys.argv[1]), lang, only)
