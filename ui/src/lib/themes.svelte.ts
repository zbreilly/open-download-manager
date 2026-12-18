// Theme engine: colour profiles that restyle every window.
//
// A profile is a small JSON document: ~20 named colours, outline widths,
// fonts, and references to imported images (panel art, button icons, button
// skins). The engine derives every design token in tokens.css from it and
// sets them on <html>, so a profile overrides the built-in light/dark themes
// without touching the stylesheet.
//
// A profile can also pick an interface style (<html data-theme-style>, see
// theme-styles.css), which reshapes the windows rather than recolouring them,
// and two ambient effects drawn behind or over the windows (lib/effects).
//
// Storage (the app's key-value store, shared by all windows):
//   theme_profiles      JSON array of the user's saved profiles
//   theme_active        id of the profile in use ('' = built-in light/dark)
//   theme_asset.<id>    one imported file as a data: URL
// Windows stay in sync through two broadcast events: `theme_preview` (a
// profile being edited in the Theme studio) and `theme_changed` (re-read the
// saved state).
import { api, on } from './ipc';
import { setThemeOverride } from './theme';
import { setMatrixRain } from './effects/matrix-rain';
import { setSakuraPetals } from './effects/sakura-petals';
import { setSnowfall } from './effects/snowfall';
// the ready-made themes that are built in (see "themes that ship with the app")
import lcarsProfile from '../../../themes/lcars.odmtheme?profile';
import sakuraProfile from '../../../themes/sakura.odmtheme?profile';
import terminalProfile from '../../../themes/terminal.odmtheme?profile';
import yukiProfile from '../../../themes/yuki.odmtheme?profile';

// ------------------------------------------------------------------ model

export const COLOR_KEYS = [
  'window', 'chrome', 'panel', 'panel2', 'field', 'raised', 'popup',
  'text', 'textMuted', 'accent',
  'green', 'amber', 'red', 'violet', 'teal', 'pink', 'orange',
  'outlineWindow', 'outlinePanel', 'outlineControl', 'divider',
  'glow1', 'glow2',
] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];
export type ThemeColors = Record<ColorKey, string>;

export const COLOR_GROUPS: { title: string; keys: { key: ColorKey; label: string; hint?: string }[] }[] = [
  { title: 'Windows & layers', keys: [
    { key: 'window', label: 'Window background' },
    { key: 'chrome', label: 'Header, sidebar, status bar' },
    { key: 'panel', label: 'Panels & dialogs' },
    { key: 'panel2', label: 'Cards, table header' },
    { key: 'field', label: 'Text fields' },
    { key: 'raised', label: 'Raised items' },
    { key: 'popup', label: 'Menus & pop-ups' },
  ] },
  { title: 'Outlines', keys: [
    { key: 'outlineWindow', label: 'Window outline' },
    { key: 'outlinePanel', label: 'Layer outline', hint: 'panels, menus, dialogs' },
    { key: 'outlineControl', label: 'Control outline', hint: 'buttons, fields, cards' },
    { key: 'divider', label: 'Row dividers' },
  ] },
  { title: 'Text', keys: [
    { key: 'text', label: 'Text' },
    { key: 'textMuted', label: 'Secondary text' },
  ] },
  { title: 'Accent & status', keys: [
    { key: 'accent', label: 'Accent', hint: 'primary buttons, progress, selection' },
    { key: 'green', label: 'Green', hint: 'complete, resume' },
    { key: 'amber', label: 'Amber', hint: 'paused, limits' },
    { key: 'red', label: 'Red', hint: 'failed, delete' },
    { key: 'violet', label: 'Violet' },
    { key: 'teal', label: 'Teal' },
    { key: 'pink', label: 'Pink' },
    { key: 'orange', label: 'Orange' },
  ] },
  { title: 'Background glow', keys: [
    { key: 'glow1', label: 'Glow, top left' },
    { key: 'glow2', label: 'Glow, bottom right' },
  ] },
];

export const ART_SLOTS = [
  { id: 'window', label: 'Window background' },
  { id: 'head', label: 'Header' },
  { id: 'side', label: 'Sidebar' },
  { id: 'list', label: 'Download list' },
  { id: 'details', label: 'Details panel' },
  { id: 'status', label: 'Status bar' },
  { id: 'dialog', label: 'Dialog windows' },
] as const;
export type ArtSlot = (typeof ART_SLOTS)[number]['id'];
export type ArtFit = 'cover' | 'contain' | 'stretch' | 'tile' | 'custom';
export interface PanelArt {
  asset: string;
  fit: ArtFit;
  /** 0..0.95: how much of the panel's own colour lies over the picture. */
  tint: number;
  /** Where the picture sits in the panel, as CSS background-position percentages (50, 50 = centred). */
  x: number;
  y: number;
  /** Picture width as a percentage of the panel's width; used by 'custom' and 'tile'. */
  size: number;
}
export const ART_DEFAULTS = { fit: 'cover' as ArtFit, tint: 0.55, x: 50, y: 50, size: 100 };

/** Buttons whose icon can be replaced. `icon` is the built-in icon name. */
export const BUTTON_SLOTS = [
  { icon: 'add-url', label: 'Add URL' },
  { icon: 'resume', label: 'Resume' },
  { icon: 'pause', label: 'Pause' },
  { icon: 'pause-all', label: 'Pause all' },
  { icon: 'delete', label: 'Delete' },
  { icon: 'delete-completed', label: 'Delete completed' },
  { icon: 'start-queue', label: 'Start queue' },
  { icon: 'stop-queue', label: 'Stop queue' },
  { icon: 'scheduler', label: 'Scheduler' },
  { icon: 'site-grabber', label: 'Grabber' },
  { icon: 'speed-limit', label: 'Speed limit' },
  { icon: 'more', label: 'More' },
  { icon: 'options', label: 'Settings' },
  { icon: 'open-file', label: 'Open file' },
  { icon: 'open-folder', label: 'Open folder' },
  { icon: 'copy-link', label: 'Copy link' },
] as const;

/**
 * Interface styles: how the windows are shaped, beyond their colours.
 * Each one is a block of rules in theme-styles.css keyed on <html data-theme-style>.
 */
export const LAYOUT_STYLES = [
  { value: 'standard', label: 'Standard', hint: 'Rounded glass panels.' },
  { value: 'lcars', label: 'Starship deck', hint: 'Colour-blocked pill buttons, curved elbow bars and black consoles, in condensed capitals.' },
  { value: 'matrix', label: 'CRT terminal', hint: 'Square wireframe boxes, scanlines, inverted highlights and a blinking cursor.' },
  { value: 'sakura', label: 'Soft glass', hint: 'Frosted plum glass with soft rose outlines.' },
  { value: 'yuki', label: 'Winter frost', hint: 'Darkened midnight-navy panes with glacier-blue outlines and crisp, high-contrast text.' },
] as const;
export type LayoutStyle = (typeof LAYOUT_STYLES)[number]['value'];
const LAYOUT_IDS = new Set<string>(LAYOUT_STYLES.map((s) => s.value));
/** Strongest code rain: past this the rain is louder than the text. */
export const MAX_RAIN = 0.65;

export interface ThemeProfile {
  v: 1;
  id: string;
  name: string;
  builtin?: boolean;
  /** Which built-in theme the profile sits on (native controls, scrollbars). */
  base: 'dark' | 'light';
  /** How the windows are shaped (see LAYOUT_STYLES). */
  layoutStyle: LayoutStyle;
  /** 0..MAX_RAIN: falling code behind the panels; 0 is off. Off while the window background has a picture. */
  matrixRain: number;
  /** 0..1: cherry blossom petals drifting over the windows; 0 is off. */
  sakuraPetals: number;
  /** 0..1: snow drifting down over the windows; 0 is off. */
  snowfall: number;
  colors: ThemeColors;
  /** 0..1: how see-through the panels and the header/sidebar are. */
  panelOpacity: number;
  chromeOpacity: number;
  /** Background blur behind panels, px. */
  blur: number;
  /** 0..1: strength of the colour glows behind everything. */
  glow: number;
  /** No highlights or drop shadows. */
  flat: boolean;
  outline: { window: number; panel: number; control: number; neon: number; radius: number };
  fonts: { ui: string; mono: string; scale: number; uiAsset?: string; monoAsset?: string };
  art: Partial<Record<ArtSlot, PanelArt>>;
  /** Icon name -> imported image. `tint`: draw it in the button's colour. */
  icons: Record<string, { asset: string; tint: boolean }>;
  /** Background images for ordinary and primary buttons. */
  skin: { button?: string; primary?: string };
}

// ------------------------------------------------------------------ colour maths

export type RGB = [number, number, number];
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s);

export function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToHex([r, g, b]: RGB): string {
  const h = (x: number) => Math.round(clamp(x, 0, 255)).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}
/** h in degrees, s and v in 0..1. */
export function hsvToRgb(h: number, s: number, v: number): RGB {
  h = ((h % 360) + 360) % 360;
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}
export function rgbToHsv([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max ? d / max : 0, max];
}
export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a), y = hexToRgb(b);
  return rgbToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}
export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${Math.round(clamp(a) * 1000) / 1000})`;
}
/** Relative luminance, 0..1. */
export function lum(hex: string): number {
  const f = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
/** Black-ish or white text, whichever reads better on `bg`. */
export const readable = (bg: string) => (lum(bg) > 0.36 ? '#05070C' : '#FFFFFF');
/** Contrast ratio of two colours, 1 (identical) to 21 (black on white). */
export function contrast(a: string, b: string): number {
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// A profile must never make the app unreadable: text, secondary text and the
// warning colours keep a minimum contrast against every surface they are
// drawn on. A colour that falls below it is shown as black or white instead
// (whichever reads better), so warnings and labels cannot be hidden by a
// profile, whether it was imported or made by hand.
const SURFACES = ['window', 'chrome', 'panel', 'panel2', 'field', 'popup'] as const;
const MIN_CONTRAST: [ColorKey, number][] = [['text', 3], ['textMuted', 2], ['red', 2], ['amber', 2]];
const BLACK_INK = '#05070C', WHITE_INK = '#FFFFFF';

/**
 * The colours as the app shows them, and which ones had to be replaced to
 * stay readable.
 */
export function legible(c: ThemeColors): { colors: ThemeColors; fixed: ColorKey[] } {
  const worst = (fg: string) => Math.min(...SURFACES.map((s) => contrast(fg, c[s])));
  const colors = { ...c };
  const fixed: ColorKey[] = [];
  for (const [key, min] of MIN_CONTRAST) {
    if (worst(c[key]) >= min) continue;
    colors[key] = worst(BLACK_INK) >= worst(WHITE_INK) ? BLACK_INK : WHITE_INK;
    fixed.push(key);
  }
  return { colors, fixed };
}

// ------------------------------------------------------------------ built-in profiles

const DARK: ThemeColors = {
  window: '#06080C', chrome: '#141922', panel: '#1B212C', panel2: '#1F2632', field: '#0B0E14', raised: '#2B3444', popup: '#1E2531',
  text: '#F4F6FA', textMuted: '#A6B0C0', accent: '#5B9DFF',
  green: '#3DD68C', amber: '#FFB224', red: '#FF6B78', violet: '#A98BFF', teal: '#2DD4BF', pink: '#F57AB8', orange: '#FF9548',
  outlineWindow: '#343D4D', outlinePanel: '#3A4352', outlineControl: '#343D4D', divider: '#252C39',
  glow1: '#4078FF', glow2: '#9664FF',
};
const LIGHT: ThemeColors = {
  window: '#D3DAE8', chrome: '#FFFFFF', panel: '#FFFFFF', panel2: '#EEF1F7', field: '#F4F6FA', raised: '#E2E7F0', popup: '#FFFFFF',
  text: '#0A0E16', textMuted: '#465064', accent: '#2257E6',
  green: '#0B8043', amber: '#B45B00', red: '#CC2B3B', violet: '#6A3FD9', teal: '#0A7C76', pink: '#C22679', orange: '#C2510C',
  outlineWindow: '#BEC7D6', outlinePanel: '#C4CCDA', outlineControl: '#BEC7D6', divider: '#DCE2EC',
  glow1: '#2257E6', glow2: '#7C4DFF',
};

function make(id: string, name: string, base: 'dark' | 'light', colors: Partial<ThemeColors>, rest: Partial<ThemeProfile> = {}): ThemeProfile {
  return {
    v: 1, id, name, builtin: true, base, layoutStyle: 'standard', matrixRain: 0, sakuraPetals: 0, snowfall: 0,
    colors: { ...(base === 'dark' ? DARK : LIGHT), ...colors },
    panelOpacity: base === 'dark' ? 0.78 : 0.86, chromeOpacity: base === 'dark' ? 0.74 : 0.7, blur: 18, glow: 1, flat: false,
    outline: { window: 0, panel: 1, control: 1, neon: 0, radius: 1 },
    fonts: { ui: 'IBM Plex Sans', mono: 'JetBrains Mono', scale: 1 },
    art: {}, icons: {}, skin: {},
    ...rest,
  };
}
const SOLID = { panelOpacity: 1, chromeOpacity: 1, blur: 0, glow: 0, flat: true };
const BLACK = { window: '#000000', chrome: '#000000', panel: '#000000', panel2: '#0C0C0C', field: '#000000', raised: '#1A1A1A', popup: '#000000', text: '#FFFFFF' };
const WHITE = { window: '#FFFFFF', chrome: '#FFFFFF', panel: '#FFFFFF', panel2: '#F3F3F3', field: '#FFFFFF', raised: '#E8E8E8', popup: '#FFFFFF', text: '#000000' };

/** The two profiles the app ships as its light and dark themes. */
export const defaultProfile = (base: 'dark' | 'light') => make('default', base === 'dark' ? 'Default dark' : 'Default light', base, {});

export const BUILTIN: ThemeProfile[] = [
  make('all-black', 'All black', 'dark',
    { ...BLACK, textMuted: '#B4B4B4', outlineWindow: '#2A2A2A', outlinePanel: '#2A2A2A', outlineControl: '#333333', divider: '#1C1C1C' }, SOLID),
  make('all-white', 'All white', 'light',
    { ...WHITE, textMuted: '#555555', outlineWindow: '#D9D9D9', outlinePanel: '#D9D9D9', outlineControl: '#C8C8C8', divider: '#E6E6E6' }, SOLID),
  make('contrast-dark', 'High contrast dark', 'dark',
    { ...BLACK, panel2: '#000000', textMuted: '#FFFFFF', accent: '#FFE600', green: '#3DFF7C', amber: '#FFC800', red: '#FF5A5A', violet: '#C9A6FF', teal: '#4DF5FF', pink: '#FF8AD8', orange: '#FFA24A',
      outlineWindow: '#FFFFFF', outlinePanel: '#FFFFFF', outlineControl: '#FFFFFF', divider: '#8A8A8A' },
    { ...SOLID, outline: { window: 2, panel: 2, control: 2, neon: 0, radius: 0.5 } }),
  make('contrast-light', 'High contrast light', 'light',
    { ...WHITE, panel2: '#FFFFFF', textMuted: '#000000', accent: '#0033CC', green: '#006B2D', amber: '#8A4500', red: '#B00018', violet: '#4B1FB8', teal: '#005F5A', pink: '#9C0F5F', orange: '#933B00',
      outlineWindow: '#000000', outlinePanel: '#000000', outlineControl: '#000000', divider: '#6E6E6E' },
    { ...SOLID, outline: { window: 2, panel: 2, control: 2, neon: 0, radius: 0.5 } }),
  make('neon-black', 'Black with neon outlines', 'dark',
    { ...BLACK, textMuted: '#9FB4C4', accent: '#00F0FF', green: '#39FF14', amber: '#FFE600', red: '#FF2D55', violet: '#B026FF', teal: '#00FFC8', pink: '#FF2BD6', orange: '#FF7A00',
      outlineWindow: '#FF2BD6', outlinePanel: '#00F0FF', outlineControl: '#0B6E78', divider: '#10262B' },
    { ...SOLID, outline: { window: 2, panel: 1, control: 1, neon: 12, radius: 1 } }),
  make('neon-white', 'White with neon outlines', 'light',
    { ...WHITE, textMuted: '#4A4458', accent: '#D600B0', green: '#00A83C', amber: '#D97A00', red: '#F0003C', violet: '#7A00FF', teal: '#00A5A0', pink: '#FF00C8', orange: '#F25C00',
      outlineWindow: '#7A00FF', outlinePanel: '#FF00C8', outlineControl: '#C9A2E8', divider: '#F0DDF5' },
    { ...SOLID, outline: { window: 2, panel: 1, control: 1, neon: 10, radius: 1 } }),
];

// ------------------------------------------------------------------ validation
// Profiles come from disk and from imported files: nothing in one is trusted.
// Every value that ends up in CSS is checked against a strict shape.

// A stored file is a PNG the app wrote itself, or a font (see `cleanAsset`).
const ASSET_RE = /^data:(image\/png|font\/(ttf|otf|woff2?));base64,[A-Za-z0-9+/]+=*$/;
export const isAssetUrl = (s: unknown): s is string => typeof s === 'string' && s.length <= MAX_ASSET && ASSET_RE.test(s);
export const isImageUrl = (s: unknown): s is string => isAssetUrl(s) && s.startsWith('data:image/');
/** Largest stored file, as a data: URL (a rebuilt picture can be larger than the file it came from). */
export const MAX_ASSET = 15_000_000;
/** Largest file that can be imported, in bytes. */
export const MAX_IMPORT = 6 * 1024 * 1024;
/**
 * Longest side a picture is drawn at when the window turns it into a PNG.
 * Photos are scaled down to it: as PNGs they grow several times larger than
 * the JPEG or WebP they came from.
 */
const RASTER_SIDE = 2048;

/**
 * Draw a picture in the window and return it as a PNG. `kind` only words
 * the errors. An SVG is a document (it can carry scripts, links and other
 * documents), so one is never kept or shared: only the picture it draws is.
 * A JPEG or WebP goes the same way, so the app only ever reads PNGs itself.
 * `upscale`: draw small pictures (icons) larger so they stay sharp.
 */
async function rasterize(dataUrl: string, kind: string, upscale: boolean): Promise<string> {
  const img = new Image();
  img.src = dataUrl;
  try { await img.decode(); } catch { throw new Error(`That ${kind} could not be read`); }
  const w = img.naturalWidth, h = img.naturalHeight;
  if (!w || !h) throw new Error(`That ${kind} has no size; give it a width and height`);
  const side = Math.max(w, h);
  let scale = Math.min(RASTER_SIDE / side, upscale ? Math.max(1, 1024 / side) : 1);
  // a detailed photo can make a PNG larger than the app takes (MAX_IMPORT): draw it smaller until it fits
  for (let tries = 0; ; tries++) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(`That ${kind} could not be read`);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let png: string;
    // throws if the drawing pulled in anything the page may not read
    try { png = canvas.toDataURL('image/png'); } catch { throw new Error(`That ${kind} cannot be used: it embeds other content`); }
    if (png.length * 0.75 <= MAX_IMPORT * 0.9 || tries >= 4) return png;
    scale *= 0.75;
  }
}

/**
 * A file in the form the app keeps. Every picture is decoded and written
 * out again by the app (`clean_theme_asset`), so what is stored, drawn and
 * exported holds the pixels and nothing else the file carried. A JPEG or
 * WebP is first drawn as a PNG. `svg`: also take an SVG (a file the user
 * picked), as the picture it draws.
 */
export async function cleanAsset(dataUrl: unknown, svg = false): Promise<string> {
  const unsupported = 'That file type is not supported, or the file is too large';
  if (typeof dataUrl !== 'string' || dataUrl.length > MAX_ASSET) throw new Error(unsupported);
  let url = dataUrl;
  if (/^data:image\/svg\+xml;base64,/.test(url)) {
    if (!svg) throw new Error(unsupported);
    url = await rasterize(url, 'SVG', true);
  } else if (/^data:image\/(jpeg|webp);base64,/.test(url)) {
    url = await rasterize(url, 'picture', false);
  }
  const clean = await api.cleanThemeAsset(url);
  if (!isAssetUrl(clean)) throw new Error(unsupported);
  return clean;
}
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const ICON_SLOTS = new Set<string>(BUTTON_SLOTS.map((b) => b.icon));
// a font family name goes into CSS inside double quotes: anything that could end the string or the rule is out
const FONT_RE = /^[^"\\;{}<>\u0000-\u001f]{1,80}$/;
export const isFontName = (s: string) => FONT_RE.test(s.trim()) && s.trim().length > 0;
const num = (x: unknown, lo: number, hi: number, d: number) => (typeof x === 'number' && isFinite(x) ? clamp(x, lo, hi) : d);
const assetId = (x: unknown) => (typeof x === 'string' && ID_RE.test(x) ? x : undefined);

/** A clean ThemeProfile from untrusted data, or null. */
export function sanitizeProfile(raw: unknown): ThemeProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, any>;
  const base = r.base === 'light' ? 'light' : 'dark';
  const d = defaultProfile(base);
  if (typeof r.id !== 'string' || !ID_RE.test(r.id)) return null;
  const p: ThemeProfile = { ...d, id: r.id, builtin: false, name: String(r.name ?? 'Untitled').replace(/[\u0000-\u001f]/g, '').slice(0, 60) || 'Untitled' };
  for (const k of COLOR_KEYS) if (isHex(r.colors?.[k])) p.colors[k] = r.colors[k].toUpperCase();
  p.panelOpacity = num(r.panelOpacity, 0.2, 1, d.panelOpacity);
  p.chromeOpacity = num(r.chromeOpacity, 0.2, 1, d.chromeOpacity);
  p.blur = num(r.blur, 0, 40, d.blur);
  p.glow = num(r.glow, 0, 1, d.glow);
  p.flat = !!r.flat;
  p.layoutStyle = LAYOUT_IDS.has(r.layoutStyle) ? r.layoutStyle : 'standard';
  p.matrixRain = num(r.matrixRain, 0, MAX_RAIN, 0);
  p.sakuraPetals = num(r.sakuraPetals, 0, 1, 0);
  p.snowfall = num(r.snowfall, 0, 1, 0);
  p.outline = {
    window: num(r.outline?.window, 0, 8, 0), panel: num(r.outline?.panel, 0, 4, 1), control: num(r.outline?.control, 0, 3, 1),
    neon: num(r.outline?.neon, 0, 30, 0), radius: num(r.outline?.radius, 0, 2, 1),
  };
  const font = (x: unknown, dflt: string) => (typeof x === 'string' && FONT_RE.test(x.trim()) ? x.trim() : dflt);
  p.fonts = {
    ui: font(r.fonts?.ui, d.fonts.ui), mono: font(r.fonts?.mono, d.fonts.mono), scale: num(r.fonts?.scale, 0.85, 1.3, 1),
    uiAsset: assetId(r.fonts?.uiAsset), monoAsset: assetId(r.fonts?.monoAsset),
  };
  p.art = {};
  for (const s of ART_SLOTS) {
    const a = r.art?.[s.id];
    const id = assetId(a?.asset);
    if (id) {
      const fit: ArtFit = ['cover', 'contain', 'stretch', 'tile', 'custom'].includes(a.fit) ? a.fit : 'cover';
      p.art[s.id] = {
        asset: id, fit, tint: num(a.tint, 0, 0.95, 0.5),
        x: num(a.x, -100, 200, 50), y: num(a.y, -100, 200, 50),
        // a tile with no size keeps the picture's own size (0)
        size: num(a.size, fit === 'tile' ? 0 : 5, 400, fit === 'tile' ? 0 : 100),
      };
    }
  }
  // only the listed buttons can get another picture: a profile must not be
  // able to redraw status icons or make one action look like another
  p.icons = {};
  for (const [name, v] of Object.entries(r.icons ?? {})) {
    const id = assetId((v as any)?.asset);
    if (id && ICON_SLOTS.has(name)) p.icons[name] = { asset: id, tint: !!(v as any).tint };
  }
  p.skin = { button: assetId(r.skin?.button), primary: assetId(r.skin?.primary) };
  return p;
}

/** Every asset id a profile refers to. */
export function assetIds(p: ThemeProfile): string[] {
  const ids = [p.fonts.uiAsset, p.fonts.monoAsset, p.skin.button, p.skin.primary,
    ...Object.values(p.art).map((a) => a?.asset), ...Object.values(p.icons).map((i) => i.asset)];
  return [...new Set(ids.filter((x): x is string => !!x))];
}

// ------------------------------------------------------------------ themes that ship with the app
// The ready-made themes that use an interface style are built in, after the
// plain presets. Each is read from its .odmtheme file in the repository's
// `themes` folder (see vite.config.ts), so the file people download and the
// built-in profile are the same thing. The profile is here from the start;
// its pictures and fonts are a chunk of their own, fetched the first time a
// window needs one.
//
// Those files are the app's own: they are never written to the database,
// listed in the file index or removed with a profile. A profile the user
// makes from one of these themes keeps pointing at them by id.

type ShippedFiles = () => Promise<{ default: Record<string, string> }>;
const SHIPPED: { id: string; profile: unknown; files: ShippedFiles }[] = [
  { id: 'lcars', profile: lcarsProfile, files: () => import('../../../themes/lcars.odmtheme?assets') },
  { id: 'sakura', profile: sakuraProfile, files: () => import('../../../themes/sakura.odmtheme?assets') },
  { id: 'matrix-terminal', profile: terminalProfile, files: () => import('../../../themes/terminal.odmtheme?assets') },
  { id: 'yuki', profile: yukiProfile, files: () => import('../../../themes/yuki.odmtheme?assets') },
];
/** Asset id → the files of the built-in theme it belongs to. */
const shippedFiles = new Map<string, ShippedFiles>();
for (const s of SHIPPED) {
  // checked like any other profile: a theme file is data, whoever wrote it
  const p = s.profile && typeof s.profile === 'object' ? sanitizeProfile({ ...s.profile, id: s.id }) : null;
  if (!p) continue;
  BUILTIN.push({ ...p, builtin: true });
  for (const id of assetIds(p)) shippedFiles.set(id, s.files);
}

// ------------------------------------------------------------------ assets

const assets = new Map<string, string>();
const newId = (prefix: string) => prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const newProfileId = () => newId('p');

// Every stored file is listed in an index, so files that no saved profile
// uses (an import that was never saved, a picture that was replaced) can be
// found and removed instead of staying in the database for good.
const ASSET_INDEX = 'theme_assets';
/** The listed file ids. Throws if the database cannot be read: that is not an empty list. */
async function readIndex(): Promise<string[]> {
  const raw = await api.kvGet(ASSET_INDEX);
  try {
    const list = JSON.parse(raw || '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && ID_RE.test(x)) : [];
  } catch {
    return [];
  }
}

/** Store an imported file (cleaned first, see `cleanAsset`); returns its asset id. */
export async function putAsset(dataUrl: unknown, svg = false): Promise<string> {
  const clean = await cleanAsset(dataUrl, svg);
  const id = newId('a');
  // listed before it is stored: a file can be listed and missing, never stored and unlisted
  await api.kvSet(ASSET_INDEX, JSON.stringify([...(await readIndex()), id]));
  assets.set(id, clean);
  await api.kvSet(`theme_asset.${id}`, clean);
  return id;
}

/**
 * Remove every stored file that is not in `keep`. Call only when nothing
 * unsaved can refer to a file: right after saving, or before the Theme
 * studio has any draft.
 *
 * Does nothing unless the saved profiles were read in full
 * (`themeState.complete`): `keep` is built from them, and a list that is
 * short because the database could not be read, or because an entry was
 * not understood, would otherwise get the files of the missing profiles
 * deleted.
 */
export async function collectAssets(keep: Iterable<string>) {
  if (!themeState.complete) return;
  // a built-in theme's files are not stored, so they are not listed either
  const wanted = new Set([...keep].filter((id) => !shippedFiles.has(id)));
  const listed = await readIndex();
  await dropAssets(listed.filter((id) => !wanted.has(id)));
  await api.kvSet(ASSET_INDEX, JSON.stringify([...wanted]));
}
export const assetUrl = (id: string | undefined) => (id ? assets.get(id) : undefined);

async function loadAssets(ids: string[]) {
  await Promise.all(ids.filter((id) => !assets.has(id)).map(async (id) => {
    const shipped = shippedFiles.get(id);
    if (shipped) {
      // a built-in theme's file: from the app itself, not the database
      const v = await shipped().then((m) => m.default[id], () => undefined);
      if (isAssetUrl(v)) assets.set(id, v);
      return;
    }
    const v = await api.kvGet(`theme_asset.${id}`).catch(() => null);
    if (isAssetUrl(v)) { assets.set(id, v); return; }
    if (!v) return;
    // stored by a version that kept files as they were picked: clean it now, once
    const clean = await cleanAsset(v, true).catch(() => null);
    if (!clean) return;
    assets.set(id, clean);
    await api.kvSet(`theme_asset.${id}`, clean).catch(() => {});
  }));
}
/** Free the stored copies of assets no saved profile uses any more. */
async function dropAssets(ids: string[]) {
  for (const id of ids) {
    // a built-in theme's files stay: nothing of them is stored
    if (shippedFiles.has(id)) continue;
    assets.delete(id);
    await api.kvSet(`theme_asset.${id}`, '').catch(() => {});
  }
}

// ------------------------------------------------------------------ applying

/** Reactive state the UI reads: icon overrides, and what is saved. */
export const themeState = $state({
  icons: {} as Record<string, { url: string; tint: boolean }>,
  profiles: [] as ThemeProfile[],
  activeId: '',
  /** `profiles` is everything that is saved: the list was read and every entry understood. */
  complete: false,
  /** The saved profiles could not be read at all (a database error). */
  unreadable: false,
});

const STYLE_ID = 'odm-theme';
let setProps: string[] = [];

function tokens(p: ThemeProfile): Record<string, string> {
  const c = legible(p.colors).colors, dark = p.base === 'dark';
  const soft = dark ? 0.17 : 0.13;
  const t: Record<string, string> = {
    '--bg': c.window,
    '--surface': c.panel, '--surface-2': c.panel2, '--surface-sunken': c.field, '--raised': c.raised,
    '--border': c.outlineControl, '--border-subtle': c.divider,
    '--text': c.text, '--text-muted': c.textMuted,
    '--accent': c.accent, '--accent-hi': mix(c.accent, '#FFFFFF', 0.2), '--accent-lo': mix(c.accent, '#000000', 0.16),
    '--on-accent': readable(c.accent), '--accent-soft': rgba(c.accent, soft + 0.03), '--accent-glow': rgba(c.accent, p.flat ? 0 : 0.35),
    '--row-selected': rgba(c.accent, soft),
    '--hover': rgba(c.text, 0.075), '--tint': rgba(c.text, 0.04),
    '--track': mix(c.panel, c.text, 0.17), '--switch-off': mix(c.panel, c.text, 0.3),
    '--muted-soft': rgba(c.textMuted, 0.14),
    '--glass': rgba(c.panel, p.panelOpacity), '--glass-chrome': rgba(c.chrome, p.chromeOpacity), '--glass-pop': rgba(c.popup, Math.max(0.9, p.panelOpacity)),
    '--glass-border': c.outlinePanel,
    '--glass-hi': p.flat ? 'transparent' : dark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.95)',
    '--glow-1': rgba(c.glow1, 0.26 * p.glow), '--glow-2': rgba(c.glow2, 0.2 * p.glow), '--glow-3': rgba(c.teal, 0.1 * p.glow),
    '--scrim': rgba(mix(c.window, '#000000', 0.6), dark ? 0.6 : 0.36),
    '--btn-bg': dark ? rgba(c.text, 0.055) : rgba(c.panel, 0.75),
    '--on-danger': readable(c.red),
    '--blur': p.blur > 0 ? `blur(${p.blur}px) saturate(150%)` : 'none',
    '--outline-w': `${p.outline.panel}px`, '--outline-control-w': `${p.outline.control}px`,
    '--outline-window-w': `${p.outline.window}px`, '--outline-window': c.outlineWindow,
    '--outline-neon': p.outline.neon > 0 ? `0 0 ${p.outline.neon}px ${rgba(c.outlinePanel, 0.75)}` : '0 0 0 transparent',
    '--outline-window-neon': p.outline.neon > 0 ? `inset 0 0 ${p.outline.neon * 1.5}px ${rgba(c.outlineWindow, 0.7)}` : '0 0 0 transparent',
    // the starship deck is set in a condensed face: if the profile's font is
    // missing, fall back to another condensed one before the regular sans
    '--font-ui': `"${p.fonts.uiAsset ? 'ODM Custom UI' : p.fonts.ui}", ${p.layoutStyle === 'lcars' ? '"Bahnschrift Condensed", "Fira Sans Condensed", "Nimbus Sans Narrow", "Arial Narrow", ' : ''}"IBM Plex Sans", system-ui, sans-serif`,
    '--font-mono': `"${p.fonts.monoAsset ? 'ODM Custom Mono' : p.fonts.mono}", "JetBrains Mono", ui-monospace, monospace`,
  };
  if (p.flat) { t['--shadow-card'] = '0 0 0 transparent'; t['--shadow-pop'] = '0 0 0 transparent'; }
  for (const h of ['green', 'amber', 'red', 'violet', 'teal', 'pink', 'orange'] as const) {
    t[`--${h}`] = c[h];
    t[`--${h}-soft`] = rgba(c[h], soft);
  }
  const radius = { sm: 5, md: 8, lg: 10, xl: 12 };
  for (const [k, v] of Object.entries(radius)) t[`--r-${k}`] = `${Math.round(v * p.outline.radius * 10) / 10}px`;
  const fs = { xs: 11, sm: 12, md: 13, lg: 14, xl: 15, hero: 40 };
  for (const [k, v] of Object.entries(fs)) t[`--fs-${k}`] = `${Math.round(v * p.fonts.scale * 10) / 10}px`;
  return t;
}

const ART_CSS: Record<ArtSlot, { sel: string; color: (c: ThemeColors) => string }> = {
  window: { sel: 'body', color: (c) => c.window },
  head: { sel: '.art-head', color: (c) => c.chrome },
  side: { sel: '.art-side', color: (c) => c.chrome },
  list: { sel: '.art-list', color: (c) => c.panel },
  details: { sel: '.art-details', color: (c) => c.panel },
  status: { sel: '.art-status', color: (c) => c.chrome },
  dialog: { sel: '.dialog, .art-dialog', color: (c) => c.panel },
};
/** The CSS `background` for a piece of panel art: the panel colour washed over the picture, framed as the profile says. */
export function artBackground(p: ThemeProfile, slot: ArtSlot, url: string): string {
  const a = p.art[slot]!;
  const wash = rgba(ART_CSS[slot].color(p.colors), a.tint);
  const r = (n: number) => Math.round(n * 10) / 10;
  const size = a.fit === 'cover' ? 'cover' : a.fit === 'contain' ? 'contain' : a.fit === 'stretch' ? '100% 100%' : a.size > 0 ? `${r(a.size)}% auto` : 'auto';
  return `linear-gradient(${wash},${wash}),url("${url}") ${r(a.x)}% ${r(a.y)}% / ${size} ${a.fit === 'tile' ? 'repeat' : 'no-repeat'}`;
}

function styleSheet(p: ThemeProfile): string {
  const out: string[] = [];
  const face = (family: string, id?: string) => {
    const u = assetUrl(id);
    if (u) out.push(`@font-face{font-family:"${family}";src:url("${u}");font-weight:100 900;font-display:block}`);
  };
  face('ODM Custom UI', p.fonts.uiAsset);
  face('ODM Custom Mono', p.fonts.monoAsset);
  for (const s of ART_SLOTS) {
    const a = p.art[s.id], u = assetUrl(a?.asset);
    if (!a || !isImageUrl(u)) continue;
    // on the starship deck the sidebar is a stack of solid bars: its picture
    // is shown as an emblem in the bay below them instead
    const sel = s.id === 'side' && p.layoutStyle === 'lcars' ? '.art-emblem' : ART_CSS[s.id].sel;
    out.push(`${sel}{background:${artBackground(p, s.id, u)} !important}`);
  }
  const skin = (sel: string, id?: string) => {
    const u = assetUrl(id);
    if (isImageUrl(u)) out.push(`${sel}{background:url("${u}") center / 100% 100% no-repeat !important;border-color:transparent !important;box-shadow:none !important}${sel}:hover:not(:disabled){filter:brightness(1.12)}`);
  };
  skin('.btn:not(.link):not(.primary)', p.skin.button);
  skin('.btn.primary', p.skin.primary);
  return out.join('\n');
}

/** Counts calls to applyProfile: only the latest one may finish. */
let applySeq = 0;

/** Put a profile on this window. `null` returns to the built-in themes. */
export async function applyProfile(p: ThemeProfile | null) {
  const seq = ++applySeq;
  const root = document.documentElement;
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!p) {
    for (const k of setProps) root.style.removeProperty(k);
    setProps = [];
    style?.remove();
    delete root.dataset.themeStyle;
    delete root.dataset.emblem;
    themeState.icons = {};
    setThemeOverride(null);
    setMatrixRain({ strength: 0 });
    setSakuraPetals({ strength: 0 });
    setSnowfall({ strength: 0 });
    return;
  }
  // Read the files first and swap the tokens in one go: clearing them while
  // the files load would flash the default theme between two profiles.
  await loadAssets(assetIds(p));
  // a later call (the Theme studio previews as the user drags) has taken over
  if (seq !== applySeq) return;
  const t = tokens(p);
  for (const k of setProps) if (!(k in t)) root.style.removeProperty(k);
  for (const [k, v] of Object.entries(t)) root.style.setProperty(k, v);
  setProps = Object.keys(t);
  if (p.layoutStyle !== 'standard') root.dataset.themeStyle = p.layoutStyle;
  else delete root.dataset.themeStyle;
  // the starship deck shows the sidebar's picture as an emblem (see styleSheet)
  if (p.layoutStyle === 'lcars' && isImageUrl(assetUrl(p.art.side?.asset))) root.dataset.emblem = '1';
  else delete root.dataset.emblem;
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    document.head.appendChild(style);
  }
  style.textContent = styleSheet(p);
  const icons: Record<string, { url: string; tint: boolean }> = {};
  for (const [name, v] of Object.entries(p.icons)) {
    const u = assetUrl(v.asset);
    if (isImageUrl(u)) icons[name] = { url: u, tint: v.tint };
  }
  themeState.icons = icons;
  setThemeOverride(p.base);
  // rain falls on the window background: a picture there would be hidden by it
  const c = legible(p.colors).colors;
  setMatrixRain({
    strength: isImageUrl(assetUrl(p.art.window?.asset)) ? 0 : p.matrixRain,
    color: c.accent, headColor: c.text, background: c.window,
    font: p.fonts.monoAsset ? 'ODM Custom Mono' : p.fonts.mono,
  });
  setSakuraPetals({ strength: p.sakuraPetals });
  setSnowfall({ strength: p.snowfall });
}

// ------------------------------------------------------------------ saved state

export const findProfile = (id: string): ThemeProfile | null =>
  BUILTIN.find((b) => b.id === id) ?? themeState.profiles.find((x) => x.id === id) ?? null;

/**
 * What a stored `theme_profiles` value holds. `complete` is false when the
 * value is not a list or an entry in it was not understood (and dropped).
 */
export function parseProfiles(raw: string | null): { list: ThemeProfile[]; complete: boolean } {
  if (!raw) return { list: [], complete: true }; // nothing saved yet
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return { list: [], complete: false };
    const list = arr.map(sanitizeProfile).filter((x): x is ThemeProfile => !!x);
    return { list, complete: list.length === arr.length };
  } catch {
    return { list: [], complete: false };
  }
}

async function readSaved() {
  let unreadable = false;
  const [rawList, active] = await Promise.all([
    api.kvGet('theme_profiles').catch(() => { unreadable = true; return null; }),
    api.kvGet('theme_active').catch(() => null),
  ]);
  const { list, complete } = parseProfiles(rawList);
  themeState.profiles = list;
  themeState.unreadable = unreadable;
  themeState.complete = complete && !unreadable;
  themeState.activeId = active && findProfile(active) ? active : '';
}

/** Load the saved profile and keep this window in step with the others. */
export async function initThemeEngine() {
  try {
    await readSaved();
    await applyProfile(findProfile(themeState.activeId));
  } catch {}
  on<unknown>('theme_preview', (raw) => {
    if (raw == null) return void applyProfile(null);
    const r = raw as Record<string, unknown>;
    // a built-in being previewed keeps its flag (sanitizeProfile clears it)
    const p = sanitizeProfile(raw);
    if (p) applyProfile({ ...p, builtin: !!r.builtin });
  });
  on('theme_changed', async () => {
    await readSaved();
    await applyProfile(findProfile(themeState.activeId));
  });
}

/** Show a profile in every window without saving it. */
export function previewEverywhere(p: ThemeProfile | null) {
  return api.broadcast('theme_preview', p);
}

/** Save the user's profiles and choose the one in use; every window follows. */
export async function saveThemes(profiles: ThemeProfile[], activeId: string) {
  // the studio starts from what was read: saving after a failed read would
  // replace every saved profile with an empty list
  if (themeState.unreadable) throw new Error('Your saved themes could not be read, so nothing was saved. Close the Theme studio and open it again.');
  const clean = profiles.filter((p) => !p.builtin);
  const keep = new Set(clean.flatMap(assetIds));
  const gone = themeState.profiles.flatMap(assetIds).filter((id) => !keep.has(id));
  await api.kvSet('theme_profiles', JSON.stringify(clean));
  await api.kvSet('theme_active', activeId);
  await dropAssets([...new Set(gone)]);
  // everything the studio holds is saved now: whatever else is stored is unused
  await collectAssets(keep);
  await api.broadcast('theme_changed', null);
}

// ------------------------------------------------------------------ files

export interface ThemeFile { format: 'odm-theme'; version: 1; profile: ThemeProfile; assets: Record<string, string> }

/** A profile and the files it uses, as the text of a .odmtheme file. */
export async function exportTheme(p: ThemeProfile): Promise<string> {
  const ids = assetIds(p);
  await loadAssets(ids);
  const file: ThemeFile = { format: 'odm-theme', version: 1, profile: { ...p, builtin: false }, assets: {} };
  for (const id of ids) {
    const u = assetUrl(id);
    if (u) file.assets[id] = u;
  }
  return JSON.stringify(file);
}

/**
 * File formats `importTheme` reads. A Claude Prism theme (.prismtheme) is
 * the same document under another name: its colours and panel art land on
 * the matching parts of these windows.
 */
const THEME_FORMATS = new Set(['odm-theme', 'prism-theme']);

/** Read a .odmtheme (or .prismtheme) file. The profile gets a new id; its files are stored. */
export async function importTheme(text: string): Promise<ThemeProfile> {
  let file: any;
  try { file = JSON.parse(text); } catch { throw new Error('That is not a theme file'); }
  if (!THEME_FORMATS.has(file?.format) || !file.profile) throw new Error('That is not a theme file');
  const p = sanitizeProfile({ ...file.profile, id: newProfileId() });
  if (!p) throw new Error('The theme file is damaged');
  // store each referenced file under a fresh id; drop references to missing or invalid ones
  const map = new Map<string, string>();
  for (const id of assetIds(p)) {
    // a file that is not a picture or a font is dropped, not the whole theme
    const stored = await putAsset(file.assets?.[id]).catch(() => null);
    if (stored) map.set(id, stored);
  }
  const re = (id?: string) => (id ? map.get(id) : undefined);
  p.fonts.uiAsset = re(p.fonts.uiAsset);
  p.fonts.monoAsset = re(p.fonts.monoAsset);
  p.skin = { button: re(p.skin.button), primary: re(p.skin.primary) };
  for (const s of ART_SLOTS) {
    const a = p.art[s.id];
    if (!a) continue;
    const id = re(a.asset);
    if (id) a.asset = id; else delete p.art[s.id];
  }
  for (const [name, v] of Object.entries(p.icons)) {
    const id = re(v.asset);
    if (id) v.asset = id; else delete p.icons[name];
  }
  return p;
}
