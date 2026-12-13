// Input: held WASD / arrow keys for step-by-step walking, click a revealed
// cell to auto-walk there (A*), plus one-shot actions (flare, chalk,
// pause, restart, mute).
// The game loop polls this module; nothing here knows about screens.

const KEY_DIRECTIONS = {
  ArrowUp: { dx: 0, dy: -1 }, KeyW: { dx: 0, dy: -1 },
  ArrowRight: { dx: 1, dy: 0 }, KeyD: { dx: 1, dy: 0 },
  ArrowDown: { dx: 0, dy: 1 }, KeyS: { dx: 0, dy: 1 },
  ArrowLeft: { dx: -1, dy: 0 }, KeyA: { dx: -1, dy: 0 },
};

export function bindKeyboard(handlers) {
  const held = [];
  function onKeyDown(event) {
    if (KEY_DIRECTIONS[event.code]) {
      if (!held.includes(event.code)) held.push(event.code);
      handlers.onAnyKey();
      event.preventDefault();
      return;
    }
    if (event.repeat) return;
    if (event.code === 'KeyF') handlers.onFlare();
    else if (event.code === 'KeyC') handlers.onChalk();
    else if (event.code === 'ShiftLeft' || event.code === 'ShiftRight' || event.code === 'KeyE') handlers.onDash();
    else if (event.code === 'Digit1') handlers.onShrineChoice(1);
    else if (event.code === 'Digit2') handlers.onShrineChoice(2);
    else if (event.code === 'Digit3') handlers.onShrineChoice(3);
    else if (event.code === 'KeyP' || event.code === 'Escape') handlers.onPause();
    else if (event.code === 'KeyR') handlers.onRestart();
    else if (event.code === 'KeyM') handlers.onMute();
    else if (event.code === 'Enter' || event.code === 'Space') handlers.onConfirm();
    else return;
    handlers.onAnyKey();
    event.preventDefault();
  }
  function onKeyUp(event) {
    const at = held.indexOf(event.code);
    if (at >= 0) held.splice(at, 1);
  }
  function onBlur() { held.length = 0; }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  return {
    // Most recently pressed direction wins, so turns feel responsive.
    heldDirection() {
      if (held.length === 0) return null;
      return KEY_DIRECTIONS[held[held.length - 1]];
    },
  };
}

// Clicks are reported in logical 1280x720 coordinates; main.js decides
// whether a click hit a button or a maze cell worth pathfinding to.
export function bindMousePathfinding(canvas, toLogical, handlers) {
  canvas.addEventListener('pointerdown', (event) => {
    handlers.onAnyKey();
    const point = toLogical(event.clientX, event.clientY);
    handlers.onClick(point.x, point.y);
  });
}
