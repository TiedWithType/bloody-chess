"""Konwersja postaci Quaternius „RPG Characters – Nov 2020” (CC0) do public/models/*.glb.

Użycie: python3 tools/characters/convert.py <katalog paczki> <katalog z teksturami JPEG>
Wymaga: playwright (Chromium) i node_modules/three. Serwuje pliki lokalnie na porcie 8791.
Tekstury przygotowane wcześniej: PNG z paczki → JPEG 512 px (256 px dla broni).
"""
import asyncio, http.server, os, sys, threading, functools, tempfile
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CHARACTERS = ['Warrior', 'Cleric', 'Ranger', 'Wizard', 'Monk', 'Rogue']

def serve(directory):
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=directory)
    handler.log_message = lambda *a: None
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 8791), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server

async def main(pack, textures):
    with tempfile.TemporaryDirectory() as web:
        os.symlink(os.path.join(ROOT, 'node_modules', 'three'), os.path.join(web, 'three'))
        os.symlink(os.path.join(pack, 'FBX'), os.path.join(web, 'fbx'))
        os.symlink(textures, os.path.join(web, 'tex'))
        os.symlink(os.path.join(ROOT, 'tools', 'characters', 'convert.html'), os.path.join(web, 'convert.html'))
        server = serve(web)
        out = os.path.join(ROOT, 'public', 'models')
        os.makedirs(out, exist_ok=True)
        async with async_playwright() as p:
            browser = await p.chromium.launch()
            page = await browser.new_page()
            await page.goto('http://127.0.0.1:8791/convert.html')
            await page.wait_for_function('window.ready')
            for name in CHARACTERS:
                result = await page.evaluate('([u, t]) => convert(u, t)', [f'/fbx/{name}.fbx', '/tex'])
                path = os.path.join(out, f'{name}.glb')
                with open(path, 'wb') as f:
                    f.write(bytes(result['bytes']))
                print(f'{name}.glb {os.path.getsize(path) // 1024} KB, klipy: {", ".join(result["clips"])}')
            await browser.close()
        server.shutdown()

if __name__ == '__main__':
    asyncio.run(main(os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])))
