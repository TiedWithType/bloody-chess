import json,subprocess,wave
from piper import PiperVoice
from piper.config import SynthesisConfig
voice=PiperVoice.load('pl_PL-darkman-medium.onnx')
cfg=SynthesisConfig(length_scale=1.12,noise_scale=0.55,noise_w_scale=0.5)
lines=json.load(open('lines.json'))
import os;os.makedirs('raw',exist_ok=True);os.makedirs('out',exist_ok=True)
for kind,items in lines.items():
  for id,text in items:
    with wave.open(f'raw/{id}.wav','wb') as w: voice.synthesize_wav(text,w,syn_config=cfg)
    af=("silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,"
        "asetrate=22050*0.88,aresample=44100,atempo=1.08,"
        "bass=g=6:f=110,highpass=f=70,acompressor=threshold=-20dB:ratio=4:attack=5:release=80,"
        "aecho=0.8:0.55:70|140:0.28|0.14,apad=pad_dur=0.35,loudnorm=I=-14:TP=-1.5:LRA=7")
    subprocess.run(['ffmpeg','-y','-loglevel','error','-i',f'raw/{id}.wav','-af',af,'-ac','1','-ar','44100','-b:a','64k',f'out/{id}.mp3'],check=True)
    print(id)
