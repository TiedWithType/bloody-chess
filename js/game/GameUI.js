/**
 * Odpowiada za podłączenie przycisków interfejsu i reakcję na zmianę rozmiaru.
 * Nie modyfikuje bezpośrednio stanu gry — wykonuje przekazane mu akcje.
 */
export class GameUI {
  bindControls({ startAgainstComputer, startTwoPlayer, restart, openMenu, toggleAnimation, toggleSound }) {
    document.getElementById('bAI').onclick = startAgainstComputer;
    document.getElementById('b2P').onclick = startTwoPlayer;
    document.getElementById('bAgain').onclick = restart;
    document.getElementById('bNew').onclick = openMenu;
    document.getElementById('bAnim').onclick = toggleAnimation;
    document.getElementById('bSnd').onclick = toggleSound;
  }

  /** Dopasowuje bufor renderera i proporcje kamery do aktualnego okna. */
  bindResize(renderer, camera) {
    const resizeRenderer = () => {
      const width = innerWidth;
      const height = innerHeight;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    addEventListener('resize', resizeRenderer);
    resizeRenderer();
  }
}
