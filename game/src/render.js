// render.js — everything the eye sees in Ember Coast Grand Prix.
// The world (grass, coast, asphalt, kerbs, stands, trees) is painted
// once to an offscreen canvas from a fixed seed; each frame draws the
// camera's slice of it, then skid marks, particles, cars and the HUD.

import { mulberry32, range, clamp, formatTime } from './random.js';
import { WORLD_W, WORLD_H, ROAD_HALF, KERB, WALL_HALF, LAP_COUNT } from './track.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Paint the static world once. Seeded, so every run paints the same one.
export function paintWorld(track) {
  const rng = mulberry32(20261202);
  const world = makeCanvas(WORLD_W, WORLD_H);
  const g = world.getContext('2d');

  // Grass with mow stripes.
  g.fillStyle = '#4d7d37';
  g.fillRect(0, 0, WORLD_W, WORLD_H);
  g.fillStyle = '#467233';
  for (let y = 0; y < WORLD_H; y += 120) g.fillRect(0, y, WORLD_W, 60);
  // Grass speckle.
  for (let i = 0; i < 5200; i++) {
    const x = rng() * WORLD_W;
    const y = rng() * WORLD_H;
    g.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
    g.fillRect(x, y, 3, 3);
  }

  // The coast: sea and sand along the north edge.
  g.fillStyle = '#e8d49a';
  g.fillRect(0, 0, WORLD_W, 150);
  g.fillStyle = '#2f7fb8';
  g.fillRect(0, 0, WORLD_W, 118);
  g.fillStyle = '#3590cc';
  for (let i = 0; i < 26; i++) {
    const x = rng() * WORLD_W;
    g.fillRect(x, 18 + rng() * 84, 60 + rng() * 90, 3);
  }
  g.fillStyle = '#f4e3ac';
  for (let i = 0; i < 40; i++) {
    g.fillRect(rng() * WORLD_W, 122 + rng() * 22, 4, 2);
  }

  // Sand runoff outside the asphalt.
  const trace = (half, color) => {
    g.beginPath();
    g.strokeStyle = color;
    g.lineWidth = half * 2;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    track.samples.forEach((p, i) => {
      if (i === 0) g.moveTo(p.x, p.y);
      else g.lineTo(p.x, p.y);
    });
    g.closePath();
    g.stroke();
  };
  trace(WALL_HALF + 14, '#cbb37e');
  trace(ROAD_HALF + KERB + 2, '#5b5f6b');
  trace(ROAD_HALF, '#3a3f4a');

  // Asphalt texture: faint patches and the centre dashed line.
  g.save();
  g.beginPath();
  track.samples.forEach((p, i) => {
    if (i === 0) g.moveTo(p.x, p.y);
    else g.lineTo(p.x, p.y);
  });
  g.closePath();
  g.lineWidth = ROAD_HALF * 2;
  g.lineJoin = 'round';
  g.clip();
  for (let i = 0; i < 260; i++) {
    const p = track.samples[Math.floor(rng() * track.samples.length)];
    g.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
    g.fillRect(p.x - 60 + rng() * 120, p.y - 60 + rng() * 120, 26 + rng() * 40, 14 + rng() * 22);
  }
  g.strokeStyle = 'rgba(255,255,255,0.28)';
  g.lineWidth = 3;
  g.setLineDash([26, 34]);
  g.beginPath();
  track.samples.forEach((p, i) => {
    if (i === 0) g.moveTo(p.x, p.y);
    else g.lineTo(p.x, p.y);
  });
  g.closePath();
  g.stroke();
  g.setLineDash([]);
  g.restore();

  // Kerbs: red/white blocks hugging both edges.
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < track.samples.length; i += 6) {
      const p = track.samples[i];
      const block = Math.floor(i / 6) % 2 === 0;
      g.fillStyle = block ? '#e5484d' : '#f5f0e6';
      const cx = p.x + p.nx * side * (ROAD_HALF + KERB / 2);
      const cy = p.y + p.ny * side * (ROAD_HALF + KERB / 2);
      g.save();
      g.translate(cx, cy);
      g.rotate(Math.atan2(p.ty, p.tx));
      g.fillRect(-14, -KERB / 2, 28, KERB);
      g.restore();
    }
  }

  // Start/finish: a checkered band across the road at gate 0.
  const s0 = track.samples[0];
  const angle = Math.atan2(s0.ty, s0.tx);
  g.save();
  g.translate(s0.x, s0.y);
  g.rotate(angle);
  for (let r = -2; r < 2; r++) {
    for (let c = 0; c < 12; c++) {
      g.fillStyle = (r + c) % 2 === 0 ? '#111111' : '#f5f0e6';
      g.fillRect(-8 + r * 4, -ROAD_HALF + c * ((ROAD_HALF * 2) / 12), 4, (ROAD_HALF * 2) / 12);
    }
  }
  g.restore();

  // Grandstands along the start straight (south side).
  const stands = [
    { x: 620, y: 1420, w: 260, h: 46, c: '#ff7a1a' },
    { x: 980, y: 1440, w: 300, h: 46, c: '#3e9bff' },
    { x: 1560, y: 1400, w: 220, h: 40, c: '#e8e4da' },
  ];
  for (const st of stands) {
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(st.x - 6, st.y + 6, st.w, st.h);
    g.fillStyle = st.c;
    g.fillRect(st.x, st.y, st.w, st.h);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    for (let r = 0; r < 4; r++) g.fillRect(st.x + 8, st.y + 8 + r * 10, st.w - 16, 4);
  }

  // Trees: seeded, kept clear of the road.
  const farFromTrack = (x, y) => {
    for (let i = 0; i < track.samples.length; i += 12) {
      const dx = track.samples[i].x - x;
      const dy = track.samples[i].y - y;
      if (dx * dx + dy * dy < 130 * 130) return false;
    }
    return y > 170 && x > 30 && x < WORLD_W - 30 && y < WORLD_H - 30;
  };
  for (let i = 0; i < 240; i++) {
    const x = 40 + rng() * (WORLD_W - 80);
    const y = 180 + rng() * (WORLD_H - 220);
    if (!farFromTrack(x, y)) continue;
    const r = 9 + rng() * 12;
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath();
    g.arc(x + 3, y + 4, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = rng() > 0.5 ? '#2e5d23' : '#3a7030';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.beginPath();
    g.arc(x - r * 0.3, y - r * 0.3, r * 0.55, 0, Math.PI * 2);
    g.fill();
  }

  // Tyre stacks guarding the hairpin and the S-curves.
  const stackSpots = [[2040, 700], [1980, 950], [420, 620], [560, 1080], [1330, 420]];
  for (const [sx, sy] of stackSpots) {
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      g.fillStyle = '#22252c';
      g.beginPath();
      g.arc(sx + Math.cos(a) * 16, sy + Math.sin(a) * 16, 9, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#3a3f4a';
      g.beginPath();
      g.arc(sx + Math.cos(a) * 16, sy + Math.sin(a) * 16, 4, 0, Math.PI * 2);
      g.fill();
    }
  }
  return world;
}

function drawCar(g, car) {
  g.save();
  g.translate(car.x, car.y);
  g.rotate(car.angle);
  const L = car.length;
  const W = car.width;
  // Shadow.
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.fillRect(-L / 2 + 3, -W / 2 + 4, L, W);
  // Wheels.
  g.fillStyle = '#14161a';
  const wheel = (wx, wy) => g.fillRect(wx - 7, wy - 4, 14, 8);
  wheel(-L * 0.32, -W / 2 - 2);
  wheel(L * 0.32, -W / 2 - 2);
  wheel(-L * 0.32, W / 2 - 6);
  wheel(L * 0.32, W / 2 - 6);
  // Body silhouette per shape.
  g.fillStyle = car.color;
  g.beginPath();
  if (car.shape === 'dart') {
    g.moveTo(L / 2, 0);
    g.lineTo(L * 0.28, -W / 2);
    g.lineTo(-L * 0.34, -W / 2 + 2);
    g.lineTo(-L / 2, -W * 0.32);
    g.lineTo(-L / 2, W * 0.32);
    g.lineTo(-L * 0.34, W / 2 - 2);
    g.lineTo(L * 0.28, W / 2);
  } else if (car.shape === 'gt') {
    g.moveTo(L * 0.42, -W * 0.32);
    g.quadraticCurveTo(L / 2, 0, L * 0.42, W * 0.32);
    g.lineTo(-L * 0.42, W / 2);
    g.lineTo(-L / 2, W * 0.34);
    g.lineTo(-L / 2, -W * 0.34);
    g.lineTo(-L * 0.42, -W / 2);
  } else {
    const r = 7;
    g.moveTo(-L / 2 + r, -W / 2);
    g.lineTo(L * 0.3, -W / 2);
    g.quadraticCurveTo(L / 2, -W * 0.28, L / 2, 0);
    g.quadraticCurveTo(L / 2, W * 0.28, L * 0.3, W / 2);
    g.lineTo(-L / 2 + r, W / 2);
    g.quadraticCurveTo(-L / 2, W / 2, -L / 2, W / 2 - r);
    g.lineTo(-L / 2, -W / 2 + r);
    g.quadraticCurveTo(-L / 2, -W / 2, -L / 2 + r, -W / 2);
  }
  g.closePath();
  g.fill();
  // Nose stripe + cockpit + spoiler.
  g.fillStyle = car.accent;
  g.fillRect(L * 0.12, -W / 2 + 2, 6, W - 4);
  g.fillStyle = '#101418';
  if (car.shape === 'hatch') {
    g.fillRect(-L * 0.08, -W * 0.32, L * 0.24, W * 0.64);
  } else {
    g.beginPath();
    g.ellipse(-L * 0.02, 0, L * 0.16, W * 0.3, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#14161a';
  g.fillRect(-L / 2 - 2, -W / 2 - 1, 5, W + 2);
  // Headlight glints.
  g.fillStyle = 'rgba(255,255,220,0.9)';
  g.fillRect(L / 2 - 3, -W / 2 + 4, 3, 5);
  g.fillRect(L / 2 - 3, W / 2 - 9, 3, 5);
  g.restore();
  // Name tag above the car.
  g.save();
  g.font = 'bold 13px system-ui, sans-serif';
  g.textAlign = 'center';
  const tw = g.measureText(car.name).width + 12;
  g.fillStyle = 'rgba(10,12,16,0.72)';
  g.fillRect(car.x - tw / 2, car.y - car.length * 0.78 - 20, tw, 18);
  g.fillStyle = '#ffffff';
  g.fillText(car.name, car.x, car.y - car.length * 0.78 - 6);
  g.restore();
}

function drawMinimap(g, state) {
  const box = { x: VIEW_W - 252, y: VIEW_H - 158, w: 232, h: 138 };
  g.fillStyle = 'rgba(10,12,16,0.72)';
  g.fillRect(box.x - 8, box.y - 8, box.w + 16, box.h + 16);
  g.strokeStyle = 'rgba(255,255,255,0.25)';
  g.strokeRect(box.x - 8, box.y - 8, box.w + 16, box.h + 16);
  const sx = box.w / WORLD_W;
  const sy = box.h / WORLD_H;
  g.strokeStyle = '#8b93a5';
  g.lineWidth = 5;
  g.beginPath();
  state.track.samples.forEach((p, i) => {
    const x = box.x + p.x * sx;
    const y = box.y + p.y * sy;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  });
  g.closePath();
  g.stroke();
  for (const car of state.cars) {
    g.fillStyle = car.color;
    g.beginPath();
    g.arc(box.x + car.x * sx, box.y + car.y * sy, car === state.player ? 5 : 4, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1;
    g.stroke();
  }
}

function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return n + 'th';
}

export function render(ctx, state) {
  const g = ctx;
  const player = state.player;
  // Camera: follow the player with a touch of velocity lookahead.
  let camX = player.x + player.vx * 0.22 - VIEW_W / 2;
  let camY = player.y + player.vy * 0.22 - VIEW_H / 2;
  camX = clamp(camX, -60, WORLD_W - VIEW_W + 60);
  camY = clamp(camY, -60, WORLD_H - VIEW_H + 60);
  if (state.phase === 'title') {
    const s0 = state.track.samples[0];
    camX = clamp(s0.x - VIEW_W / 2 + 120, -60, WORLD_W - VIEW_W + 60);
    camY = clamp(s0.y - VIEW_H / 2 + 60, -60, WORLD_H - VIEW_H + 60);
  }
  state.camera = { x: camX, y: camY };

  g.fillStyle = '#4d7d37';
  g.fillRect(0, 0, VIEW_W, VIEW_H);
  g.drawImage(state.worldCanvas, camX, camY, VIEW_W, VIEW_H, 0, 0, VIEW_W, VIEW_H);

  // Skid marks.
  g.save();
  g.translate(-camX, -camY);
  for (const mark of state.skids) {
    const age = state.tick - mark.tick;
    if (age > 520) continue;
    g.strokeStyle = `rgba(20,20,24,${0.5 * (1 - age / 520)})`;
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(mark.x1, mark.y1);
    g.lineTo(mark.x2, mark.y2);
    g.stroke();
  }
  // Particles.
  for (const p of state.particles) {
    const life = 1 - (state.tick - p.born) / p.life;
    if (life <= 0) continue;
    if (p.kind === 'smoke') {
      g.fillStyle = `rgba(220,220,220,${0.4 * life})`;
      g.beginPath();
      g.arc(p.x, p.y, p.size * (1.6 - life * 0.6), 0, Math.PI * 2);
      g.fill();
    } else {
      g.strokeStyle = `rgba(255,190,80,${life})`;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x - p.vx * 0.06, p.y - p.vy * 0.06);
      g.stroke();
    }
  }
  // Cars, sorted so the player draws last (on top).
  const sorted = [...state.cars].sort((a, b) => (a === player ? 1 : b === player ? -1 : 0));
  for (const car of sorted) drawCar(g, car);
  g.restore();

  // Speed lines at high speed.
  if (player.speed > 420 && state.phase === 'racing') {
    g.strokeStyle = 'rgba(255,255,255,0.16)';
    g.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const y = ((state.tick * 7 + i * 97) % 760) - 20;
      const x = (i * 173) % VIEW_W;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 26, y + 8);
      g.stroke();
    }
  }

  drawHud(g, state);
  if (state.phase === 'title') drawTitle(g, state);
  if (state.phase === 'countdown') drawCountdown(g, state);
  if (state.phase === 'finished') drawResults(g, state);
}

function hudChip(g, x, y, label, value, accent) {
  g.fillStyle = 'rgba(10,12,16,0.72)';
  g.fillRect(x, y, 190, 56);
  g.strokeStyle = accent || 'rgba(255,255,255,0.18)';
  g.lineWidth = 2;
  g.strokeRect(x, y, 190, 56);
  g.fillStyle = '#9aa3b2';
  g.font = 'bold 11px system-ui, sans-serif';
  g.textAlign = 'left';
  g.fillText(label, x + 12, y + 18);
  g.fillStyle = '#ffffff';
  g.font = 'bold 26px system-ui, sans-serif';
  g.fillText(value, x + 12, y + 46);
}

function drawHud(g, state) {
  const player = state.player;
  const pos = state.positions.indexOf(player) + 1;
  const lapShown = player.lap > LAP_COUNT ? LAP_COUNT : Math.max(1, player.lap);
  hudChip(g, 16, 14, 'LAP', lapShown + '/' + LAP_COUNT, '#ff7a1a');
  hudChip(g, VIEW_W / 2 - 95, 14, 'POSITION', ordinal(pos) + ' / 4', '#ffd166');
  const kmh = Math.round(player.speed * 0.42);
  hudChip(g, VIEW_W - 206, 14, 'SPEED', kmh + ' km/h', '#3e9bff');
  // Lap times, bottom-left.
  g.fillStyle = 'rgba(10,12,16,0.72)';
  g.fillRect(16, VIEW_H - 96, 250, 80);
  g.strokeStyle = 'rgba(255,255,255,0.18)';
  g.strokeRect(16, VIEW_H - 96, 250, 80);
  g.fillStyle = '#9aa3b2';
  g.font = 'bold 11px system-ui, sans-serif';
  g.textAlign = 'left';
  g.fillText('LAST LAP', 30, VIEW_H - 70);
  g.fillText('BEST LAP', 30, VIEW_H - 40);
  g.fillStyle = '#ffffff';
  g.font = 'bold 18px system-ui, sans-serif';
  g.fillText(formatTime(player.lastLapTicks), 130, VIEW_H - 68);
  g.fillText(formatTime(player.bestLapTicks), 130, VIEW_H - 38);
  if (state.message) {
    g.font = 'bold 30px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillStyle = 'rgba(10,12,16,0.72)';
    const w = g.measureText(state.message).width + 48;
    g.fillRect(VIEW_W / 2 - w / 2, 92, w, 52);
    g.fillStyle = '#ffd166';
    g.fillText(state.message, VIEW_W / 2, 128);
  }
  if (player.offTrack && state.phase === 'racing') {
    g.font = 'bold 16px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillStyle = '#ff9d5c';
    g.fillText('OFF TRACK — SLOWING', VIEW_W / 2, VIEW_H - 178);
  }
  drawMinimap(g, state);
}

function drawCountdown(g, state) {
  const lit = Math.min(3, Math.floor(state.countdownTick / 60) + 1);
  const toGo = 3 - Math.floor(state.countdownTick / 60);
  const cx = VIEW_W / 2;
  const cy = 300;
  g.fillStyle = 'rgba(10,12,16,0.78)';
  g.fillRect(cx - 170, cy - 60, 340, 120);
  g.strokeStyle = '#ffd166';
  g.lineWidth = 3;
  g.strokeRect(cx - 170, cy - 60, 340, 120);
  for (let i = 0; i < 3; i++) {
    g.fillStyle = i < lit ? '#ff3b30' : '#3a3f4a';
    g.beginPath();
    g.arc(cx - 100 + i * 100, cy, 34, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 3;
    g.stroke();
  }
  g.fillStyle = '#ffffff';
  g.font = 'bold 20px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('LIGHTS OUT IN ' + toGo + '…', cx, cy + 92);
}

function drawTitle(g, state) {
  g.fillStyle = 'rgba(8,10,14,0.55)';
  g.fillRect(0, 0, VIEW_W, VIEW_H);
  g.textAlign = 'center';
  g.fillStyle = '#ffd166';
  g.font = 'bold 22px system-ui, sans-serif';
  g.fillText('MAKE.FUN  •  SUNSET COAST SERIES', VIEW_W / 2, 150);
  g.fillStyle = '#ffffff';
  g.font = 'bold 74px system-ui, sans-serif';
  g.fillText('EMBER COAST', VIEW_W / 2, 240);
  g.font = 'bold 74px system-ui, sans-serif';
  g.fillStyle = '#ff7a1a';
  g.fillText('GRAND PRIX', VIEW_W / 2, 318);
  g.fillStyle = '#e8ecf2';
  g.font = '20px system-ui, sans-serif';
  g.fillText('3 laps around the coast road  •  4 drivers  •  brake late, drift the hairpin', VIEW_W / 2, 368);
  g.font = '18px system-ui, sans-serif';
  g.fillText('↑ / W accelerate    ↓ / S brake    ← → steer    SPACE drift    R reset', VIEW_W / 2, 408);
  const pulse = 0.65 + 0.35 * Math.sin(state.tick * 0.08);
  g.fillStyle = `rgba(255,209,102,${pulse})`;
  g.font = 'bold 26px system-ui, sans-serif';
  g.fillText('PRESS ENTER OR CLICK START', VIEW_W / 2, 480);
  g.fillStyle = '#9aa3b2';
  g.font = '16px system-ui, sans-serif';
  g.fillText('VEX  •  MARA  •  JUNO  •  YOU — the orange dart starts last. Make it count.', VIEW_W / 2, 520);
}

function drawResults(g, state) {
  g.fillStyle = 'rgba(8,10,14,0.62)';
  g.fillRect(0, 0, VIEW_W, VIEW_H);
  const cx = VIEW_W / 2;
  const boxW = 560;
  const boxH = 330;
  const bx = cx - boxW / 2;
  const by = 150;
  g.fillStyle = '#10131a';
  g.fillRect(bx, by, boxW, boxH);
  g.strokeStyle = '#ffd166';
  g.lineWidth = 3;
  g.strokeRect(bx, by, boxW, boxH);
  g.textAlign = 'center';
  g.fillStyle = '#ffd166';
  g.font = 'bold 34px system-ui, sans-serif';
  const playerPos = state.positions.indexOf(state.player) + 1;
  g.fillText(playerPos === 1 ? 'YOU WIN THE EMBER COAST GP!' : 'RACE COMPLETE — ' + ordinal(playerPos), cx, by + 52);
  g.textAlign = 'left';
  g.font = 'bold 17px system-ui, sans-serif';
  g.fillStyle = '#9aa3b2';
  g.fillText('POS', bx + 28, by + 92);
  g.fillText('DRIVER', bx + 96, by + 92);
  g.fillText('TOTAL', bx + 300, by + 92);
  g.fillText('BEST LAP', bx + 430, by + 92);
  state.positions.forEach((car, i) => {
    const y = by + 126 + i * 40;
    g.fillStyle = car === state.player ? '#ffd166' : '#ffffff';
    g.font = 'bold 19px system-ui, sans-serif';
    g.fillText(ordinal(i + 1), bx + 28, y);
    g.fillStyle = car.color;
    g.fillRect(bx + 78, y - 13, 12, 12);
    g.fillStyle = car === state.player ? '#ffd166' : '#e8ecf2';
    g.fillText(car.name, bx + 100, y);
    g.fillText(formatTime(car.totalTicks), bx + 300, y);
    g.fillText(formatTime(car.bestLapTicks), bx + 430, y);
  });
  g.textAlign = 'center';
  g.fillStyle = '#9aa3b2';
  g.font = '16px system-ui, sans-serif';
  g.fillText('PRESS ENTER TO RACE AGAIN', cx, by + boxH - 18);
}
