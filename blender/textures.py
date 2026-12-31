"""Texturas repetibles (roca, arena, matorral), espuma, cáusticas y follaje. Todo generado: sin material de terceros."""
import math, random
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree
from common import OUT

N = 1024
rs = np.random.RandomState(4)
yy, xx = np.mgrid[0:N, 0:N] / N


def spectrum(beta, lo=1, hi=N, ax=1, ay=1, seed=0):
    r = np.random.RandomState(seed)
    f = np.fft.fftfreq(N) * N
    k = np.hypot(f[None, :] * ax, f[:, None] * ay)
    amp = np.where((k >= lo) & (k <= hi), 1 / np.maximum(k, 1) ** beta, 0)
    v = np.fft.ifft2(np.fft.fft2(r.normal(size=(N, N))) * amp).real
    return v / v.std()


def cells(n, seed, wx=0, wy=0):
    p = np.random.RandomState(seed).rand(n, 2)
    q = np.stack([(xx + wx) % 1, (yy + wy) % 1], -1).reshape(-1, 2) % 1
    d, i = cKDTree(p, boxsize=1).query(q, k=2)
    return d[:, 0].reshape(N, N) * math.sqrt(n), d[:, 1].reshape(N, N) * math.sqrt(n), i[:, 0].reshape(N, N)


norm = lambda a, lo=1, hi=99: np.clip((a - np.percentile(a, lo)) / (np.percentile(a, hi) - np.percentile(a, lo)), 0, 1)
save = lambda a, n, q=86: Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/{n}.webp', quality=q, method=6)

# --- alturas: R roca, G arena, B matorral
w1, w2 = spectrum(1.8, 1, 40, seed=1) * 0.018, spectrum(1.8, 1, 40, seed=2) * 0.018
d1, d2, i1 = cells(70, 3, w1, w2)
e1, e2, i2 = cells(420, 5, w1 * 1.4, w2 * 1.4)
strata = np.sin(2 * np.pi * (yy * 11 + w1 * 26)) * 0.5
face = np.random.RandomState(8).rand(70)[i1] * 1.2 + np.random.RandomState(9).rand(420)[i2] * 0.5
rock = face + strata * 0.35 + spectrum(1.25, 2, seed=6) * 0.26 - 1.1 * np.exp(-((d2 - d1) / 0.06) ** 2) - 0.5 * np.exp(-((e2 - e1) / 0.07) ** 2)
rip = np.sin(2 * np.pi * (xx * 3 + yy * 17 + spectrum(2.2, 1, 12, seed=11) * 0.32))
sand = rip * 0.55 + spectrum(1.6, 1, 60, seed=12) * 0.35 + rs.normal(size=(N, N)) * 0.35
g1, g2, _ = cells(260, 13, w1, w2)
h1, h2, _ = cells(1500, 14, w2, w1)
scrub = np.maximum(1.05 - g1 * 1.25, 0) * 1.3 + np.maximum(0.9 - h1, 0) * 0.7 + spectrum(0.7, 20, seed=15) * 0.16
save(np.stack([norm(rock), norm(sand), norm(scrub)], -1), 'suelo')

# --- agua: R espuma en encaje (burbujas de varios tamaños), G cáusticas, B ruido suave
W1, W2 = spectrum(2, 1, 20, seed=21) * 0.03, spectrum(2, 1, 20, seed=22) * 0.03
foam = np.zeros((N, N))
for n, s, wd, k in ((160, 23, 0.26, 0.8), (900, 24, 0.3, 0.95), (4200, 25, 0.36, 0.85)):
    a, b, _ = cells(n, s, W1, W2)
    foam = np.maximum(foam, np.exp(-((b - a) / wd) ** 1.3) * k)
foam = foam * 0.5 + 0.32 * norm(spectrum(1.5, 3, 120, seed=26)) + 0.3 * norm(spectrum(0.9, 30, 400, seed=30)) * foam
a, b, _ = cells(130, 27, W1, W2)
a2, b2, _ = cells(150, 28, W2, W1)
ca = np.minimum(np.exp(-(b - a) / 0.16), 1) * 0.6 + np.exp(-(b - a) / 0.05) * 0.4
cb = np.exp(-(b2 - a2) / 0.13)
caust = norm(ca * 0.65 + cb * 0.6 + ca * cb)
save(np.stack([norm(foam, 0, 99.7), caust, norm(spectrum(1.9, 1, 60, seed=29))], -1), 'agua', 84)

# --- follaje: cuatro ramilletes de acículas con transparencia
S, SS = 512, 2
im = Image.new('RGBA', (S * SS, S * SS), (52, 66, 30, 0))
for cell in range(4):
    r = random.Random(cell + 60)
    h = S * SS // 2
    t = Image.new('RGBA', (h, h), (52, 66, 30, 0))
    d = ImageDraw.Draw(t)
    tw = []
    for k in range(46):
        a, q = r.random() * 6.283, math.sqrt(r.random()) * h * 0.33
        tw.append((h / 2 + math.cos(a) * q, h / 2 + math.sin(a) * q * 0.85, a + r.uniform(-0.8, 0.8)))
    for li, (x, y, a) in enumerate(tw):
        v = 0.55 + 0.75 * li / len(tw)
        for j in range(30):
            b = a + r.gauss(0, 0.85)
            L = h * r.uniform(0.07, 0.15)
            c = tuple(int(min(255, q * v * r.uniform(0.8, 1.2))) for q in ((112, 126, 58) if r.random() > 0.12 else (150, 128, 66)))
            d.line([(x, y), (x + math.cos(b) * L, y + math.sin(b) * L)], fill=c + (255,), width=r.choice((3, 4, 4, 5)))
    im.paste(t, ((cell % 2) * h, (1 - cell // 2) * h))
im = im.resize((S, S), Image.LANCZOS)
# el color se extiende bajo la transparencia para que no salgan halos claros
rgb, al = np.asarray(im.convert('RGB')).astype(float), np.asarray(im)[..., 3] / 255.0
acc, wt = rgb * al[..., None], al.copy()
for rad in (2, 6, 16):
    B = lambda z: gaussian_filter(z, rad)
    f = np.stack([B(acc[..., k]) for k in range(3)], -1) / (B(wt)[..., None] + 1e-4)
    rgb = np.where((al[..., None] < 0.5) & (B(wt)[..., None] > 0.02), f, rgb)
Image.fromarray(np.dstack([np.clip(rgb, 0, 255), al * 255]).astype(np.uint8)).save(OUT + '/hojas.webp', quality=88, method=6, exact=True)
print('texturas listas')
