// The 3D key on the landing page, drawn by the graphics card. Its shape comes from key.bin, which src/key-shape.js makes.
// Pits, flaking, patina and rust are worked out for every pixel. The caller copies `canvas` onto its own picture.
const { sqrt, floor, sin, cos } = Math;
const SIDE = 64;
export const REACH = 6.8; // from the middle of the picture to its edge, in the key's own units

const pause = () => new Promise((done) => setTimeout(done));

// A block of noise that repeats: two sets of soft patches, and pits. Made in short turns, so the page stays quick.
async function makeNoise() {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const soft = () => {
    const sum = new Float32Array(SIDE ** 3);
    for (const [cells, weight] of [[4, 0.5], [8, 0.27], [16, 0.15], [32, 0.08]]) {
      const grid = Float32Array.from({ length: cells ** 3 }, random);
      const steps = Array.from({ length: SIDE }, (_, i) => {
        const at = (i / SIDE) * cells;
        const t = at - floor(at);
        return [floor(at), (floor(at) + 1) % cells, t * t * (3 - 2 * t)];
      });
      let o = 0;
      for (const [k0, k1, c] of steps) for (const [j0, j1, b] of steps) {
        const [p, q, r, s] = [cells * (j0 + cells * k0), cells * (j1 + cells * k0), cells * (j0 + cells * k1), cells * (j1 + cells * k1)];
        const [wp, wq, wr, ws] = [(1 - b) * (1 - c), b * (1 - c), (1 - b) * c, b * c];
        for (const [i0, i1, a] of steps) {
          const from = grid[p + i0] * wp + grid[q + i0] * wq + grid[r + i0] * wr + grid[s + i0] * ws;
          const to = grid[p + i1] * wp + grid[q + i1] * wq + grid[r + i1] * wr + grid[s + i1] * ws;
          sum[o++] += (from + (to - from) * a) * weight;
        }
      }
    }
    return sum;
  };
  const first = soft();
  await pause();
  const second = soft();
  await pause();
  const CELLS = 9;
  const pits = Array.from({ length: CELLS ** 3 }, () => [random(), random(), random(), 1 / (0.45 + random() * 0.75) ** 2]);
  const out = new Uint8ClampedArray(SIDE ** 3 * 4);
  for (let k = 0, o = 0; k < SIDE; k++) {
    for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++, o++) {
      const [x, y, z] = [(i / SIDE) * CELLS, (j / SIDE) * CELLS, (k / SIDE) * CELLS];
      const [x0, y0, z0] = [floor(x), floor(y), floor(z)];
      let near = 1;
      for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) {
        const pit = pits[((x0 + a + CELLS) % CELLS) + CELLS * (((y0 + b + CELLS) % CELLS) + CELLS * ((z0 + c + CELLS) % CELLS))];
        const [dx, dy, dz] = [x0 + a + pit[0] - x, y0 + b + pit[1] - y, z0 + c + pit[2] - z];
        near = Math.min(near, (dx * dx + dy * dy + dz * dz) * pit[3]);
      }
      out[o * 4] = (first[o] * 2 - 0.5) * 255;
      out[o * 4 + 1] = (second[o] * 2 - 0.5) * 255;
      out[o * 4 + 2] = sqrt(near) * 255;
      out[o * 4 + 3] = 255;
    }
    if (k % 8 === 7) await pause();
  }
  return new Uint8Array(out.buffer);
}

// The file holds steps from one point to the next, low bytes apart from high bytes.
function unpack(buffer) {
  const [points, corners] = new Uint32Array(buffer, 0, 2);
  let at = 8;
  const column = (count, put) => {
    const low = new Uint8Array(buffer, at, count);
    const high = new Uint8Array(buffer, at + count, count);
    at += count * 2;
    for (let i = 0, value = 0; i < count; i++) put(i, (value = (value + low[i] + high[i] * 256) & 65535));
  };
  const shape = new ArrayBuffer(points * 12); // place: 3 of 16 bits. Then shade, edge, facing: 5 of 8 bits, and one spare
  const wide = new Int16Array(shape);
  const small = new Uint8Array(shape);
  for (const n of [0, 1, 2]) column(points, (i, v) => (wide[i * 6 + n] = v));
  for (const n of [8, 9, 10, 6, 7]) column(points, (i, v) => (small[i * 12 + n] = v));
  const index = new Uint16Array(corners);
  for (const n of [0, 1, 2]) column(corners / 3, (i, v) => (index[i * 3 + n] = v));
  return { shape, index };
}

const VERT = `#version 300 es
layout(location=0) in vec3 place; layout(location=1) in vec3 normal; layout(location=2) in vec2 more;
uniform mat3 turn; uniform vec2 view; // zoom, distance
out vec3 vPlace, vNormal, vWorld; out vec2 vMore;
void main(){ vPlace=place*6.; vNormal=normal; vMore=vec2(more.x,more.y*2.5-1.); vec3 w=turn*vPlace; vWorld=w; float d=view.y-w.z; gl_Position=vec4(w.xy*view.x,(d-view.y)*.1*d,d); }`;
const FRAG = `#version 300 es
precision highp float; precision highp sampler3D;
in vec3 vPlace, vNormal, vWorld; in vec2 vMore; out vec4 color;
uniform mat3 turn; uniform vec2 view; uniform sampler3D noise;
float height(vec3 p){
  vec4 a=texture(noise,p*.19), b=texture(noise,p*.47+.37), c=texture(noise,p*1.15+.6);
  float pits=(smoothstep(.05,.6,b.b)-1.)*smoothstep(.36,.58,b.g);     // hollows eaten into the iron
  float fine=(smoothstep(.0,.6,c.b)-1.)*smoothstep(.42,.6,a.g);
  float scale=smoothstep(.47,.53,a.r*.7+b.r*.3)+.6*smoothstep(.55,.60,a.g*.6+b.r*.4); // flaking layers with a raised edge
  return pits*.050+fine*.014+scale*.022+(b.r-.5)*.045+(c.r-.5)*.022+(texture(noise,p*2.6).g-.5)*.008;
}
float soft(float c,float at,float r){ return smoothstep(at-r,at+r,c); }
// The room: a large lamp up on the left, a narrow one behind on the right, and a faint warm floor
vec3 room(vec3 d,float r){
  vec3 c=mix(vec3(.012,.011,.008),vec3(.074,.067,.052),d.y*.5+.5);
  float k=.05+r*.75;
  c+=vec3(1.,.985,.94)*3.4*soft(dot(d,normalize(vec3(-.55,.72,.62))),.86,k)/(1.+r*5.);
  c+=vec3(.98,.90,.74)*2.3*soft(dot(d,normalize(vec3(.93,.12,-.28))),.88,k)/(1.+r*4.);
  c+=vec3(1.,.93,.80)*.7*soft(dot(d,normalize(vec3(.25,-.9,.45))),.90,k)/(1.+r*4.);
  return c;
}
float ggx(float nh,float a){ float d=nh*nh*(a*a-1.)+1.; return a*a/(3.1416*d*d); }
void main(){
  vec3 p=vPlace, n=normalize(vNormal); const float e=.014; float h=height(p);
  vec3 g=vec3(height(p+vec3(e,0,0)),height(p+vec3(0,e,0)),height(p+vec3(0,0,e))); g=(g-h)/e;
  n=normalize(n-.95*(g-dot(g,n)*n));
  vec4 a=texture(noise,p*.17), b=texture(noise,p*.43+.37), broad=texture(noise,p*.075+.11);
  float hollow=smoothstep(-.012,-.050,h-.012), edge=clamp(vMore.y-.25,0.,1.), high=smoothstep(.012,.040,h);
  // Champagne metal, a dark bronze patina, and a few specks of rust
  float patina=smoothstep(.36,.62,broad.r*.45+a.g*.35+b.r*.20+hollow*.12-edge*.30-high*.10);
  float worn=clamp(smoothstep(.2,.85,edge+(b.r-.5)*.9)+high*.45*smoothstep(.45,.62,a.r),0.,1.)*(1.-hollow);
  float rust=smoothstep(.69,.75,broad.g*.22+b.g*.78)*(1.-worn);
  vec3 iron=mix(vec3(.235,.200,.138),vec3(.88,.79,.60),worn);
  vec3 bronze=mix(vec3(.105,.084,.052),vec3(.50,.415,.265),smoothstep(.32,.70,b.r*.55+a.r*.45));
  vec3 base=mix(iron,bronze,patina*.80); base=mix(base,vec3(.17,.070,.032)*(.6+b.r),rust*.22);
  base*=mix(1.,.30,hollow);
  float metal=mix(.96,.62,max(patina,rust)), rough=clamp(mix(.34,.50,patina)+rust*.2+hollow*.22-worn*.08+(b.g-.5)*.35,.20,.92);
  float shade=vMore.x*vMore.x*mix(1.,.55,hollow);
  vec3 N=normalize(turn*n), V=normalize(vec3(0,0,view.y)-vWorld), R=reflect(-V,N); float nv=max(dot(N,V),.03);
  vec3 F0=mix(vec3(.04),base,metal), F=F0+(max(vec3(1.-rough),F0)-F0)*pow(1.-nv,5.);
  vec3 c=room(N,1.15)*.72*base*(1.-metal*.75)*shade + room(R,rough)*F*mix(shade,1.,.15)*(1.-.35*rough)*1.5;
  vec3 L=normalize(vec3(-.55,.72,.62)), H=normalize(L+V); float nl=max(dot(N,L),0.);
  c+=nl*vec3(1.,.985,.94)*(base*(1.-metal*.7)*.60+F*ggx(max(dot(N,H),0.),rough*rough)*.42)*mix(shade,1.,.3);
  L=normalize(vec3(.93,.12,-.28)); H=normalize(L+V); nl=max(dot(N,L),0.);
  c+=nl*vec3(1.,.90,.70)*(base*.22+F*ggx(max(dot(N,H),0.),rough*rough)*.30)*shade;
  c*=1.55; c=mix(c,c*c*1.6,.30); c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);
  color=vec4(pow(clamp(c,0.,1.),vec3(1./2.2)),1.);
}`;

export async function createKey() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const [file, noise] = await Promise.all([fetch('/key.bin').then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('No key')))), makeNoise()]);
  const { shape, index } = unpack(file);

  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, shape, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  [[3, gl.SHORT, 0], [3, gl.BYTE, 8], [2, gl.UNSIGNED_BYTE, 6]].forEach(([size, type, from], i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, type, true, 12, from);
  });
  gl.bindTexture(gl.TEXTURE_3D, gl.createTexture());
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, SIDE, SIDE, SIDE, 0, gl.RGBA, gl.UNSIGNED_BYTE, noise);
  gl.generateMipmap(gl.TEXTURE_3D);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);
  const [turn, view] = ['turn', 'view'].map((name) => gl.getUniformLocation(program, name));

  const key = {
    canvas,
    lost: false,
    detail: 1, // less than 1 on slow computers
    // roll: how it lies on the screen. yaw and pitch: how it is turned to the side, and up or down. side: pixels of the square picture
    draw({ roll, yaw, pitch, side }) {
      const pixels = Math.max(64, Math.min(1400, Math.round((side * key.detail) / 32) * 32));
      if (canvas.width !== pixels) Object.assign(canvas, { width: pixels, height: pixels });
      gl.viewport(0, 0, pixels, pixels);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const [cr, sr, cy, sy, cp, sp] = [cos(roll), sin(roll), cos(yaw), sin(yaw), cos(pitch), sin(pitch)];
      const tilt = [cy, sp * sy, -cp * sy, 0, cp, sp, sy, -sp * cy, cp * cy];
      gl.uniformMatrix3fv(turn, false, [
        ...[0, 1, 2].map((r) => tilt[r] * cr + tilt[3 + r] * sr),
        ...[0, 1, 2].map((r) => tilt[3 + r] * cr - tilt[r] * sr),
        ...tilt.slice(6),
      ]);
      gl.uniform2f(view, 22 / REACH, 22);
      gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0);
    },
    // How long one drawing takes at best, in milliseconds. Reading a pixel back makes the browser wait until it is done.
    time(pose) {
      const pixel = new Uint8Array(4);
      const wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      key.draw(pose);
      wait();
      return Math.min(...[1, 2, 3, 4].map(() => {
        const start = performance.now();
        key.draw(pose);
        wait();
        return performance.now() - start;
      }));
    },
  };
  canvas.addEventListener('webglcontextlost', () => (key.lost = true));
  return key;
}
