export interface LevelPalette {
  paper: string;
  ink: string;
  red: string;
  ochre: string;
  blue: string;
  cream: string;
  paperLight: [number, number, number];
  paperDark: [number, number, number];
  energyColors: string[];
}

export interface LevelAudioConfig {
  rootNote: number;
  modes: number[][];
  drive: number[];
  ambienceUrl?: string;
}

/**
 * Высотная полоса («биом»): своя среда на своём участке подъёма.
 * Полосы задаются снизу вверх; между соседними палитра интерполируется,
 * поэтому переход читается как плавная смена среды, а не как переключение.
 */
export interface LevelBand {
  name: string;
  /** нижняя граница полосы в метрах (первая полоса должна начинаться с 0) */
  from: number;
  palette: LevelPalette;
  /** доля угловатых (proun) механизмов, 0..1. Канон — 0.45 */
  prounChance?: number;
  /** корень полосы в Гц; звучит при входе в полосу */
  rootNote?: number;
  /**
   * false — палитра не смешивается с предыдущей полосой, а переключается
   * на границе. Нужно там, где полосы инвертированы друг относительно
   * друга: смесь тёмного-по-светлому со светлым-по-тёмному проходит через
   * точку, где бумага и чернила совпадают, и мир становится нечитаем.
   * По умолчанию true.
   */
  blend?: boolean;
  /** параметры поля расстояний для этой полосы */
  field?: LevelFieldParams;
}

/** Настройки WebGL-поля метаболов (по мотивам @kynd, 2016). */
export interface LevelFieldParams {
  /** сила гладкого объединения; мало — тела сливаются издалека */
  k: number;
  /** порог поля: где оно становится силуэтом */
  threshold: number;
  /** ширина сглаживания края в пикселях */
  edge: number;
  /** 0 — тела на бумаге; 1 — фигура и фон меняются местами */
  invert: number;
}

export interface LevelConfig {
  id: number;
  name: string;
  artist: string;
  usePrimitives: boolean;
  targetAltitude: number;
  palette: LevelPalette;
  audio: LevelAudioConfig;
  assetsDir: string;
  description?: string;
  /** высотные полосы; если не заданы, уровень одноклиматный (как канон) */
  bands?: LevelBand[];
  /** 'fluid' — круглая, текучая пластика вместо угловатой супрематической */
  shapeLanguage?: 'suprematist' | 'fluid';
  /** слияние четырёх энергий игрока в одну массу (метаболы) */
  metaballs?: boolean;
  /**
   * WebGL-поле расстояний под игрой вместо бумажного фона.
   * Если WebGL недоступен, движок молча возвращается к 2D-фону.
   */
  field?: LevelFieldParams;
  /**
   * Цвет поля меняется ступенями по высоте: один цвет на ступень,
   * переключение разом на границе, без перетекания. Полосы задают
   * пластику и звук, ступени — только цвет.
   */
  ambientSteps?: string[];
  /** высота одной ступени в метрах; по умолчанию 500 */
  ambientStepM?: number;
}
