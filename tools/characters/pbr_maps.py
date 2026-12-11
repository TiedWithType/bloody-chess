"""Mapy PBR postaci z ręcznie malowanych tekstur Quaternius (kolor → kolor, normalne, ORM).

Użycie: python3 -I tools/characters/pbr_maps.py "<katalog Textures z paczki>"
Wynik: public/skins/heroes/textures/<nazwa materiału>.{color,normal,orm}.jpg
  color  – kolor w pełnej rozdzielczości (1024 ciało, 512 broń; w GLB są wersje 512 jako zapas),
  normal – wypukłości z pociągnięć pędzla i krawędzi elementów (konwencja OpenGL),
  orm    – R: 1, G: szorstkość, B: metaliczność (jak w glTF).

Metal, skóra i tkanina są rozpoznawane po barwie: szara, nienasycona średnia jasność → stal;
cielisty odcień → skóra; reszta → tkanina/rzemień. Proste, ale daje odbicia na zbrojach i ostrzach.
"""
import os
import sys
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'skins', 'heroes', 'textures')
# nazwa materiału w GLB → plik w paczce
SOURCES = {
    'Warrior_Texture': 'Warrior_Texture', 'Warrior_Sword_Texture': 'Warrior_Sword_Texture',
    'Cleric_Texture': 'Cleric_Texture', 'Cleric_Staff_Texture': 'Cleric_Staff_Texture',
    'Ranger_Texture': 'Ranger_Texture', 'Bow_Texture': 'Ranger_Bow_Texture',
    'Wizard_Texture': 'Wizard_Texture', 'Wizard_Staff_Texture': 'Wizard_Staff_Texture',
    'Monk_Texture': 'Monk_Texture',
    'Rogue_Texture': 'Rogue_Texture', 'Rogue_Dagger_Texture': 'Rogue_Dagger_Texture',
}


# Gdzie szukać metalu (max nasycenie, zakres jasności). Szaty kleryczki i czarodzieja są szare, ale to tkanina.
METAL = {
    'Warrior_Texture': (.3, .16, .9), 'Warrior_Sword_Texture': (.25, .35, 1),
    'Rogue_Dagger_Texture': (.25, .35, 1),
}


def maps(rgb, weapon, metal_rule):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    value = rgb.max(axis=2)
    saturation = np.where(value > 0, (value - rgb.min(axis=2)) / np.maximum(value, 1e-6), 0)
    hue = np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) % 360
    luminance = rgb @ np.array([.299, .587, .114])

    if metal_rule:
        max_sat, low, high = metal_rule
        metal = (saturation < max_sat) & (value > low) & (value < high)
    else:
        metal = np.zeros_like(value, dtype=bool)
    metal = ndimage.gaussian_filter(metal.astype(float), 1.5)
    skin = ((hue > 8) & (hue < 42) & (saturation > .2) & (saturation < .62) & (value > .5)).astype(float)
    skin = ndimage.gaussian_filter(skin, 1.5)

    grain = luminance - ndimage.gaussian_filter(luminance, 6)
    roughness = .84 - .12 * (value < .3) - .28 * skin
    roughness = roughness * (1 - metal) + (.3 + grain * 1.5) * metal
    roughness = np.clip(roughness + grain * .6, .12, 1)

    # Wysokość: drobne pociągnięcia pędzla + łagodna wypukłość wnętrza płatów.
    height = ndimage.gaussian_filter(luminance, 1) - ndimage.gaussian_filter(luminance, 10)
    dy, dx = np.gradient(height)
    strength = 5 if weapon else 7
    normal = np.dstack([-dx * strength, dy * strength, np.ones_like(height)])
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)

    orm = np.dstack([np.ones_like(roughness), roughness, np.clip(metal, 0, 1)])
    return ((normal * .5 + .5) * 255).astype(np.uint8), (orm * 255).astype(np.uint8)


def save(array, name, size, quality=86):
    image = Image.fromarray(array)
    if image.size[0] != size:
        image = image.resize((size, size), Image.LANCZOS)
    image.save(os.path.join(OUT, name), quality=quality)


if __name__ == '__main__':
    source = sys.argv[1]
    os.makedirs(OUT, exist_ok=True)
    for material, file in SOURCES.items():
        image = Image.open(os.path.join(source, f'{file}.png')).convert('RGB')
        rgb = np.asarray(image).astype(float) / 255
        weapon = material != file or any(k in material for k in ('Sword', 'Staff', 'Dagger', 'Bow'))
        normal, orm = maps(rgb, weapon, METAL.get(material))
        color_size = 512 if weapon else 1024
        save(np.asarray(image), f'{material}.color.jpg', color_size, 84)
        save(normal, f'{material}.normal.jpg', 512)
        save(orm, f'{material}.orm.jpg', 256 if weapon else 512)
        print(material, 'metal %.0f%%' % (orm[..., 2].mean() / 2.55))
