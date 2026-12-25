// Colour-blind-aware palette: every colour also has a distinct pattern (shown when Patterns is on).
export const PALETTE = [
  { name: 'Ruby', base: '#e0314b', hi: '#ff9aa8', lo: '#7d0f25' },
  { name: 'Sapphire', base: '#2f6bff', hi: '#9dc0ff', lo: '#12307a' },
  { name: 'Emerald', base: '#14b86a', hi: '#9af2c4', lo: '#0a5a36' },
  { name: 'Amber', base: '#ffb020', hi: '#ffe59a', lo: '#8a5300' },
  { name: 'Violet', base: '#8b5cf6', hi: '#d2bfff', lo: '#3f1f8a' },
  { name: 'Tangerine', base: '#ff7a2f', hi: '#ffc9a3', lo: '#8a3a0a' },
  { name: 'Aqua', base: '#1fd1d6', hi: '#aef7f9', lo: '#0b6265' },
  { name: 'Rose', base: '#f472b6', hi: '#ffd0e8', lo: '#8a2357' },
  { name: 'Lime', base: '#a3e635', hi: '#ebffb3', lo: '#4d6b10' },
  { name: 'Indigo', base: '#4f46e5', hi: '#b7b2ff', lo: '#221d70' },
  { name: 'Cocoa', base: '#9a5b34', hi: '#e2b08a', lo: '#4a2510' },
  { name: 'Slate', base: '#8a97a8', hi: '#e6edf6', lo: '#3a4555' },
];

export const PATTERNS = ['dots', 'stripes', 'rings', 'diamonds', 'cross', 'chevron', 'waves'];

export function colorInfo(id) {
  const p = PALETTE[id % PALETTE.length];
  return { ...p, pattern: PATTERNS[id % PATTERNS.length], index: id };
}

export const THEMES = {
  dark: {
    bg1: '#2a2f5c',
    bg2: '#0a0c1d',
    glassFill: 'rgba(170,205,255,0.08)',
    glassStroke: 'rgba(200,225,255,0.42)',
    shadow: 'rgba(0,0,0,0.55)',
    accent: '#7cf5ff',
    guide: '#ffd166',
    patternInk: 'rgba(0,0,0,0.28)',
    patternLight: 'rgba(255,255,255,0.22)',
    slot: 'rgba(255,255,255,0.06)',
  },
  light: {
    bg1: '#ffffff',
    bg2: '#d9e6f7',
    glassFill: 'rgba(255,255,255,0.34)',
    glassStroke: 'rgba(40,70,110,0.5)',
    shadow: 'rgba(20,40,80,0.25)',
    accent: '#2563eb',
    guide: '#e08a00',
    patternInk: 'rgba(20,30,50,0.3)',
    patternLight: 'rgba(255,255,255,0.4)',
    slot: 'rgba(0,0,0,0.04)',
  },
};
