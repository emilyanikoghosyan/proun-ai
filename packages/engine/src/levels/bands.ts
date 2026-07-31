import { LevelConfig, LevelBand, LevelPalette, LevelFieldParams } from './levelConfig';

/* ────────────────────────────────────────────────────────────────
   Разрешение высотных полос.

   Полосы задаются снизу вверх. Между центрами соседних полос
   палитра интерполируется, поэтому среда меняется плавно, а не
   щелчком. Полоса «активна» (для звука и генерации) там, где
   высота попала в её диапазон.

   Смешанная палитра кэшируется по квантованному коэффициенту:
   строки цветов пересобираются только когда смесь реально
   сдвинулась, а не каждый кадр — рендер не должен мусорить.
   ──────────────────────────────────────────────────────────────── */

const BLEND_STEPS = 96;

function hexToRgb(h: string): [number, number, number] {
  const s = h.charAt(0) === '#' ? h.slice(1) : h;
  const v = parseInt(s.length === 3
    ? s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2)
    : s, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function toHex(n: number): string {
  const c = Math.max(0, Math.min(255, Math.round(n)));
  return (c < 16 ? '0' : '') + c.toString(16);
}

function mixHex(a: string, b: string, t: number): string {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const A = hexToRgb(a), B = hexToRgb(b);
  return '#'
    + toHex(A[0] + (B[0] - A[0]) * t)
    + toHex(A[1] + (B[1] - A[1]) * t)
    + toHex(A[2] + (B[2] - A[2]) * t);
}

function mixTriplet(a: number[], b: number[], t: number): [number, number, number] {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t
  ];
}

function mixPalette(a: LevelPalette, b: LevelPalette, t: number): LevelPalette {
  const ea = a.energyColors, eb = b.energyColors;
  const energyColors: string[] = [];
  for (let i = 0; i < 4; i++) {
    energyColors.push(mixHex(ea[i % ea.length], eb[i % eb.length], t));
  }
  return {
    paper: mixHex(a.paper, b.paper, t),
    ink: mixHex(a.ink, b.ink, t),
    red: mixHex(a.red, b.red, t),
    ochre: mixHex(a.ochre, b.ochre, t),
    blue: mixHex(a.blue, b.blue, t),
    cream: mixHex(a.cream, b.cream, t),
    paperLight: mixTriplet(a.paperLight, b.paperLight, t),
    paperDark: mixTriplet(a.paperDark, b.paperDark, t),
    energyColors
  };
}

/**
 * Дополнение палитры по светлоте (255 − k).
 * Применяется, когда мир выворачивается у своего знака: бумага уходит
 * в тень, краски — в свои дополнения, контраст сохраняется.
 */
export function invertPalette(p: LevelPalette): LevelPalette {
  const inv = (h: string) => {
    const c = hexToRgb(h);
    return '#' + toHex(255 - c[0]) + toHex(255 - c[1]) + toHex(255 - c[2]);
  };
  const invTriplet = (t: number[]): [number, number, number] =>
    [255 - t[0], 255 - t[1], 255 - t[2]];
  return {
    paper: inv(p.paper),
    ink: inv(p.ink),
    red: inv(p.red),
    ochre: inv(p.ochre),
    blue: inv(p.blue),
    cream: inv(p.cream),
    paperLight: invTriplet(p.paperLight),
    paperDark: invTriplet(p.paperDark),
    energyColors: p.energyColors.map(inv)
  };
}

/** Индекс полосы, в которой находится данная высота (метры). */
export function bandIndexAt(cfg: LevelConfig, altitude: number): number {
  const bands = cfg.bands;
  if (!bands || bands.length === 0) return -1;
  let idx = 0;
  for (let i = 0; i < bands.length; i++) {
    if (altitude >= bands[i].from) idx = i;
  }
  return idx;
}

export function bandAt(cfg: LevelConfig, altitude: number): LevelBand | null {
  const i = bandIndexAt(cfg, altitude);
  return i < 0 ? null : (cfg.bands as LevelBand[])[i];
}

/**
 * Доля угловатых механизмов на данной высоте.
 * Читается генератором для каждого чанка по его собственной высоте,
 * поэтому чанки соседних полос генерируются правильно независимо
 * от того, где сейчас игрок.
 */
export function prounChanceAt(cfg: LevelConfig, altitude: number): number {
  const b = bandAt(cfg, altitude);
  if (b && typeof b.prounChance === 'number') return b.prounChance;
  return 0.45; // канон
}

/**
 * Параметры поля расстояний на данной высоте.
 * null — у уровня поля нет, движок рисует обычный бумажный фон.
 */
export function bandField(cfg: LevelConfig, altitude: number): LevelFieldParams | null {
  if (!cfg) return null;
  const b = bandAt(cfg, altitude);
  if (b && b.field) return b.field;
  return cfg.field || null;
}

/**
 * Цвет ступени высоты: один цвет на каждые ambientStepM метров,
 * переключение разом на границе. Возвращает пару тонов для поля —
 * тёмный и светлый — чтобы силуэт оставался таким же резким,
 * а менялся только цвет. null — ступени не заданы.
 */
export function ambientStepAt(
  cfg: LevelConfig,
  altitude: number
): { index: number; hex: string; lo: [number, number, number]; hi: [number, number, number] } | null {
  const steps = cfg && cfg.ambientSteps;
  if (!steps || steps.length === 0) return null;
  const stepM = cfg.ambientStepM && cfg.ambientStepM > 0 ? cfg.ambientStepM : 500;
  const i = Math.max(0, Math.min(steps.length - 1, Math.floor(altitude / stepM)));
  const c = hexToRgb(steps[i]);
  const hi: [number, number, number] = [c[0] / 255, c[1] / 255, c[2] / 255];
  // тёмный тон — та же краска, погашенная почти до фона
  const lo: [number, number, number] = [hi[0] * 0.10, hi[1] * 0.10, hi[2] * 0.10];
  return { index: i, hex: steps[i], lo, hi };
}

let cacheKey = '';
let cached: LevelPalette | null = null;

/**
 * Палитра на данной высоте: интерполяция между центрами соседних полос.
 * Ниже центра первой и выше центра последней — палитра полосы без смеси.
 */
export function paletteAt(cfg: LevelConfig, altitude: number): LevelPalette {
  const bands = cfg.bands;
  if (!bands || bands.length === 0) return cfg.palette;

  // центр полосы = середина между её началом и началом следующей
  const centre = (i: number): number => {
    const from = bands[i].from;
    const to = i + 1 < bands.length ? bands[i + 1].from : from + (from - (i > 0 ? bands[i - 1].from : 0) || 1000);
    return (from + to) / 2;
  };

  let lo = 0;
  for (let i = 0; i < bands.length; i++) {
    if (altitude >= centre(i)) lo = i;
  }

  let hi = lo;
  let t = 0;
  if (altitude < centre(0)) {
    lo = hi = 0;
  } else if (lo < bands.length - 1) {
    hi = lo + 1;
    if (bands[hi].blend === false) {
      // Инвертированная полоса: переключение на самой границе, без смеси.
      t = altitude >= bands[hi].from ? 1 : 0;
    } else {
      const c0 = centre(lo), c1 = centre(hi);
      t = c1 > c0 ? (altitude - c0) / (c1 - c0) : 0;
      t = Math.max(0, Math.min(1, t));
    }
  }

  const q = Math.round(t * BLEND_STEPS) / BLEND_STEPS;
  const key = cfg.id + ':' + lo + ':' + hi + ':' + q;
  if (key === cacheKey && cached) return cached;

  cached = lo === hi ? bands[lo].palette : mixPalette(bands[lo].palette, bands[hi].palette, q);
  cacheKey = key;
  return cached;
}
