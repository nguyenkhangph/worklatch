"""Original soundtrack for the WorkLatch brag: A minor, 120 BPM, 21 s.
Music and effects share one beat grid (0.5 s) counted from frame 0."""
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

SR = 44100
DUR = 21.0
N = int(SR * DUR)
t_all = np.arange(N) / SR
L = np.zeros(N)
R = np.zeros(N)
BEAT = 0.5

def hz(n):  # MIDI -> Hz
    return 440.0 * 2 ** ((n - 69) / 12)

def env(n, a=0.005, d=0.1, s=0.0, r=0.05, hold=None):
    """ADSR-ish envelope of length n samples."""
    t = np.arange(n) / SR
    e = np.ones(n)
    a_n = max(1, int(a * SR))
    e[:a_n] = np.linspace(0, 1, a_n)
    if hold is None:
        e[a_n:] = np.exp(-(t[a_n:] - a) / max(d, 1e-4)) * (1 - s) + s
    else:
        h = int(hold * SR)
        e[a_n:h] = 1 - (1 - s) * (1 - np.exp(-(t[a_n:h] - a) / max(d, 1e-4)))
        r_n = n - h
        if r_n > 0:
            e[h:] = e[h - 1] * np.exp(-np.arange(r_n) / SR / max(r, 1e-4))
    return e

def add(start, sig, gain=1.0, pan=0.0):
    i = int(round(start * SR))
    if i >= N:
        return
    sig = sig[: N - i]
    lg = gain * np.cos((pan + 1) * np.pi / 4)
    rg = gain * np.sin((pan + 1) * np.pi / 4)
    L[i : i + len(sig)] += sig * lg
    R[i : i + len(sig)] += sig * rg

def lp(x, fc, order=2):
    return sosfilt(butter(order, fc, "low", fs=SR, output="sos"), x)

def hp(x, fc, order=2):
    return sosfilt(butter(order, fc, "high", fs=SR, output="sos"), x)

def saw(f, n, detune=0.0):
    t = np.arange(n) / SR
    out = np.zeros(n)
    for d in (-detune, 0, detune):
        ph = (t * f * (1 + d)) % 1.0
        out += 2 * ph - 1
    return out / 3

# ---------------------------------------------------------------- harmony
A3, C4, E4, F3, G3 = 57, 60, 64, 53, 55
CHORDS = [  # (start, end, midi notes, bass root)
    (0.0, 3.0, [57, 60, 64], 45),      # Am  (hook: waiting)
    (3.0, 5.0, [53, 57, 60], 41),      # F
    (5.0, 7.0, [55, 60, 64], 48),      # C/G
    (7.0, 8.0, [55, 59, 62], 43),      # G   (pulse travelling)
    (8.0, 10.0, [57, 60, 64, 69], 45), # Am  (latch opens)
    (10.0, 12.0, [53, 57, 60], 41),    # F
    (12.0, 13.5, [52, 55, 60], 48),    # C
    (13.5, 15.0, [55, 59, 62], 43),    # G
    (15.0, 17.0, [57, 60, 64], 45),    # Am
    (17.0, 21.0, [48, 55, 60, 64, 67], 36),  # C major: resolve
]

# pad
for s, e, notes, _ in CHORDS:
    n = int((e - s + 0.35) * SR)
    sig = np.zeros(n)
    for m in notes:
        sig += saw(hz(m), n, detune=0.004)
    sig = lp(sig, 1400 if s < 17 else 2200)
    ev = env(n, a=0.18, d=0.6, s=0.85, r=0.3, hold=e - s)
    g = 0.05 if s < 3 else 0.065
    if s >= 17:
        ev = env(n, a=0.05, d=1.8, s=0.0)  # ring out
        g = 0.11
    add(s, sig * ev, g, -0.25)
    add(s + 0.012, sig * ev, g, 0.25)

# bass: root on beat, octave on the "and", from 3.0 to 17.0
for s, e, _, root in CHORDS:
    if s < 3.0 or s >= 17.0:
        continue
    t = s
    while t < e - 1e-6:
        for off, m in ((0.0, root), (0.25, root + 12)):
            n = int(0.24 * SR)
            ph = np.arange(n) / SR
            f = hz(m)
            sig = np.sin(2 * np.pi * f * ph) + 0.35 * np.sin(4 * np.pi * f * ph)
            add(t + off, lp(sig, 700) * env(n, a=0.004, d=0.16), 0.16 if off == 0 else 0.09)
        t += BEAT

# kick on every beat 3.0–17.0, plus one on the resolve
def kick():
    n = int(0.35 * SR)
    ph = np.arange(n) / SR
    f = 50 + 90 * np.exp(-ph * 28)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-ph * 9)
for k in np.arange(3.0, 17.0, BEAT):
    add(k, kick(), 0.5)
add(17.0, kick(), 0.55)

# hats: 8ths, quiet in the hook, open hat on off-beats later
rng = np.random.default_rng(7)
def hat(length=0.05):
    n = int(length * SR)
    return hp(rng.standard_normal(n), 7000) * env(n, a=0.001, d=length / 3)
for h in np.arange(0, 17.0, BEAT / 2):
    accent = (round(h / (BEAT / 2)) % 2) == 1
    g = 0.025 if h < 3 else (0.05 if accent else 0.03)
    add(h, hat(0.06 if accent else 0.04), g, 0.3 if accent else -0.3)

# soft clap on 2 and 4 in the highlights
def clap():
    n = int(0.18 * SR)
    noise = rng.standard_normal(n)
    s = sosfilt(butter(2, [900, 3500], "band", fs=SR, output="sos"), noise)
    return s * env(n, a=0.002, d=0.05)
for c in np.arange(10.5, 17.0, 2 * BEAT):
    add(c, clap(), 0.12)

# bell arpeggio when Reactive's pulse lands (8.0) and on the resolve (17.0)
def bell(m, length=1.4):
    n = int(length * SR)
    ph = np.arange(n) / SR
    f = hz(m)
    sig = np.sin(2 * np.pi * f * ph) + 0.4 * np.sin(2 * np.pi * f * 2.76 * ph) * np.exp(-ph * 6)
    return sig * env(n, a=0.002, d=0.55)
for i, m in enumerate([81, 84, 88, 93]):
    add(8.0 + i * 0.125, bell(m), 0.09, -0.4 + 0.27 * i)
for i, m in enumerate([72, 76, 79, 84]):
    add(17.0 + i * 0.125, bell(m, 2.5), 0.08, 0.3 - 0.2 * i)

# ticks for the proof steps (14.0, 14.5, 15.0): woodblock in E
for i, tt in enumerate((14.0, 14.5, 15.0)):
    n = int(0.08 * SR)
    ph = np.arange(n) / SR
    sig = np.sin(2 * np.pi * hz(88) * ph) * np.exp(-ph * 60)
    add(tt, sig, 0.08, -0.2 + 0.2 * i)

# whooshes that END on each cut
def whoosh(length=0.5):
    n = int(length * SR)
    noise = rng.standard_normal(n)
    out = np.zeros(n)
    for j in range(0, n, 512):  # rising band-pass sweep
        fc = 400 + 3600 * (j / n) ** 2
        seg = noise[j : j + 512]
        out[j : j + len(seg)] = sosfilt(butter(2, [fc * 0.7, fc * 1.3], "band", fs=SR, output="sos"), seg)
    return out * np.linspace(0, 1, n) ** 2
for cut in (3.0, 10.0, 13.5, 17.0):
    add(cut - 0.5, whoosh(0.5), 0.10)

# ------------------------------------------------------------------ mix
# a touch of room: short stereo delay
def room(x, ms, g):
    d = int(ms / 1000 * SR)
    y = x.copy()
    y[d:] += g * x[:-d]
    return y
L = room(L, 23, 0.25)
R = room(R, 31, 0.25)
mix = np.stack([L, R], axis=1)
mix *= np.minimum(1, (DUR - t_all) / 1.2)[:, None]  # fade the tail
mix = np.tanh(mix * 1.6) / np.tanh(1.6)               # gentle bus saturation
mix /= max(1e-9, np.abs(mix).max()) / 0.89
wavfile.write("music.wav", SR, (mix * 32767).astype(np.int16))
print("wrote music.wav", DUR, "s")
