# RAAG brand assets

RAAG Player - *Feel every shade of sound.* Colours: champagne gold `#DDB27D`, warm ivory `#F1E4D0`, deep charcoal `#202127`,
midnight blue `#343747`, pure black `#101014` (the same values are the `--raag-*` CSS variables and `BRAND_COLOURS` in `@raag/shared`).
Type: Cormorant Garamond (SIL OFL, bundled in `apps/desktop/src/renderer/src/theme/fonts/`) for the wordmark and tagline; Sora and Inter for the app.

The emblem is a musical note whose stem is the stem of an R, whose flag is the R's bowl and whose tail is its leg.

## Files

- `svg/` - production artwork: `raag-emblem-{gold,ivory,on-light,mono,small,small-mono}.svg`, `raag-wordmark-{dark,ivory,light,mono}.svg`
  (emblem + RAAG + the line; text is outlined, no font needed), `raag-logo-stacked-{dark,light}.svg`, `raag-app-icon.svg`
  (+ `-small` for 16-48 px), `raag-installer-sidebar.svg`. `*-mono` use `currentColor`.
- `apps/desktop/resources/icon.ico` (16-256 px), `icon.png` (512), `tray.png` (32) and `apps/desktop/build/installer*.ico|bmp` are generated from these.
- `packages/ui/src/brand/raag-paths.ts` is generated too (the emblem paths the app draws with).

## Regenerating (from the repo root)

```
pip install fonttools brotli pillow
python3 brand/build-brand.py                       # SVGs + raag-paths.ts
node brand/render-brand.mjs '<jobs.json>'           # SVG -> PNG with Playwright's Chromium (see the job list in the commit / below)
python3 brand/pack-brand.py <png folder>            # PNGs -> icon.ico, icon.png, tray.png, installer BMPs
```
Jobs are `[svg, png, size]` triples: `raag-app-icon-small.svg` for 16/24/32/48 px (`icon-<n>.png`), `raag-app-icon.svg` for 64/128/256/512/1024,
`raag-emblem-small.svg` for `tray-32.png`, and `raag-installer-sidebar.svg` at 164x314 for `sidebar.png`.

## Rules

- Do not rename the app id `com.novaplayer.desktop` (an update would stop replacing the old install), the GitHub repo slug until it is renamed on GitHub, or the
  profile folder `RAAG Player`: existing installs depend on them (see `docs`/RELEASING.md).
- Gold is an accent, not a fill. No glow, no extra gradients.
