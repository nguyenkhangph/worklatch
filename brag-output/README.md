# Demo video sources

The demo and launch videos are rendered from the app's own components (`web/src/video/`), not screen-captured.

- `web/video.html` + `src/video/main.tsx`: 21 s launch video (`/brag-slim` storyboard in `brag-plan.md`)
- `web/demo.html` + `src/video/demo.tsx`: the long demo; scene times in `web/public/vid/timeline.json`
- `web/public/vid/*.jpg`: real screenshots of the live app, Reactscan and Blockscout
- `work/capture.py`, `work/capture_demo.py`: deterministic frame capture (fake clock, 30 fps) with Playwright
- `work/music.py`, `work/music_long.py`: original soundtrack, synthesized in NumPy
- `work/voice.py`, `work/long_voice.py`: narration with Kokoro (`kokoro-onnx`, voice `af_heart`), run locally
