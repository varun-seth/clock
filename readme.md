# Clock

<div align="center">
  <img src="logo.svg" alt="Clock logo">
</div>

<br/>

A minimalist analog clock built as a single clean codebase that works from **iOS 9 (iPad 2 / iPad mini 2 / iPhone 4S)** all the way to modern devices.

- Tap or click anywhere on the screen to reveal **Settings**.
- Settings are stored locally in `localStorage` and in the URL `#hash` fragment (never sent to the server). Legacy `?query` bookmarks continue to work.
- 5 styles (`pill`, `oval`, `roman`, `ank`, `pike`), dark/light/system themes, calendar display (side, stacked, or inside the dial), and synced ticking across devices.

## Install

Install as a standalone fullscreen WebApp from your browser:

- Chrome -> menu -> Create Shortcut / Install App
- iOS Safari -> Share -> Add to Home Screen
- macOS Safari -> Share -> Add to Dock

## Development & Testing

Source files ([index.html](index.html), [script.js](script.js), and `style*.css`) run directly without a build step:

```bash
python3 -m http.server
```

To build the minified single-request `dist/` bundle and run tests locally:

```bash
npm install
npm run build                  # Builds single-request dist/index.html + assets
npm run check:ios9             # Strict ES5 + iOS 9 CSS/HTML gate (source + dist/)
npm run test:visual            # Playwright tests across Chromium, WebKit, Firefox
npm run test:visual:update     # Create/update local visual regression baselines
npm run test:visual:docker     # Run Playwright inside Docker (matches GitHub Actions Linux rendering)
```

## CI / CD Pipeline

Pushing to `develop` or `main` automatically runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):

1. **Build & iOS 9 Gate:** Compiles theme CSS variables and `-webkit-` prefixes (`PostCSS` + `Autoprefixer`), minifies into a single-request `dist/index.html`, and enforces ES5 / iOS 9 CSS compatibility.
2. **Modern Browser Screenshot Tests:** Runs Playwright across Chromium, WebKit (Safari engine), and Firefox against `dist/`.
3. **Multi-Generation Chrome Screenshot Tests:** Runs pixel-by-pixel visual regression tests (`pixelmatch`) + functional checks in Docker against **Chrome 48 (2016 / iOS 9 era)**, **Chrome 80 (2020)**, and **Chrome 124 (2024)**, uploading browsable Expected / Actual / Diff galleries.
4. **Deploy:** Publishes only the lightweight `dist/` folder to GitHub Pages.

### Updating Screenshot Baselines in the Cloud (Zero Local Docker)
Go to **GitHub → Actions → Build, Test & Deploy Clock → Run workflow**, pick `develop`, check **`update_snapshots`**, and run. GitHub generates and commits the exact Linux baselines for all 6 browsers (`chromium`, `webkit`, `firefox`, `chrome-48.0`, `chrome-80.0`, `chrome-124.0`) directly to your branch.
