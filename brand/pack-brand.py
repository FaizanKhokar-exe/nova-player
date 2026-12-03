"""Packs the rendered PNGs into the files the build uses (run after brand/render-brand.mjs; see brand/README.md)."""
import os, sys
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PNG = sys.argv[1] if len(sys.argv) > 1 else '/tmp/brand/png'
RES = os.path.join(ROOT, 'apps/desktop/resources'); BLD = os.path.join(ROOT, 'apps/desktop/build')
os.makedirs(BLD, exist_ok=True)
ld = lambda n: Image.open(os.path.join(PNG, n)).convert('RGBA')
# Windows ICO: small sizes use the heavier "small" emblem (rendered that way by the job list), large ones the full one.
sizes = [16, 24, 32, 48, 64, 128, 256]
base = ld('icon-256.png')
base.save(os.path.join(RES, 'icon.ico'), sizes=[(s, s) for s in sizes], append_images=[ld(f'icon-{s}.png') for s in sizes if s != 256])
base.save(os.path.join(BLD, 'installerIcon.ico'), sizes=[(s, s) for s in sizes], append_images=[ld(f'icon-{s}.png') for s in sizes if s != 256])
ld('icon-512.png').save(os.path.join(RES, 'icon.png'), optimize=True)
ld('tray-32.png').save(os.path.join(RES, 'tray.png'), optimize=True)
# NSIS sidebars are 24-bit BMPs (164 x 314)
for name in ('installerSidebar.bmp', 'uninstallerSidebar.bmp'):
    side = ld('sidebar.png'); bg = Image.new('RGB', side.size, (16, 16, 20)); bg.paste(side, mask=side.split()[3]); bg.save(os.path.join(BLD, name), 'BMP')
print('packed')
