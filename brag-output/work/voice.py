"""Narration for the WorkLatch brag with Kokoro (kokoro-onnx, voice af_heart), run locally.
Each line has a start time and a window it must fit inside (its scene)."""
import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

MODEL = "/home/claude/kokoro/kokoro-v1.0.int8.onnx"
VOICES = "/home/claude/kokoro/voices-v1.0.bin"
SR_OUT = 44100

# (start s, latest end s, text) — written to complement the picture, not read it out
LINES = [
    (0.20, 2.90, "Your client stopped replying. You still get paid."),
    (3.25, 9.80, "The money locks the moment it's funded. When the review window runs out, Reactive opens the latch, and pays you."),
    (10.20, 13.35, "However the job ends, it settles itself."),
    (13.70, 16.85, "Three transactions. Two chains. Zero clicks."),
    (17.35, 20.60, "WorkLatch. Set it, and forget it."),
]

k = Kokoro(MODEL, VOICES)
DUR = 21.0
track = np.zeros(int(DUR * SR_OUT))
report = []
for start, end, text in LINES:
    speed = 1.0
    for _ in range(6):
        samples, sr = k.create(text, voice="af_heart", speed=speed, lang="en-us")
        length = len(samples) / sr
        if start + length <= end:
            break
        speed = round(speed * (length / (end - start)) * 1.02, 3)  # tighten just enough
    # resample to 44.1 kHz (linear is fine for speech at this ratio)
    x_old = np.arange(len(samples)) / sr
    x_new = np.arange(int(length * SR_OUT)) / SR_OUT
    y = np.interp(x_new, x_old, samples)
    i = int(start * SR_OUT)
    track[i : i + len(y)] += y[: len(track) - i]
    report.append((start, start + length, speed, text))

track /= max(1e-9, np.abs(track).max()) / 0.95
sf.write("voice.wav", track.astype(np.float32), SR_OUT)
for s, e, sp, txt in report:
    print(f"{s:5.2f}–{e:5.2f}s  speed {sp:<5}  {txt}")
