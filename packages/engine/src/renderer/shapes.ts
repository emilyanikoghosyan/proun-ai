import { INK } from '../world/constants';

const TAU = Math.PI * 2;

export function shadowAnd(ctx: CanvasRenderingContext2D, fillFn: (fill: boolean) => void) {
  ctx.save();
  ctx.translate(7, 9);
  ctx.globalAlpha *= 0.13;
  const f = ctx.fillStyle, s = ctx.strokeStyle;
  ctx.fillStyle = INK; ctx.strokeStyle = INK;
  fillFn(true);
  ctx.restore();
  ctx.fillStyle = f; ctx.strokeStyle = s;
  fillFn(false);
}

export function drawGlyph(ctx: CanvasRenderingContext2D, i: number, s: number) {
  switch (i) {
    case 0: ctx.fillRect(-s, -s, s * 2, s * 2); break;
    case 1:
      ctx.lineWidth = Math.max(1.5, s * 0.38);
      ctx.beginPath(); ctx.arc(0, 0, s, 0, TAU); ctx.stroke();
      break;
    case 2:
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.25); ctx.lineTo(s * 1.1, s * 0.85); ctx.lineTo(-s * 1.1, s * 0.85);
      ctx.closePath(); ctx.fill();
      break;
    case 3: ctx.fillRect(-s * 1.8, -s * 0.35, s * 3.6, s * 0.7); break;
  }
}

const HALF_PI = Math.PI / 2;

/**
 * Перемычка между двумя кругами — аналитические метаболы.
 *
 * Порог поля считать попиксельно в Canvas 2D слишком дорого, а blur+contrast
 * работает по яркости и разваливается на светлом фоне (верхние полосы —
 * почти белые). Поэтому силуэт слияния строится вектором: касательные точки
 * на обеих окружностях соединяются кубическими кривыми. Результат совпадает
 * с силуэтом поля — шейка утончается по мере расхождения и рвётся сама.
 *
 * Возвращает false, если круги слишком далеко или один поглощён другим.
 */
export function metaballBridge(
  ctx: CanvasRenderingContext2D,
  x1: number, y1: number, r1: number,
  x2: number, y2: number, r2: number,
  handle = 2.4,
  v = 0.55
): boolean {
  const dx = x2 - x1, dy = y2 - y1;
  const d = Math.hypot(dx, dy);
  if (d === 0) return false;
  if (d > (r1 + r2) * 2.1) return false;      // разошлись — перемычки нет
  if (d <= Math.abs(r1 - r2)) return false;   // один внутри другого

  let u1 = 0, u2 = 0;
  if (d < r1 + r2) {
    u1 = Math.acos(Math.max(-1, Math.min(1, (r1 * r1 + d * d - r2 * r2) / (2 * r1 * d))));
    u2 = Math.acos(Math.max(-1, Math.min(1, (r2 * r2 + d * d - r1 * r1) / (2 * r2 * d))));
  }

  const angle1 = Math.atan2(dy, dx);
  const angle2 = Math.acos(Math.max(-1, Math.min(1, (r1 - r2) / d)));

  const a1a = angle1 + u1 + (angle2 - u1) * v;
  const a1b = angle1 - u1 - (angle2 - u1) * v;
  const a2a = angle1 + Math.PI - u2 - (Math.PI - u2 - angle2) * v;
  const a2b = angle1 - Math.PI + u2 + (Math.PI - u2 - angle2) * v;

  const p1ax = x1 + Math.cos(a1a) * r1, p1ay = y1 + Math.sin(a1a) * r1;
  const p1bx = x1 + Math.cos(a1b) * r1, p1by = y1 + Math.sin(a1b) * r1;
  const p2ax = x2 + Math.cos(a2a) * r2, p2ay = y2 + Math.sin(a2a) * r2;
  const p2bx = x2 + Math.cos(a2b) * r2, p2by = y2 + Math.sin(a2b) * r2;

  const total = r1 + r2;
  let k = Math.min(v * handle, Math.hypot(p2ax - p1ax, p2ay - p1ay) / total);
  k *= Math.min(1, (d * 2) / total);
  const h1 = r1 * k, h2 = r2 * k;

  ctx.moveTo(p1ax, p1ay);
  ctx.bezierCurveTo(
    p1ax + Math.cos(a1a - HALF_PI) * h1, p1ay + Math.sin(a1a - HALF_PI) * h1,
    p2ax + Math.cos(a2a + HALF_PI) * h2, p2ay + Math.sin(a2a + HALF_PI) * h2,
    p2ax, p2ay
  );
  ctx.lineTo(p2bx, p2by);
  ctx.bezierCurveTo(
    p2bx + Math.cos(a2b - HALF_PI) * h2, p2by + Math.sin(a2b - HALF_PI) * h2,
    p1bx + Math.cos(a1b + HALF_PI) * h1, p1by + Math.sin(a1b + HALF_PI) * h1,
    p1bx, p1by
  );
  ctx.closePath();
  return true;
}

/**
 * Слитое тело игрока: ядро и четыре энергии как одна масса.
 * Рисуется под глифами — энергии остаются различимы как ядра внутри жидкости.
 */
export function drawFluidBody(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number, coreR: number,
  orbs: Array<{ x: number, y: number, r: number }>,
  fill: string, stroke: string, alpha: number
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, coreR, 0, TAU);
  for (const o of orbs) {
    ctx.moveTo(o.x + o.r, o.y);
    ctx.arc(o.x, o.y, o.r, 0, TAU);
  }
  // перемычки ядро↔энергия и энергия↔энергия
  for (const o of orbs) metaballBridge(ctx, cx, cy, coreR, o.x, o.y, o.r);
  for (let i = 0; i < orbs.length; i++) {
    for (let j = i + 1; j < orbs.length; j++) {
      metaballBridge(ctx, orbs[i].x, orbs[i].y, orbs[i].r, orbs[j].x, orbs[j].y, orbs[j].r);
    }
  }
  ctx.globalAlpha = alpha;
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.globalAlpha = alpha * 1.6;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

/**
 * Текучая пластика: те же четыре опознаваемые энергии, но круглые.
 * Различаются не углами, а плотностью — диск, кольцо, капля, линза.
 * Формы читаются как состояния одной жидкости, а не как разные фигуры.
 */
export function drawGlyphFluid(ctx: CanvasRenderingContext2D, i: number, s: number) {
  switch (i) {
    case 0: // диск — самая плотная энергия
      ctx.beginPath(); ctx.arc(0, 0, s, 0, TAU); ctx.fill();
      break;
    case 1: // кольцо — полая
      ctx.lineWidth = Math.max(1.5, s * 0.34);
      ctx.beginPath(); ctx.arc(0, 0, s * 0.92, 0, TAU); ctx.stroke();
      break;
    case 2: { // капля — круг, вытянутый в одну сторону
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.35);
      ctx.bezierCurveTo(s * 0.92, -s * 0.36, s * 0.72, s * 0.95, 0, s * 0.95);
      ctx.bezierCurveTo(-s * 0.72, s * 0.95, -s * 0.92, -s * 0.36, 0, -s * 1.35);
      ctx.closePath(); ctx.fill();
      break;
    }
    case 3: // линза — два дуговых сегмента, круг под давлением
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 1.5, s * 0.62, 0, 0, TAU);
      ctx.fill();
      break;
  }
}

export function drawBead(ctx: CanvasRenderingContext2D, dur: number, col: string) {
  ctx.fillStyle = col; ctx.strokeStyle = col;
  if (dur >= 3) {
    ctx.beginPath();
    ctx.moveTo(0, -9); ctx.lineTo(7.5, 6); ctx.lineTo(-7.5, 6);
    ctx.closePath(); ctx.fill();
  } else if (dur === 2) {
    ctx.fillRect(-5.5, -5.5, 11, 11);
  } else if (dur === 1.5) {
    ctx.fillRect(-7, -1.6, 14, 3.2);
  } else {
    ctx.beginPath(); ctx.arc(0, 0, 3.4, 0, TAU); ctx.fill();
  }
}

export function prounShape(ctx: CanvasRenderingContext2D, el: any, fill: boolean) {
  const l = el.len || 30, w = el.wid || 10;
  switch (el.kind) {
    case 'plane':
    case 'bar':
      if (fill) ctx.fillRect(-l / 2, -w / 2, l, w);
      else ctx.strokeRect(-l / 2, -w / 2, l, w);
      break;
    case 'disc': {
      const r = l / 2;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU);
      if (fill) ctx.fill(); else { ctx.lineWidth = Math.max(2, r * 0.3); ctx.stroke(); }
      break;
    }
    case 'ring-disc': {
      const r = l / 2;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU);
      ctx.beginPath(); ctx.arc(0, 0, r * 0.5, 0, TAU);
      ctx.lineWidth = Math.max(2, r * 0.25);
      ctx.stroke();
      if (fill) { ctx.beginPath(); ctx.arc(0, 0, r * 0.3, 0, TAU); ctx.fill(); }
      break;
    }
    case 'wedge': {
      const s = l / 2;
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.2); ctx.lineTo(s, s * 0.8); ctx.lineTo(-s, s * 0.8);
      ctx.closePath();
      if (fill) ctx.fill(); else ctx.stroke();
      break;
    }
    case 'needle':
      ctx.lineWidth = Math.max(1.5, w);
      ctx.beginPath(); ctx.moveTo(-l / 2, 0); ctx.lineTo(l / 2, 0); ctx.stroke();
      ctx.beginPath(); ctx.arc(l / 2, 0, 3, 0, TAU); ctx.fill();
      break;
    case 'parallelogram': {
      const skew = w * 0.7;
      ctx.beginPath();
      ctx.moveTo(-l / 2 + skew, -w / 2);
      ctx.lineTo(l / 2 + skew, -w / 2);
      ctx.lineTo(l / 2 - skew, w / 2);
      ctx.lineTo(-l / 2 - skew, w / 2);
      ctx.closePath();
      if (fill) ctx.fill(); else ctx.stroke();
      break;
    }
    case 'trapezoid': {
      ctx.beginPath();
      ctx.moveTo(-l * 0.3, -w / 2);
      ctx.lineTo(l * 0.3, -w / 2);
      ctx.lineTo(l / 2, w / 2);
      ctx.lineTo(-l / 2, w / 2);
      ctx.closePath();
      if (fill) ctx.fill(); else ctx.stroke();
      break;
    }
    case 'arc-segment': {
      const r = l / 2;
      ctx.lineWidth = Math.max(2, w);
      ctx.beginPath();
      ctx.arc(0, 0, r, -Math.PI * 0.4, Math.PI * 0.65);
      ctx.stroke();
      break;
    }
    case 'striped-plane': {
      if (fill) ctx.fillRect(-l / 2, -w / 2, l, w);
      ctx.save();
      ctx.lineWidth = 1;
      const step = 6;
      ctx.beginPath();
      for (let x = -l / 2 + step; x < l / 2; x += step) {
        ctx.moveTo(x, -w / 2); ctx.lineTo(x + w * 0.5, w / 2);
      }
      ctx.stroke();
      ctx.restore();
      break;
    }
    case 'grid-cross': {
      ctx.lineWidth = Math.max(1.5, w * 0.3);
      ctx.beginPath();
      ctx.moveTo(-l / 2, 0); ctx.lineTo(l / 2, 0);
      ctx.moveTo(0, -l * 0.35); ctx.lineTo(0, l * 0.35);
      ctx.stroke();
      // Ticks
      for (let x = -l / 2 + 10; x <= l / 2 - 10; x += 15) {
        ctx.beginPath(); ctx.moveTo(x, -4); ctx.lineTo(x, 4); ctx.stroke();
      }
      break;
    }
    case 'frame-box': {
      ctx.lineWidth = Math.max(1.5, w * 0.25);
      ctx.strokeRect(-l / 2, -w / 2, l, w);
      ctx.beginPath();
      ctx.moveTo(-l / 2, -w / 2); ctx.lineTo(l / 2, w / 2);
      ctx.stroke();
      break;
    }
  }
}

export function drawDecor(ctx: CanvasRenderingContext2D, d: any) {
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.rotate(d.rot);
  ctx.fillStyle = 'rgba(30,27,22,0.28)';
  ctx.strokeStyle = 'rgba(30,27,22,0.28)';
  switch (d.kind) {
    case 'cross':
      ctx.fillRect(-d.size / 2, -3, d.size, 6);
      ctx.fillRect(-3, -d.size / 2, 6, d.size);
      break;
    case 'arc':
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, d.size, 0.3, Math.PI * 1.1); ctx.stroke();
      break;
    case 'outline':
      ctx.lineWidth = 2;
      ctx.strokeRect(-d.size / 2, -d.size * 0.35, d.size, d.size * 0.7);
      break;
    case 'dots':
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.arc(i * 15 - 22, 0, 3, 0, TAU); ctx.fill();
      }
      break;
  }
  ctx.restore();
}

export function drawFar(ctx: CanvasRenderingContext2D, kind: number, s: number) {
  ctx.lineWidth = 2;
  switch (kind) {
    case 0: ctx.strokeRect(-s / 2, -s / 3, s, s * 0.66); break;
    case 1: ctx.beginPath(); ctx.arc(0, 0, s / 2, 0, TAU); ctx.stroke(); break;
    case 2:
      ctx.beginPath();
      ctx.moveTo(-s / 2, s / 3); ctx.lineTo(s / 2, s / 3); ctx.lineTo(0, -s / 2);
      ctx.closePath(); ctx.stroke();
      break;
  }
}
