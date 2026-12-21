/**
 * The purple gradient, and how it leaves: a mesh gradient after Taste's own shader fill
 * (ui/js/frame/shaders.js), cut into a halftone that shrinks away from the comment's pin.
 */
const VERT = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }';
const FRAG = `precision highp float;
uniform vec2 uRes; uniform float uTime; uniform float uGone; uniform vec2 uFrom; uniform float uCell;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y); }
float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.02; a *= .5; } return v; }
vec3 pick(int i){ if (i == 0) return vec3(.40, .49, .92); if (i == 1) return vec3(.46, .29, .64);
  if (i == 2) return vec3(.94, .58, .98); if (i == 3) return vec3(.55, .36, .96); return vec3(.96, .34, .42); }
void main(){
  vec2 px = gl_FragCoord.xy; float asp = uRes.x / uRes.y; float t = uTime * .55;
  vec2 cell = (floor(px / uCell) + .5) * uCell;
  float far = distance(cell, uFrom) / length(uRes);
  float left = clamp((far + noise(cell / uCell * .16) * .22 - uGone * 1.55 + .28) / .28, 0., 1.);
  float r = left * uCell * .74; float alpha = left >= 1. ? 1. : 1. - smoothstep(r - 1., r, distance(px, cell));
  if (alpha <= 0.) { gl_FragColor = vec4(0.); return; }
  vec2 p = px / uRes; p.x *= asp;
  p += .3 * (vec2(fbm(p * 1.4 + t * .08), fbm(p * 1.4 - t * .08 + 4.)) - .5);
  vec3 col = vec3(0.); float sum = 0.;
  for (int i = 0; i < 5; i++) { float f = float(i);
    vec2 c = vec2(.5 + .42 * sin(t * .35 + f * 2.1), .5 + .42 * cos(t * .27 + f * 1.7)); c.x *= asp;
    float d = distance(p, c); float w = pow(1. / (d * d + .04), 1.5) * (i == 4 ? .3 : 1.); col += pick(i) * w; sum += w; }
  gl_FragColor = vec4(col / sum, 1.) * alpha;
}`;

export interface Gradient {
  /** 0 is the whole gradient, 1 is none of it. `from` is where it starts to go, in 0..1 of the canvas. */
  draw(time: number, gone: number, from: [number, number]): void;
  resize(): void;
}

/** Returns null where WebGL is missing; the CSS gradient under the canvas takes over. */
export function createGradient(canvas: HTMLCanvasElement): Gradient | null {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, 'a');
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'a'), 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const [res, time, gone, from, cell] = ['uRes', 'uTime', 'uGone', 'uFrom', 'uCell'].map(at);

  const resize = () => {
    canvas.width = Math.max(1, canvas.offsetWidth);
    canvas.height = Math.max(1, canvas.offsetHeight);
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  resize();
  return {
    resize,
    draw(t, g, [x, y]) {
      gl.uniform2f(res, canvas.width, canvas.height);
      gl.uniform1f(time, t);
      gl.uniform1f(gone, g);
      gl.uniform2f(from, x * canvas.width, (1 - y) * canvas.height);
      gl.uniform1f(cell, 13);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
