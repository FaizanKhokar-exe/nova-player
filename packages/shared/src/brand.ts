/**
 * The product's identity, in one place (RAAG Player, called Nova Player before v0.25.0). The window, tray, About page, intro and error
 * dialogs read these; the artwork lives in packages/ui/src/brand and brand/. Since v0.25.0 every internal name says RAAG too
 * (`@raag/*`, `raag-media`, `raag.db`, `raag.*` keys, the profile folder); the old names survive only as the LEGACY_* constants below,
 * which the one-time migration reads. The installer's app id (`com.novaplayer.desktop`) stays so an update replaces the old install.
 */
export const BRAND_NAME = 'RAAG';
export const PRODUCT_NAME = 'RAAG Player';
export const TAGLINE = 'Feel every shade of sound.';
export const ABOUT_TEXT =
  'RAAG Player is a desktop music player built around the belief that music is more than sound — it is an experience shaped by emotion, memory and expression.';

/** The colours of the brand (design tokens; the CSS custom properties `--raag-*` carry the same values). */
export const BRAND_COLOURS = {
  gold: '#DDB27D',
  ivory: '#F1E4D0',
  charcoal: '#202127',
  midnight: '#343747',
  black: '#101014',
} as const;

/** The profile folder and database file every install made before v0.25.0 uses; read only by the one-time migration (`main/legacy-profile.ts`). */
export const LEGACY_PROFILE_FOLDER = 'Nova Player';
export const LEGACY_DB_FILE = 'nova.db';
