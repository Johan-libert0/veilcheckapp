// Works out the shape of the 3D key on the landing page and saves it as public/key.bin, for public/key3d.js.
// Only needed after changing the shape: npm run key
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const { abs, min, max, hypot, floor, sin } = Math;
const clamp = (v, a, b) => min(b, max(a, v));
const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
const box = (x, y, z, cx, cy, hx, hy, hz, r) => {
  const a = abs(x - cx) - hx + r, b = abs(y - cy) - hy + r, c = abs(z) - hz + r;
  return hypot(max(a, 0), max(b, 0), max(c, 0)) + min(max(a, b, c), 0) - r;
};
const ringOn = (x, q, at, R, r) => hypot(x - at, q - R) - r; // a bead round the shank
const dent = (x, y, z) => sin(x * 3.1 + y * 1.7) * sin(y * 2.7 - z * 2.3 + 1) * sin(z * 3.7 + x * 1.3 + 2);
function shape(x, y, z) {
  const q = hypot(y, z);
  // The bow: a slightly uneven ring
  const a = x + 3.28, d = hypot(a, y);
  const thick = 0.325 + 0.03 * (a / (d + 0.01)) + 0.012 * sin(Math.atan2(y, a) * 3 + 1);
  let s = hypot((d - 2.08) , z * 1.06) - thick;
  // The shank with its collars and tip
  const shank = max(q - (0.285 - 0.008 * x), max(-1.15 - x, x - 5.35));
  s = smin(s, max(q - 0.3, max(-1.35 - x, x)), 0.16);
  s = min(s, shank);
  const solid = (at, R, half) => { const u = abs(x - at) - half + 0.07, w = q - R + 0.07; return hypot(max(u, 0), max(w, 0)) + min(max(u, w), 0) - 0.07; };
  s = smin(s, solid(-0.86, 0.47, 0.12), 0.05);
  s = smin(s, solid(-0.55, 0.43, 0.075), 0.04);
  s = smin(s, solid(-0.3, 0.38, 0.06), 0.04);
  s = smin(s, solid(2.47, 0.36, 0.055), 0.04);
  s = smin(s, solid(2.69, 0.39, 0.065), 0.04);
  s = smin(s, hypot((x - 5.45) * 1.25, q) - 0.335, 0.05);
  // The bit, with its cuts
  let b = box(x, y, z, 4.09, -1.13, 0.97, 1.02, 0.135 , 0.035);
  const cut = (x0, x1, y0, y1) => { b = max(b, -box(x, y, z, (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 1, 0.02)); };
  cut(2.9, 3.4, -1.22, -0.94);
  cut(4.74, 5.3, -1.08, -0.82);
  cut(3.5, 3.8, -2.4, -1.5);
  cut(4.2, 4.5, -2.4, -1.3);
  cut(4.2, 4.8, -1.58, -1.3);
  b = max(b, -(hypot(y + 0.53, abs(z) - 0.15) - 0.05)); // a groove across it
  s = smin(s, b, 0.09);
  return s + 0.014 * dent(x * 1.6, y * 1.6, z * 1.6) + 0.006 * dent(x * 4.1 + 2, y * 4.1, z * 4.1);
}

// Turns the shape into triangles (surface nets)
function makeMesh(step) {
  const lo = [-5.85, -2.6, -0.62], n = [11.85, 5.2, 1.24].map((v) => Math.ceil(v / step) + 1);
  const [nx, ny, nz] = n, f = new Float32Array(nx * ny * nz), at = (i, j, k) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx;) {
    const v = shape(lo[0] + i * step, lo[1] + j * step, lo[2] + k * step);
    // far from the surface, skip ahead
    const jump = max(1, floor((abs(v) * 0.75) / step - 1));
    for (let e = 0; e < jump && i < nx; e++, i++) f[at(i, j, k)] = v;
  }
  const id = new Int32Array(f.length).fill(-1), P = [], I = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0; for (let c = 0; c < 8; c++) if (f[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))] < 0) mask |= 1 << c;
    if (!mask || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, m = 0;
    for (let c = 0; c < 8; c++) for (const b of [1, 2, 4]) if (!(c & b)) {
      const e = c | b; if (((mask >> c) & 1) === ((mask >> e) & 1)) continue;
      const va = f[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))], vb = f[at(i + (e & 1), j + ((e >> 1) & 1), k + (e >> 2))], t = va / (va - vb);
      sx += (c & 1) + (b === 1 ? t : 0); sy += ((c >> 1) & 1) + (b === 2 ? t : 0); sz += (c >> 2) + (b === 4 ? t : 0); m++;
    }
    id[at(i, j, k)] = P.length / 3;
    P.push(lo[0] + (i + sx / m) * step, lo[1] + (j + sy / m) * step, lo[2] + (k + sz / m) * step);
  }
  const quad = (a, b, c, d, flip) => flip ? I.push(a, c, b, a, d, c) : I.push(a, b, c, a, c, d);
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v = f[at(i, j, k)] < 0;
    if (v !== f[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !v);
    if (v !== f[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !v);
    if (v !== f[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !v);
  }
  const count = P.length / 3, D = new Float32Array(count * 8); // place, normal, shade, edge
  for (let v = 0; v < count; v++) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], nxv, nyv, nzv;
    for (let r = 0; r < 2; r++) {
      const e = 0.012, d = shape(x, y, z);
      nxv = shape(x + e, y, z) - shape(x - e, y, z); nyv = shape(x, y + e, z) - shape(x, y - e, z); nzv = shape(x, y, z + e) - shape(x, y, z - e);
      const l = hypot(nxv, nyv, nzv) || 1; nxv /= l; nyv /= l; nzv /= l;
      if (r === 0) { const g = clamp(d, -step, step) * 0.9; x -= nxv * g; y -= nyv * g; z -= nzv * g; }
    }
    let shade = 0; for (const [h, w] of [[0.06, 1], [0.14, 0.9], [0.3, 0.7], [0.6, 0.45]]) shade += w * max(0, (h - shape(x + nxv * h, y + nyv * h, z + nzv * h)) / h);
    const w = 0.07, bend = shape(x - nxv * w, y - nyv * w, z - nzv * w) + w; // more than 0 on outer edges, less in hollows
    const side = 0.05; let lap = 0; for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) lap += shape(x + a * side, y + b * side, z + c * side);
    D.set([x, y, z, nxv, nyv, nzv, clamp(1 - shade * 0.42, 0, 1), clamp(lap / side + bend * 4, -1, 1.5)], v * 8);
  }
  return { data: D, index: new Uint32Array(I) };
}

// Each column of numbers is saved as steps from one point to the next, low bytes apart from high bytes, because that packs small.
const { data, index } = makeMesh(0.05);
const points = data.length / 8;
if (points > 65535) throw new Error('Too many points for 16-bit corners');
const parts = [Buffer.from(new Uint32Array([points, index.length]).buffer)];
const pack = (count, value) => {
  const low = Buffer.alloc(count);
  const high = Buffer.alloc(count);
  let before = 0;
  for (let i = 0; i < count; i++) {
    const now = value(i);
    const step = (now - before) & 65535;
    low[i] = step & 255;
    high[i] = step >> 8;
    before = now;
  }
  parts.push(low, high);
};
for (const n of [0, 1, 2]) pack(points, (i) => Math.round((data[i * 8 + n] / 6) * 32767)); // place
for (const n of [3, 4, 5]) pack(points, (i) => Math.round(data[i * 8 + n] * 127)); // which way it faces
pack(points, (i) => Math.round(data[i * 8 + 6] * 255)); // shade
pack(points, (i) => Math.round(((data[i * 8 + 7] + 1) / 2.5) * 255)); // edges and hollows
for (const n of [0, 1, 2]) pack(index.length / 3, (i) => index[i * 3 + n]);
const file = Buffer.concat(parts);
writeFileSync(new URL('../public/key.bin', import.meta.url), file);
console.log(`${points} points, ${index.length / 3} triangles, ${file.length} bytes, ${gzipSync(file).length} compressed`);
