/**
 * The product's identity, in one place (RAAG, formerly Nova Player). The window, tray, About page, intro and error dialogs read
 * these; the artwork lives in packages/ui/src/brand and brand/. Internal identifiers (the `@nova/*` package names, the `nova-media`
 * scheme, `nova.db`, storage keys, the app id) deliberately keep their old names: renaming them would orphan existing users' data
 * and break updates, and no user ever sees them.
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

/**
 * Electron derives the profile folder (library database, settings, caches) from the product name. The product was called
 * "Nova Player" when every existing install created its folder, so the folder keeps that name for ever: changing it would make
 * the renamed app start with an empty library.
 */
export const LEGACY_PROFILE_FOLDER = 'Nova Player';
