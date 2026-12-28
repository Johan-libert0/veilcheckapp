// The picture behind the scenes: a veil of folded cloth that is drawn aside from a key.
// Everything in it follows the scroll position, so it runs the same way down and up.
import { createCurtain } from './curtain.js';
import { createKey, REACH } from './key3d.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const smooth = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;

// One row per scene. Key: across, down, size, turn, brightness. Then how far the veil is drawn aside.
const WIDE = [
  [0.755, 0.52, 1, -0.87, 1, 0.44], // the veil hangs behind the words on the left, and the key is out in the open on the right
  [0.755, 0.5, 1.05, -0.7, 1, 1],
  [0.95, 0.24, 0.8, 0.1, 0.3, 1],
  [0.5, 0.52, 1.5, 0.75, 0.1, 0.9],
  [0.735, 0.5, 1, 2.44, 1, 1],
  [0.5, 0.5, 1.25, 2.9, 0.26, 0.62],
];
const TALL = [
  [0.63, 0.25, 0.88, -0.87, 1, 0.64],
  [0.6, 0.27, 0.86, -0.7, 1, 1],
  [0.9, 0.1, 0.6, 0.1, 0.25, 1],
  [0.5, 0.5, 1.5, 0.75, 0.1, 0.9],
  [0.79, 0.165, 0.46, 2.6, 1, 1],
  [0.5, 0.42, 1.2, 2.9, 0.26, 0.62],
];
let c = null;
let width = 0;
let height = 0;
let sharp = 1;
let curtain; // made once, the first time it is needed

drawVeil.resize = (canvas, w, h) => {
  sharp = Math.min(devicePixelRatio || 1, 2, Math.max(1, Math.sqrt(4e6 / (w * h)))); // up to 4 million pixels, so large screens stay smooth
  const [across, down] = [Math.round(w * sharp), Math.round(h * sharp)];
  if (canvas.width !== across || canvas.height !== down) Object.assign(canvas, { width: across, height: down });
  c = canvas.getContext('2d');
  c.setTransform(sharp, 0, 0, sharp, 0, 0);
  [width, height] = [w, h];
  if (curtain === undefined) curtain = createCurtain();
};

// The key. First a picture with a see-through background, 1.24 units wide around its own middle. The 3D key takes over once it is
// ready, unless this computer is too slow for it.
const key = new Image();
key.src = '/key.webp';

function drawPicture(light) {
  if (!key.complete || !key.naturalWidth) return; // still loading: the next frame tries again
  c.globalAlpha = light;
  c.drawImage(key, -0.62, -0.31, 1.24, 0.62);
}

// The shadow that the key casts on the wall behind it, down and to the right, because the lamp is up on the left.
// It is drawn small and then stretched, so the wide blur costs next to nothing.
const SMALL = 200;
const dark = document.createElement('canvas');
dark.width = dark.height = SMALL;
const d = dark.getContext('2d');
function drawShadow(light, mouse, drawShape) {
  const layer = (blur, strength, right, down) => {
    d.setTransform(1, 0, 0, 1, 0, 0);
    d.clearRect(0, 0, SMALL, SMALL);
    Object.assign(d, { shadowColor: '#000', shadowBlur: blur, shadowOffsetX: SMALL * 2 }); // the key itself lands outside, and only its shadow inside
    d.translate(SMALL / 2 - SMALL * 2, SMALL / 2);
    d.scale(SMALL / 2 / ROOM, SMALL / 2 / ROOM);
    drawShape(d);
    c.globalAlpha = light * strength;
    c.drawImage(dark, right - mouse.x * 0.03 - ROOM, down - mouse.y * 0.03 - ROOM, ROOM * 2, ROOM * 2);
  };
  layer(16, 0.75, 0.075, 0.105); // wide and soft
  layer(5, 0.7, 0.032, 0.046); // closer and darker
}
const ROOM = 0.8; // from the middle of the small canvas to its edge

const HALF = REACH * (1.24 / 14.4); // the picture is 14.4 of the 3D key's units wide
const YAW = -0.42;
const PITCH = 0.2;
let solid = null;
let ready = 0; // 0 while there is only the picture, 1 once the 3D key has fully taken over
let asked = false;
async function loadSolid(size) {
  asked = true;
  if (navigator.connection?.saveData) return;
  const made = await createKey().catch(() => null);
  if (!made) return;
  const pose = { roll: 0.87, yaw: YAW, pitch: PITCH, side: size * HALF * 2 * sharp };
  // Less detail on slow computers. If even that is too slow, twice, the picture stays.
  if (made.time(pose) > 11) made.detail = 0.7;
  if (made.detail < 1 && made.time(pose) > 20) {
    await new Promise((done) => setTimeout(done, 2500)); // it may only have been busy
    if (made.time(pose) > 20) return;
  }
  solid = made;
}

export function drawVeil(time, place, speed, mouse) {
  if (!c) return;
  c.globalAlpha = 1;
  c.clearRect(0, 0, width, height);
  const table = width < 960 ? TALL : WIDE;
  const scene = Math.min(Math.floor(place), table.length - 2);
  const [x, y, scale, turn, light, aside] = table[scene].map((value, i) => mix(value, table[scene + 1][i], place - scene));
  const size = Math.min(width * (width < 960 ? 0.72 : 0.42), height * 0.72) * scale;

  if (!asked && size > 0) setTimeout(loadSolid, 0, size);
  const has3d = solid && !solid.lost;
  ready = has3d ? Math.min(1, ready + 0.04) : 0;
  const placeKey = () => {
    c.translate(x * width + mouse.x * 14, y * height + mouse.y * 10 + Math.sin(time * 0.7) * 5);
    c.scale(size, size);
  };
  const roll = turn + Math.sin(time * 0.4) * 0.012;
  c.save();
  placeKey();
  if (has3d) {
    // It turns to face the pointer, by 12 degrees at most, and drifts a little on its own.
    solid.draw({ roll: -roll, yaw: YAW + mouse.x * 0.42 + Math.sin(time * 0.5) * 0.03, pitch: PITCH + mouse.y * 0.4 + Math.sin(time * 0.37) * 0.025, side: size * HALF * 2 * sharp });
    drawShadow(light, mouse, (to) => to.drawImage(solid.canvas, -HALF, -HALF, HALF * 2, HALF * 2));
  } else if (key.naturalWidth) {
    drawShadow(light, mouse, (to) => {
      to.rotate(roll + mouse.x * 0.08);
      to.drawImage(key, -0.62, -0.31, 1.24, 0.62);
    });
  }
  if (ready < 1) {
    c.save();
    c.rotate(roll + mouse.x * 0.08);
    drawPicture(light * (1 - ready));
    c.restore();
  }
  if (has3d) {
    c.globalAlpha = light * ready;
    c.drawImage(solid.canvas, -HALF, -HALF, HALF * 2, HALF * 2);
  }
  c.restore();

  // The veil. Drawn aside, it is gathered to the left like a curtain.
  const sway = 0.5 + Math.min(speed, 2.5) * 1.6;
  c.globalAlpha = 1;
  if (curtain && !curtain.lost) {
    curtain.draw({ width, height, across: c.canvas.width, down: c.canvas.height, aside, time, sway });
    c.drawImage(curtain.canvas, 0, 0, width, height);
  } else drawPlainCloth(time, aside, sway);

  // While it is covered, the key still shows faintly through the cloth.
  const covered = 1 - smooth(clamp(aside * 2.2, 0, 1));
  if (covered > 0.01) {
    c.save();
    placeKey();
    c.rotate(roll);
    drawPicture(covered * 0.3);
    c.restore();
  }
  c.globalAlpha = 1;
}

// For the few browsers without WebGL: the same curtain in narrow strips.
const ROWS = 16;
const STRIPS = 120;
function drawPlainCloth(time, aside, sway) {
  const edge = [];
  for (let i = 0; i <= STRIPS; i++) {
    const u = i / STRIPS;
    const pull = smooth(clamp(aside * 1.35 - (1 - u) * 0.35, 0, 1)); // the free edge goes first
    const line = [];
    for (let j = 0; j <= ROWS; j++) {
      const v = j / ROWS;
      const wave = (Math.sin(u * 23 + v * 2.2 + time * 0.55) + Math.sin(u * 9 - v * 3 + time * 0.38)) * (0.25 + v) * sway * 5;
      const open = (u * 1.14 - 0.07) * width;
      const gathered = (u * 1.05 - 0.05) * width * (0.075 + 0.5 * (1 - v) ** 2.7 + 0.05 * v ** 3);
      const breeze = v ** 2.2 * (0.62 + 0.24 * Math.sin(time * 0.43)) * (0.45 + 0.55 * u + 0.25 * Math.sin(u * 5.2 + v * 1.8 - time * 1.1)) * (Math.min(width, 1700) * 0.024 + 13); // from the left, as in curtain.js
      line.push(mix(open, gathered, pull) + wave * mix(1, 0.4, pull) + breeze);
    }
    edge.push(line);
  }
  const drop = height / ROWS;
  const trace = (line, back) => {
    for (let n = 0; n <= ROWS; n++) {
      const j = back ? ROWS - n : n;
      const px = line[j];
      const py = j * drop;
      if (n === 0 && !back) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
  };
  for (let i = 0; i < STRIPS; i++) {
    const u = i / STRIPS;
    const fold = 0.5 + 0.5 * Math.sin(u * 52 + Math.sin(u * 13 + time * 0.25) * 1.4);
    const shade = 0.08 + 0.92 * fold ** 2.2;
    const hem = smooth(clamp((u - 0.9) / 0.1, 0, 1)) * aside; // the paler edge
    const red = mix(mix(24, 176, shade), 214, hem * 0.75);
    const green = mix(mix(23, 164, shade), 202, hem * 0.75);
    const blue = mix(mix(21, 141, shade), 172, hem * 0.75);
    c.globalAlpha = mix(0.97, 0.9, aside);
    c.fillStyle = c.strokeStyle = `rgb(${red | 0},${green | 0},${blue | 0})`;
    c.lineWidth = 1;
    c.beginPath();
    trace(edge[i], false);
    trace(edge[i + 1], true);
    c.closePath();
    c.fill();
    c.globalAlpha *= 0.6;
    c.stroke(); // closes the hairline gap between strips
  }
}
