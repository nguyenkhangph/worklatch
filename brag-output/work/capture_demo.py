"""Deterministic frame capture for the WorkLatch brag video.

The page's clock (Date, performance.now, rAF, timers) is faked and advanced exactly
1/30 s per frame; CSS and SMIL animations are paused and seeked to the same time,
so every frame is a pure function of t.

  python3 capture.py stills 1.0 3.1 8.0      # PNG stills at given seconds
  python3 capture.py frames                  # all 630 frames into frames/
"""
import asyncio, sys, os
from playwright.async_api import async_playwright

import json
URL = "http://localhost:5199/demo.html"
FPS = 30
DUR = json.load(open("/home/claude/worklatch/web/public/vid/timeline.json"))["total"]
OUT = os.path.dirname(os.path.abspath(__file__))

SEEK = """(t) => {
  for (const a of document.getAnimations()) { try { a.pause(); a.currentTime = t * 1000; } catch (e) {} }
  for (const s of document.querySelectorAll('svg')) { try { s.pauseAnimations(); s.setCurrentTime(t); } catch (e) {} }
}"""

async def main():
    mode = sys.argv[1]
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        pg = await b.new_page(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.clock.install(time=0)
        await pg.goto(URL)
        await pg.evaluate("document.fonts.ready")
        await pg.wait_for_function("window.__videoReady === true")
        # freeze the page clock, then define t = 0 as "now" for the composition
        now = await pg.evaluate("Date.now()")
        await pg.clock.pause_at(now + 1000)
        await pg.evaluate("window.__t0 = performance.now()")
        elapsed_ms = 0

        async def goto_t(t):
            nonlocal elapsed_ms
            target = round(t * 1000)
            # advance in rAF-sized steps so the 3D scene integrates like a real 60 Hz display
            while elapsed_ms < target:
                step = min(34, target - elapsed_ms)
                await pg.clock.run_for(step)
                elapsed_ms += step
            await pg.evaluate(SEEK, t)

        if mode == "stills":
            for s in sys.argv[2:]:
                t = float(s)
                jump = round((t - 1.0) * 1000) - elapsed_ms
                if jump > 0:
                    await pg.clock.fast_forward(jump)
                    elapsed_ms += jump
                await goto_t(t)
                await pg.wait_for_timeout(60)
                await pg.screenshot(path=f"{OUT}/dstill_{t:05.2f}.png")
                print("still", t)
        else:
            os.makedirs(f"{OUT}/dframes", exist_ok=True)
            n = int(DUR * FPS)
            i0 = int(sys.argv[2]) if len(sys.argv) > 2 else 0
            i1 = int(sys.argv[3]) if len(sys.argv) > 3 else n
            if i0 > 0:  # jump straight to the segment start (scene boundary, no 3D state to carry)
                skip = round(i0 * 1000 / FPS)
                await pg.clock.fast_forward(skip)
                elapsed_ms = skip
            for i in range(i0, min(i1, n)):
                t = i / FPS
                await goto_t(t)
                await pg.screenshot(path=f"{OUT}/dframes/f_{i:04d}.png")
                if i % 30 == 0:
                    print("frame", i, flush=True)
            print("done", n)
        if errs:
            print("page errors:", errs[:5])
        await b.close()

asyncio.run(main())
