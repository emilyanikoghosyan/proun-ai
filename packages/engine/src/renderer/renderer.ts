import { Mech, Voice } from '../world/types';
import { Player, FxState } from '../physics/types';
import { mixColor, clamp01 } from '../core/utils';
import { ENERGY_COLOR, CREAM, RED, INK, applyPalette } from '../world/constants';
import { SUMMIT_Y, FLOOR_Y } from '../physics/constants';
import { ringPos } from '../world/generator';
import { shadowAnd, drawGlyph, drawGlyphFluid, drawFluidBody, drawBead, prounShape, drawDecor, drawFar } from './shapes';
import { levelRegistry, paletteAt, bandField, invertPalette, ambientStepAt } from '../levels';
import { FieldLayer, FieldBody, FIELD_MAX_BODIES } from './fieldLayer';


const FAR_FACTOR = 0.35;
const FAR_CHUNK = 1500;
const CHUNK = 900;
const TAU = Math.PI * 2;

/** hex → [r,g,b] в 0…1 для шейдера. */
function hexToRgb01(h: string): [number, number, number] {
  const s = h.charAt(0) === '#' ? h.slice(1) : h;
  const full = s.length === 3 ? s[0] + s[0] + s[1] + s[1] + s[2] + s[2] : s;
  const v = parseInt(full, 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

/** hex + альфа → css rgba, для градиентов короны. */
function rgbaHex(hex: string, a: number): string {
  const s = hex.charAt(0) === '#' ? hex.slice(1) : hex;
  const full = s.length === 3 ? s[0] + s[0] + s[1] + s[1] + s[2] + s[2] : s;
  const v = parseInt(full, 16);
  return 'rgba(' + ((v >> 16) & 255) + ',' + ((v >> 8) & 255) + ',' + (v & 255) + ',' + a + ')';
}

/** Плавная ступень между двумя порогами — как smoothstep в GLSL. */
function smoothstep01(a: number, b: number, x: number): number {
  if (b <= a) return x >= b ? 1 : 0;
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

export class Renderer {
  ctx: CanvasRenderingContext2D;
  W: number = 0;
  H: number = 0;
  DPR: number;
  grainPattern: CanvasPattern | null = null;
  post: HTMLCanvasElement;
  field: FieldLayer | null = null;
  /** переворот фигуры/фона, накопленный столкновениями */
  fieldFlip = 0;
  /** 0…1 — насколько близко «свой знак»; читается HUD-ом и отладчиком */
  signPresence = 0;
  /** цвет ступени высоты для короны знаков; null — короны нет */
  signColour: string | null = null;

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.DPR = Math.min(window.devicePixelRatio || 1, 2);
    this.post = document.createElement('canvas');
    this.resize();
  }

  /** Ленивая инициализация WebGL-слоя: только для уровней с полем. */
  private ensureField(): FieldLayer | null {
    if (this.field) return this.field.failed ? null : this.field;
    this.field = new FieldLayer(this.canvas);
    return this.field.failed ? null : this.field;
  }

  resize(w?: number, h?: number) {
    this.DPR = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = w || this.canvas.clientWidth || window.innerWidth;
    const targetH = h || this.canvas.clientHeight || window.innerHeight;
    if (targetW <= 0 || targetH <= 0) return;

    this.W = targetW;
    this.H = targetH;

    const bw = Math.round(targetW * this.DPR);
    const bh = Math.round(targetH * this.DPR);

    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
    if (this.post.width !== bw || this.post.height !== bh) {
      this.post.width = bw;
      this.post.height = bh;
    }
  }

  setGrain(pattern: CanvasPattern) {
    this.grainPattern = pattern;
  }

  drawProunEl(o: Mech, el: any, t: number, px: number, py: number) {
    const ctx = this.ctx;
    const c = ENERGY_COLOR[o.energy || 0];
    const col = el.col === 0 ? c : INK;
    const ax = Math.cos(o.axis || 0), ay = Math.sin(o.axis || 0);
    const nx = -ay, ny = ax;
    
    let ox = el.bx, oy = el.by, rot = el.rot, sc = 1;
    const m = Math.sin(t * el.mfreq * TAU + el.mphase);
    if (el.motion === 'slide') { ox += ax * m * el.amp; oy += ay * m * el.amp; rot += m * 0.03; }
    else if (el.motion === 'bob') { ox += nx * m * el.amp; oy += ny * m * el.amp; sc = 1 + el.headPulse * 0.18; }
    else if (el.motion === 'seesaw') { rot += m * el.amp; }
    else if (el.motion === 'drift') {
      const m2 = Math.sin(t * el.mfreq * 0.7 * TAU + el.mphase * 1.7);
      ox += (ax * m + nx * m2 * 0.7) * el.amp;
      oy += (ay * m + ny * m2 * 0.7) * el.amp;
    } else if (el.motion === 'spin') { rot += t * el.mfreq * (el.dir || 1); }
    sc *= 1 + el.headPulse * 0.12;

    const ddx = px - ox, ddy = py - oy, dd = Math.hypot(ddx, ddy);
    if (dd < 220 && dd > 1) { const k = (1 - dd / 220) * 10; ox += ddx / dd * k; oy += ddy / dd * k; }

    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(rot);
    ctx.scale(sc, sc);

    ctx.save();
    ctx.translate((5 + el.depth * 11) * 0.6, 5 + el.depth * 11);
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = INK; ctx.strokeStyle = INK;
    prounShape(ctx, el, true);
    ctx.restore();

    ctx.globalAlpha = 1;
    ctx.fillStyle = col; ctx.strokeStyle = col;
    prounShape(ctx, el, el.kind !== 'needle');

    if (el.kind === 'plane') {
      ctx.globalAlpha = 0.5; ctx.strokeStyle = INK; ctx.lineWidth = 1.3;
      ctx.strokeRect(-el.len / 2 - 6, -el.wid / 2 + 6, el.len, el.wid);
      ctx.globalAlpha = 1;
    }

    if (el.headPulse > 0.03) {
      ctx.globalAlpha = el.headPulse * 0.7; ctx.strokeStyle = c; ctx.lineWidth = 2;
      const rr = Math.max(el.len, el.wid) * 0.6 + (1 - el.headPulse) * 12;
      ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  drawMechCore(o: Mech) {
    const ctx = this.ctx;
    const c = ENERGY_COLOR[o.energy || 0];
    ctx.save();
    ctx.rotate(o.coreRot);
    const sc = 1 + o.corePulse * 0.1;
    ctx.scale(sc, sc);
    const cs = o.coreSize;

    /* Знак как затмение: свет идёт из-за ядра, а не из него.
       Корона — единственное место на уровне, где цвет набирает полную
       силу; ядро остаётся цветом фона и читается дырой в свечении.
       Силуэт поля при этом не трогается вовсе — корона рисуется в 2D
       поверх него. */
    if (this.signColour) {
      const R = cs * 2.4;
      const g = ctx.createRadialGradient(0, 0, cs * 0.55, 0, 0, R);
      g.addColorStop(0, rgbaHex(this.signColour, 0.95));
      g.addColorStop(0.34, rgbaHex(this.signColour, 0.62));
      g.addColorStop(0.70, rgbaHex(this.signColour, 0.16));
      g.addColorStop(1, rgbaHex(this.signColour, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, TAU);
      ctx.fill();

      // Ядро — чёрный силуэт на светлой бумаге, свет только вокруг него.
      ctx.fillStyle = INK; ctx.strokeStyle = INK;
    } else {
      ctx.fillStyle = c; ctx.strokeStyle = c;
    }

    switch (o.energy) {
      case 0:
        shadowAnd(ctx, () => ctx.fillRect(-cs / 2, -cs * 0.4, cs, cs * 0.8));
        ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
        ctx.strokeRect(-cs / 2 - 7, -cs * 0.4 + 7, cs, cs * 0.8);
        break;
      case 1:
        shadowAnd(ctx, () => {
          ctx.lineWidth = cs * 0.22;
          ctx.beginPath(); ctx.arc(0, 0, cs * 0.72, 0, TAU); ctx.stroke();
        });
        ctx.beginPath(); ctx.arc(0, 0, cs * 0.16, 0, TAU); ctx.fill();
        break;
      case 2:
        shadowAnd(ctx, () => {
          ctx.beginPath();
          ctx.moveTo(0, -cs * 0.7);
          ctx.lineTo(cs * 0.62, cs * 0.46);
          ctx.lineTo(-cs * 0.62, cs * 0.46);
          ctx.closePath(); ctx.fill();
        });
        break;
      case 3:
        shadowAnd(ctx, () => ctx.fillRect(-cs * 1.5, -cs * 0.14, cs * 3, cs * 0.28));
        ctx.globalAlpha *= 0.5;
        ctx.fillRect(-cs, cs * 0.14 + 8, cs * 2, 2.5);
        ctx.globalAlpha *= 2;
        break;
    }
    ctx.restore();
  }

  drawOrbitalBody(o: Mech, T: number, t: number, player: Player) {
    const ctx = this.ctx;
    const c = ENERGY_COLOR[o.energy || 0];
    const px = player.x - o.x, py = player.y - o.y;
    
    for (const ring of o.rings) {
      const breath = ring.persona === 0 ? 1 : 1 + (1 - (ring.tempoMul || 1)) * 0.10;
      const rr = (ring.r || 0) * breath;
      const ecc = ring.ecc || 1, ct = Math.cos(ring.tilt || 0), st = Math.sin(ring.tilt || 0);
      const pt = (ang: number, rad: number) => {
        const ex = Math.cos(ang) * rad, ey = Math.sin(ang) * rad * ecc;
        return [ex * ct - ey * st, ex * st + ey * ct];
      };

      ctx.strokeStyle = INK;
      ctx.globalAlpha = 0.15;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let a = 0; a <= 72; a++) {
        const ang = a / 72 * TAU;
        const rad = ring.wavy ? rr + Math.sin(ang * 7 + t * 1.5 * ring.dir!) * 5 : rr;
        const [wx, wy] = pt(ang, rad);
        if (a === 0) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Beads
      for (let i = 0; i < ring.talea.length; i++) {
        const a = (ring.phase0 || 0) + ring.dir! * (ring.cum[i] / ring.total) * TAU;
        let [bx, by] = pt(a, rr);
        const ddx = px - bx, ddy = py - by, dd = Math.hypot(ddx, ddy);
        if (dd < 240 && dd > 1) { const m = (1 - dd / 240) * 12; bx += ddx / dd * m; by += ddy / dd * m; }
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(a + (ring.tilt || 0) + Math.PI / 2);
        ctx.globalAlpha = i === 0 ? 0.95 : 0.7;
        drawBead(ctx, ring.talea[i], i === 0 ? c : INK);
        if (ring.flash[i] > 0.03) {
          ctx.strokeStyle = c;
          ctx.globalAlpha = ring.flash[i] * 0.8;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(0, 0, 8 + (1 - ring.flash[i]) * 14, 0, TAU);
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.globalAlpha = 1;

      // Head — играющая головка партитуры (точная позиция, с учётом tempoMul)
      const p = ringPos(ring, T);
      const ha = (ring.phase0 || 0) + ring.dir! * (p / ring.total) * TAU;
      let [hx, hy] = pt(ha, rr);
      const hdx = px - hx, hdy = py - hy, hd = Math.hypot(hdx, hdy);
      if (hd < 240 && hd > 1) { const m = (1 - hd / 240) * 12; hx += hdx / hd * m; hy += hdy / hd * m; }
      const [tx, ty] = pt(ha - ring.dir! * 0.42, rr);
      ctx.strokeStyle = c; ctx.globalAlpha = 0.3; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(ha + (ring.tilt || 0));
      ctx.fillStyle = c; ctx.strokeStyle = c;
      drawGlyph(ctx, o.energy || 0, 6 + ring.headPulse * 3.5);
      ctx.restore();
    }
    this.drawMechCore(o);
  }

  drawProunBody(o: Mech, T: number, t: number, player: Player) {
    const ctx = this.ctx;
    const px = player.x - o.x, py = player.y - o.y;
    ctx.strokeStyle = INK; ctx.globalAlpha = 0.07; ctx.lineWidth = 1;
    const ax = Math.cos(o.axis || 0), ay = Math.sin(o.axis || 0), L = o.outerR * 0.95;
    ctx.beginPath(); ctx.moveTo(-ax * L, -ay * L); ctx.lineTo(ax * L, ay * L); ctx.stroke();
    ctx.globalAlpha = 1;

    for (const fr of o.frames || []) {
      ctx.save(); ctx.translate(fr.bx, fr.by); ctx.rotate(fr.rot);
      ctx.strokeStyle = INK; ctx.globalAlpha = 0.13; ctx.lineWidth = 1.4;
      ctx.strokeRect(-fr.w / 2, -fr.h / 2, fr.w, fr.h);
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    const els = o.rings.slice().sort((a: any, b: any) => a.depth - b.depth);
    for (const el of els) this.drawProunEl(o, el, t, px, py);

    const pv = 3.5 + o.corePulse * 3;
    ctx.beginPath(); ctx.arc(0, 0, pv, 0, TAU);
    ctx.fillStyle = CREAM; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = INK; ctx.stroke();
  }

  drawMech(o: Mech, T: number, t: number, player: Player, dominant: Mech | null) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(o.x, o.y);
    const c = ENERGY_COLOR[o.energy || 0];

    ctx.strokeStyle = INK; ctx.lineWidth = 1;
    ctx.globalAlpha = 0.05;
    ctx.setLineDash([2, 7]);
    ctx.beginPath(); ctx.arc(0, 0, o.R, 0, TAU); ctx.stroke();
    ctx.globalAlpha = dominant === o ? 0.22 : 0.09;
    ctx.strokeStyle = c;
    ctx.beginPath(); ctx.arc(0, 0, o.orbitR, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    if (o.archetype === 'proun') this.drawProunBody(o, T, t, player);
    else this.drawOrbitalBody(o, T, t, player);

    if (o.act > 0.02) {
      ctx.strokeStyle = c;
      ctx.lineWidth = 2;
      ctx.globalAlpha = o.act * 0.5;
      ctx.beginPath();
      ctx.arc(0, 0, o.outerR * (1.04 + 0.05 * Math.sin(t * 6)), 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  draw(t: number, T: number, player: Player, fx: FxState, chunks: Map<string, any>, farChunks: Map<string, any>, dominant: Mech | null, tanks: number[], collectFlash: number[], worldSeed: number, particleFrac = 0.7, shockwaves: any[] = [], netPlayers: any[] = [], slots?: any[], flyingBeads: any[] = []) {
    const curW = this.canvas.clientWidth || window.innerWidth;
    const curH = this.canvas.clientHeight || window.innerHeight;
    if (curW > 0 && curH > 0 && (curW !== this.W || curH !== this.H)) {
      this.resize(curW, curH);
    }
    const { ctx, W, H, DPR } = this;

    const activeSlots = slots && slots.length > 0
      ? slots.filter((s: any) => s.active)
      : [{ num: 1, name: 'Игрок 1', color: '#BF3B2B', player, tanks, collectFlash }];

    const camX = activeSlots.reduce((acc: number, s: any) => acc + s.player.x, 0) / activeSlots.length;
    const camY = activeSlots.reduce((acc: number, s: any) => acc + s.player.y, 0) / activeSlots.length;

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    const activeLevelConfig = levelRegistry.getActiveConfig();

    // Высотные полосы: среда меняется по мере подъёма. Палитра берётся
    // по текущей высоте камеры и применяется к живым привязкам до того,
    // как хоть что-то нарисовано в этом кадре.
    const altitudeM = (FLOOR_Y - camY) / 10;
    let pal = activeLevelConfig.bands && activeLevelConfig.bands.length > 0
      ? paletteAt(activeLevelConfig, altitudeM)
      : activeLevelConfig.palette;

    /* ──────────────────────────────────────────────────────────────
       Близость к «своему знаку».
       Каждый механизм несёт одну из четырёх энергий. Когда орбита
       нацелена на крупный механизм своей энергии, мир выворачивается:
       чем ближе и крупнее знак, тем сильнее инверсия.

       orb.score уже сглажен физикой (экспоненциальный подход), так что
       переход получается плавным без отдельной анимации.
       ────────────────────────────────────────────────────────────── */
    let presence = 0;
    for (const s of activeSlots) {
      const orbs = s.player && s.player.orbs;
      if (!orbs) continue;
      for (let i = 0; i < 4; i++) {
        const ob: any = orbs[i];
        if (!ob || !ob.target) continue;
        // крупный знак весит больше мелкого; scale в мире ≈ 0.85…2.45
        const size = clamp01(((ob.target.scale || 1) - 0.9) / 1.3);
        presence = Math.max(presence, clamp01(ob.score || 0) * (0.45 + size * 0.55));
      }
    }
    // Порог сдвинут вверх: далёкий знак не должен держать мир вывернутым.
    presence = smoothstep01(0.42, 0.86, presence);
    this.signPresence = presence;

    /* На середине инверсии поле вырождается: mix(v, 1−v, 0.5) даёт
       ровный серый, рисунок пропадает. Это ровно тот момент, когда
       можно бесплатно поменять и 2D-палитру — подмена скрыта серым.
       Иначе белые чернила «Осадка» легли бы на белую землю. */
    if (presence >= 0.5) pal = invertPalette(pal);

    if (activeLevelConfig.bands && activeLevelConfig.bands.length > 0) applyPalette(pal);

    const fluid = activeLevelConfig.shapeLanguage === 'fluid';

    // 1. Screen-space paper/primitive background
    //
    // Поле расстояний заменяет бумагу: WebGL-слой рисуется под игровым
    // холстом, а сам холст остаётся прозрачным. Тела поля — четыре
    // энергии игроков и ближайшие механизмы, в экранных координатах.
    const fieldCfg = bandField(activeLevelConfig, altitudeM);
    const step = ambientStepAt(activeLevelConfig, altitudeM);
    this.signColour = step ? step.hex : null;
    const field = fieldCfg ? this.ensureField() : null;
    if (field && fieldCfg) {
      const bodies: FieldBody[] = [];
      for (const s of activeSlots) {
        const sp = s.player;
        bodies.push({ x: W / 2 + (sp.x - camX), y: H / 2 + (sp.y - camY), r: 26 });
        for (let i = 0; i < 4 && bodies.length < FIELD_MAX_BODIES; i++) {
          const ob = sp.orbs && sp.orbs[i];
          if (!ob) continue;
          bodies.push({
            x: W / 2 + (sp.x + ob.ox - camX),
            y: H / 2 + (sp.y + ob.oy - camY),
            r: 15 + (s.tanks[i] || 0) * 1.4
          });
        }
      }
      if (dominant && bodies.length < FIELD_MAX_BODIES) {
        bodies.push({
          x: W / 2 + (dominant.x - camX),
          y: H / 2 + (dominant.y - camY),
          r: Math.max(30, dominant.coreSize)
        });
      }
      field.setVisible(true);
      field.draw(bodies, {
        k: fieldCfg.k,
        threshold: fieldCfg.threshold,
        edge: fieldCfg.edge,
        /* Тело поля — плоский насыщенный цвет ступени, фон — бумага.
           Край остаётся резким: цвет не светится, а лежит. */
        lo: step ? hexToRgb01(step.hex) : [0, 0, 0],
        hi: hexToRgb01(pal.paper),
        // полоса задаёт базу, краш её переворачивает,
        // близость к своему знаку выворачивает поверх обоих
        invert: (() => {
          const b = this.fieldFlip ? 1 - fieldCfg.invert : fieldCfg.invert;
          return b + (1 - 2 * b) * presence;
        })()
      }, W, H);
      ctx.clearRect(0, 0, W, H);
    } else if (activeLevelConfig.usePrimitives) {
      if (this.field) this.field.setVisible(false);
      ctx.fillStyle = pal.paper;
      ctx.fillRect(0, 0, W, H);
    } else {
      if (this.field) this.field.setVisible(false);
      const altN = Math.max(-1, Math.min(1, camY / 7000));
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, mixColor(pal.paperLight, pal.paperDark, clamp01(0.5 + altN * 0.5 - 0.18)));
      bg.addColorStop(1, mixColor(pal.paperLight, pal.paperDark, clamp01(0.5 + altN * 0.5 + 0.18)));
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      if (this.grainPattern) {
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = this.grainPattern;
        ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = 1;
      }
    }


    // 2. Far architecture (parallax)
    ctx.save();
    ctx.translate(W / 2 - camX * FAR_FACTOR, H / 2 - camY * FAR_FACTOR);
    ctx.strokeStyle = 'rgba(30,27,22,0.07)';
    const fx0 = Math.floor((camX * FAR_FACTOR - W / 2) / FAR_CHUNK) - 1;
    const fx1 = Math.floor((camX * FAR_FACTOR + W / 2) / FAR_CHUNK) + 1;
    const fy0 = Math.floor((camY * FAR_FACTOR - H / 2) / FAR_CHUNK) - 1;
    const fy1 = Math.floor((camY * FAR_FACTOR + H / 2) / FAR_CHUNK) + 1;
    for (let cy = fy0; cy <= fy1; cy++) {
      for (let cx = fx0; cx <= fx1; cx++) {
        const arr = farChunks.get(cx + ',' + cy) || [];
        for (const f of arr) {
          ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot);
          drawFar(ctx, f.kind, f.size);
          ctx.restore();
        }
      }
    }
    ctx.restore();

    // 3. Main World
    ctx.save();
    if (fx.distort > 0.05)
      ctx.translate((Math.random() - 0.5) * 7 * fx.distort, (Math.random() - 0.5) * 7 * fx.distort);
    ctx.translate(W / 2 - camX, H / 2 - camY);

    // Local Co-op Slipstream Tethers & Covalent Molecular Orbits
    if (activeSlots.length > 1) {
      for (let i = 0; i < activeSlots.length; i++) {
        for (let j = i + 1; j < activeSlots.length; j++) {
          const s1 = activeSlots[i], s2 = activeSlots[j];
          const dist = Math.hypot(s2.player.x - s1.player.x, s2.player.y - s1.player.y);
          if (dist < 3960) {
            ctx.save();
            if (dist < 450) {
              ctx.strokeStyle = 'rgba(201, 155, 63, 0.55)';
              ctx.lineWidth = 2;
              ctx.setLineDash([8, 6]);
              ctx.lineDashOffset = -t * 80;
              ctx.beginPath();
              ctx.moveTo(s1.player.x, s1.player.y);
              ctx.lineTo(s2.player.x, s2.player.y);
              ctx.stroke();
            }

            // Fluid Organic Jellyfish Undulating Waves ("Медуза в воде" + Oval Stadium Envelope 3960px)
            if (dist < 3960) {
              const cx = (s1.player.x + s2.player.x) / 2;
              const cy = (s1.player.y + s2.player.y) / 2;
              const dx = s2.player.x - s1.player.x;
              const dy = s2.player.y - s1.player.y;
              const dLen = Math.hypot(dx, dy);
              const axisX = dLen > 0.001 ? dx / dLen : 1;
              const axisY = dLen > 0.001 ? dy / dLen : 0;
              const perpX = -axisY;
              const perpY = axisX;

              const bPhase = t * 2.0 + Math.sin(t * 0.35) * 1.5;
              const strokePulse = Math.sin(bPhase);
              const tension = (s1 as any)._tetherTension || 0;
              const orbitAlpha = Math.max(0.1, (1 - dist / 3960) * (1 - tension * 0.75));

              for (let k = 0; k < 4; k++) {
                const semiA = (dLen * 0.5) + 65 + k * 22 + strokePulse * (8 + k * 2);
                const semiB = 75 + k * 20 + strokePulse * (8 + k * 2);
                ctx.strokeStyle = ENERGY_COLOR[k];
                ctx.globalAlpha = (0.38 + strokePulse * 0.12) * orbitAlpha;
                ctx.lineWidth = 1.4 + strokePulse * 0.6;
                ctx.setLineDash([8, 6]);
                ctx.lineDashOffset = -bPhase * 30 * (k % 2 === 0 ? 1 : -1);

                ctx.beginPath();
                const steps = 48;
                for (let i = 0; i <= steps; i++) {
                  const angle = (i / steps) * TAU;
                  // Organic sine wave undulation along the oval perimeter ("овальный купол медузы")
                  const wave = Math.sin(angle * 3 + bPhase + k) * (8 + strokePulse * 4) + Math.cos(angle * 2 - bPhase * 0.7) * 5;
                  const rA = semiA + wave;
                  const rB = semiB + wave;
                  const wx = cx + (Math.cos(angle) * rA) * axisX + (Math.sin(angle) * rB) * perpX;
                  const wy = cy + (Math.cos(angle) * rA) * axisY + (Math.sin(angle) * rB) * perpY;
                  if (i === 0) ctx.moveTo(wx, wy);
                  else ctx.lineTo(wx, wy);
                }
                ctx.closePath();
                ctx.stroke();
              }
            }
            ctx.restore();
          }
        }
      }
    }

    // Patapon Shockwaves
    if (shockwaves) {
      for (const wave of shockwaves) {
        ctx.save();
        ctx.translate(wave.x, wave.y);
        ctx.lineWidth = 3;
        ctx.strokeStyle = RED;
        ctx.globalAlpha = Math.max(0, wave.life * 0.85);
        ctx.beginPath(); ctx.arc(0, 0, wave.r, 0, TAU); ctx.stroke();

        ctx.strokeStyle = INK; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(0, 0, wave.r * 0.92, 0, TAU); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, wave.r * 1.08, 0, TAU); ctx.stroke();
        ctx.restore();
      }
    }

    // NetPlayers (from separate browser instances)
    if (netPlayers && netPlayers.length > 0) {
      for (const np of netPlayers) {
        if (!np || typeof np.x !== 'number' || typeof np.y !== 'number' || isNaN(np.x) || isNaN(np.y)) continue;
        
        ctx.save();
        ctx.translate(np.x, np.y);

        ctx.fillStyle = 'rgba(191, 59, 43, 0.12)';
        ctx.beginPath(); ctx.arc(0, 0, 24, 0, TAU); ctx.fill();

        ctx.fillStyle = CREAM; ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(0, 0, 7, 0, TAU); ctx.fill(); ctx.stroke();

        ctx.fillStyle = INK; ctx.font = '700 11px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(np.name || np.id, 0, -28);

        const tanksArr = np.tanks || [6, 6, 6, 6];
        for (let i = 0; i < 4; i++) {
          let ox = 0, oy = 0;
          if (np.orbs && np.orbs[i]) {
            ox = np.orbs[i].ox;
            oy = np.orbs[i].oy;
          } else {
            const angle = t * 2.2 + i * (TAU / 4);
            ox = Math.cos(angle) * 32;
            oy = Math.sin(angle) * 32;
          }

          const s = (9 + (tanksArr[i] || 0) * 0.5);
          ctx.save();
          ctx.translate(ox, oy);
          ctx.rotate(t * 1.5 + i);
          ctx.fillStyle = ENERGY_COLOR[i];
          ctx.strokeStyle = ENERGY_COLOR[i];
          drawGlyph(ctx, i, s);
          ctx.restore();
        }

        ctx.restore();
      }
    }

    const x0 = Math.floor((camX - W / 2 - 500) / CHUNK);
    const x1 = Math.floor((camX + W / 2 + 500) / CHUNK);
    const y0 = Math.floor((camY - H / 2 - 500) / CHUNK);
    const y1 = Math.floor((camY + H / 2 + 500) / CHUNK);
    
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const ch = chunks.get(cx + ',' + cy);
        if (ch) for (const d of ch.decor) drawDecor(ctx, d);
      }
      
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const ch = chunks.get(cx + ',' + cy);
        if (ch) for (const o of ch.mechs) this.drawMech(o, T, t, player, dominant);
      }

    // Particles with Object Shape Emission
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const ch = chunks.get(cx + ',' + cy);
        if (!ch) continue;
        for (const o of ch.mechs) {
          const col = ENERGY_COLOR[o.energy || 0];
          const activeN = Math.round(o.parts.length * particleFrac);
          for (let pi = 0; pi < activeN; pi++) {
            const p = o.parts[pi];
            const fade = Math.min(1, p.life * 1.5);
            const sz = p.size || 5;
            const rot = (p.rot || 0) + (p.rotSpeed || 0) * t;

            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(rot);

            ctx.globalAlpha = 0.85 * fade;
            ctx.fillStyle = col;
            ctx.strokeStyle = col;
            ctx.lineWidth = 1.4;

            if (p.shapeKind === 'rect') {
              ctx.fillRect(-sz * 0.5, -sz * 0.5, sz, sz);
              ctx.strokeRect(-sz * 0.5, -sz * 0.5, sz, sz);
            } else if (p.shapeKind === 'bar') {
              ctx.fillRect(-sz * 0.7, -sz * 0.25, sz * 1.4, sz * 0.5);
            } else if (p.shapeKind === 'ring') {
              ctx.beginPath(); ctx.arc(0, 0, sz * 0.6, 0, TAU); ctx.stroke();
              ctx.fillStyle = '#FFFFFF';
              ctx.beginPath(); ctx.arc(0, 0, sz * 0.25, 0, TAU); ctx.fill();
            } else if (p.shapeKind === 'suprematist') {
              ctx.beginPath();
              ctx.moveTo(0, -sz * 0.7);
              ctx.lineTo(sz * 0.6, sz * 0.5);
              ctx.lineTo(-sz * 0.6, sz * 0.5);
              ctx.closePath();
              ctx.fill(); ctx.stroke();
            } else {
              // Circle with bright core
              ctx.beginPath(); ctx.arc(0, 0, sz * 0.5, 0, TAU); ctx.fill();
              ctx.fillStyle = '#FFFFFF';
              ctx.beginPath(); ctx.arc(0, 0, sz * 0.2, 0, TAU); ctx.fill();
            }

            ctx.globalAlpha = 0.3 * fade;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(-p.vx * 0.08, -p.vy * 0.08);
            ctx.stroke();
            ctx.restore();
          }
        }
      }
    ctx.globalAlpha = 1;

    // Shocks
    for (const s of fx.shocks) {
      ctx.strokeStyle = INK;
      ctx.globalAlpha = s.life * 0.45;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.stroke();
      ctx.strokeStyle = CREAM;
      ctx.globalAlpha = s.life * 0.3;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(1, s.r - 7), 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Organic Jellyfish Membrane Contour for Co-op Players
    if (activeSlots.length > 1) {
      for (let i = 0; i < activeSlots.length; i++) {
        for (let j = i + 1; j < activeSlots.length; j++) {
          const s1 = activeSlots[i], s2 = activeSlots[j];
          const dx = s2.player.x - s1.player.x;
          const dy = s2.player.y - s1.player.y;
          const dist = Math.hypot(dx, dy);

          if (dist < 3960) {
            const tension = (s1 as any)._tetherTension || 0;
            const membraneAlpha = Math.max(0, (1 - dist / 3960) * (1 - tension * 0.85));

            if (membraneAlpha > 0.02) {
              const cx = (s1.player.x + s2.player.x) / 2;
              const cy = (s1.player.y + s2.player.y) / 2;
              const angle = Math.atan2(dy, dx);

              const breathe = Math.sin(t * 3.2 + i * 1.5) * 8;
              const semiA = (dist * 0.5) + 68 + breathe;
              const semiB = 58 + breathe * 0.6;

              ctx.save();
              ctx.translate(cx, cy);
              ctx.rotate(angle);

              // Outer translucent organic jelly bubble fill
              ctx.beginPath();
              ctx.ellipse(0, 0, semiA, semiB, 0, 0, TAU);
              ctx.fillStyle = 'rgba(191, 59, 43, 0.08)';
              ctx.globalAlpha = membraneAlpha;
              ctx.fill();

              // Pulsing dashed organic contour line
              ctx.strokeStyle = '#BF3B2B';
              ctx.lineWidth = 1.8;
              ctx.setLineDash([12, 10]);
              ctx.lineDashOffset = -t * 40;
              ctx.globalAlpha = membraneAlpha * 0.65;
              ctx.stroke();
              ctx.setLineDash([]);
              ctx.restore();
            }
          }
        }
      }
    }

    // Draw each active local slot player
    for (const slot of activeSlots) {
      const p = slot.player;
      const sTanks = slot.tanks || tanks;
      const sFlash = slot.collectFlash || collectFlash;

      // Orbs targets
      for (const orb of p.orbs) {
        if (!orb.target || orb.score < 0.03) continue;
        ctx.strokeStyle = ENERGY_COLOR[orb.energy];
        ctx.globalAlpha = orb.score * 0.75;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([7, 7]);
        ctx.lineDashOffset = -t * 60;
        ctx.beginPath();
        ctx.moveTo(p.x + orb.ox, p.y + orb.oy);
        ctx.lineTo(orb.target.x, orb.target.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      // Trails
      for (const orb of p.orbs) {
        const n = orb.trail.length;
        ctx.strokeStyle = ENERGY_COLOR[orb.energy];
        for (let j = 1; j < n; j++) {
          ctx.globalAlpha = (j / n) * 0.35;
          ctx.lineWidth = (j / n) * 3;
          ctx.beginPath();
          ctx.moveTo(orb.trail[j - 1].x, orb.trail[j - 1].y);
          ctx.lineTo(orb.trail[j].x, orb.trail[j].y);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;

      // 2.7x Magnetism Surge Aura
      if (slot.magnetTimer && slot.magnetTimer > 0) {
        ctx.save();
        ctx.strokeStyle = '#C99B3F';
        ctx.lineWidth = 2.2;
        ctx.globalAlpha = 0.42 + Math.sin(t * 14) * 0.18;
        ctx.setLineDash([12, 8]);
        ctx.lineDashOffset = -t * 110;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 135, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }

      // 1. Breathing Outer Signature Color Aura (Radius ~24px / Diameter 48px)
      const slotColor = slot.color || ENERGY_COLOR[(slot.num - 1) % 4];
      const auraR = 22 + Math.sin(t * 3.5 + slot.num) * 3;
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, auraR, 0, TAU);
      ctx.fillStyle = slotColor;
      ctx.globalAlpha = 0.18;
      ctx.fill();
      ctx.strokeStyle = slotColor;
      ctx.lineWidth = 1.8;
      ctx.globalAlpha = 0.38;
      ctx.stroke();
      ctx.restore();

      // 2. Large Distinct Suprematist Pilot Emblem (Radius ~18px / Diameter 36px)
      ctx.save();
      ctx.translate(p.x, p.y);
      const speed = Math.hypot(p.vx || 0, p.vy || 0);
      if (speed > 15) {
        ctx.rotate(Math.atan2(p.vy, p.vx));
      }

      const pType = (slot.num - 1) % 4;
      switch (pType) {
        case 0: // Player 1: Red Winged Disc Emblem
          shadowAnd(ctx, () => {
            // Crosswing stabilizers
            ctx.fillStyle = INK;
            ctx.fillRect(-18, -3, 36, 6);
            ctx.fillRect(-3, -18, 6, 36);
            // Main Red Circle
            ctx.beginPath(); ctx.arc(0, 0, 14, 0, TAU);
            ctx.fillStyle = '#D84234'; ctx.fill();
            ctx.lineWidth = 2.5; ctx.strokeStyle = CREAM; ctx.stroke();
            // White Core Dot
            ctx.beginPath(); ctx.arc(0, 0, 5, 0, TAU);
            ctx.fillStyle = CREAM; ctx.fill();
          });
          break;

        case 1: // Player 2: Black Double Diamond Crystal Emblem
          shadowAnd(ctx, () => {
            ctx.save(); ctx.rotate(Math.PI / 4);
            // Outer Diamond Frame
            ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
            ctx.strokeRect(-16, -16, 32, 32);
            // Inner Solid Black Diamond
            ctx.fillStyle = '#2B2D31'; ctx.fillRect(-12, -12, 24, 24);
            ctx.strokeStyle = CREAM; ctx.lineWidth = 2; ctx.strokeRect(-12, -12, 24, 24);
            // Core White Accent
            ctx.fillStyle = CREAM; ctx.fillRect(-4, -4, 8, 8);
            ctx.restore();
          });
          break;

        case 2: // Player 3: Gold Triple Chevron Arrowhead Emblem
          shadowAnd(ctx, () => {
            ctx.fillStyle = '#C99B3F'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
            for (let step = 0; step < 3; step++) {
              const ox = step * 6 - 8;
              ctx.beginPath();
              ctx.moveTo(ox + 12, 0);
              ctx.lineTo(ox - 6, -12);
              ctx.lineTo(ox - 2, 0);
              ctx.lineTo(ox - 6, 12);
              ctx.closePath();
              ctx.fill(); ctx.stroke();
            }
            ctx.beginPath(); ctx.arc(4, 0, 4, 0, TAU);
            ctx.fillStyle = CREAM; ctx.fill();
          });
          break;

        case 3: // Player 4: Steel-Blue Cross-Grid Shield Emblem
        default:
          shadowAnd(ctx, () => {
            ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.stroke();
            ctx.fillStyle = '#3F5666'; ctx.fillRect(-11, -11, 22, 22);
            ctx.strokeStyle = CREAM; ctx.lineWidth = 2; ctx.strokeRect(-11, -11, 22, 22);
            ctx.fillStyle = CREAM;
            ctx.fillRect(-8, -2, 16, 4);
            ctx.fillRect(-2, -8, 4, 16);
          });
          break;
      }
      ctx.restore();

      // 3. High-Contrast Player Slot Badge (P1 / P2 / P3 / P4)
      ctx.save();
      ctx.fillStyle = slotColor;
      ctx.beginPath();
      if ((ctx as any).roundRect) {
        (ctx as any).roundRect(p.x - 15, p.y - 36, 30, 16, 8);
      } else {
        ctx.rect(p.x - 15, p.y - 36, 30, 16);
      }
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#F9F7F1';
      ctx.font = '900 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`P${slot.num}`, p.x, p.y - 24);
      ctx.restore();

      for (let i = 0; i < 4; i++) {
        if (sFlash[i] < 0.04) continue;
        ctx.strokeStyle = ENERGY_COLOR[i];
        ctx.globalAlpha = sFlash[i] * 0.6;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 14 + (1 - sFlash[i]) * 34, 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Слитое тело: ядро и четыре энергии читаются как одна жидкая масса.
      // Рисуется до глифов, поэтому энергии остаются различимы внутри неё.
      if (fluid && activeLevelConfig.metaballs) {
        const body: Array<{ x: number, y: number, r: number }> = [];
        for (let i = 0; i < 4; i++) {
          const ob = p.orbs[i];
          body.push({
            x: p.x + ob.ox,
            y: p.y + ob.oy,
            r: (9 + sTanks[i] * 0.5) * (1 + ob.score * 0.4) * 1.15
          });
        }
        /* Плоскую форму держит не тень, а один увеличенный силуэт позади —
           без размытия и без направления. Поэтому тело рисуется дважды:
           сначала ореол по тем же кругам с прибавкой радиуса, потом само. */
        const halo = body.map(b => ({ x: b.x, y: b.y, r: b.r + 7 }));
        drawFluidBody(ctx, p.x, p.y, 22, halo, CREAM, CREAM, 0.30);
        drawFluidBody(ctx, p.x, p.y, 15, body, slotColor, INK, 0.22);
      }

      // Four energies (with Orbit Sequencer Mode when energy tanks have 3+ units)
      for (let i = 0; i < 4; i++) {
        const orb = p.orbs[i];
        const x = p.x + orb.ox, y = p.y + orb.oy;
        const fillFrac = sTanks[i] / 16;
        const s = (9 + sTanks[i] * 0.5) * (1 + orb.score * 0.4);

        // --- Orbit Morphing & Bead Train Dynamics ("Паровозик" & Dynamic Orbit Deformation) ---
        if (sTanks[i] >= 1) {
          const partnerSlot = slot.mergedPartnerId ? activeSlots.find((s: any) => s.slotId === slot.mergedPartnerId) : null;
          const mergedMech = slot.mergedMech;
          const partner = partnerSlot ? partnerSlot.player : (mergedMech || null);
          const isMerged = !!partner;

          const p1x = p.x, p1y = p.y;
          const p2x = partner ? partner.x : p.x;
          const p2y = partner ? partner.y : p.y;
          const cx = (p1x + p2x) * 0.5;
          const cy = (p1y + p2y) * 0.5;
          const dist = Math.hypot(p2x - p1x, p2y - p1y);
          const axisAng = dist > 1 ? Math.atan2(p2y - p1y, p2x - p1x) : 0;

          const semiA = (dist * 0.5) + 65 + i * 10;
          const semiB = 65 + i * 8;
          const orbitR = 36 + fillFrac * 18 + i * 3;

          const rawBlend = slot.coopBlend || 0;
          // Smoothstep ease curve for ultra-liquid transition
          const blend = rawBlend * rawBlend * (3 - 2 * rawBlend);

          // Physical capacity limit: doubled capacity when merged (up to 32 beads)
          const stadiumP = isMerged ? (TAU * Math.sqrt((semiA * semiA + semiB * semiB) / 2)) : (TAU * orbitR);
          const maxBeads = Math.max(6, Math.floor(stadiumP / 11));
          const actualTankVal = isMerged ? Math.round(sTanks[i] * (1 + blend)) : Math.round(sTanks[i]);
          const numBeads = Math.min(actualTankVal, maxBeads);
          const activeSeqIdx = (slot._seqStep || 0) % Math.max(1, numBeads);

          // Function to compute morphing orbit shape with ultra-smooth blend
          const getOrbitPt = (ang: number) => {
            const ripple = Math.sin(ang * (2 + i) + t * (2.8 + i * 0.6) + i * 1.4) * (2 + fillFrac * 4);

            // 1. Single orbit point
            let morph = 0;
            if (dominant) {
              const mdx = dominant.x - p.x, mdy = dominant.y - p.y;
              const mdist = Math.hypot(mdx, mdy);
              if (mdist < 480 && mdist > 1) {
                const mang = Math.atan2(mdy, mdx);
                const diff = Math.cos(ang - mang);
                morph = (1 - mdist / 480) * 16 * Math.max(-0.3, diff);
              }
            }
            const rSolo = orbitR + morph + ripple;
            const soloX = p.x + Math.cos(ang) * rSolo;
            const soloY = p.y + Math.sin(ang) * rSolo;

            if (isMerged && blend > 0.001) {
              // 2. Merged stadium point
              const cosA = Math.cos(ang), sinA = Math.sin(ang);
              const lx = cosA * semiA;
              const ly = sinA * semiB;
              const stadX = cx + lx * Math.cos(axisAng) - ly * Math.sin(axisAng) + Math.cos(ang) * ripple;
              const stadY = cy + lx * Math.sin(axisAng) + ly * Math.cos(axisAng) + Math.sin(ang) * ripple;

              // Ultra-smooth lerp between solo circle and merged stadium oval
              return {
                x: (1 - blend) * soloX + blend * stadX,
                y: (1 - blend) * soloY + blend * stadY,
                ang
              };
            }

            return { x: soloX, y: soloY, ang };
          };

          // Draw translucent deformed orbit contour
          ctx.strokeStyle = ENERGY_COLOR[i];
          ctx.lineWidth = 1.4;
          ctx.globalAlpha = 0.25 + fillFrac * 0.4;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          const steps = 40;
          for (let s = 0; s <= steps; s++) {
            const ang = (s / steps) * TAU;
            const pt = getOrbitPt(ang);
            if (s === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          }
          ctx.closePath();
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 1.0;

          // Train motion phase ("паровозик")
          const trainSpeed = 0.9 + i * 0.35;
          const trainPhase = (t * trainSpeed + orb.phase + i * (Math.PI / 2)) % TAU;

          // Render beads traveling like a train along orbit
          for (let n = 0; n < numBeads; n++) {
            const nodeAng = trainPhase + (n / maxBeads) * TAU + Math.sin(t * 3.5 + n * 0.6) * 0.04;
            const pt = getOrbitPt(nodeAng);
            const isIgnited = n === activeSeqIdx;

            // Scale & Position animation per orbit technique:
            let beadScale = 1.0;
            let beadRot = nodeAng + Math.PI / 2;

            if (i === 0) {
              // Orbit 0 (Bass / Red): Heavy rectangular beads with beat pulse scale
              beadScale = 1.0 + 0.35 * Math.sin(t * 8.5 - n * 0.7);
            } else if (i === 1) {
              // Orbit 1 (Harmony / Blue): Soft floating wavy scale
              beadScale = 0.9 + 0.3 * Math.sin(t * 4.0 + n * 0.9);
            } else if (i === 2) {
              // Orbit 2 (Melody / Yellow): Fast conveyor with cascading wave scale
              beadScale = 0.8 + 0.5 * Math.sin(t * 11.0 + n * 1.1);
            } else if (i === 3) {
              // Orbit 3 (Percussion / Green-White): Diamond beads with sharp rot
              beadScale = 0.85 + 0.4 * Math.sin(t * 14.0 - n * 0.5);
              beadRot = t * 7 + n;
            }

            ctx.save();
            ctx.translate(pt.x, pt.y);
            ctx.rotate(beadRot);
            ctx.scale(beadScale, beadScale);

            if (isIgnited) {
              // Active ignited bead: white core & glowing burst aura
              ctx.fillStyle = '#FFFFFF';
              ctx.beginPath(); ctx.arc(0, 0, 3.5 + fillFrac * 1.5, 0, TAU); ctx.fill();
              ctx.strokeStyle = ENERGY_COLOR[i];
              ctx.lineWidth = 2.0;
              ctx.globalAlpha = 0.85;
              ctx.beginPath(); ctx.arc(0, 0, 7.5 + fillFrac * 3.5, 0, TAU); ctx.stroke();
            } else {
              ctx.fillStyle = ENERGY_COLOR[i];
              ctx.strokeStyle = ENERGY_COLOR[i];
              ctx.globalAlpha = 0.5 + (n / numBeads) * 0.4;
              ctx.lineWidth = 1.2;

              if (i === 0) {
                // Square bead for Orbit 0
                ctx.fillRect(-2.5, -2.5, 5, 5);
              } else if (i === 2) {
                // Pill bead for Orbit 2
                ctx.beginPath();
                ctx.arc(-2, 0, 2.5, 0, TAU);
                ctx.arc(2, 0, 2.5, 0, TAU);
                ctx.fill();
              } else if (i === 3) {
                // Diamond bead for Orbit 3
                ctx.beginPath();
                ctx.moveTo(0, -3.5); ctx.lineTo(3.5, 0); ctx.lineTo(0, 3.5); ctx.lineTo(-3.5, 0);
                ctx.closePath(); ctx.fill(); ctx.stroke();
              } else {
                // Circle bead for Orbit 1
                ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, TAU); ctx.fill();
              }
            }
            ctx.restore();
          }
        }

        // Cartoon Squash & Stretch calculation based on orb motion velocity
        const tr = orb.trail;
        let moveAngle = 0;
        let orbSpeed = 0;
        if (tr && tr.length >= 2) {
          const last = tr[tr.length - 1];
          const prev = tr[tr.length - 2];
          const dx = last.x - prev.x;
          const dy = last.y - prev.y;
          orbSpeed = Math.hypot(dx, dy);
          if (orbSpeed > 0.1) moveAngle = Math.atan2(dy, dx);
        }

        const stretch = 1.0 + Math.min(0.42, orbSpeed * 0.035);
        const squash = 1.0 / stretch;

        ctx.save();
        ctx.translate(x, y);
        // Align stretch axis along velocity vector
        ctx.rotate(moveAngle);
        ctx.scale(stretch, squash);
        // Rotate internal glyph relative to motion axis
        ctx.rotate(orb.phase * 1.4 + i - moveAngle);

        ctx.fillStyle = ENERGY_COLOR[i];
        ctx.strokeStyle = ENERGY_COLOR[i];
        if (fluid) drawGlyphFluid(ctx, i, s); else drawGlyph(ctx, i, s);
        if (orb.score > 0.05) {
          ctx.globalAlpha = orb.score * 0.35;
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(0, 0, s * 2.1, 0, TAU); ctx.stroke();
          ctx.globalAlpha = 1;
        }
        if (orb.flashR > 0.04) {
          ctx.globalAlpha = orb.flashR * 0.5;
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(0, 0, s * (1.4 + (1 - orb.flashR) * 1.6), 0, TAU); ctx.stroke();
          ctx.globalAlpha = 1;
        }
        ctx.restore(); // Restore orb translate
      }
    } // End activeSlots loop

    // Render Flying Beads (collection fly-to-orbit and co-op bead transfer)
    if (flyingBeads && flyingBeads.length > 0) {
      for (const fb of flyingBeads) {
        const targetSlot = activeSlots.find((s: any) => s.num === fb.targetSlotNum) || activeSlots[0];
        const tx = targetSlot ? targetSlot.player.x : fb.startX;
        const ty = targetSlot ? targetSlot.player.y : fb.startY;

        const u = 1 - fb.progress;
        const tt = fb.progress;

        // Curved flight arc
        const midX = (fb.startX + tx) * 0.5 + Math.sin(fb.progress * Math.PI) * 45;
        const midY = (fb.startY + ty) * 0.5 - Math.sin(fb.progress * Math.PI) * 45;

        const curX = u * u * fb.startX + 2 * u * tt * midX + tt * tt * tx;
        const curY = u * u * fb.startY + 2 * u * tt * midY + tt * tt * ty;

        const col = ENERGY_COLOR[fb.energy || 0];
        const sz = (fb.size || 6) * (1 + Math.sin(fb.progress * Math.PI) * 0.4);
        const alpha = Math.sin(fb.progress * Math.PI) * 0.85 + 0.15;

        ctx.save();
        ctx.translate(curX, curY);
        ctx.fillStyle = col;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.4;
        ctx.globalAlpha = alpha;

        if (fb.shapeKind === 'rect') {
          ctx.fillRect(-sz * 0.5, -sz * 0.5, sz, sz);
          ctx.strokeRect(-sz * 0.5, -sz * 0.5, sz, sz);
        } else if (fb.shapeKind === 'bar') {
          ctx.fillRect(-sz * 0.6, -sz * 0.25, sz * 1.2, sz * 0.5);
        } else if (fb.shapeKind === 'suprematist') {
          ctx.beginPath();
          ctx.moveTo(0, -sz * 0.7);
          ctx.lineTo(sz * 0.6, sz * 0.5);
          ctx.lineTo(-sz * 0.6, sz * 0.5);
          ctx.closePath();
          ctx.fill(); ctx.stroke();
        } else {
          ctx.beginPath(); ctx.arc(0, 0, sz * 0.5, 0, TAU); ctx.fill();
          ctx.stroke();
        }

        // Tail spark
        ctx.globalAlpha = alpha * 0.4;
        ctx.beginPath();
        ctx.arc((fb.startX - curX) * 0.1, (fb.startY - curY) * 0.1, sz * 0.3, 0, TAU);
        ctx.fill();

        ctx.restore();
      }
    }

    ctx.restore(); // Restore World transform

    // Vignette
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.72);
    vg.addColorStop(0, 'rgba(30,27,22,0)');
    vg.addColorStop(1, 'rgba(30,27,22,0.10)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);

    // Minimap
    this.drawMinimap(player, chunks, dominant, netPlayers);

    // Post-effects: subtle chromatic glow without screen-slicing
    if (fx.distort > 0.08) {
      const pc = this.post.getContext('2d')!;
      pc.clearRect(0, 0, this.post.width, this.post.height);
      pc.drawImage(this.canvas, 0, 0);

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = Math.min(0.2, fx.distort * 0.18);
      ctx.drawImage(this.post, 3 * fx.distort * DPR, 0);
      ctx.drawImage(this.post, -3 * fx.distort * DPR, 0);
      ctx.restore();
    }

    if (fx.strobe > 0.03) {
      ctx.fillStyle = (Math.floor(t * 60) % 2 === 0) ? CREAM : INK;
      ctx.globalAlpha = fx.strobe * 0.8;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
  }

  drawMinimap(player: Player, chunks: Map<string, any>, dominant: Mech | null, netPlayers: any[] = []) {
    const { ctx, W } = this;
    const size = 134;
    const x0 = W - size - 64, y0 = 16;
    const cx = x0 + size / 2, cy = y0 + size / 2;
    const RANGE = 2600;
    const sc = (size / 2 - 8) / RANGE;

    ctx.save();
    ctx.fillStyle = 'rgba(242,235,217,0.82)';
    ctx.strokeStyle = 'rgba(30,27,22,0.3)';
    ctx.lineWidth = 1;
    ctx.fillRect(x0, y0, size, size);
    ctx.strokeRect(x0, y0, size, size);
    ctx.fillStyle = 'rgba(30,27,22,0.5)';
    ctx.font = '700 9px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('КАРТА', x0 + 9, y0 + 13);

    ctx.beginPath(); ctx.rect(x0 + 1, y0 + 1, size - 2, size - 2); ctx.clip();

    const pcx = Math.floor(player.x / CHUNK), pcy = Math.floor(player.y / CHUNK);
    for (let gy = pcy - 3; gy <= pcy + 3; gy++) {
      for (let gx = pcx - 3; gx <= pcx + 3; gx++) {
        const ch = chunks.get(gx + ',' + gy);
        if (!ch) continue;
        for (const o of ch.mechs) {
          const rx = (o.x - player.x) * sc, ry = (o.y - player.y) * sc;
          if (Math.abs(rx) > size / 2 || Math.abs(ry) > size / 2) continue;
          const mxp = cx + rx, myp = cy + ry;
          const rad = Math.max(1.3, Math.min(13, o.outerR * sc));
          ctx.globalAlpha = o === dominant ? 0.95 : 0.65;
          ctx.fillStyle = ENERGY_COLOR[o.energy || 0];
          ctx.beginPath(); ctx.arc(mxp, myp, rad, 0, TAU); ctx.fill();
          if (o === dominant) {
            ctx.globalAlpha = 0.5; ctx.strokeStyle = ENERGY_COLOR[o.energy || 0]; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.arc(mxp, myp, rad + 3, 0, TAU); ctx.stroke();
          }
        }
      }
    }
    ctx.globalAlpha = 1;

    // Render multiplayer pilots on minimap
    if (netPlayers && netPlayers.length > 0) {
      for (const np of netPlayers) {
        if (!np || typeof np.x !== 'number' || typeof np.y !== 'number' || isNaN(np.x) || isNaN(np.y)) continue;
        const dx = np.x - player.x;
        const dy = np.y - player.y;
        const dist = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);

        if (dist <= RANGE * 1.8) {
          const mxp = cx + dx * sc;
          const myp = cy + dy * sc;
          ctx.save();
          ctx.translate(mxp, myp);
          ctx.fillStyle = '#BF3B2B';
          ctx.strokeStyle = '#1E1B16';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(0, 0, 5, 0, TAU);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        } else {
          // Edge compass arrow pointing towards peer pilot
          const edgeR = size / 2 - 12;
          const ex = cx + Math.cos(angle) * edgeR;
          const ey = cy + Math.sin(angle) * edgeR;

          ctx.save();
          ctx.translate(ex, ey);
          ctx.rotate(angle);
          ctx.fillStyle = '#BF3B2B';
          ctx.beginPath();
          ctx.moveTo(6, 0); ctx.lineTo(-5, -4); ctx.lineTo(-5, 4);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
    }

    const sumRel = (SUMMIT_Y - player.y) * sc;
    ctx.fillStyle = RED;
    if (sumRel < -(size / 2 - 4)) {
      ctx.beginPath();
      ctx.moveTo(cx, y0 + 5); ctx.lineTo(cx - 5, y0 + 13); ctx.lineTo(cx + 5, y0 + 13);
      ctx.closePath(); ctx.fill();
    } else {
      ctx.fillRect(cx - 4, cy + sumRel - 4, 8, 8);
    }

    const sp = Math.hypot(player.vx, player.vy);
    if (sp > 5) {
      ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.lineTo(cx + player.vx / sp * 10, cy + player.vy / sp * 10); ctx.stroke();
    }
    ctx.fillStyle = CREAM; ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, 3.6, 0, TAU); ctx.fill(); ctx.stroke();

    ctx.restore();
  }
}
