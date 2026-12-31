# Chess Scoresheet Scanner -> Lichess

A mobile/iPad-friendly web app that scans photos of handwritten chess scoresheets, validates and auto-corrects notation errors using chess rules + beam search, and loads the game straight into Lichess for replay and analysis.

## Live App (GitHub Pages)

- **URL:** `https://info.dqyi.org/chess-scan/`
- **Repository:** `https://github.com/dqyi11/chess-scan`
- Static client-side app in [`docs/`](docs/): runs directly in iPad Safari (can be added to Home Screen), with built-in **Debug Console** for inspecting image resizing, Vision OCR raw JSON, beam-search auto-correction traces, and Lichess API responses.
- API keys (Gemini / OpenAI / optional Lichess token) are stored **only in your device's browser `localStorage`** via the **Settings** dialog—never committed to the repo.

## Local Development

You can either serve the static `docs/` folder directly:

```bash
cd /Users/dqyi/.gemini/antigravity/scratch/chess-scoresheet-scanner
python3 -m http.server 8000 -d docs
```

Or run the optional Python FastAPI server (`app.py`):

```bash
python3 app.py
```

## Tests

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/test_js_engine.js
python3 -m unittest discover -s tests -v
```
