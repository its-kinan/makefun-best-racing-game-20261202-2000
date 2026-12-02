// physics.js — arcade car physics for Ember Coast Grand Prix.
// Velocity-vector model: the car has a heading and a velocity, grip
// bleeds lateral slide away, and hard steering at speed breaks grip
// into a drift. Fixed timestep only; nothing here reads the clock.

import { clamp, angleDelta } from './random.js';
import { ROAD_HALF, WALL_HALF, nearestOnTrack } from './track.js';

export function createCar(def) {
  return {
    name: def.name,
    color: def.color,
    accent: def.accent,
    shape: def.shape, // 'dart' | 'coupe' | 'hatch' | 'gt'
    x: def.x,
    y: def.y,
    angle: def.angle,
    vx: 0,
    vy: 0,
    speed: 0,
    topSpeed: def.topSpeed,
    accel: def.accel,
    grip: def.grip,
    steerRate: def.steerRate,
    width: def.width || 26,
    length: def.length || 44,
    lap: 1,
    along: 0,
    lateral: 0,
    started: false,
    nextGate: 1,
    progress: 0,
    lapStartTick: 0,
    lastLapTicks: null,
    bestLapTicks: null,
    totalTicks: null,
    finished: false,
    offTrack: false,
    drifting: false,
    scraping: false,
    smokeTick: 0,
  };
}

// One fixed step (dt = 1/60). input: {throttle 0..1, brake 0..1,
// steer -1..1, drift bool}. Returns event flags for effects.
export function stepCar(car, input, track, dt) {
  const events = { scrape: false, offTrack: false, driftStart: false };
  const wasDrifting = car.drifting;
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const forwardSpeed = car.vx * fx + car.vy * fy;
  const latX = -fy;
  const latY = fx;
  let latSpeed = car.vx * latX + car.vy * latY;

  const near = nearestOnTrack(track, car.x, car.y);
  car.along = near.along;
  car.lateral = near.lateral;
  const onRoad = Math.abs(near.lateral) <= ROAD_HALF + 6;
  car.offTrack = !onRoad;

  // Engine and brakes along the heading.
  let fSpeed = forwardSpeed;
  if (input.throttle > 0) fSpeed += car.accel * input.throttle * dt;
  if (input.brake > 0) {
    fSpeed -= (fSpeed > 8 ? 520 : 300) * input.brake * dt;
  }
  // Drag + rolling resistance.
  fSpeed -= fSpeed * 0.22 * dt;
  fSpeed -= Math.sign(fSpeed) * Math.min(Math.abs(fSpeed), 14 * dt);

  // Top speed: lower off the road, lower still on the sand.
  let cap = car.topSpeed;
  if (!onRoad) cap = Math.min(cap, 190);
  if (Math.abs(near.lateral) > ROAD_HALF + 34) cap = Math.min(cap, 140);
  if (fSpeed > cap) fSpeed = Math.max(cap, fSpeed - 320 * dt);
  if (fSpeed < -130) fSpeed = -130;

  // Steering: sharper at low speed, lazier at full chat.
  const speedFactor = clamp(Math.abs(fSpeed) / 230, 0, 1);
  const steerAuthority = 0.35 + 0.65 * (1 - clamp(Math.abs(fSpeed) / car.topSpeed, 0, 1) * 0.45);
  const turn = input.steer * car.steerRate * speedFactor * steerAuthority * (fSpeed >= 0 ? 1 : -1);
  car.angle += turn * dt;

  // Grip: hard steering at speed (or the handbrake) breaks traction.
  const hardSteer = Math.abs(input.steer) > 0.72 && Math.abs(fSpeed) > 300;
  car.drifting = input.drift || hardSteer;
  if (car.drifting && !wasDrifting) events.driftStart = true;
  const gripNow = car.drifting ? car.grip * 0.24 : car.grip;
  const decay = Math.exp(-gripNow * dt);
  latSpeed *= decay;
  // Drifting scrubs a little forward speed and throws the tail out.
  if (car.drifting) fSpeed -= Math.abs(latSpeed) * 0.12 * dt * 60 * 0.016;

  const nfx = Math.cos(car.angle);
  const nfy = Math.sin(car.angle);
  car.vx = nfx * fSpeed + -nfy * latSpeed;
  car.vy = nfy * fSpeed + nfx * latSpeed;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = Math.hypot(car.vx, car.vy);

  // Walls: the tyre stacks at the edge push back, scrape and slow.
  const after = nearestOnTrack(track, car.x, car.y);
  car.along = after.along;
  car.lateral = after.lateral;
  if (Math.abs(after.lateral) > WALL_HALF) {
    const push = after.lateral > 0 ? -1 : 1;
    const p = track.samples[after.index];
    const over = Math.abs(after.lateral) - WALL_HALF;
    car.x += p.nx * push * (over + 1.5);
    car.y += p.ny * push * (over + 1.5);
    // Kill the velocity into the wall, keep the slide along it.
    const intoWall = car.vx * p.nx * (after.lateral > 0 ? 1 : -1) + car.vy * p.ny * (after.lateral > 0 ? 1 : -1);
    if (intoWall > 0) {
      car.vx -= p.nx * (after.lateral > 0 ? 1 : -1) * intoWall * 1.4;
      car.vy -= p.ny * (after.lateral > 0 ? 1 : -1) * intoWall * 1.4;
      car.vx *= 0.94;
      car.vy *= 0.94;
    }
    car.scraping = car.speed > 120;
    if (car.scraping) events.scrape = true;
    const recheck = nearestOnTrack(track, car.x, car.y);
    car.along = recheck.along;
    car.lateral = recheck.lateral;
  } else {
    car.scraping = false;
  }

  car.progress = (car.lap - 1) * track.length + car.along;
  events.offTrack = car.offTrack;
  return events;
}

// Reset a car onto the track at `along`, facing down the road.
export function placeOnTrack(car, track, along, lateral) {
  const s = track.samples;
  const len = track.length;
  const target = ((along % len) + len) % len;
  // Nearest sample to the requested distance, measured around the loop.
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < s.length; i++) {
    const fwd = (((s[i].dist - target) % len) + len) % len;
    const wrapped = Math.min(fwd, len - fwd);
    if (wrapped < bestD) {
      bestD = wrapped;
      best = i;
    }
  }
  const pt = s[best];
  car.x = pt.x + pt.nx * lateral;
  car.y = pt.y + pt.ny * lateral;
  car.angle = Math.atan2(pt.ty, pt.tx);
  car.vx = 0;
  car.vy = 0;
  car.speed = 0;
  car.along = pt.dist;
  car.lateral = lateral;
  car.nextGate = 1;
}

export function lapProgress(car, track) {
  return (car.lap - 1) * track.length + car.along;
}

export { angleDelta };
