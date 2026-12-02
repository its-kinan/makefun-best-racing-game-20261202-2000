// main.js — Ember Coast Grand Prix: game loop, race state, laps, field.
// Fixed 60 Hz steps; the race clock counts ticks, never wall time, so
// a fixed seed and fixed inputs replay the exact same race.

import { mulberry32, clamp } from './random.js';
import { buildTrack, LAP_COUNT, sampleAt } from './track.js';
import { createCar, stepCar, placeOnTrack } from './physics.js';
import { DRIVER_DEFS, PLAYER_DEF, rivalInput } from './rivals.js';
import { createInput, bindClickStart } from './input.js';
import { paintWorld, render, VIEW_W, VIEW_H } from './render.js';
import { applyShot } from './shots.js';

const DT = 1 / 60;
const SEED = 20261202;

// Deterministic 0..1 from two integers (tick + salt): effects only.
function hash01(n) {
  let x = (Math.imul(n | 0, 2654435761) ^ 0x9e3779b9) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519);
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

function gateDistances(track) {
  return track.checkpoints.map((idx) => track.samples[idx].dist);
}

export function createGame() {
  const track = buildTrack();
  const worldCanvas = paintWorld(track);
  const gates = gateDistances(track);
  const rng = mulberry32(SEED);

  const cars = [];
  const defs = [...DRIVER_DEFS];
  // Rivals take the front rows; the player starts last, 4th on the grid.
  const grid = [
    { def: defs[0], row: 0, side: -1 },
    { def: defs[1], row: 0, side: 1 },
    { def: defs[2], row: 1, side: -1 },
    { def: PLAYER_DEF, row: 1, side: 1 },
  ];
  for (const slot of grid) {
    const car = createCar({ ...slot.def, x: 0, y: 0, angle: 0 });
    car.wobbleSeed = rng() * Math.PI * 2;
    const along = track.length - 46 - slot.row * 62;
    const s = sampleAt(track, along);
    car.x = s.x + s.nx * slot.side * 27;
    car.y = s.y + s.ny * slot.side * 27;
    car.angle = Math.atan2(s.ty, s.tx);
    car.along = s.dist;
    car.lateral = slot.side * 27;
    cars.push(car);
  }
  const player = cars[3];

  const state = {
    track,
    worldCanvas,
    cars,
    player,
    phase: 'title',
    tick: 0,
    countdownTick: 0,
    raceStartTick: 0,
    message: '',
    messageUntil: 0,
    skids: [],
    particles: [],
    positions: [...cars],
    camera: { x: 0, y: 0 },
    paused: false,
    input: null,
    statusEl: null,
  };

  state.stepOneCar = function stepOneCar(car, input) {
    const prevAlong = car.along;
    const events = stepCar(car, input, track, DT);
    // Gate + lap bookkeeping.
    if (!car.finished && state.phase === 'racing') {
      if (car.nextGate < gates.length) {
        const gd = gates[car.nextGate];
        if (prevAlong < gd && car.along >= gd) car.nextGate++;
      }
      if (car.nextGate >= gates.length && car.along < prevAlong) {
        if (!car.started) {
          // First crossing: the grid sits just before the line, so this
          // starts lap 1 rather than completing one.
          car.started = true;
          car.lap = 1;
          car.lapStartTick = state.tick;
          car.nextGate = 1;
        } else {
          // Crossed the start line after every gate: a lap is done.
          const lapTicks = state.tick - car.lapStartTick;
          car.lastLapTicks = lapTicks;
          if (car.bestLapTicks === null || lapTicks < car.bestLapTicks) car.bestLapTicks = lapTicks;
          car.lap++;
          car.lapStartTick = state.tick;
          car.nextGate = 1;
          if (car.lap > LAP_COUNT) {
            car.finished = true;
            car.totalTicks = state.tick - state.raceStartTick;
            if (car === player) {
              state.phase = 'finished';
              state.message = '';
              announce(state, 'Race complete. You finished ' + playerPos(state) + ' of 4.');
            }
          } else if (car === player) {
            setMessage(state, car.lap === LAP_COUNT ? 'FINAL LAP' : 'LAP ' + car.lap);
            announce(state, 'Lap ' + car.lap + ' of ' + LAP_COUNT + '.');
          }
        }
      }
    }
    // Effects: skid marks, smoke, sparks, dust.
    if (car.drifting && car.speed > 200) {
      if (state.tick % 3 === 0) {
        const bx = car.x - Math.cos(car.angle) * 14;
        const by = car.y - Math.sin(car.angle) * 14;
        const px = -Math.sin(car.angle);
        const py = Math.cos(car.angle);
        for (const side of [-1, 1]) {
          const wx = bx + px * side * 11;
          const wy = by + py * side * 11;
          state.skids.push({ x1: wx, y1: wy, x2: wx - car.vx * DT * 3, y2: wy - car.vy * DT * 3, tick: state.tick });
        }
      }
      if (hash01(state.tick * 7 + cars.indexOf(car)) < 0.5) {
        state.particles.push({ kind: 'smoke', x: car.x - Math.cos(car.angle) * 16, y: car.y - Math.sin(car.angle) * 16, vx: 0, vy: 0, size: 7 + hash01(state.tick * 13) * 6, born: state.tick, life: 34 });
      }
    }
    if (events.scrape && hash01(state.tick * 3 + 5) < 0.6) {
      state.particles.push({ kind: 'spark', x: car.x, y: car.y, vx: (hash01(state.tick) - 0.5) * 320, vy: (hash01(state.tick + 9) - 0.5) * 320, size: 2, born: state.tick, life: 14 });
    }
    if (car.offTrack && car.speed > 120 && hash01(state.tick * 11 + 2) < 0.3) {
      state.particles.push({ kind: 'smoke', x: car.x, y: car.y, vx: 0, vy: 0, size: 6 + hash01(state.tick * 17) * 5, born: state.tick, life: 26 });
    }
  };

  state.afterTick = function afterTick() {
    if (state.skids.length > 500) state.skids.splice(0, state.skids.length - 500);
    if (state.particles.length > 220) state.particles.splice(0, state.particles.length - 220);
    state.positions = [...cars].sort((a, b) => scoreOf(b) - scoreOf(a));
    if (state.message && state.tick > state.messageUntil) state.message = '';
  };

  function scoreOf(car) {
    if (car.finished) return 1e12 - car.totalTicks;
    return car.progress;
  }

  function playerPos(s) {
    return s.positions.indexOf(s.player) + 1;
  }

  function setMessage(s, text) {
    s.message = text;
    s.messageUntil = s.tick + 150;
  }

  function announce(s, text) {
    if (s.statusEl) s.statusEl.textContent = 'Ember Coast Grand Prix. ' + text;
  }

  state.startRace = function startRace() {
    state.tick = 0;
    state.skids.length = 0;
    state.particles.length = 0;
    state.message = '';
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      const slot = grid[i];
      const along = track.length - 46 - slot.row * 62;
      placeOnTrack(car, track, along, slot.side * 27);
      car.lap = 0;
      car.started = false;
      // The grid sits just before the start line, past every gate, so
      // the next gate to hit is the line itself (gate 12 = lap).
      car.nextGate = gates.length;
      car.lapStartTick = 0;
      car.lastLapTicks = null;
      car.bestLapTicks = null;
      car.totalTicks = null;
      car.finished = false;
      car.progress = 0;
    }
    state.positions = [...cars];
    state.phase = 'countdown';
    state.countdownTick = 0;
    announce(state, 'Race starting. Three laps, four drivers.');
  };

  state.step = function step() {
    state.tick++;
    if (state.phase === 'countdown') {
      state.countdownTick++;
      if (state.countdownTick >= 180) {
        state.phase = 'racing';
        state.raceStartTick = state.tick;
        for (const car of cars) car.lapStartTick = state.tick;
        setMessage(state, 'GO!');
        announce(state, 'Go! Lap 1 of 3.');
      }
      state.afterTick();
      return;
    }
    if (state.phase !== 'racing') {
      state.afterTick();
      return;
    }
    const input = state.input;
    const playerInput = {
      throttle: input.up ? 1 : 0,
      brake: input.down ? 1 : 0,
      steer: (input.left ? -1 : 0) + (input.right ? 1 : 0),
      drift: input.drift,
    };
    for (const car of cars) {
      if (car === player) {
        state.stepOneCar(car, playerInput);
      } else {
        const def = DRIVER_DEFS[cars.indexOf(car)];
        const gap = car.progress - player.progress;
        state.stepOneCar(car, rivalInput(car, def, track, state.tick, gap));
      }
    }
    state.afterTick();
  };

  return state;
}

function playerPosOf(state) {
  return state.positions.indexOf(state.player) + 1;
}

function boot() {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const state = createGame();
  state.input = createInput();
  bindClickStart(canvas, state.input);
  state.statusEl = document.getElementById('status');
  window.__game = state;

  const params = new URLSearchParams(window.location.search);
  const shot = params.get('shot');
  if (shot) {
    applyShot(state, shot);
    render(ctx, state);
    window.__shotDone = true;
    return;
  }

  let last = performance.now();
  let acc = 0;
  function frame(now) {
    const dtMs = Math.min(100, now - last);
    last = now;
    acc += dtMs / 1000;
    let steps = 0;
    while (acc >= DT && steps < 5) {
      if (!state.paused) {
        if (state.phase === 'title' && state.input.enter) state.startRace();
        else if (state.phase === 'finished' && state.input.enter) state.startRace();
        else if (state.input.reset && state.phase === 'racing') {
          placeOnTrack(state.player, state.track, state.player.along, 0);
        } else {
          state.step();
        }
        if (state.input.pause) state.paused = !state.paused;
      } else if (state.input.pause) {
        state.paused = false;
      }
      acc -= DT;
      steps++;
    }
    if (steps === 5) acc = 0;
    // Keep the countdown animating on the title screen.
    if (state.phase === 'title') state.tick++;
    render(ctx, state);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

boot();
