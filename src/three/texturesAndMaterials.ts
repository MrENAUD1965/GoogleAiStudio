import * as THREE from 'three';

export type BoardTheme = 'walnut' | 'obsidian' | 'maple';

export interface ThemePalette {
  label: string;
  frameColor: string;
  frameAccent: string;
  lightTileBase: string;
  lightTileGrain: string;
  darkTileBase: string;
  darkTileGrain: string;
  feltColor: number;
  metalColor: number;
  lightRoughness: number;
  darkRoughness: number;
}

export const BOARD_THEMES: Record<BoardTheme, ThemePalette> = {
  walnut: {
    label: 'Walnut & Brass',
    frameColor: '#2d1c12',
    frameAccent: '#1b100a',
    lightTileBase: '#e4cfad',
    lightTileGrain: '#c8ab80',
    darkTileBase: '#4a2b1a',
    darkTileGrain: '#2b170c',
    feltColor: 0x1e2e24,
    metalColor: 0xd4a64a,
    lightRoughness: 0.42,
    darkRoughness: 0.38,
  },
  obsidian: {
    label: 'Obsidian & Gold',
    frameColor: '#16171a',
    frameAccent: '#0d0e10',
    lightTileBase: '#cbc7be',
    lightTileGrain: '#a8a296',
    darkTileBase: '#222429',
    darkTileGrain: '#121317',
    feltColor: 0x1a1c22,
    metalColor: 0xe0b55c,
    lightRoughness: 0.3,
    darkRoughness: 0.28,
  },
  maple: {
    label: 'Nordic Maple',
    frameColor: '#5a432d',
    frameAccent: '#3d2c1c',
    lightTileBase: '#efe4cf',
    lightTileGrain: '#dac7a6',
    darkTileBase: '#6b4f37',
    darkTileGrain: '#4e3724',
    feltColor: 0x263238,
    metalColor: 0xc9a86c,
    lightRoughness: 0.46,
    darkRoughness: 0.44,
  },
};

export function createWoodTexture(
  baseHex: string,
  grainHex: string,
  maxAnisotropy: number,
  seedOffset = 0
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  // Organic wood grain streaks
  ctx.strokeStyle = grainHex;
  for (let i = 0; i < 160; i++) {
    const y = (i / 160) * size;
    ctx.globalAlpha = 0.06 + ((i * 17 + seedOffset) % 10) * 0.012;
    ctx.lineWidth = 1 + ((i + seedOffset) % 3);
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= size; x += 32) {
      const wave =
        Math.sin((x / size) * Math.PI * 2 + i * 0.35 + seedOffset) * 4.5 +
        Math.cos((x / size) * Math.PI * 5 + i * 0.7) * 1.8;
      ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }

  // Subtle fine pore flecks
  ctx.globalAlpha = 0.07;
  ctx.fillStyle = grainHex;
  for (let i = 0; i < 420; i++) {
    const px = ((i * 73 + seedOffset * 31) % size);
    const py = ((i * 137 + seedOffset * 19) % size);
    const len = 6 + (i % 14);
    ctx.fillRect(px, py, len, 1);
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.5
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.32)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTableSurfaceTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#181614';
  ctx.fillRect(0, 0, size, size);

  // Subtle architectural stone / slate grain
  for (let i = 0; i < 2400; i++) {
    const x = (i * 97) % size;
    const y = (i * 193) % size;
    const alpha = (i % 5) * 0.008;
    ctx.fillStyle = i % 2 === 0 ? `rgba(255,245,230,${alpha})` : `rgba(0,0,0,${alpha * 2})`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

export function createBoardCoordinateTexture(
  label: string
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = 'rgba(218, 178, 102, 0.85)';
  ctx.font = '600 54px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, size / 2, size / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
