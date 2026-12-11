# Inspiracje i podział odpowiedzialności renderowania

Projekt zachowuje Three.js r128 jako jedyny renderer głównej sceny 3D. Nie uruchamiamy równolegle trzech silników 3D na tym samym widoku — Babylon.js, Three.js i PlayCanvas zarządzają własnymi scenami, rendererami i zasobami GPU, więc ich równoległe użycie w jednej planszy zwiększyłoby koszt i złożoność bez korzyści dla rozgrywki.

## Wykorzystane rozwiązania

- **Babylon.js:** zasady PBR — metaliczność i szorstkość materiałów, materiały emisyjne, kontrast światła i powierzchni. Zastosowane w materiałach `MeshStandardMaterial` Three.js.
- **PixiJS 8:** pierwotnie osobna warstwa 2D z żarem. W wersji 6 zastąpiona przez `THREE.Points` i sprite'y w tej samej scenie: jeden kontekst WebGL zamiast dwóch.
- **PlayCanvas:** podejście do oświetlenia i cieni — kontrola świateł, miękkie cienie, czytelność sylwetek i ograniczanie kosztu efektów. Przeniesione do konfiguracji sceny Three.js.

## Dokumentacja

- Babylon.js PBR: https://doc.babylonjs.com/features/featuresDeepDive/materials/using/introToPBR
- Babylon.js post-process: https://doc.babylonjs.com/features/featuresDeepDive/postProcesses/usePostProcesses
- PlayCanvas grafika: https://developer.playcanvas.com/user-manual/graphics/
- PlayCanvas cienie: https://developer.playcanvas.com/en/user-manual/graphics/lighting/shadows/

## Ograniczenia

Babylon.js i PlayCanvas są wykorzystane jako źródła sprawdzonych technik renderowania, a nie do uruchamiania drugiej i trzeciej sceny 3D w grze. PixiJS nie jest już ładowany. To celowy kompromis: zachowuje istniejącą scenę, sterowanie i wydajność urządzeń mobilnych.
