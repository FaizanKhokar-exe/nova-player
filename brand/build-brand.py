"""RAAG brand asset generator (run from the repo root: python3 brand/build-brand.py).

Writes the production vector artwork to brand/svg/, and the generated TypeScript path constants the app draws with
(packages/ui/src/brand/raag-paths.ts). The wordmark text is converted to OUTLINES from the bundled Cormorant Garamond
(SIL OFL) so the SVGs do not depend on an installed font. Raster/ICO/BMP assets are made by brand/render-brand.mjs +
brand/pack-brand.py from these SVGs.
"""
import json, os
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTS = os.path.join(ROOT, 'apps/desktop/src/renderer/src/theme/fonts')
OUT = os.path.join(ROOT, 'brand/svg')
os.makedirs(OUT, exist_ok=True)

GOLD, IVORY, CHARCOAL, MIDNIGHT, BLACK = '#DDB27D', '#F1E4D0', '#202127', '#343747', '#101014'

# ---- the emblem: a musical note whose stem is the stem of an R, whose flag is the R's bowl and whose tail is its leg ----
# 100 x 100 unit box. Parts: head (note head), stem, bowl (ribbon), leg (ribbon).
EMBLEM = {
    'head': {'cx': 29, 'cy': 77, 'r': 14.5},
    'stem': 'M35.5 77 L35.5 12.5 Q35.5 9.5 38.5 9.5 L44.4 9.5 L44.4 77 Z',
    'bowl': 'M43.5 9.5 C66 5.5 87 13.5 86 31 C85 46 68 54 46.5 56.5 L46.5 47 C61 45 73 40 73 31.5 C73 23 63 19.5 43.5 22.5 Z',
    'leg': 'M50.5 55 C59 54 65 59 70 67 C76 77 86 82 97.5 82.5 C85 88 71 88 62.5 80 C55.5 73 52 65 50.5 55 Z',
}
# The small-size emblem: heavier strokes, fewer subtleties, so it still reads at 16-24 px.
SMALL = {
    'head': {'cx': 28, 'cy': 76, 'r': 17},
    'stem': 'M37 76 L37 12 Q37 8 41 8 L49.8 8 L49.8 76 Z',
    'bowl': 'M49 8 C72 5 92 14 91 32 C90 48 72 56 50 58 L50 44 C62 42 74 38 74 32 C74 25 64 22 49 25 Z',
    'leg': 'M53 54 C63 53 70 59 75 68 C80 77 89 82 98 82.5 C86 91 70 90 62 80 C55 72 53 64 53 54 Z',
}

def emblem_svg_parts(parts, fill):
    h = parts['head']
    return (f'<circle cx="{h["cx"]}" cy="{h["cy"]}" r="{h["r"]}" fill="{fill}"/>'
            f'<path d="{parts["stem"]}" fill="{fill}"/><path d="{parts["bowl"]}" fill="{fill}"/><path d="{parts["leg"]}" fill="{fill}"/>')

def grad(id_, stops, x1=12, y1=6, x2=92, y2=94):
    s = ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in stops)
    return f'<linearGradient id="{id_}" gradientUnits="userSpaceOnUse" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">{s}</linearGradient>'

GOLD_STOPS = [(0, '#F2D8AE'), (.5, GOLD), (1, '#B58650')]
IVORY_STOPS = [(0, '#FFFFFF'), (.55, IVORY), (1, '#CDBFA9')]
GOLD_ON_LIGHT_STOPS = [(0, '#B98B55'), (.55, '#A27238'), (1, '#7E5426')]

def emblem_file(name, stops, small=False):
    parts = SMALL if small else EMBLEM
    gid = 'g'
    body = emblem_svg_parts(parts, f'url(#{gid})') if stops else emblem_svg_parts(parts, 'currentColor')
    defs = f'<defs>{grad(gid, stops)}</defs>' if stops else ''
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="RAAG">{defs}{body}</svg>'
    open(os.path.join(OUT, name), 'w').write(svg)
    return svg

# ---- text outlines ----
def outline(text, font_file, size, tracking=0.0, x0=0.0, baseline=0.0):
    f = TTFont(os.path.join(FONTS, font_file))
    gs = f.getGlyphSet(); cmap = f.getBestCmap(); upm = f['head'].unitsPerEm
    k = size / upm
    x = x0; d = ''
    kern_adv = 0
    for ch in text:
        gname = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        tp = TransformPen(pen, (k, 0, 0, -k, x, baseline))
        gs[gname].draw(tp)
        d += pen.getCommands()
        x += gs[gname].width * k + tracking
    return d, x - tracking - x0

def text_path(text, font, size, tracking, fill, x=0, y=0, anchor='start', width_out=None):
    d, w = outline(text, font, size, tracking, 0, 0)
    dx = {'start': 0, 'middle': -w / 2, 'end': -w}[anchor]
    return f'<path transform="translate({x + dx:.2f} {y:.2f})" d="{d}" fill="{fill}"/>', w

# ---- lockups ----
def horizontal(name, bg, emblem_fill_defs, emblem_fill, word, tag, divider):
    # emblem 100 units at scale .62 -> 62 wide; text to the right
    s = .62
    word_p, ww = text_path('RAAG', 'cormorant-garamond-latin-600-normal.woff2', 52, 8, word, 0, 0)
    tag_p, tw = text_path('Feel every shade of sound.', 'cormorant-garamond-latin-400-italic.woff2', 15.5, .6, tag, 0, 0)
    W = 62 + 22 + 1 + 22 + max(ww, tw) + 4
    H = 74
    ex, ey = 2, 6
    tx = ex + 62 + 22 + 1 + 22
    parts = (f'<g transform="translate({ex} {ey}) scale({s})">{emblem_svg_parts(EMBLEM, emblem_fill)}</g>'
             f'<rect x="{ex + 62 + 22}" y="12" width="1" height="50" fill="{divider}"/>'
             f'<g transform="translate({tx} 41)">{word_p}</g><g transform="translate({tx + 1} 62)">{tag_p}</g>')
    bgrect = f'<rect width="{W:.0f}" height="{H}" fill="{bg}"/>' if bg else ''
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:.0f} {H}" role="img" aria-label="RAAG - Feel every shade of sound.">{emblem_fill_defs}{bgrect}{parts}</svg>'
    open(os.path.join(OUT, name), 'w').write(svg)

def stacked(name, bg, defs, emblem_fill, word, tag, sub):
    W, H = 360, 330
    s = 1.55
    ew = 100 * s
    word_p, ww = text_path('RAAG', 'cormorant-garamond-latin-600-normal.woff2', 64, 22, word, W / 2 + 11, 232, 'middle')
    tag_p, _ = text_path('Feel every shade of sound.', 'cormorant-garamond-latin-400-italic.woff2', 20, .8, tag, W / 2, 270, 'middle')
    sub_p, _ = text_path('RAAG PLAYER', 'cormorant-garamond-latin-500-normal.woff2', 12.5, 6, sub, W / 2 + 3, 304, 'middle')
    bgrect = f'<rect width="{W}" height="{H}" fill="{bg}"/>' if bg else ''
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" role="img" aria-label="RAAG Player - Feel every shade of sound.">{defs}{bgrect}'
           f'<g transform="translate({(W - ew) / 2:.1f} 22) scale({s})">{emblem_svg_parts(EMBLEM, emblem_fill)}</g>{word_p}{tag_p}{sub_p}</svg>')
    open(os.path.join(OUT, name), 'w').write(svg)

def app_icon(name, small):
    parts = SMALL if small else EMBLEM
    # a rounded tile (22 % corner) in deep charcoal with a hairline gold edge; the emblem sits slightly above centre (optical)
    size = 1024
    sc = 0.70 if not small else 0.78
    ew = 100 * sc * size / 100
    d = f'<defs>{grad("g", GOLD_STOPS)}<linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2A2B33"/><stop offset="1" stop-color="{BLACK}"/></linearGradient></defs>'
    r = size * 0.225
    tile = f'<rect x="16" y="16" width="{size - 32}" height="{size - 32}" rx="{r:.0f}" fill="url(#t)"/><rect x="17.5" y="17.5" width="{size - 35}" height="{size - 35}" rx="{r - 1.5:.0f}" fill="none" stroke="{GOLD}" stroke-opacity="{.35 if not small else .0}" stroke-width="3"/>'
    ox = (size - ew) / 2 - 0.5 * sc * size / 100 * 4; oy = (size - ew) / 2 - 10
    inner = f'<g transform="translate({ox:.1f} {oy:.1f}) scale({sc * size / 100:.4f})">{emblem_svg_parts(parts, "url(#g)")}</g>'
    # the gradient is in emblem units so it must live inside the scaled group; wrap defs there
    inner = f'<g transform="translate({ox:.1f} {oy:.1f}) scale({sc * size / 100:.4f})"><defs>{grad("g2", GOLD_STOPS)}</defs>{emblem_svg_parts(parts, "url(#g2)")}</g>'
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" role="img" aria-label="RAAG Player">{d}{tile}{inner}</svg>'
    open(os.path.join(OUT, name), 'w').write(svg)

def installer_sidebar(name):
    W, H = 164, 314
    gd = f'<defs>{grad("g", GOLD_STOPS)}<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#202127"/><stop offset="1" stop-color="{BLACK}"/></linearGradient></defs>'
    word_p, _ = text_path('RAAG', 'cormorant-garamond-latin-600-normal.woff2', 34, 7, IVORY, W / 2 + 3.5, 196, 'middle')
    t1, _ = text_path('Feel every', 'cormorant-garamond-latin-400-italic.woff2', 13.5, .5, GOLD, W / 2, 226, 'middle')
    t2, _ = text_path('shade of sound.', 'cormorant-garamond-latin-400-italic.woff2', 13.5, .5, GOLD, W / 2, 244, 'middle')
    sub, _ = text_path('RAAG PLAYER', 'cormorant-garamond-latin-500-normal.woff2', 8.5, 4, '#A9A294', W / 2 + 2, 292, 'middle')
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}">{gd}<rect width="{W}" height="{H}" fill="url(#bg)"/>'
           f'<rect x="0" y="0" width="1" height="{H}" fill="{GOLD}" fill-opacity=".25"/>'
           f'<g transform="translate({(W - 96) / 2:.1f} 52) scale(.96)">{emblem_svg_parts(EMBLEM, "url(#g)")}</g>{word_p}{t1}{t2}{sub}</svg>')
    open(os.path.join(OUT, name), 'w').write(svg)

if __name__ == '__main__':
    installer_sidebar('raag-installer-sidebar.svg')
    # emblems
    emblem_file('raag-emblem-gold.svg', GOLD_STOPS)
    emblem_file('raag-emblem-ivory.svg', IVORY_STOPS)
    emblem_file('raag-emblem-on-light.svg', GOLD_ON_LIGHT_STOPS)
    emblem_file('raag-emblem-mono.svg', None)  # currentColor: one colour, any background
    emblem_file('raag-emblem-small.svg', GOLD_STOPS, small=True)
    emblem_file('raag-emblem-small-mono.svg', None, small=True)
    gdef = f'<defs>{grad("g", GOLD_STOPS)}</defs>'
    idef = f'<defs>{grad("g", IVORY_STOPS)}</defs>'
    ldef = f'<defs>{grad("g", GOLD_ON_LIGHT_STOPS)}</defs>'
    # wordmarks: dark background (gold), dark background (ivory), light background, mono
    horizontal('raag-wordmark-dark.svg', BLACK, gdef, 'url(#g)', IVORY, GOLD, '#DDB27D55')
    horizontal('raag-wordmark-ivory.svg', BLACK, idef, 'url(#g)', IVORY, '#CDBFA9', '#F1E4D055')
    horizontal('raag-wordmark-light.svg', IVORY, ldef, 'url(#g)', CHARCOAL, '#7E5426', '#20212755')
    horizontal('raag-wordmark-mono.svg', None, '', 'currentColor', 'currentColor', 'currentColor', 'currentColor')
    stacked('raag-logo-stacked-dark.svg', BLACK, gdef, 'url(#g)', IVORY, GOLD, '#A9A294')
    stacked('raag-logo-stacked-light.svg', IVORY, ldef, 'url(#g)', CHARCOAL, '#7E5426', '#4a4b55')
    app_icon('raag-app-icon.svg', False)
    app_icon('raag-app-icon-small.svg', True)
    # the app's TypeScript constants (generated: edit this script, not the .ts)
    ts = ('// GENERATED by brand/build-brand.py - do not edit by hand.\n'
          '/** The RAAG emblem: a musical note whose stem is the stem of an R, whose flag is the R\'s bowl and whose tail is its leg. 100 x 100 box. */\n'
          f'export const EMBLEM = {json.dumps(EMBLEM, indent=2)} as const;\n\n'
          '/** The heavier version for 16-24 px, where the fine curves of the full emblem would blur. */\n'
          f'export const EMBLEM_SMALL = {json.dumps(SMALL, indent=2)} as const;\n')
    os.makedirs(os.path.join(ROOT, 'packages/ui/src/brand'), exist_ok=True)
    open(os.path.join(ROOT, 'packages/ui/src/brand/raag-paths.ts'), 'w').write(ts)
    print('ok', sorted(os.listdir(OUT)))
