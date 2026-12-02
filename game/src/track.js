// track.js — the Ember Coast circuit: a closed loop sampled from a
// Catmull-Rom spline, with kerbs, checkpoints, a start/finish straight
// and a racing line. All geometry is derived from fixed control points,
// so the track is identical on every run.

import { clamp } from './random.js';

export const WORLD_W = 2400;
export const WORLD_H = 1560;
export const ROAD_HALF = 58;
export const KERB = 10;
export const WALL_HALF = 78;
export const LAP_COUNT = 3;

// Control points of the loop, clockwise. The bottom straight doubles
// as the start/finish straight; the top-right sweeper, the hairpin at
// the east end and the S-curves on the west side give the lap its shape.
export const CONTROL_POINTS = [
  [330, 1180], [700, 1300], [1150, 1330], [1600, 1280], [1950, 1120],
  [2110, 820], [2020, 520], [1720, 330], [1250, 280], [820, 300],
  [480, 420], [300, 700], [380, 950],
];

const SAMPLES_PER_SEGMENT = 44;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export function buildTrack() {
  const pts = CONTROL_POINTS;
  const n = pts.length;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let s = 0; s < SAMPLES_PER_SEGMENT; s++) {
      raw.push(catmullRom(p0, p1, p2, p3, s / SAMPLES_PER_SEGMENT));
    }
  }
  // Cumulative distance along the loop.
  const samples = [];
  let dist = 0;
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i];
    const b = raw[(i + 1) % raw.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const seg = Math.hypot(dx, dy);
    samples.push({ x: a[0], y: a[1], dist, seg });
    dist += seg;
  }
  const length = dist;
  // Tangents, normals and curvature per sample.
  for (let i = 0; i < samples.length; i++) {
    const a = samples[(i - 1 + samples.length) % samples.length];
    const b = samples[(i + 1) % samples.length];
    let tx = b.x - a.x;
    let ty = b.y - a.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    samples[i].tx = tx;
    samples[i].ty = ty;
    samples[i].nx = -ty;
    samples[i].ny = tx;
  }
  for (let i = 0; i < samples.length; i++) {
    const a = samples[(i - 6 + samples.length) % samples.length];
    const b = samples[(i + 6) % samples.length];
    const headingA = Math.atan2(a.ty, a.tx);
    const headingB = Math.atan2(b.ty, b.tx);
    let d = headingB - headingA;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const arc = Math.max(1, (b.dist - a.dist + length) % length);
    samples[i].curv = d / arc;
  }
  // Checkpoints: 12 gates around the loop, gate 0 is the start line.
  const checkpoints = [];
  const gates = 12;
  for (let g = 0; g < gates; g++) {
    checkpoints.push(Math.floor((g * samples.length) / gates));
  }
  return { samples, length, checkpoints, startIndex: 0 };
}

// Nearest sample to (x, y): coarse pass then local refine.
export function nearestOnTrack(track, x, y) {
  const s = track.samples;
  const step = 8;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < s.length; i += step) {
    const dx = s[i].x - x;
    const dy = s[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  for (let i = best - step; i <= best + step; i++) {
    const j = (i + s.length) % s.length;
    const dx = s[j].x - x;
    const dy = s[j].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = j;
    }
  }
  const p = s[best];
  // Signed lateral offset: positive to the left of travel.
  const lateral = (x - p.x) * p.nx + (y - p.y) * p.ny;
  return { index: best, along: p.dist, lateral, dist: Math.sqrt(bestD) };
}

export function sampleAt(track, along) {
  const s = track.samples;
  const len = track.length;
  let a = ((along % len) + len) % len;
  // Binary search over cumulative distance.
  let lo = 0;
  let hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid].dist <= a) lo = mid;
    else hi = mid - 1;
  }
  const p = s[lo];
  const q = s[(lo + 1) % s.length];
  const segLen = p.seg || 1;
  const t = clamp((a - p.dist) / segLen, 0, 1);
  return {
    x: p.x + (q.x - p.x) * t,
    y: p.y + (q.y - p.y) * t,
    tx: p.tx,
    ty: p.ty,
    nx: p.nx,
    ny: p.ny,
    curv: p.curv,
    index: lo,
  };
}

// Mean absolute curvature over the next `ahead` px of track.
export function curvatureAhead(track, along, ahead) {
  let sum = 0;
  let count = 0;
  for (let d = 0; d <= ahead; d += 40) {
    sum += Math.abs(sampleAt(track, along + d).curv);
    count++;
  }
  return count ? sum / count : 0;
}

// The ideal line through a corner: cut toward the inside.
export function racingLineOffset(track, along, ahead) {
  const c = sampleAt(track, along + ahead).curv;
  return clamp(-c * 2600, -34, 34);
}
