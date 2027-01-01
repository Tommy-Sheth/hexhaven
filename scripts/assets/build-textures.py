"""Offline texture pipeline: packs CC0 Poly Haven surfaces and derives tile normal maps.
Usage: python3 scripts/assets/build-textures.py <downloaded sources> <public/assets dir>

Tile normals are true tangent-space maps (Scharr gradient of a band-passed height estimate).
The height estimate is biome aware: painted tree crowns are dark, so forest/pasture use a
saturation + inverted-luminance mix instead of raw brightness and crowns always push UP.
"""
import sys, os
import numpy as np
from PIL import Image
from scipy import ndimage as nd
src, pub = sys.argv[1], sys.argv[2]
os.makedirs(f'{pub}/surfaces', exist_ok=True)
load = lambda p: np.asarray(Image.open(p).convert('RGB'), np.float32) / 255
def save(a, p, size=None, q=84):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
    if size: im = im.resize((size, size), Image.LANCZOS)
    im.save(p, 'WEBP', quality=q, method=6)
SURF = {'path': ('stone_pathway', 1024), 'cliff': ('marble_cliff_01', 1024), 'coast': ('marble_cliff_03', 1024), 'clay': ('cliff_side', 1024),
        'castle': ('medieval_blocks_05', 512), 'cobble': ('cobblestone_floor_08', 512), 'roof': ('roof_tiles', 512),
        'planks': ('weathered_planks', 512), 'ripples': ('aerial_beach_01', 512), 'sand': ('sandstone_cracks', 512),
        'plaster': ('clay_plaster', 512), 'grass': ('grass_ground', 512)}
for k, (m, s) in SURF.items():
    save(load(f'{src}/{m}/1k/{m}_diff_1k.jpg'), f'{pub}/surfaces/{k}_diff.webp', s, 82)
    save(load(f'{src}/{m}/1k/{m}_nor_gl_1k.jpg'), f'{pub}/surfaces/{k}_normal.webp', min(s, 512), 88)
blur = nd.gaussian_filter
def band(x, lo, hi): return blur(x, lo) - blur(x, hi)
for t in ['forest', 'hills', 'fields', 'pasture', 'mountains', 'desert']:
    rgb = load(f'{pub}/tiles/{t}.png'); lum = rgb @ np.array([.299, .587, .114], np.float32)
    sat = rgb.max(2) - rgb.min(2)
    if t == 'forest':    h = 1.5 * (band(sat, 2, 22)) - .9 * band(lum, 6, 26) + .55 * band(lum, .8, 5)
    elif t == 'pasture': h = .7 * band(lum, 1, 9) + .4 * band(sat, 2, 16)
    elif t == 'fields':  h = 1.1 * band(lum, 1, 12)
    elif t == 'mountains': h = .9 * band(lum, .8, 10)
    else:                h = 1.0 * band(lum, 1, 14)
    h = h / (np.abs(h).std() + 1e-6)
    scharr = np.array([3, 10, 3], np.float32) / 16
    dx = nd.correlate1d(nd.correlate1d(h, [-.5, 0, .5], axis=1, mode='nearest'), scharr, axis=0, mode='nearest')
    dy = nd.correlate1d(nd.correlate1d(h, [-.5, 0, .5], axis=0, mode='nearest'), scharr, axis=1, mode='nearest')
    st = {'forest': .85, 'hills': .8, 'fields': .9, 'pasture': .6, 'mountains': .9, 'desert': .6}[t]
    # image rows run downward; OpenGL tangent space has +Y up
    n = np.dstack([-dx * st, dy * st, np.ones_like(h)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    save(n * .5 + .5, f'{pub}/tiles/{t}_normal.png'.replace('.png', '.webp'), None, 90)
    save(rgb, f'{pub}/tiles/{t}.webp', None, 90)
