// WebGL drawing for M3G (see m3g.js). Everything is drawn to one off-screen canvas, which is then copied
// to the game's 2D canvas when the game calls Graphics3D.releaseTarget().

const VS = (o) => `
attribute vec3 aPos;
attribute vec4 aCol;
${o.lit ? 'attribute vec3 aNrm;' : ''}
${o.t0 ? 'attribute vec3 aT0; uniform mat4 uT0; varying vec3 vT0;' : ''}
${o.t1 ? 'attribute vec3 aT1; uniform mat4 uT1; varying vec3 vT1;' : ''}
uniform mat4 uMV, uP;
uniform float uAlpha;
varying vec4 vCol;
${o.two ? 'varying vec4 vBack;' : ''}
${o.fog ? 'varying float vFog; uniform vec3 uFog;' : ''}
${o.lit ? `uniform mat3 uN; uniform vec3 uAmb, uEmi, uSpec, uMA; uniform vec4 uMD; uniform float uShin, uTrack, uLocal;
${o.n ? `uniform vec4 uLP[${o.n}]; uniform vec3 uLC[${o.n}]; uniform vec4 uLD[${o.n}]; uniform vec4 uLA[${o.n}];` : ''}
vec4 light(vec3 n, vec3 e) {
  vec4 d = mix(uMD, aCol, uTrack);
  vec3 c = uEmi + mix(uMA, aCol.rgb, uTrack) * uAmb;
  ${o.n ? `vec3 v = uLocal > 0.5 ? normalize(-e) : vec3(0.0, 0.0, 1.0);
  for (int i = 0; i < ${o.n}; i++) {
    vec3 l = uLP[i].xyz - e * uLP[i].w;
    float dist = length(l);
    l /= max(dist, 1e-6);
    float at = 1.0;
    if (uLP[i].w > 0.5) at = 1.0 / max(uLA[i].x + dist * (uLA[i].y + dist * uLA[i].z), 1e-6);
    if (uLD[i].w > -1.5) { float s = dot(-l, uLD[i].xyz); at *= s < uLD[i].w ? 0.0 : pow(max(s, 1e-4), uLA[i].w); }
    float nl = dot(n, l);
    if (nl > 0.0) c += at * uLC[i] * (d.rgb * nl + uSpec * pow(max(dot(n, normalize(l + v)), 1e-4), uShin));
  }` : ''}
  return vec4(clamp(c, 0.0, 1.0), d.a * uAlpha);
}` : ''}
void main() {
  vec4 e = uMV * vec4(aPos, 1.0);
  gl_Position = uP * e;
  ${o.lit ? `vec3 n = normalize(uN * aNrm + vec3(0.0, 0.0, 1e-9));
  vCol = light(n, e.xyz);${o.two ? ' vBack = light(-n, e.xyz);' : ''}` : `vCol = vec4(aCol.rgb, aCol.a * uAlpha);${o.two ? ' vBack = vCol;' : ''}`}
  ${o.t0 ? 'vT0 = (uT0 * vec4(aT0, 1.0)).xyw;' : ''}
  ${o.t1 ? 'vT1 = (uT1 * vec4(aT1, 1.0)).xyw;' : ''}
  ${o.fog ? 'float z = -e.z; vFog = uFog.z > 0.0 ? exp(-uFog.z * max(z, 0.0)) : (uFog.y - z) / (uFog.y - uFog.x + 1e-9);' : ''}
}`;

// one texture stage; f is the blending function, col/alpha tell what the image holds
function stage(i, s) {
  const [f, col, alpha] = s;
  const t = `{ vec4 t = texture2D(uS${i}, vT${i}.xy / vT${i}.z);`;
  const a = alpha ? 'c.a *= t.a;' : '';
  switch (f) {
    case 228: return `${t} ${col ? 'c.rgb = t.rgb;' : ''} ${alpha ? 'c.a = t.a;' : ''} }`;
    case 226: return `${t} ${col ? (alpha ? 'c.rgb = mix(c.rgb, t.rgb, t.a);' : 'c.rgb = t.rgb;') : ''} }`;
    case 225: return `${t} ${col ? `c.rgb = mix(c.rgb, uB${i}, t.rgb);` : ''} ${a} }`;
    case 224: return `${t} ${col ? 'c.rgb = min(c.rgb + t.rgb, 1.0);' : ''} ${a} }`;
    default: return `${t} ${col ? 'c.rgb *= t.rgb;' : ''} ${a} }`;
  }
}
const PREC = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n';
const FS = (o) => `${PREC}
varying vec4 vCol;
${o.two ? 'varying vec4 vBack;' : ''}
${o.t0 ? 'varying vec3 vT0; uniform sampler2D uS0; uniform vec3 uB0;' : ''}
${o.t1 ? 'varying vec3 vT1; uniform sampler2D uS1; uniform vec3 uB1;' : ''}
${o.fog ? 'varying float vFog; uniform vec3 uFogC;' : ''}
uniform float uThr;
void main() {
  vec4 c = ${o.two ? '(gl_FrontFacing ? vCol : vBack)' : 'vCol'};
  ${o.t0 ? stage(0, o.t0) : ''}
  ${o.t1 ? stage(1, o.t1) : ''}
  if (c.a < uThr) discard;
  ${o.fog ? 'c.rgb = mix(uFogC, c.rgb, clamp(vFog, 0.0, 1.0));' : ''}
  gl_FragColor = c;
}`;
const QUAD_VS = 'attribute vec2 aPos; attribute vec2 aUV; varying vec2 v; void main() { v = aUV; gl_Position = vec4(aPos, 1.0, 1.0); }';
const QUAD_FS = `${PREC} varying vec2 v; uniform sampler2D uS; uniform vec2 uRep;
void main() {
  vec2 p = v;
  if ((uRep.x < 0.5 && (p.x < 0.0 || p.x > 1.0)) || (uRep.y < 0.5 && (p.y < 0.0 || p.y > 1.0))) discard;
  if (uRep.x > 0.5) p.x = fract(p.x);
  if (uRep.y > 0.5) p.y = fract(p.y);
  gl_FragColor = vec4(texture2D(uS, p).rgb, 1.0);
}`;

const colMajor = (m) => new Float32Array([m[0], m[4], m[8], m[12], m[1], m[5], m[9], m[13], m[2], m[6], m[10], m[14], m[3], m[7], m[11], m[15]]);
const rgb = (c) => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
const argb = (c) => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255, (c >>> 24) / 255];
const pot = (n) => (n & (n - 1)) === 0;
function mul(a, b) {
  const r = new Float32Array(16);
  for (let i = 0; i < 16; i += 4) for (let j = 0; j < 4; j++) r[i + j] = a[i] * b[j] + a[i + 1] * b[4 + j] + a[i + 2] * b[8 + j] + a[i + 3] * b[12 + j];
  return r;
}
// inverse transpose of the upper 3x3, column-major for WebGL
function normalMatrix(m) {
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  const s = det < 0 ? -1 : 1; // the length does not matter: normals are normalized in the shader
  const r = [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d];
  const l = Math.max(...r.map(Math.abs)) || 1;
  return new Float32Array(r.map(x => s * x / l));
}

export class Renderer {
  constructor(createCanvas) {
    this.canvas = createCanvas(256, 320);
    this.gen = 1; // changes when the WebGL context is lost, so that cached buffers are made again
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    this.canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.gen++; this.init(); });
    const opts = { alpha: false, antialias: false, depth: true, stencil: false, preserveDrawingBuffer: true, powerPreference: 'low-power' };
    this.gl = this.canvas.getContext('webgl', opts) || this.canvas.getContext('experimental-webgl', opts);
    if (!this.gl) throw new Error('WebGL yo\'q');
    this.init();
  }

  init() {
    const gl = this.gl;
    this.programs = new Map();
    this.quad = this.link(QUAD_VS, QUAD_FS);
    this.quadBuf = gl.createBuffer();
    this.bgTex = gl.createTexture();
    this.dyn = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer(), gl.createBuffer()];
    this.enabled = 0;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    gl.enable(gl.SCISSOR_TEST);
  }

  destroy() { const x = this.gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); this.lost = true; }

  link(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('shader: ' + gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    ['aPos', 'aCol', 'aNrm', 'aT0', 'aT1', 'aUV'].forEach((n, i) => gl.bindAttribLocation(p, n === 'aUV' ? 1 : i, n));
    gl.linkProgram(p);
    const u = {};
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name.replace('[0]', '')] = gl.getUniformLocation(p, name); }
    return { p, u };
  }
  program(o) {
    const key = JSON.stringify(o);
    let p = this.programs.get(key);
    if (!p) this.programs.set(key, p = this.link(VS(o), FS(o)));
    return p;
  }

  // ---------------------------------------------------------------- target
  begin(target, clip) {
    const gl = this.gl, c = this.canvas;
    if (c.width < target.width || c.height < target.height) { c.width = Math.max(c.width, target.width); c.height = Math.max(c.height, target.height); }
    this.target = target;
    this.clip = clip;
    this.loaded = false; // the 2D picture under the 3D scene is copied in only if the game does not clear it
    this.vp = clip;
    gl.scissor(clip[0], c.height - clip[1] - clip[3], clip[2], clip[3]);
    gl.depthMask(true); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
  }
  setViewport(x, y, w, h) { this.vp = [x, y, w, h]; }
  applyViewport(near = 0, far = 1) {
    const gl = this.gl, H = this.canvas.height, [x, y, w, h] = this.vp, [cx, cy, cw, ch] = this.clip;
    gl.viewport(x, H - y - h, w, h);
    gl.depthRange(Math.min(near, far), Math.max(near, far));
    const x1 = Math.max(x, cx), y1 = Math.max(y, cy), x2 = Math.min(x + w, cx + cw), y2 = Math.min(y + h, cy + ch);
    gl.scissor(x1, H - y2, Math.max(0, x2 - x1), Math.max(0, y2 - y1));
    return x1 <= cx && y1 <= cy && x2 >= cx + cw && y2 >= cy + ch;
  }
  loadTarget() {
    if (this.loaded) return;
    this.loaded = true;
    const gl = this.gl, [cx, cy, cw, ch] = this.clip, H = this.canvas.height, t = this.target;
    if (cw <= 0 || ch <= 0) return;
    gl.viewport(0, H - t.height, t.width, t.height);
    gl.scissor(cx, H - cy - ch, cw, ch);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, t);
    this.texParams(gl.NEAREST, gl.NEAREST, gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE);
    this.drawQuad([0, 0, 1, 1], [0, 0]);
  }
  texParams(min, mag, s, t) {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, s); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, t);
  }
  drawQuad([u0, v0, u1, v1], rep) {
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.depthMask(false); gl.colorMask(true, true, true, true);
    gl.useProgram(this.quad.p);
    gl.uniform1i(this.quad.u.uS, 0); gl.uniform2fv(this.quad.u.uRep, rep);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, 1, u0, v0, 1, 1, u1, v0, -1, -1, u0, v1, 1, -1, u1, v1]), gl.STREAM_DRAW);
    this.attribs(3);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  attribs(mask) {
    const gl = this.gl;
    for (let i = 0; i < 5; i++) { const b = 1 << i; if ((mask & b) !== (this.enabled & b)) { if (mask & b) gl.enableVertexAttribArray(i); else gl.disableVertexAttribArray(i); } }
    this.enabled = mask;
  }
  end(ctx) {
    if (this.lost || !this.loaded) return;
    const [x, y, w, h] = this.clip;
    if (w > 0 && h > 0) ctx.drawImage(this.canvas, x, y, w, h, x, y, w, h);
  }

  clear(bg) {
    if (this.lost) return;
    const gl = this.gl, color = !bg || bg.cc, depth = !bg || bg.dc;
    const whole = this.applyViewport();
    if (color && whole) this.loaded = true;
    else if (!this.loaded) { this.loadTarget(); this.applyViewport(); }
    const c = argb(bg ? bg.color : 0);
    gl.colorMask(true, true, true, true); gl.depthMask(true); gl.clearColor(c[0], c[1], c[2], 1);
    gl.clear((color ? gl.COLOR_BUFFER_BIT : 0) | (depth ? gl.DEPTH_BUFFER_BIT : 0));
    if (color && bg && bg.image) {
      const [x, y, w, h] = bg.crop, im = bg.image;
      if (w <= 0 || h <= 0) return;
      this.texture(im, 0, false);
      this.texParams(gl.NEAREST, gl.NEAREST, gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE);
      this.drawQuad([x / im.w, y / im.h, (x + w) / im.w, (y + h) / im.h], [bg.mx === 33 ? 1 : 0, bg.my === 33 ? 1 : 0]);
    }
  }

  // ---------------------------------------------------------------- resources
  texture(im, unit, mips, needPot) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    const slot = needPot && !(pot(im.w) && pot(im.h)) ? 'gpu2' : 'gpu';
    let g = im[slot];
    if (!g || g.gen !== this.gen || g.r !== this) g = im[slot] = { t: gl.createTexture(), gen: this.gen, r: this, ver: -1, mips: false };
    gl.bindTexture(gl.TEXTURE_2D, g.t);
    if (g.ver !== im.ver) {
      let { w, h, data } = im;
      if (slot === 'gpu2') { // repeating needs a power-of-two size
        const W = 1 << Math.ceil(Math.log2(w)), H = 1 << Math.ceil(Math.log2(h)), src = new Uint32Array(data.buffer, data.byteOffset, w * h), d = new Uint32Array(W * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d[y * W + x] = src[((y * h / H) | 0) * w + ((x * w / W) | 0)];
        w = W; h = H; data = new Uint8Array(d.buffer);
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      g.ver = im.ver; g.mips = false;
    }
    if (mips && !g.mips) { gl.generateMipmap(gl.TEXTURE_2D); g.mips = true; }
  }
  useTexture(tx, unit, u) {
    const gl = this.gl, im = tx.image, mips = tx.lf !== 208;
    this.texture(im, unit, mips, true);
    const lin = tx.imf === 209;
    const min = !mips ? (lin ? gl.LINEAR : gl.NEAREST) : tx.lf === 209 ? (lin ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST_MIPMAP_LINEAR) : (lin ? gl.LINEAR_MIPMAP_NEAREST : gl.NEAREST_MIPMAP_NEAREST);
    this.texParams(min, lin ? gl.LINEAR : gl.NEAREST, tx.ws === 240 ? gl.CLAMP_TO_EDGE : gl.REPEAT, tx.wt === 240 ? gl.CLAMP_TO_EDGE : gl.REPEAT);
    gl.uniform1i(u['uS' + unit], unit);
    if (u['uB' + unit]) gl.uniform3fv(u['uB' + unit], rgb(tx.blendColor));
  }
  array(loc, va, normalized) {
    const gl = this.gl;
    let g = va.gpu;
    if (!g || g.gen !== this.gen || g.r !== this) g = va.gpu = { b: gl.createBuffer(), gen: this.gen, r: this, ver: -1 };
    gl.bindBuffer(gl.ARRAY_BUFFER, g.b);
    if (g.ver !== va.ver) { gl.bufferData(gl.ARRAY_BUFFER, va.data, g.ver < 0 ? gl.STATIC_DRAW : gl.DYNAMIC_DRAW); g.ver = va.ver; }
    gl.vertexAttribPointer(loc, loc === 1 ? va.c : Math.min(va.c, 3), va.size === 2 ? gl.SHORT : normalized ? gl.UNSIGNED_BYTE : gl.BYTE, normalized, va.c * va.size, 0);
  }
  floats(loc, slot, data) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dyn[slot]);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
    gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
  }

  // ---------------------------------------------------------------- drawing
  // items: {vb, ib, app, m, alpha, scope, node} or {sprite, app, m, alpha, scope}; env: camera, lights, depth range
  draw(items, env) {
    if (this.lost || !items.length) return;
    this.loadTarget();
    this.applyViewport(env.near, env.far);
    const lights = env.lights.map(({ l, m }) => {
      const v = mul(env.view, m), dir = [-v[2], -v[6], -v[10]], n = Math.hypot(...dir) || 1;
      return { mode: l.mode, scope: l.scope, col: rgb(l.color).map(x => x * l.intensity), pos: [v[3], v[7], v[11]], dir: dir.map(x => x / n), att: l.att, exp: l.exp, cos: Math.cos(l.angle * Math.PI / 180) };
    });
    for (const it of items) {
      if (!(it.scope & env.scope)) continue;
      if (it.sprite) this.drawSprite(it, env); else this.drawMesh(it, env, lights);
    }
  }

  state(app, alphaThr, u) {
    const gl = this.gl, c = app.comp;
    const dt = !c || c.dt, dw = !c || c.dw, cw = !c || c.cw, b = c ? c.blend : 68;
    // depth writing works without the depth test in M3G, so the test is replaced by "always" instead of being disabled
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(dt ? gl.LEQUAL : gl.ALWAYS);
    gl.depthMask(dw); gl.colorMask(cw, cw, cw, true);
    if (b === 68) gl.disable(gl.BLEND); else {
      gl.enable(gl.BLEND);
      if (b === 64) gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); else if (b === 65) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      else if (b === 66) gl.blendFunc(gl.ZERO, gl.SRC_COLOR); else gl.blendFunc(gl.DST_COLOR, gl.SRC_COLOR);
    }
    if (c && (c.df || c.du)) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(c.df, c.du); } else gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.uniform1f(u.uThr, c ? c.thr : 0);
    if (app.fog && u.uFog) {
      const f = app.fog;
      gl.uniform3f(u.uFog, f.near, f.far, f.mode === 80 ? Math.max(f.density, 1e-9) : 0);
      if (u.uFogC) gl.uniform3fv(u.uFogC, rgb(f.color));
    }
  }

  drawMesh(it, env, allLights) {
    const gl = this.gl, { vb, ib, app } = it;
    if (!vb.pos || !ib.tris.length) return;
    const pm = app.poly, mat = app.mat, lit = !!mat;
    const tx = [0, 1].map(i => app.tex[i] && app.tex[i].image && vb.tc[i] ? app.tex[i] : null);
    const desc = t => t ? [t.func, t.image.hasColor, t.image.hasAlpha] : 0;
    let lights = [], amb = [0, 0, 0];
    if (lit) for (const l of allLights) {
      if (!(l.scope & it.scope)) continue;
      if (l.mode === 128) amb = amb.map((v, i) => v + l.col[i]); else if (lights.length < 8) lights.push(l);
    }
    const P = this.program({ lit, n: lights.length, two: lit && !!pm && pm.two, fog: !!app.fog, t0: desc(tx[0]), t1: desc(tx[1]) }), u = P.u;
    gl.useProgram(P.p);
    this.state(app, 0, u);

    const cull = pm ? pm.cull : 160;
    if (cull === 162) gl.disable(gl.CULL_FACE); else { gl.enable(gl.CULL_FACE); gl.cullFace(cull === 161 ? gl.FRONT : gl.BACK); }
    gl.frontFace(pm && pm.wind === 169 ? gl.CW : gl.CCW);

    const geo = it.node ? it.node.geometry() : null;
    const mv = mul(env.view, it.m);
    let full = mv;
    if (!geo) { const s = vb.posScale, b = vb.posBias; full = mul(mv, [s, 0, 0, b[0], 0, s, 0, b[1], 0, 0, s, b[2], 0, 0, 0, 1]); }
    gl.uniformMatrix4fv(u.uMV, false, colMajor(full));
    gl.uniformMatrix4fv(u.uP, false, colMajor(env.proj));
    gl.uniform1f(u.uAlpha, it.alpha);

    let mask = 1;
    if (vb.col) mask |= 2;
    if (lit && vb.nrm) mask |= 4;
    if (tx[0]) mask |= 8;
    if (tx[1]) mask |= 16;
    this.attribs(mask);
    if (geo) this.floats(0, 0, geo.pos); else this.array(0, vb.pos, false);
    if (vb.col) this.array(1, vb.col, true); else gl.vertexAttrib4fv(1, argb(vb.color));
    if (lit) {
      if (vb.nrm) { if (geo && geo.nrm) this.floats(2, 1, geo.nrm); else this.array(2, vb.nrm, false); } else gl.vertexAttrib3f(2, 0, 0, 1);
      if (u.uN) gl.uniformMatrix3fv(u.uN, false, normalMatrix(mv));
      gl.uniform3fv(u.uAmb, amb); gl.uniform3fv(u.uEmi, rgb(mat.emissive)); gl.uniform3fv(u.uMA, rgb(mat.ambient)); gl.uniform4fv(u.uMD, argb(mat.diffuse));
      gl.uniform1f(u.uTrack, mat.track ? 1 : 0);
      if (lights.length) {
        const n = lights.length, lp = new Float32Array(n * 4), lc = new Float32Array(n * 3), ld = new Float32Array(n * 4), la = new Float32Array(n * 4);
        lights.forEach((l, i) => {
          if (l.mode === 129) lp.set([-l.dir[0], -l.dir[1], -l.dir[2], 0], i * 4); else lp.set([...l.pos, 1], i * 4);
          lc.set(l.col, i * 3);
          ld.set([...l.dir, l.mode === 131 ? l.cos : -2], i * 4);
          la.set([...l.att, l.exp], i * 4);
        });
        gl.uniform4fv(u.uLP, lp); gl.uniform3fv(u.uLC, lc); gl.uniform4fv(u.uLD, ld); gl.uniform4fv(u.uLA, la);
        gl.uniform3fv(u.uSpec, rgb(mat.specular)); gl.uniform1f(u.uShin, mat.shin); gl.uniform1f(u.uLocal, pm && pm.local ? 1 : 0);
      }
    }
    for (let i = 0; i < 2; i++) {
      if (!tx[i]) continue;
      const t = vb.tc[i], s = t.scale, b = t.bias;
      this.array(3 + i, t.a, false);
      gl.uniformMatrix4fv(u['uT' + i], false, colMajor(mul(tx[i].composite(), [s, 0, 0, b[0], 0, s, 0, b[1], 0, 0, s, b[2], 0, 0, 0, 1])));
      this.useTexture(tx[i], i, u);
    }
    let g = ib.gpu;
    if (!g || g.gen !== this.gen || g.r !== this) {
      g = ib.gpu = { b: gl.createBuffer(), gen: this.gen, r: this };
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ib.tris, gl.STATIC_DRAW);
    } else gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.b);
    gl.drawElements(gl.TRIANGLES, ib.tris.length, gl.UNSIGNED_SHORT, 0);
  }

  drawSprite(it, env) {
    const gl = this.gl, sp = it.sprite, app = it.app, im = sp.image, [cx, cy, cw, ch] = sp.crop;
    if (!cw || !ch) return;
    const mv = mul(env.view, it.m), P = env.proj, o = [mv[3], mv[7], mv[11]];
    const clip = (x, y) => [0, 4, 8, 12].map(r => P[r] * x + P[r + 1] * y + P[r + 2] * o[2] + P[r + 3]);
    const c = clip(o[0], o[1]);
    if (!(c[3] > 0) || c[2] < -c[3] || c[2] > c[3]) return;
    let hx, hy; // half size in clip space
    if (sp.scaled) {
      const sx = Math.hypot(mv[0], mv[4], mv[8]) / 2, sy = Math.hypot(mv[1], mv[5], mv[9]) / 2;
      hx = Math.abs(P[0] * sx); hy = Math.abs(P[5] * sy);
    } else { hx = Math.abs(cw) / this.vp[2] * c[3]; hy = Math.abs(ch) / this.vp[3] * c[3]; }
    // a crop outside the image leaves that part of the sprite empty
    const w = Math.abs(cw), h = Math.abs(ch), x0 = Math.max(cx, 0), y0 = Math.max(cy, 0), x1 = Math.min(cx + w, im.w), y1 = Math.min(cy + h, im.h);
    if (x1 <= x0 || y1 <= y0) return;
    let l = (x0 - cx) / w * 2 - 1, r = (x1 - cx) / w * 2 - 1, t = 1 - (y0 - cy) / h * 2, b = 1 - (y1 - cy) / h * 2;
    if (cw < 0) { l = -l; r = -r; }
    if (ch < 0) { t = -t; b = -b; }
    const S = this.program({ lit: false, n: 0, two: false, fog: !!app.fog, t0: [228, im.hasColor, im.hasAlpha], t1: 0, sp: 1 }), u = S.u;
    gl.useProgram(S.p);
    this.state(app, 0, u);
    gl.disable(gl.CULL_FACE);
    // vertices are given in eye space at the depth of the sprite's centre
    const kx = P[0] ? hx / Math.abs(P[0]) : 0, ky = P[5] ? hy / Math.abs(P[5]) : 0;
    const X = q => o[0] + q * kx, Y = q => o[1] + q * ky;
    this.attribs(1 | 8);
    this.floats(0, 0, new Float32Array([X(l), Y(t), o[2], X(r), Y(t), o[2], X(l), Y(b), o[2], X(r), Y(b), o[2]]));
    const u0 = x0 / im.w, u1 = x1 / im.w, v0 = y0 / im.h, v1 = y1 / im.h;
    this.floats(3, 1, new Float32Array([u0, v0, 0, u1, v0, 0, u0, v1, 0, u1, v1, 0]));
    gl.vertexAttrib4f(1, 1, 1, 1, 1);
    const I = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    gl.uniformMatrix4fv(u.uMV, false, I); gl.uniformMatrix4fv(u.uP, false, colMajor(P)); gl.uniformMatrix4fv(u.uT0, false, I);
    if (u.uAlpha) gl.uniform1f(u.uAlpha, it.alpha);
    this.texture(im, 0, false);
    this.texParams(gl.NEAREST, gl.NEAREST, gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE);
    gl.uniform1i(u.uS0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
