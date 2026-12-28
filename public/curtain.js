// The linen curtain on the landing page, drawn by the graphics card. The cloth is a fine mesh that hangs from the top edge.
// For every pixel, the shape of the folds at that point decides how much light it catches, so there are no strips or steps.
// The caller copies `curtain.canvas` onto its own picture. Without WebGL, createCurtain returns null.
const COLUMNS = 220;
const ROWS = 48;
const SHADOW = 1.12; // the mesh goes on past the free edge (1), to carry the soft shadow that the curtain casts behind it

// A light breeze from the left. It rises and falls but never stops or turns round, and its ripples travel the way it blows.
const BREEZE = `
float gust() { return .62 + .24 * sin(time * .43) + .12 * sin(time * .71 + 1.3); }
float ripple(float u, float v) { return .3 * sin(u * 5.2 + v * 1.8 - time * 1.1) + .1 * sin(u * 9.7 + v * 2.6 - time * 1.7); }`;

const VERTEX = `#version 300 es
precision highp float;
in vec2 at; // across the cloth, and down it
uniform vec2 size; uniform float aside, time, sway;${BREEZE}
out vec2 cloth; out float spread;
float ease(float t) { t = clamp(t, 0., 1.); return t * t * (3. - 2. * t); }
float across(float u, float v) {
  float pull = ease(aside * 1.35 - (1. - u) * .35); // the free edge goes first
  float open = (u * 1.14 - .07) * size.x;
  float gathered = (u * 1.05 - .05) * size.x * (.075 + .5 * pow(1. - v, 2.7) + .05 * v * v * v);
  // It hangs from the top, so the lower it is, the further it swings.
  float swing = (sin(u * 6. + v * 1.1 + time * .5) + .6 * sin(u * 3.4 - v * 1.4 + time * .33)) * (.05 + v * v) * sway * 6.;
  float blown = pow(v, 2.2) * gust() * (.45 + .55 * u + ripple(u, v) * mix(1., .6, pull)) * (min(size.x, 1700.) * .024 + 13.);
  return mix(open, gathered, pull) + swing * mix(1., .45, pull) + blown;
}
void main() {
  float u = min(at.x, 1.), beyond = max(at.x - 1., 0.) / ${(SHADOW - 1).toFixed(2)};
  float x = across(u, at.y);
  spread = max((across(u + .002, at.y) - across(u - .002, at.y)) / .004, 1.); // pixels per whole width of cloth
  cloth = at;
  float lift = pow(at.y, 6.) * u * u * gust() * (.7 + ripple(u, 1.)) * .026 * aside; // the loose corner is the lightest part
  gl_Position = vec4((x + beyond * 90.) / size.x * 2. - 1., 1. - (at.y - lift) * 2., 0., 1.);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 cloth; in float spread;
uniform vec2 size; uniform float aside, time, pleats, density;${BREEZE}
uniform sampler2D linen;
out vec4 color;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float soft(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float round_(float turn) { float h = .5 - .5 * cos(6.28318 * turn); return h * (1.22 - .22 * h); } // a round crest, a little broader than the valley
// How far the cloth stands out towards you, from 0 to about 1.
float relief(float u, float v, float merge) {
  float uneven = (soft(vec2(u * pleats * .55, 3.)) - .5) * 1.5;
  float lean = (soft(vec2(u * pleats * .4 + 9., v * .75 + time * .03)) - .5) * (.12 + v) * .75;
  lean -= v * v * gust() * (.22 + .9 * ripple(u, v)); // the folds lean with the breeze
  float turn = u * pleats + uneven + lean;
  float full = mix(.62, 1., soft(vec2(turn * .8 + 4., v * .9)));
  float one = round_(turn) * full;
  float two = round_(turn * .5 + .2) * .72 + one * .28; // folds tuck into each other as the curtain is gathered
  float small = (soft(vec2(turn * 2.3 + v * .5, v * 1.1 + 5.)) - .5) * .22;
  float drag = (soft(vec2(turn * 1.3 - v * 2.2, v * 3.2)) - .5) * .05;
  return mix(one, two, merge) + small + drag;
}
void main() {
  float u = cloth.x, v = cloth.y;
  float past = (u - 1.) * (90. / ${(SHADOW - 1).toFixed(2)}); // pixels beyond the free edge
  if (past > .75) {
    float fade = clamp(1. - past / 90., 0., 1.);
    color = vec4(0., 0., 0., .38 * fade * fade * aside);
    return;
  }
  float pitch = spread / pleats; // how wide one fold is on the screen
  float merge = 1. - smoothstep(16., 58., pitch);
  float step_ = .035 / pleats;
  float here = relief(u, v, merge);
  float right = relief(u + step_, v, merge), left = relief(u - step_, v, merge);
  float below = relief(u, v + .006, merge);
  float steep = mix(.8, 1.05, merge) * smoothstep(2., 16., pitch);
  vec3 n = normalize(vec3(-(right - left) / .07 * steep, (below - here) / .006 * .07, 1.));

  // One large, soft light high on the left, and a little that bounces back from the right.
  float light = dot(n, normalize(vec3(-.62, .30, .72)));
  float lit = pow(clamp(light * .5 + .5, 0., 1.), 3.);
  float bounce = max(dot(n, normalize(vec3(.85, -.1, .4))), 0.);
  float hollow = mix(.30, 1., smoothstep(-.1, 1.05, here)); // less light reaches the bottom of a fold
  float behind = relief(u - .20 / pleats, v, merge); // the fold beside it, on the side the light comes from
  float shade = 1. - .42 * smoothstep(.05, .65, behind - here);

  // The weave belongs to the cloth, so it moves with it and tightens where the cloth turns away.
  vec2 thread = vec2(u * density, v * size.y) / 512.;
  float weave = texture(linen, thread).r - .5;
  float slub = texture(linen, thread * vec2(.71, .63) + .4).g - .5;
  float bloom = .84 + .16 * soft(vec2(u * 2.3 + 2., v * 1.7)); // the light itself isn't perfectly even
  float falloff = mix(1., .72, smoothstep(.35, 1.05, v)) * mix(.74, 1., smoothstep(-.02, .16, v)) * bloom;

  vec3 deep = vec3(.0068, .0062, .0052), body = vec3(.265, .245, .200), warm = vec3(.98, .93, .81); // linear light
  float amount = lit * hollow * shade * falloff;
  vec3 c = mix(deep, body, amount * (1.45 - .45 * amount));
  c += warm * pow(amount, 3.2) * .62; // the crest of a fold catching the light
  c += body * bounce * hollow * .16;
  c *= 1. + weave * .36 + slub * .20;

  // The free edge: a narrow turned hem that catches a little light when the curtain is drawn aside.
  float inside = (1. - u) * spread;
  float hem = 1. - smoothstep(7., 12., inside);
  c = mix(c, c * 1.25 + vec3(.10, .088, .062) * falloff, hem * aside * .85);
  c *= 1. - .35 * aside * (1. - smoothstep(0., 2.2, abs(inside - 11.)));
  c = mix(12.92 * c, 1.055 * pow(max(c, .00001), vec3(1. / 2.4)) - .055, step(.0031308, c));
  c += (hash(gl_FragCoord.xy + .5) - .5) / 255.; // too fine to see, but it stops dark shades from forming bands
  float cover = clamp(inside + .75, 0., 1.) * clamp((1. - v) * size.y + .75, 0., 1.); // both edges are smooth
  color = vec4(c * cover, cover);
}`;

// A square of linen that repeats without a seam. Its threads are uneven in width and tone, and there is no regular grid,
// because a regular one shows up as squares on a screen. Red: fine threads. Green: the odd thicker one.
function weaveLinen() {
  const side = 512;
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Smooth ups and downs around a loop, `points` of them.
  const loop = (points) => {
    const dots = Array.from({ length: points }, random);
    return Float32Array.from({ length: side }, (_, i) => {
      const at = (i / side) * points;
      const n = Math.floor(at);
      const f = at - n;
      const s = f * f * (3 - 2 * f);
      return dots[n] * (1 - s) + dots[(n + 1) % points] * s - 0.5;
    });
  };
  const threads = () => ({ fine: loop(200), mid: loop(83), wide: loop(31), lengths: Array.from({ length: 24 }, () => loop(5 + Math.floor(random() * 6))) });
  const [warp, weft] = [threads(), threads()];
  const strand = (t, across, along) => {
    const g = (across / side) * 24; // neighbouring threads fade in and out at different places
    const n = Math.floor(g);
    const change = t.lengths[n][along] * (1 - (g - n)) + t.lengths[(n + 1) % 24][along] * (g - n);
    return [t.fine[across] * (0.75 + change) + t.mid[across] * 0.55, t.wide[across] * (0.6 + change * 1.4)];
  };
  const data = new Uint8Array(side * side * 4);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const [a, b] = strand(warp, x, y);
      const [d, e] = strand(weft, y, x);
      const at = (y * side + x) * 4;
      data[at] = 255 * Math.min(1, Math.max(0, 0.5 + a * 0.5 + d * 0.5));
      data[at + 1] = 255 * Math.min(1, Math.max(0, 0.5 + b * 0.5 + e * 0.6));
      data[at + 3] = 255;
    }
  }
  return { side, data };
}

export function createCurtain() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const shader = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  const points = [];
  const across = [...Array.from({ length: COLUMNS + 1 }, (_, i) => i / COLUMNS), SHADOW];
  for (let j = 0; j <= ROWS; j++) for (const u of across) points.push(u, j / ROWS);
  const corners = [];
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < across.length - 1; i++) {
      const a = j * across.length + i;
      const b = a + across.length;
      corners.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(corners), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, 'at');
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);

  const { side, data } = weaveLinen();
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, side, side, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const sharper = gl.getExtension('EXT_texture_filter_anisotropic');
  if (sharper) gl.texParameterf(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  gl.clearColor(0, 0, 0, 0);

  const place = Object.fromEntries(['size', 'aside', 'time', 'sway', 'pleats', 'density'].map((name) => [name, gl.getUniformLocation(program, name)]));
  const curtain = {
    canvas,
    lost: false,
    draw({ width, height, across: w, down: h, aside, time, sway }) {
      if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(place.size, width, height);
      gl.uniform1f(place.aside, aside);
      gl.uniform1f(place.time, time);
      gl.uniform1f(place.sway, sway);
      gl.uniform1f(place.pleats, Math.min(17, Math.max(6, width / 98)));
      gl.uniform1f(place.density, width * 1.14);
      gl.drawElements(gl.TRIANGLES, corners.length, gl.UNSIGNED_SHORT, 0);
    },
  };
  canvas.addEventListener('webglcontextlost', () => (curtain.lost = true));
  return curtain;
}
