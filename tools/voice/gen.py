"""Nagrania lektora: Piper (offline) + obróbka ffmpeg w stylu areny, dla obu języków.

Użycie: python3 tools/voice/gen.py <katalog z modelami .onnx> [pl|en ...]
Głosy: pl_PL-darkman-medium (CC0), en_US-john-medium (domena publiczna, LibriVox).
Wynik: public/audio/voice/<język>/<id>.mp3 oraz js/audio/voice-lines.js.
"""
import json, os, subprocess, sys, tempfile, wave
from piper import PiperVoice
from piper.config import SynthesisConfig

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LINES = json.load(open(os.path.join(ROOT, 'tools', 'voice', 'lines.json'), encoding='utf-8'))
# Niższy głos, kompresja, echo areny i wyrównanie głośności (LUFS -14).
FILTER = ("silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,"
          "asetrate=22050*0.88,aresample=44100,atempo=1.08,bass=g=6:f=110,highpass=f=70,"
          "acompressor=threshold=-20dB:ratio=4:attack=5:release=80,aecho=0.8:0.55:70|140:0.28|0.14,"
          "apad=pad_dur=0.35,loudnorm=I=-14:TP=-1.5:LRA=7")

def generate(models, lang):
    spec = LINES[lang]
    voice = PiperVoice.load(os.path.join(models, spec['voice'] + '.onnx'))
    config = SynthesisConfig(length_scale=1.12 if lang == 'pl' else 1.05, noise_scale=.55, noise_w_scale=.5)
    out = os.path.join(ROOT, 'public', 'audio', 'voice', lang)
    os.makedirs(out, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for items in spec['lines'].values():
            for line_id, text in items:
                raw = os.path.join(tmp, line_id + '.wav')
                with wave.open(raw, 'wb') as w:
                    voice.synthesize_wav(text, w, syn_config=config)
                subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', raw, '-af', FILTER, '-ac', '1', '-ar', '44100', '-b:a', '64k',
                                os.path.join(out, line_id + '.mp3')], check=True)
                print(lang, line_id)

def write_manifest():
    rows = ['/**', ' * Kwestie lektora (wygenerowane przez tools/voice/gen.py z tools/voice/lines.json).',
            ' * Pliki: audio/voice/<język>/<id>.mp3. Głosy Piper: pl_PL-darkman (CC0), en_US-john (domena publiczna).', ' */',
            'export const VOICE_LINES = {']
    for lang, spec in LINES.items():
        rows.append(f'  {lang}: {{')
        for kind, items in spec['lines'].items():
            entries = ', '.join('{ id: %s, text: %s }' % (json.dumps(i), json.dumps(t, ensure_ascii=False)) for i, t in items)
            rows.append(f'    {kind}: [{entries}],')
        rows.append('  },')
    rows.append('};')
    open(os.path.join(ROOT, 'js', 'audio', 'voice-lines.js'), 'w', encoding='utf-8').write('\n'.join(rows) + '\n')

if __name__ == '__main__':
    models = os.path.abspath(sys.argv[1])
    for lang in sys.argv[2:] or LINES.keys():
        generate(models, lang)
    write_manifest()
