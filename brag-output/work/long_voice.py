"""Narration for the long demo (after the 21 s intro). Generates one clip per scene with
Kokoro af_heart, then derives each scene's duration from its narration and writes
web/public/vid/timeline.json for the composition and the music."""
import json
import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

k = Kokoro("/home/claude/kokoro/kokoro-v1.0.int8.onnx", "/home/claude/kokoro/voices-v1.0.bin")
SR = 44100

# (scene id, minimum seconds, lead-in before the voice, narration)
SCENES = [
    ("problem", 9.0, 0.5, "Freelancers finish the work, then chase the payment. Platforms hold the money, and most crypto escrows still need someone to click release."),
    ("flow", 12.0, 0.4, "With WorkLatch, the freelancer creates a job and sends one link. The client funds it once. The freelancer submits a hash of the file, so both sides can prove what was delivered."),
    ("approve", 7.5, 0.4, "If the client approves, Reactive sees the event on Sepolia and pays the freelancer in seconds."),
    ("silent", 8.0, 0.4, "If the client stays silent, Reactive's Cron heartbeat notices the deadline, and pays out anyway."),
    ("revision", 9.5, 0.4, "Not happy yet? The client can ask for changes, twice at most. The money stays locked, the delivery clock restarts, and Reactive re-arms its timer on its own."),
    ("dispute", 9.5, 0.4, "A dispute blocks the automatic payment. There is no arbiter: one side offers a split, the other accepts, and the contract settles both sides at once."),
    ("refund", 7.0, 0.4, "And if the work never arrives, the client gets the money back. Automatically."),
    ("arch", 13.0, 0.5, "Under the hood, there are two contracts. The escrow lives on Sepolia. The reactive contract on Lasna mirrors every job, follows every revision, and listens to Cron only while something is pending."),
    ("code", 12.0, 0.4, "The escrow never trusts the automation blindly. Every callback checks the proxy, the sender, the clock and the job, so an early or duplicate callback does nothing."),
    ("proof", 21.0, 0.5, "Here it is, live. The judge page lists every branch with its transactions, and reads each job straight from the chain. In job eight the client asked for changes: Lasna re-armed the timer, the freelancer resubmitted, and a Cron tick paid. Reactscan shows the callback confirmed on Sepolia."),
    ("gas", 15.0, 0.4, "Testnet taught us two things. The callback proxy keeps part of the gas, so release needs a million. And a reactive contract that runs out of funds misses events. The escrow refused every late callback, and a fallback settles anything it missed."),
    ("tests", 6.5, 0.4, "Fifty two tests and four invariants prove that money is never paid twice."),
    ("outro", 7.0, 0.5, "WorkLatch. Send one link, and get paid without asking."),
]

def synth(text):
    s, sr = k.create(text, voice="af_heart", speed=1.0, lang="en-us")
    x_old = np.arange(len(s)) / sr
    n = int(len(s) / sr * SR)
    return np.interp(np.arange(n) / SR, x_old, s)

clips, timeline, t = [], [], 0.0
for sid, mn, lead, text in SCENES:
    y = synth(text)
    vlen = len(y) / SR
    dur = max(mn, lead + vlen + 0.7)
    dur = np.ceil(dur * 2) / 2  # snap scene length to the 0.5 s beat grid
    timeline.append({"id": sid, "from": t, "to": t + dur, "voiceAt": t + lead, "voiceLen": round(vlen, 2), "text": text})
    clips.append((t + lead, y))
    t += dur

total = t
track = np.zeros(int(total * SR) + SR)
for at, y in clips:
    i = int(at * SR)
    track[i : i + len(y)] += y
track = track[: int(total * SR)]
track /= np.abs(track).max() / 0.95
sf.write("long_voice.wav", track.astype(np.float32), SR)
json.dump({"total": total, "scenes": timeline}, open("/home/claude/worklatch/web/public/vid/timeline.json", "w"), indent=1)
for s in timeline:
    print(f'{s["id"]:8s} {s["from"]:6.1f}–{s["to"]:6.1f}  voice {s["voiceLen"]:5.2f}s')
print("total", total, "s; with intro", total + 21, "s")
