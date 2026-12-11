"""Tekstury PBR planszy i posadzki (kolor, normalne, szorstkość), generowane proceduralnie.

Użycie: python3 tools/textures/generate.py   → public/textures/*.jpg
Powtarzalne (stałe ziarno). Szum widmowy jest z natury bezszwowy, więc posadzkę można kafelkować.

- board-light / board-dark: 4×4 wariantów pola (każde pole planszy losuje jedną komórkę i obrót),
  z fazowaną krawędzią, żyłkami marmuru i drobnymi rysami;
- floor: kamienne płyty (komórki Voronoja) ze spoinami i zabrudzeniem.
"""
import os
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'textures')
rng = np.random.default_rng(1337)


def spectral_noise(size, beta=2.0):
    """Bezszwowy szum o widmie 1/f^beta, znormalizowany do 0–1."""
    fy = np.fft.fftfreq(size)[:, None]
    fx = np.fft.rfftfreq(size)[None, :]
    f = np.sqrt(fx * fx + fy * fy)
    f[0, 0] = 1
    spectrum = (rng.normal(size=f.shape) + 1j * rng.normal(size=f.shape)) / f ** (beta / 2)
    spectrum[0, 0] = 0
    n = np.fft.irfft2(spectrum, s=(size, size))
    return (n - n.min()) / (n.max() - n.min())


def normal_map(height, strength):
    """Mapa normalnych (konwencja OpenGL, zielony = w górę) z mapy wysokości 0–1."""
    dy, dx = np.gradient(height)
    n = np.dstack([-dx * strength, dy * strength, np.ones_like(height)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return ((n * .5 + .5) * 255).astype(np.uint8)


def save(name, array, size=None, quality=88):
    image = Image.fromarray(array if array.dtype == np.uint8 else (np.clip(array, 0, 1) * 255).astype(np.uint8))
    if size:
        image = image.resize((size, size), Image.LANCZOS)
    image.save(os.path.join(OUT, f'{name}.jpg'), quality=quality, optimize=False)
    print(name, image.size)


def marble(size, base, vein, vein2, vein_width, roughness_base, polish_noise):
    """Marmur w 4×4 komórkach (osobne płyty) z fazą na krawędziach."""
    cells = 4
    cell = size // cells
    y, x = np.mgrid[0:size, 0:size] / size
    warp = spectral_noise(size, 2.2)
    warp2 = spectral_noise(size, 2.6)
    detail = spectral_noise(size, 1.6)
    # Żyłki: grzbiety szumu (linie poziomicowe n = 0,5) — rozgałęziają się jak w prawdziwym marmurze.
    ridge = lambda n, sharp: (1 - np.abs(2 * n - 1)) ** sharp
    main = spectral_noise(size, 3.6)
    veins = ridge(np.clip(main + (ndimage.gaussian_filter(warp, 5, mode="wrap") - .5) * .12, 0, 1), 1 / vein_width)
    fine = ridge(spectral_noise(size, 3.1), 1.4 / vein_width) * np.clip((warp2 - .35) * 3, 0, 1)
    veins = ndimage.gaussian_filter(np.clip(veins + fine * .55, 0, 1), .7)
    cloud = ndimage.gaussian_filter(spectral_noise(size, 2.0), 3)

    color = np.zeros((size, size, 3))
    for c in range(3):
        color[..., c] = base[c] * (.82 + .3 * cloud + .06 * detail)
        color[..., c] = color[..., c] * (1 - veins * .8) + vein[c] * veins * .8
    # Fazowanie krawędzi każdej płyty: wysokość spada na brzegach, a szczelina jest ciemna.
    u = (x * cells) % 1
    v = (y * cells) % 1
    edge = np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v))
    bevel = np.clip(edge / .035, 0, 1) ** .6
    groove = np.clip(edge / .008, 0, 1)
    color *= (.35 + .65 * groove)[..., None]
    # Lekkie przesunięcie barwy każdej płyty — żadne dwa pola nie są identyczne.
    shade = rng.uniform(.9, 1.07, size=(cells, cells, 1))
    color *= np.kron(shade, np.ones((cell, cell, 1)))

    scratches = np.zeros((size, size))
    for _ in range(140):
        x0, y0 = rng.integers(0, size, 2)
        angle, length = rng.uniform(0, np.pi), rng.integers(20, 120)
        t = np.arange(length)
        xs = (x0 + np.cos(angle) * t).astype(int) % size
        ys = (y0 + np.sin(angle) * t).astype(int) % size
        scratches[ys, xs] = 1
    scratches = ndimage.gaussian_filter(scratches, .6)

    height = bevel * .9 + detail * .04 - veins * .02 - scratches * .05
    roughness = np.clip(roughness_base + polish_noise * (cloud - .5) + veins * .12 + scratches * .35 + (1 - bevel) * .2, .05, 1)
    return np.clip(color, 0, 1), normal_map(ndimage.gaussian_filter(height, .8), 9), roughness


def flagstones(size):
    """Płyty posadzki: komórki Voronoja (bezszwowe), spoiny, zabrudzenie przy brzegach."""
    count = 26
    points = rng.uniform(0, size, (count, 2))
    y, x = np.mgrid[0:size, 0:size]
    d1 = np.full((size, size), 1e9)
    d2 = np.full((size, size), 1e9)
    owner = np.zeros((size, size), int)
    for i, (px, py) in enumerate(points):
        for ox in (-size, 0, size):
            for oy in (-size, 0, size):
                d = np.hypot(x - px - ox, y - py - oy)
                closer = d < d1
                d2 = np.where(closer, d1, np.minimum(d2, d))
                owner = np.where(closer, i, owner)
                d1 = np.where(closer, d, d1)
    gap = d2 - d1
    mortar = np.clip(gap / 6, 0, 1)
    rounded = ndimage.gaussian_filter(np.clip(gap / 30, 0, 1) ** .4, 2, mode='wrap')
    stone_shade = rng.uniform(.75, 1.15, count)[owner]
    grain = spectral_noise(size, 1.5)
    cloud = spectral_noise(size, 2.3)
    base = np.array([.075, .066, .072])
    color = base[None, None, :] * (stone_shade * (.7 + .5 * cloud) * (.85 + .3 * grain))[..., None]
    color *= (.25 + .75 * mortar)[..., None]
    # Stare zacieki krwi i brudu w spoinach.
    stain = np.clip((spectral_noise(size, 2.4) - .62) * 4, 0, 1) * (1 - rounded * .6)
    color[..., 0] += stain * .035
    color[..., 1:] *= (1 - stain * .3)[..., None]
    height = rounded * .8 + grain * .12 + cloud * .1
    roughness = np.clip(.78 + .18 * grain - stain * .35 - (1 - mortar) * -.1, .3, 1)
    return np.clip(color, 0, 1), normal_map(ndimage.gaussian_filter(height, 1), 7), roughness


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    # Jasne pola: postarzały kamień koloru kości z szarymi żyłkami.
    color, normal, rough = marble(1024, base=(.6, .55, .49), vein=(.26, .23, .22), vein2=(.62, .57, .52),
                                  vein_width=.035, roughness_base=.38, polish_noise=.22)
    save('board-light-color', color)
    save('board-light-normal', normal)
    save('board-light-rough', rough, size=512)
    # Ciemne pola: czarny marmur z krwistymi żyłkami, wypolerowany.
    color, normal, rough = marble(1024, base=(.085, .06, .068), vein=(.5, .07, .08), vein2=(.3, .25, .25),
                                  vein_width=.03, roughness_base=.16, polish_noise=.12)
    save('board-dark-color', color)
    save('board-dark-normal', normal)
    save('board-dark-rough', rough, size=512)
    color, normal, rough = flagstones(512)
    save('floor-color', color)
    save('floor-normal', normal)
    save('floor-rough', rough, size=256)
