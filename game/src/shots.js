// shots.js — deterministic staged screenshots for Ember Coast Grand Prix.
// ?shot=start renders the grid under the start lights; ?shot=play runs
// the race on autopilot for a fixed number of ticks and freezes it
// mid-battle; ?shot=finish runs it to the chequered flag and shows the
// results. Same seed, same ticks, same pixels — every time.

import { DRIVER_DEFS, PLAYER_DEF, rivalInput } from './rivals.js';

// Autopilot for the player in shot mode: drive like a rival.
export function autopilotInput(car, track, tick) {
  return rivalInput(car, PLAYER_DEF, track, tick, 0);
}

// Drive every car for `ticks` fixed steps with the given input provider.
export function simulate(state, ticks, inputFor) {
  for (let i = 0; i < ticks; i++) {
    state.tick++;
    for (const car of state.cars) {
      const input = inputFor(car, state);
      state.stepOneCar(car, input);
    }
    state.afterTick();
  }
}

export const SHOT_DEFS = [
  { name: '1-start.jpg', query: '?shot=start&seed=1' },
  { name: '2-play.jpg', query: '?shot=play&seed=1' },
  { name: '3-drift.jpg', query: '?shot=drift&seed=1' },
  { name: '4-finish.jpg', query: '?shot=finish&seed=1' },
];

export function applyShot(state, shot) {
  if (shot === 'start') {
    // Grid, lights counting down, field in starting order.
    state.startRace();
    state.phase = 'countdown';
    state.countdownTick = 120;
    return;
  }
  if (shot === 'play' || shot === 'drift' || shot === 'finish') {
    state.startRace();
    state.phase = 'racing';
    state.countdownTick = 0;
    const autopilot = (car) => autopilotInput(car, state.track, state.tick);
    if (shot === 'play') {
      simulate(state, 60 * 18, autopilot);
    } else if (shot === 'drift') {
      // A lap-3 run with a drift-happy line through the hairpin.
      simulate(state, 60 * 30, autopilot);
      // Force a visible drift moment: swing the player hard into the corner.
      const player = state.player;
      player.drifting = true;
      for (let i = 0; i < 26; i++) {
        state.tick++;
        state.stepOneCar(player, { throttle: 1, brake: 0, steer: -1, drift: true });
        state.afterTick();
      }
    } else {
      // Run to the flag: keep simulating until the player finishes lap 3.
      let guard = 0;
      while (!state.player.finished && guard < 60 * 240) {
        simulate(state, 60, autopilot);
        guard += 60;
      }
      state.phase = 'finished';
    }
    return;
  }
}
