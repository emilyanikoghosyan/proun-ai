import type { LevelConfig, LevelPalette } from '../levels/levelConfig';

export const WORLD_SEED = ((parseInt(new URLSearchParams(location.search).get('seed') || "137", 10) || 137) >>> 0);

/* ────────────────────────────────────────────────────────────────
   Значения ниже — живые привязки (live bindings) модуля: они
   объявлены через `let` и переприсваиваются в applyLevelConfig().
   Импортёры читают их как обычно и автоматически видят палитру
   и лады активного уровня — переписывать места вызова не нужно.
   Стартовые значения = Уровень 1 (канон), поэтому без вызова
   applyLevelConfig() поведение движка не меняется.
   ──────────────────────────────────────────────────────────────── */

// ---------- палитра ----------
export let PAPER  = '#E7DFCC';
export let INK    = '#1E1B16';
export let RED    = '#BF3B2B';
export let OCHRE  = '#C99B3F';
export let BLUE   = '#3F5666';
export let CREAM  = '#F2EBD9';
export let PAPER_LIGHT = [241, 235, 222];
export let PAPER_DARK = [217, 205, 178];
export let ENERGY_COLOR = [RED, INK, OCHRE, BLUE];

/* ════════════════════════════════════════════════════════════════
   МУЗЫКАЛЬНАЯ ТЕОРИЯ — Мессиан
   ════════════════════════════════════════════════════════════════ */
export let ROOT = 36.708;                         // D1 — корень мира
export let MODES = [
  [0, 1, 3, 4, 6, 7, 9, 10],               // лад 2 (октатоника) — красный
  [0, 2, 3, 4, 6, 7, 8, 10, 11],           // лад 3 — чернильный
  [0, 2, 4, 5, 6, 8, 10, 11],              // лад 6 — охряный
  [0, 1, 5, 6, 7, 11]                      // лад 5 — синий (птицы, тритоны)
];
export const OCT    = [0, 0, 1, 2];               // регистр энергии (D1=36.7Hz sub-bass, D2=73.4Hz bass)
export const VOWELS = [[600, 1040], [270, 720], [430, 1900], [320, 2350]]; // форманты F1,F2
export let DRIVE  = [2.4, 1.6, 2.0, 1.2];         // перегруз волнообразователя

// необратимый ритм: палиндром с добавленными длительностями (1.5)
export const DUR_POOL = [1, 1, 1.5, 2, 3];
export const RING_RATIO = [1, 1.5, 2, 3];          // часовые передачи: внешние медленнее

/**
 * Применяет одну палитру к живым привязкам.
 * Массивы мутируются на месте — вызывается покадрово при высотных
 * полосах, лишних аллокаций в кадре быть не должно.
 */
export function applyPalette(p: LevelPalette): void {
  if (!p) return;
  if (p.paper) PAPER = p.paper;
  if (p.ink) INK = p.ink;
  if (p.red) RED = p.red;
  if (p.ochre) OCHRE = p.ochre;
  if (p.blue) BLUE = p.blue;
  if (p.cream) CREAM = p.cream;
  if (p.paperLight && p.paperLight.length === 3) {
    PAPER_LIGHT[0] = p.paperLight[0]; PAPER_LIGHT[1] = p.paperLight[1]; PAPER_LIGHT[2] = p.paperLight[2];
  }
  if (p.paperDark && p.paperDark.length === 3) {
    PAPER_DARK[0] = p.paperDark[0]; PAPER_DARK[1] = p.paperDark[1]; PAPER_DARK[2] = p.paperDark[2];
  }
  if (p.energyColors && p.energyColors.length === 4) {
    for (let i = 0; i < 4; i++) ENERGY_COLOR[i] = p.energyColors[i];
  } else {
    ENERGY_COLOR[0] = RED; ENERGY_COLOR[1] = INK; ENERGY_COLOR[2] = OCHRE; ENERGY_COLOR[3] = BLUE;
  }
}

/** Корень мира в Гц — меняется при входе в новую высотную полосу. */
export function setRoot(hz: number): void {
  if (typeof hz === 'number' && hz > 0) ROOT = hz;
}

/**
 * Применяет палитру и музыкальную теорию уровня к живым привязкам модуля.
 * Вызывается движком при инициализации и при смене уровня.
 * Некорректные или отсутствующие поля игнорируются — остаётся канон.
 */
export function applyLevelConfig(cfg: LevelConfig): void {
  applyPalette(cfg && cfg.palette);

  const a = cfg && cfg.audio;
  if (a) {
    if (typeof a.rootNote === 'number' && a.rootNote > 0) ROOT = a.rootNote;
    if (a.modes && a.modes.length === 4 && a.modes.every(m => m && m.length > 0)) {
      MODES = a.modes.map(m => m.slice());
    }
    if (a.drive && a.drive.length === 4) DRIVE = a.drive.slice();
  }
}
