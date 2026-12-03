"""Music bed for the long demo: same palette as the intro (A minor, 120 BPM), lighter, so the
narration sits on top. Cuts come from timeline.json; whooshes end on each cut, a soft bell
opens each scene, and the outro resolves to C major."""
import json
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

tl = json.load(open("/home/claude/worklatch/web/public/vid/timeline.json"))
SR, DUR, BEAT = 44100, tl["total"], 0.5
N = int(SR * DUR)
L = np.zeros(N); R = np.zeros(N)
rng = np.random.default_rng(11)
hz = lambda m: 440.0 * 2 ** ((m - 69) / 12)

def add(start, sig, g=1.0, pan=0.0):
    i = int(round(start * SR))
    if i >= N: return
    sig = sig[: N - i]
    L[i:i+len(sig)] += sig * g * np.cos((pan + 1) * np.pi / 4)
    R[i:i+len(sig)] += sig * g * np.sin((pan + 1) * np.pi / 4)

def lp(x, fc): return sosfilt(butter(2, fc, "low", fs=SR, output="sos"), x)
def hp(x, fc): return sosfilt(butter(2, fc, "high", fs=SR, output="sos"), x)
def decay(n, d): return np.exp(-np.arange(n) / SR / d)

def saw(f, n):
    t = np.arange(n) / SR
    return sum(2 * ((t * f * (1 + d)) % 1) - 1 for d in (-0.004, 0, 0.004)) / 3

PROG = [[57, 60, 64], [53, 57, 60], [48, 55, 64], [55, 59, 62]]  # Am F C G, one per bar
ROOT = [45, 41, 48, 43]
outro = next(s for s in tl["scenes"] if s["id"] == "outro")["from"]

# pad, one chord per 2-second bar; outro rings out on C major
bar = 0
t = 0.0
while t < outro - 1e-6:
    end = min(t + 2.0, outro)
    n = int((end - t + 0.4) * SR)
    sig = lp(sum(saw(hz(m), n) for m in PROG[bar % 4]), 1100)
    ev = np.minimum(1, np.arange(n) / (0.25 * SR)) * np.minimum(1, (n - np.arange(n)) / (0.4 * SR))
    add(t, sig * ev, 0.05, -0.3); add(t + 0.013, sig * ev, 0.05, 0.3)
    # soft bass pulse on beats 1 and 3
    for b in (0, 1.0):
        if t + b < outro:
            m = ROOT[bar % 4]; k = int(0.45 * SR); ph = np.arange(k) / SR
            add(t + b, lp(np.sin(2*np.pi*hz(m)*ph) + 0.3*np.sin(4*np.pi*hz(m)*ph), 500) * decay(k, 0.18), 0.12)
    t += 2.0; bar += 1
n = int((DUR - outro + 0.5) * SR)
sig = lp(sum(saw(hz(m), n) for m in [48, 55, 60, 64, 67]), 1800)
add(outro, sig * decay(n, 2.2) * np.minimum(1, np.arange(n) / (0.05 * SR)), 0.09)

# light kick on every beat, hats on 8ths, from the first scene cut on
start_groove = tl["scenes"][1]["from"]
def kick():
    k = int(0.3 * SR); ph = np.arange(k) / SR
    f = 50 + 80 * np.exp(-ph * 30)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * decay(k, 0.11)
for kt in np.arange(start_groove, outro, BEAT):
    add(kt, kick(), 0.28)
for ht in np.arange(0, outro, BEAT / 2):
    k = int(0.04 * SR)
    off = round(ht / (BEAT / 2)) % 2 == 1
    add(ht, hp(rng.standard_normal(k), 7500) * decay(k, 0.012), 0.03 if off else 0.018, 0.3 if off else -0.3)

# whoosh into every cut, bell on every scene start
def whoosh(length=0.45):
    k = int(length * SR); noise = rng.standard_normal(k); out = np.zeros(k)
    for j in range(0, k, 512):
        fc = 500 + 3000 * (j / k) ** 2
        seg = noise[j:j+512]
        out[j:j+len(seg)] = sosfilt(butter(2, [fc*0.7, fc*1.3], "band", fs=SR, output="sos"), seg)
    return out * np.linspace(0, 1, k) ** 2
def bell(m, length=1.2):
    k = int(length * SR); ph = np.arange(k) / SR
    return (np.sin(2*np.pi*hz(m)*ph) + 0.35*np.sin(2*np.pi*hz(m)*2.76*ph)*np.exp(-ph*7)) * decay(k, 0.45)
for i, s in enumerate(tl["scenes"][1:], 1):
    add(s["from"] - 0.45, whoosh(), 0.06)
    add(s["from"], bell([76, 81, 79, 84][i % 4]), 0.045, -0.3 + 0.6 * (i % 2))
for i, m in enumerate([72, 76, 79, 84]):
    add(outro + i * 0.125, bell(m, 2.4), 0.06)

mix = np.stack([L, R], 1)
mix *= np.minimum(1, (DUR - np.arange(N) / SR) / 1.5)[:, None]
mix = np.tanh(mix * 1.5) / np.tanh(1.5)
mix /= np.abs(mix).max() / 0.85
wavfile.write("music_long.wav", SR, (mix * 32767).astype(np.int16))
print("music_long.wav", DUR)
