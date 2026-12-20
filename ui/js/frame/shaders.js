/**
 * Shader fills: an element with `data-shader` gets a moving (or still)
 * picture drawn behind its content, as Paper's shader layers are.
 *
 *   <div data-shader="mesh-gradient" data-colors="#0b1e3f,#3b82f6,#a5b4fc"
 *        data-speed="0.3" data-scale="1" data-amount="0.5">…</div>
 *
 * Shaders: mesh-gradient, grain-gradient, waves, swirl, dot-grid, dithering,
 * aurora. One WebGL context per document draws every element in turn and
 * copies the picture into a 2D canvas inside it, so many shaders cost one
 * context; when nothing moves, the context is let go. Shaders hold still on
 * the canvas until motion is played, and under reduced motion.
 */
(() => {
  if (window.__tasteShaders) return;

  const HEAD = `precision highp float;
uniform vec2 uRes; uniform float uTime; uniform vec3 uC[6]; uniform float uN; uniform float uScale; uniform float uAmount;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y); }
float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.02; a *= .5; } return v; }
vec3 pal(float t){ t = clamp(t, 0., 1.) * (uN - 1.); vec3 c = uC[0];
  for (int i = 1; i < 6; i++) { if (float(i) >= uN) break; c = mix(c, uC[i], smoothstep(0., 1., clamp(t - float(i - 1), 0., 1.))); } return c; }
`;

  const BODY = {
    'mesh-gradient': `void main(){ vec2 uv = gl_FragCoord.xy / uRes; float asp = uRes.x / uRes.y; vec2 p = uv; p.x *= asp; float t = uTime;
  p += uAmount * .35 * (vec2(fbm(p * 1.4 * uScale + t * .08), fbm(p * 1.4 * uScale - t * .08 + 4.)) - .5);
  vec3 col = vec3(0.); float ws = 0.;
  for (int i = 0; i < 6; i++) { if (float(i) >= uN) break; float fi = float(i);
    vec2 c = vec2(.5 + .38 * sin(t * .35 + fi * 2.1), .5 + .38 * cos(t * .27 + fi * 1.7)); c.x *= asp;
    float d = distance(p, c); float w = pow(1. / (d * d + .03), 1.6); col += uC[i] * w; ws += w; }
  gl_FragColor = vec4(col / ws, 1.); }`,
    'grain-gradient': `void main(){ vec2 uv = gl_FragCoord.xy / uRes; float t = uTime;
  float g = uv.y + (fbm(uv * 2.5 * uScale + vec2(t * .05, -t * .03)) - .5) * (.3 + uAmount * .6);
  vec3 col = pal(g); col += (hash(gl_FragCoord.xy + fract(t) * 91.) - .5) * (.06 + uAmount * .22);
  gl_FragColor = vec4(col, 1.); }`,
    waves: `void main(){ vec2 uv = gl_FragCoord.xy / uRes; float t = uTime;
  float k = uv.y * uScale * 1.5 + sin(uv.x * 6.2832 * uScale + t) * uAmount * .3 + sin(uv.x * 2.1 - t * .6) * .06;
  float f = .5 + .5 * sin(k * 6.2832); gl_FragColor = vec4(pal(f), 1.); }`,
    swirl: `void main(){ vec2 uv = gl_FragCoord.xy / uRes; vec2 p = uv - .5; p.x *= uRes.x / uRes.y; float t = uTime;
  float r = length(p); float a = atan(p.y, p.x);
  float s = a / 6.2832 + r * uScale * (.5 + uAmount * 1.5) - t * .08 + fbm(p * 3.) * .15;
  gl_FragColor = vec4(pal(.5 + .5 * sin(s * 6.2832)), 1.); }`,
    'dot-grid': `void main(){ float cell = max(5., 18. / uScale); vec2 px = gl_FragCoord.xy; vec2 id = floor(px / cell); vec2 g = mod(px, cell) - cell * .5;
  float n = noise(id * .12 + uTime * .25); float rad = cell * .5 * mix(.42, .15 + .8 * n, uAmount);
  float d = smoothstep(rad, rad - 1.2, length(g)); vec3 fg = uN > 2. ? mix(uC[1], uC[2], n) : uN > 1. ? uC[1] : uC[0];
  gl_FragColor = vec4(mix(uC[0], fg, d), 1.); }`,
    dithering: `float b2(vec2 a){ a = floor(a); return fract(dot(a, vec2(.5, a.y * .75))); }
float b4(vec2 a){ return b2(.5 * a) * .25 + b2(a); }
void main(){ vec2 uv = gl_FragCoord.xy / uRes; float px = max(1., 3. / uScale); vec2 q = floor(gl_FragCoord.xy / px);
  float v = uv.y * .8 + (fbm(uv * 2.2 + uTime * .06) - .5) * (.4 + uAmount);
  float th = b4(q) - .5; vec3 a = uC[0]; vec3 b = uN > 1. ? uC[1] : uC[0];
  gl_FragColor = vec4(v + th * .9 > .5 ? b : a, 1.); }`,
    aurora: `void main(){ vec2 uv = gl_FragCoord.xy / uRes; float t = uTime; vec3 col = uC[0];
  for (int i = 1; i < 6; i++) { if (float(i) >= uN) break; float fi = float(i);
    float y = .55 + .18 * sin(uv.x * (2. + fi) * uScale + t * (.3 + fi * .1) + fi) + (fbm(vec2(uv.x * 3., t * .1 + fi)) - .5) * uAmount * .5;
    float band = exp(-pow((uv.y - y) * (7. - uAmount * 3.), 2.)); col = mix(col, uC[i], band * .85); }
  gl_FragColor = vec4(col, 1.); }`,
  };

  const hosts = new Map(); // element -> { canvas, ctx, key }
  let gl = null;
  let glc = null;
  const programs = {};
  let raf = 0;
  const t0 = performance.now();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const inFrame = window.parent !== window;

  const moving = () => !reduced.matches && (!inFrame || (window.__tasteLook && window.__tasteLook.moving()));
  const num = (el, k, d) => {
    const v = parseFloat(el.getAttribute(k));
    return Number.isFinite(v) ? v : d;
  };
  function rgb(c) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
    if (!m) return [0.5, 0.5, 0.5];
    const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  }
  const colorsOf = (el) => {
    const list = (el.getAttribute('data-colors') || '').split(',').map((c) => c.trim()).filter(Boolean).slice(0, 6);
    return list.length ? list : ['#0b1e3f', '#3b82f6', '#a5b4fc'];
  };

  function context() {
    if (gl && !gl.isContextLost()) return gl;
    glc = document.createElement('canvas');
    gl = glc.getContext('webgl', { premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: true });
    for (const k of Object.keys(programs)) delete programs[k];
    if (!gl) return null;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    return gl;
  }

  function program(name) {
    if (programs[name]) return programs[name];
    const make = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn('taste shader', name, gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, make(gl.VERTEX_SHADER, 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }'));
    gl.attachShader(p, make(gl.FRAGMENT_SHADER, HEAD + (BODY[name] || BODY['mesh-gradient'])));
    gl.linkProgram(p);
    const u = (k) => gl.getUniformLocation(p, k);
    programs[name] = { p, res: u('uRes'), time: u('uTime'), c: u('uC'), n: u('uN'), scale: u('uScale'), amount: u('uAmount'), at: gl.getAttribLocation(p, 'p') };
    return programs[name];
  }

  /** The 2D canvas inside a shader element, behind its content. */
  function paintFor(el) {
    let h = hosts.get(el);
    if (h && h.canvas.isConnected) return h;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('data-taste-paint', '');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none;border-radius:inherit;display:block';
    el.prepend(canvas);
    h = { canvas, ctx: canvas.getContext('2d') };
    hosts.set(el, h);
    resizer.observe(el);
    return h;
  }

  function draw(el, t) {
    const h = paintFor(el);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let w = Math.max(1, Math.round(el.clientWidth * dpr));
    let hgt = Math.max(1, Math.round(el.clientHeight * dpr));
    const cap = Math.sqrt(1600000 / (w * hgt));
    if (cap < 1) (w = Math.round(w * cap)), (hgt = Math.round(hgt * cap));
    if (h.canvas.width !== w || h.canvas.height !== hgt) (h.canvas.width = w), (h.canvas.height = hgt);
    const g = context();
    const colors = colorsOf(el);
    if (!g) {
      el.style.backgroundImage = `linear-gradient(135deg, ${colors.join(', ')})`;
      return;
    }
    glc.width = w;
    glc.height = hgt;
    g.viewport(0, 0, w, hgt);
    const pr = program(el.getAttribute('data-shader'));
    g.useProgram(pr.p);
    g.enableVertexAttribArray(pr.at);
    g.vertexAttribPointer(pr.at, 2, g.FLOAT, false, 0, 0);
    const flat = new Float32Array(18);
    colors.forEach((c, i) => flat.set(rgb(c), i * 3));
    g.uniform3fv(pr.c, flat);
    g.uniform1f(pr.n, colors.length);
    g.uniform2f(pr.res, w, hgt);
    g.uniform1f(pr.time, t * num(el, 'data-speed', 0.3) + num(el, 'data-seed', 0));
    g.uniform1f(pr.scale, Math.max(0.05, num(el, 'data-scale', 1)));
    g.uniform1f(pr.amount, Math.max(0, Math.min(1, num(el, 'data-amount', 0.5))));
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    h.ctx.clearRect(0, 0, w, hgt);
    h.ctx.drawImage(glc, 0, 0);
  }

  /** Draws every shader once; keeps drawing while motion plays, else lets the context go. */
  function frame() {
    raf = 0;
    const live = moving();
    const t = live ? (performance.now() - t0) / 1000 : 0;
    for (const el of hosts.keys()) {
      if (!el.isConnected || !el.hasAttribute('data-shader')) {
        hosts.get(el).canvas.remove();
        hosts.delete(el);
        resizer.unobserve(el);
      } else draw(el, t);
    }
    if (live && hosts.size) raf = requestAnimationFrame(frame);
    else if (gl) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      gl = null;
    }
  }
  const soon = () => raf || (raf = requestAnimationFrame(frame));

  function scan() {
    // The element holds its picture: positioned and its own stacking context, unless its styles say otherwise.
    if (!document.getElementById('taste-shader-css') && document.head) {
      const css = document.createElement('style');
      css.id = 'taste-shader-css';
      css.textContent = ':where([data-shader]){position:relative;isolation:isolate}';
      document.head.append(css);
    }
    for (const el of document.querySelectorAll('[data-shader]')) paintFor(el);
    soon();
  }

  const resizer = new ResizeObserver(soon);
  const watch = () => {
    new MutationObserver((list) => {
      if (list.some((m) => m.type === 'attributes' || [...m.addedNodes, ...m.removedNodes].some((n) => n.nodeType === 1 && !n.hasAttribute('data-taste-paint')))) scan();
    }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-shader', 'data-colors', 'data-speed', 'data-scale', 'data-amount', 'data-seed'] });
    scan();
  };
  addEventListener('taste-motion', soon);
  reduced.addEventListener?.('change', soon);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch);
  else watch();
  window.__tasteShaders = { redraw: soon, names: Object.keys(BODY) };
})();
