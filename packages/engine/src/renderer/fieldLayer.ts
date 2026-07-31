/* ════════════════════════════════════════════════════════════════
   ПОЛЕ РАССТОЯНИЙ — WebGL-слой под игрой
   ────────────────────────────────────────────────────────────────
   По мотивам @kynd, 2016, «Distance field metaball»
   http://www.kynd.info

   Игра рисуется в Canvas 2D. Метаболы считать попиксельно в 2D
   нельзя, поэтому поле живёт на отдельном WebGL-холсте, вставленном
   ПОД игровой холст. Игровой холст остаётся прозрачным, когда слой
   включён, и вся супрематическая графика ложится поверх поля.

   Тела задаются в экранных координатах (пиксели CSS), слой сам
   переводит их в нормализованные с поправкой на соотношение сторон,
   чтобы круги оставались кругами.

   Порог по полю — не освещение, а силуэт: «внутри или снаружи».
   Поэтому слой стоит один вызов draw на кадр и не зависит от числа
   пикселей под телами.
   ════════════════════════════════════════════════════════════════ */

export const FIELD_MAX_BODIES = 16;

export interface FieldParams {
  /** сила гладкого объединения: мало — сливается издалека */
  k: number;
  /** порог поля — где поле становится силуэтом */
  threshold: number;
  /** ширина сглаживания края в пикселях */
  edge: number;
  /** 0 — тела на бумаге; 1 — фигура и фон меняются местами */
  invert: number;
  /** цвет тела поля, [r,g,b] 0…1 */
  lo: [number, number, number];
  /** цвет фона (бумаги), [r,g,b] 0…1 */
  hi: [number, number, number];
}

export interface FieldBody {
  /** экранные координаты в CSS-пикселях */
  x: number;
  y: number;
  /** радиус в CSS-пикселях */
  r: number;
}

const VERT = `attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;

const FRAG = `precision highp float;
uniform vec2  u_resolution;
uniform float u_k;
uniform float u_thresh;
uniform float u_soft;
uniform float u_invert;
uniform vec3  u_lo;
uniform vec3  u_hi;
uniform int   u_count;
uniform vec3  u_bodies[${FIELD_MAX_BODIES}];

float smoothen(float d1, float d2, float k) {
    return -log(exp(-k * d1) + exp(-k * d2)) / k;
}

void main() {
    vec2 st = gl_FragCoord.xy / u_resolution.xy;
    float aspect = u_resolution.x / u_resolution.y;
    vec2 p = vec2(st.x * aspect, st.y);

    vec3 b0 = u_bodies[0];
    float d = distance(p, vec2(b0.x * aspect, b0.y)) * b0.z;
    for (int i = 1; i < ${FIELD_MAX_BODIES}; i++) {
        if (i < u_count) {
            vec3 b = u_bodies[i];
            float di = distance(p, vec2(b.x * aspect, b.y)) * b.z;
            d = smoothen(d, di, u_k);
        }
    }

    float ae = u_soft / u_resolution.y;
    float v = smoothstep(u_thresh, u_thresh + ae, d);
    v = mix(v, 1.0 - v, u_invert);
    // Силуэт остаётся резким — меняются только два тона ступени высоты.
    gl_FragColor = vec4(mix(u_lo, u_hi, v), 1.0);
}`;

export class FieldLayer {
  canvas: HTMLCanvasElement | null = null;
  private gl: WebGLRenderingContext | null = null;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private data = new Float32Array(FIELD_MAX_BODIES * 3);
  private dpr = 1;
  /** true, если WebGL или шейдер недоступны — движок молча рисует как обычно */
  failed = false;

  constructor(private host: HTMLCanvasElement) {
    try {
      this.init();
    } catch (e) {
      this.failed = true;
      this.destroy();
    }
  }

  private init() {
    const parent = this.host.parentElement;
    if (!parent) throw new Error('field layer: no parent for host canvas');

    const c = document.createElement('canvas');
    c.setAttribute('data-proun-field', '');
    c.style.position = 'absolute';
    c.style.left = '0';
    c.style.top = '0';
    c.style.width = '100%';
    c.style.height = '100%';
    c.style.display = 'block';
    c.style.pointerEvents = 'none';
    c.style.zIndex = '0';

    // игровой холст должен лежать поверх поля
    if (!this.host.style.position) this.host.style.position = 'relative';
    this.host.style.zIndex = '1';

    parent.insertBefore(c, this.host);
    this.canvas = c;

    const gl = (c.getContext('webgl', { antialias: false, alpha: false })
      || c.getContext('experimental-webgl', { antialias: false, alpha: false })) as WebGLRenderingContext | null;
    if (!gl) throw new Error('field layer: WebGL unavailable');
    this.gl = gl;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(sh) || 'shader compile failed');
      }
      return sh;
    };

    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(prog) || 'field layer: link failed');
    }
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    this.u = {
      res: gl.getUniformLocation(prog, 'u_resolution'),
      k: gl.getUniformLocation(prog, 'u_k'),
      thresh: gl.getUniformLocation(prog, 'u_thresh'),
      soft: gl.getUniformLocation(prog, 'u_soft'),
      invert: gl.getUniformLocation(prog, 'u_invert'),
      lo: gl.getUniformLocation(prog, 'u_lo'),
      hi: gl.getUniformLocation(prog, 'u_hi'),
      count: gl.getUniformLocation(prog, 'u_count'),
      bodies: gl.getUniformLocation(prog, 'u_bodies')
    };
  }

  setVisible(on: boolean) {
    if (this.canvas) this.canvas.style.display = on ? 'block' : 'none';
  }

  /**
   * Отрисовка кадра поля. Тела — в экранных CSS-пикселях;
   * пустой список означает, что рисовать нечего.
   */
  draw(bodies: FieldBody[], p: FieldParams, W: number, H: number) {
    const gl = this.gl;
    const c = this.canvas;
    if (!gl || !c || this.failed || bodies.length === 0 || W <= 0 || H <= 0) return;

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.round(W * this.dpr));
    const ph = Math.max(1, Math.round(H * this.dpr));
    if (c.width !== pw || c.height !== ph) {
      c.width = pw;
      c.height = ph;
      gl.viewport(0, 0, pw, ph);
    }

    const n = Math.min(bodies.length, FIELD_MAX_BODIES);
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      // Экран → 0..1. Поправку на соотношение сторон делает сам шейдер,
      // домножая x на aspect и здесь, и у точки пикселя. Ось y смотрит
      // вверх, как gl_FragCoord.
      this.data[i * 3] = b.x / W;
      this.data[i * 3 + 1] = 1 - b.y / H;
      // Тело радиусом r пикселей занимает r/H в этом пространстве, а
      // силуэт проходит по threshold ⇒ множитель расстояния = thr·H/r.
      this.data[i * 3 + 2] = p.threshold / (Math.max(6, b.r) / H);
    }

    gl.uniform2f(this.u.res, pw, ph);
    gl.uniform1f(this.u.k, p.k);
    gl.uniform1f(this.u.thresh, p.threshold);
    gl.uniform1f(this.u.soft, p.edge);
    gl.uniform1f(this.u.invert, p.invert);
    gl.uniform3f(this.u.lo, p.lo[0], p.lo[1], p.lo[2]);
    gl.uniform3f(this.u.hi, p.hi[0], p.hi[1], p.hi[2]);
    gl.uniform1i(this.u.count, n);
    gl.uniform3fv(this.u.bodies, this.data);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  destroy() {
    if (this.canvas && this.canvas.parentElement) {
      this.canvas.parentElement.removeChild(this.canvas);
    }
    this.canvas = null;
    this.gl = null;
  }
}
