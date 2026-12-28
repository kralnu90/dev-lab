#!/usr/bin/env python3
"""Makes audio-lab/blocks/dance/*.wav (the drum hits and vocals in Audio Lab's Dance block pack).

The sources are CC0 (public domain): https://github.com/stargatedaw/stargate-sample-pack (commit dbfd6ec).
Only its Fugue State Audio, Stargate and microlag folders are used. Its "freesound" folder is left out on purpose:
those files were gathered from Freesound, so where each one started can't be checked.

Run:  git clone --depth 1 https://github.com/stargatedaw/stargate-sample-pack /tmp/stargate
      python3 scripts/dance-pack-samples.py /tmp/stargate     (needs ffmpeg, numpy, scipy)
"""
import sys, os, subprocess, wave
import numpy as np
from scipy import signal

SR = 44100
SRC = os.path.join(sys.argv[1], 'stargate-sample-pack')
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'audio-lab', 'blocks', 'dance')
FSA, STG, MIC = 'fugue-state-audio/drums/', 'stargate/', 'microlag/One-Shots/Vocals/'


def load(rel):
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', os.path.join(SRC, rel), '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'])
    x = np.frombuffer(raw, dtype=np.float32).astype(np.float64)
    return x - x[-200:].mean()  # a few sources sit slightly off centre


def filt(x, kind, freq, order=2):  # zero-phase, so layers stay in step
    return signal.sosfiltfilt(signal.butter(order, freq, kind, fs=SR, output='sos'), np.pad(x, 2000))[2000:-2000]


def trim(x, sec, fade=0.03, start_db=-45):
    on = np.argmax(np.abs(x) > np.abs(x).max() * 10 ** (start_db / 20))
    x = x[max(0, on - 8):][:int(sec * SR)].copy()
    n = min(len(x), int(fade * SR))
    x[-n:] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, n)))
    x[:16] *= np.linspace(0, 1, 16)
    return x


def save(name, x, peak_db=-1.0):
    x = x / np.abs(x).max() * 10 ** (peak_db / 20)
    with wave.open(os.path.join(OUT, name + '.wav'), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).round().astype('<i2').tobytes())
    print(f'{name:14s} {len(x) / SR:5.2f} s  {os.path.getsize(os.path.join(OUT, name + ".wav")) / 1024:6.0f} KB')


def pad(x, n):
    return np.pad(x, (0, max(0, n - len(x))))[:n]


# Kick: the low end of a kick tuned to A, with the attack and mids of a short, driven one on top.
n = int(0.40 * SR)
t = np.arange(n) / SR
body = pad(load(STG + 'kicks/kick-2-A.wav'), n) * np.where(t < 0.085, 1, np.exp(-(t - 0.085) * 13))
punch = pad(load(FSA + 'kicks/x0xproc1-kick.wav'), n)
k = filt(body, 'low', 135) * 1.0 + filt(punch, 'high', 135) * 0.62
k = np.tanh(k * 1.5) / np.tanh(1.5)
save('kick', trim(k, 0.40, 0.08))

save('clap', trim(filt(load(FSA + 'claps/x0xproc1-clap.wav'), 'high', 260), 0.42, 0.2))
sn = pad(filt(load(FSA + 'snares/sdbkit-snare.wav'), 'high', 130), int(0.34 * SR)) * 0.85 + pad(filt(load(FSA + 'snares/x0xproc1-snare.wav'), 'high', 900), int(0.34 * SR)) * 0.6
save('snare', trim(np.tanh(sn * 1.3), 0.34, 0.16))
save('hat', trim(filt(load(FSA + 'hihats/x0xproc2-hatclsd.wav'), 'high', 4500), 0.10, 0.04))
save('openhat', trim(filt(load(FSA + 'hihats/x0xproc2-hatopen.wav'), 'high', 4500), 0.42, 0.22))
save('shaker', trim(filt(load(FSA + 'percussion/x0xproc2-maracas.wav'), 'high', 4000), 0.07, 0.02))
save('crash', trim(filt(load(FSA + 'cymbals/x0xproc2-cymbal.wav'), 'high', 1400), 2.6, 1.2))
save('cowbell', trim(filt(load(FSA + 'percussion/x0xproc2-cowbell.wav'), 'high', 400), 0.30, 0.12))
save('clave', trim(load(FSA + 'percussion/x0xproc2-claves.wav'), 0.09, 0.03))
save('rim', trim(filt(load(FSA + 'percussion/x0xproc2-rimshot.wav'), 'high', 250), 0.05, 0.02))
for a, b in (('tom-low', 'lotom'), ('tom-mid', 'midtom'), ('tom-high', 'hitom')):
    save(a, trim(filt(load(FSA + f'toms/x0xproc1-{b}.wav'), 'high', 60), 0.42, 0.2))

# Vocals: silence trimmed off the front, rumble out, levels evened.
def voice(rel, sec):
    x = filt(load(MIC + rel), 'high', 95)
    e = np.sqrt(signal.fftconvolve(x ** 2, np.ones(1323) / 1323, 'same').clip(0)) + 1e-6  # 30 ms level
    ref = np.percentile(e, 92)
    g = np.where(e > ref * 0.05, (ref / np.maximum(e, ref * 0.05)) ** 0.45, 1.0)       # gentle, slow evening-out
    g = signal.sosfiltfilt(signal.butter(1, 12, 'low', fs=SR, output='sos'), g)
    return trim(np.tanh(x * g / np.abs(x * g).max() * 1.6), sec, 0.06, -32)

save('v-check', voice('Vocal_Check_This_Out.wav', 1.00))
save('v-123', voice("One_Two_Three_Let's_Go.wav", 1.50))
save('v-insane', voice("That's_Insane.wav", 1.65))
save('v-life', voice('Life_Goes_On.wav', 1.42))
save('v-wordup', voice('Word_Up.wav', 0.92))
