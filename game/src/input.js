// input.js — keyboard (and pointer) input for Ember Coast Grand Prix.
// Keys are read per fixed tick; nothing here touches the clock.

export function createInput() {
  const keys = new Set();
  const pressed = new Set();
  const state = {
    keys,
    pressed,
    // Held-state helpers, read by the game loop each tick.
    get up() { return keys.has('ArrowUp') || keys.has('KeyW'); },
    get down() { return keys.has('ArrowDown') || keys.has('KeyS'); },
    get left() { return keys.has('ArrowLeft') || keys.has('KeyA'); },
    get right() { return keys.has('ArrowRight') || keys.has('KeyD'); },
    get drift() { return keys.has('Space'); },
    // One-shot: true once after the key goes down, then cleared by the loop.
    consume(code) {
      if (pressed.has(code)) {
        pressed.delete(code);
        return true;
      }
      return false;
    },
    get enter() { return this.consume('Enter'); },
    get reset() { return this.consume('KeyR'); },
    get pause() { return this.consume('KeyP'); },
  };

  function onKeyDown(e) {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (!e.repeat) pressed.add(e.code);
    keys.add(e.code);
  }
  function onKeyUp(e) {
    keys.delete(e.code);
  }
  function onBlur() {
    keys.clear();
  }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  return state;
}

// Pointer: clicking the canvas counts as pressing Enter (start / restart).
export function bindClickStart(canvas, input) {
  canvas.addEventListener('pointerdown', () => {
    input.pressed.add('Enter');
  });
}
