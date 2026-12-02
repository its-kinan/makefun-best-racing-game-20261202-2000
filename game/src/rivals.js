// rivals.js — the three AI drivers of Ember Coast Grand Prix.
// Each follows the racing line with its own temperament: one brave on
// the brakes, one metronomic, one quick on the straights and cautious
// in the corners. A gentle rubber band keeps the field close all race.

import { clamp, angleDelta } from './random.js';
import { curvatureAhead, racingLineOffset, sampleAt } from './track.js';

export const DRIVER_DEFS = [
  {
    name: 'VEX', color: '#e5484d', accent: '#ffd166', shape: 'dart',
    topSpeed: 556, accel: 300, grip: 10.0, steerRate: 2.9,
    lookahead: 150, cornerCaution: 0.86, wobble: 10, brakeLate: 1.18,
    width: 25, length: 46,
  },
  {
    name: 'MARA', color: '#3e9bff', accent: '#e8f4ff', shape: 'coupe',
    topSpeed: 540, accel: 292, grip: 11.0, steerRate: 2.7,
    lookahead: 170, cornerCaution: 0.97, wobble: 4, brakeLate: 1.0,
    width: 26, length: 44,
  },
  {
    name: 'JUNO', color: '#7c5cff', accent: '#ffe066', shape: 'gt',
    topSpeed: 568, accel: 284, grip: 10.5, steerRate: 2.5,
    lookahead: 190, cornerCaution: 0.78, wobble: 6, brakeLate: 0.92,
    width: 27, length: 48,
  },
];

export const PLAYER_DEF = {
  name: 'YOU', color: '#ff7a1a', accent: '#fff3d6', shape: 'dart',
  topSpeed: 560, accel: 305, grip: 9.5, steerRate: 2.85,
  lookahead: 160, cornerCaution: 0.9, wobble: 7, brakeLate: 1.0,
  width: 26, length: 46,
};

// Steering + pedals for one AI car this tick. `gapToPlayer` is positive
// when the rival is ahead of the player (rubber band target).
export function rivalInput(car, def, track, tick, gapToPlayer) {
  const ahead = def.lookahead + car.speed * 0.42;
  const target = sampleAt(track, car.along + ahead);
  const lineOff = racingLineOffset(track, car.along, ahead * 0.6);
  const wobble = Math.sin(tick * 0.021 + car.wobbleSeed) * def.wobble;
  const tx = target.x + target.nx * (lineOff + wobble);
  const ty = target.y + target.ny * (lineOff + wobble);
  const desired = Math.atan2(ty - car.y, tx - car.x);
  const steer = clamp(angleDelta(car.angle, desired) * 2.4, -1, 1);

  // Corner speed: the tighter the road ahead, the slower the target.
  // Lateral-grip limit: v = sqrt(a_lat * R) with R = 1/curvature.
  const curv = curvatureAhead(track, car.along + car.speed * 0.35, 260);
  const cornerSpeed = Math.min(def.topSpeed, Math.sqrt(420 / Math.max(curv, 0.00012)));
  // Rubber band: trailing rivals gain a little, leading ones give a little.
  const band = clamp(-gapToPlayer * 0.00012, -0.05, 0.07);
  const targetSpeed = Math.min(def.topSpeed * (1 + band), cornerSpeed * def.brakeLate + 40);

  let throttle = 0;
  let brake = 0;
  if (car.speed < targetSpeed) throttle = 1;
  else if (car.speed > targetSpeed + 26) brake = 1;
  else throttle = 0.35;

  // A rival that ends up facing the wrong way reverses out of trouble.
  if (Math.abs(angleDelta(car.angle, Math.atan2(target.ty, target.tx))) > 2.2 && car.speed < 40) {
    throttle = 0;
    brake = 1;
  }
  const drift = Math.abs(steer) > 0.9 && car.speed > 420 && curv > 0.0016;
  return { throttle, brake, steer, drift };
}
