/**
 * A QR code encoder: byte mode, error correction level M, versions 1 to 20
 * (up to 666 bytes). Enough for a payment link or a wallet link, and small
 * enough to own instead of adding a dependency.
 */

// Per version, at level M: [error-correction bytes per block,
//   blocks in group 1, data bytes per block, blocks in group 2, data bytes per block].
const BLOCKS: readonly (readonly number[])[] = [
  [],
  [10, 1, 16, 0, 0],
  [16, 1, 28, 0, 0],
  [26, 1, 44, 0, 0],
  [18, 2, 32, 0, 0],
  [24, 2, 43, 0, 0],
  [16, 4, 27, 0, 0],
  [18, 4, 31, 0, 0],
  [22, 2, 38, 2, 39],
  [22, 3, 36, 2, 37],
  [26, 4, 43, 1, 44],
  [30, 1, 50, 4, 51],
  [22, 6, 36, 2, 37],
  [22, 8, 37, 1, 38],
  [24, 4, 40, 5, 41],
  [24, 5, 41, 5, 42],
  [28, 7, 45, 3, 46],
  [28, 10, 46, 1, 47],
  [26, 9, 43, 4, 44],
  [26, 3, 44, 11, 45],
  [26, 3, 41, 13, 42],
];

const ALIGNMENT: readonly (readonly number[])[] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
  [6, 30, 54, 78],
  [6, 30, 56, 82],
  [6, 30, 58, 86],
  [6, 34, 62, 90],
];

/* ---------- Reed-Solomon over GF(256) ---------- */

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i += 1) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 0x100) x ^= 0x11d;
}
for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];

const mul = (a: number, b: number) =>
  a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];

function generator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= mul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function errorBytes(data: number[], count: number): number[] {
  const gen = generator(count);
  const rest = new Array<number>(count).fill(0);
  for (const byte of data) {
    const factor = byte ^ rest[0];
    rest.shift();
    rest.push(0);
    for (let i = 0; i < count; i += 1) rest[i] ^= mul(gen[i + 1], factor);
  }
  return rest;
}

/* ---------- data ---------- */

function dataCapacity(version: number): number {
  const [, g1, d1, g2, d2] = BLOCKS[version];
  return g1 * d1 + g2 * d2;
}

function codewords(bytes: Uint8Array, version: number): number[] {
  const capacity = dataCapacity(version);
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) push(byte, 8);
  push(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    data.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
  }
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11)
    data.push(pad);

  // Split into blocks, add error correction, then interleave.
  const [ec, g1, d1, g2, d2] = BLOCKS[version];
  const blocks: number[][] = [];
  let at = 0;
  for (const [count, size] of [
    [g1, d1],
    [g2, d2],
  ]) {
    for (let i = 0; i < count; i += 1) {
      blocks.push(data.slice(at, at + size));
      at += size;
    }
  }
  const corrections = blocks.map((block) => errorBytes(block, ec));
  const out: number[] = [];
  for (let i = 0; i < Math.max(d1, d2); i += 1) {
    for (const block of blocks) if (i < block.length) out.push(block[i]);
  }
  for (let i = 0; i < ec; i += 1) {
    for (const correction of corrections) out.push(correction[i]);
  }
  return out;
}

/* ---------- the grid ---------- */

type Grid = { size: number; dark: boolean[][]; fixed: boolean[][] };

function emptyGrid(version: number): Grid {
  const size = version * 4 + 17;
  const make = () =>
    Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  return { size, dark: make(), fixed: make() };
}

function set(grid: Grid, row: number, col: number, on: boolean): void {
  if (row < 0 || col < 0 || row >= grid.size || col >= grid.size) return;
  grid.dark[row][col] = on;
  grid.fixed[row][col] = true;
}

function drawFixed(grid: Grid, version: number): void {
  const { size } = grid;
  for (const [top, left] of [
    [0, 0],
    [0, size - 7],
    [size - 7, 0],
  ]) {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        set(grid, top + r, left + c, ring <= 1 || ring === 3);
      }
    }
  }
  for (let i = 8; i < size - 8; i += 1) {
    set(grid, 6, i, i % 2 === 0);
    set(grid, i, 6, i % 2 === 0);
  }
  const centres = ALIGNMENT[version];
  for (const row of centres) {
    for (const col of centres) {
      // Only the three finder corners have no alignment pattern.
      const last = centres.length - 1;
      const a = centres.indexOf(row);
      const b = centres.indexOf(col);
      if (
        (a === 0 && b === 0) ||
        (a === 0 && b === last) ||
        (a === last && b === 0)
      )
        continue;
      for (let r = -2; r <= 2; r += 1) {
        for (let c = -2; c <= 2; c += 1) {
          set(grid, row + r, col + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
        }
      }
    }
  }
  // Room for the format bits, and the module that is always dark.
  for (let i = 0; i < 9; i += 1) {
    if (!grid.fixed[8][i]) set(grid, 8, i, false);
    if (!grid.fixed[i][8]) set(grid, i, 8, false);
  }
  for (let i = 0; i < 8; i += 1) {
    set(grid, 8, size - 1 - i, false);
    set(grid, size - 1 - i, 8, false);
  }
  set(grid, size - 8, 8, true);
  if (version >= 7) {
    let bits = version;
    for (let i = 0; i < 12; i += 1)
      bits = (bits << 1) ^ ((bits >> 11) * 0x1f25);
    const info = (version << 12) | bits;
    for (let i = 0; i < 18; i += 1) {
      const on = ((info >> i) & 1) === 1;
      set(grid, Math.floor(i / 3), size - 11 + (i % 3), on);
      set(grid, size - 11 + (i % 3), Math.floor(i / 3), on);
    }
  }
}

function drawData(grid: Grid, bytes: number[]): void {
  const { size } = grid;
  let index = 0;
  let up = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right -= 1;
    for (let step = 0; step < size; step += 1) {
      const row = up ? size - 1 - step : step;
      for (const col of [right, right - 1]) {
        if (grid.fixed[row][col]) continue;
        const byte = bytes[index >> 3] ?? 0;
        grid.dark[row][col] = ((byte >> (7 - (index & 7))) & 1) === 1;
        index += 1;
      }
    }
    up = !up;
  }
}

const MASKS: ((row: number, col: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function masked(grid: Grid, mask: number): boolean[][] {
  const { size } = grid;
  const out = grid.dark.map((row) => row.slice());
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (!grid.fixed[r][c] && MASKS[mask](r, c)) out[r][c] = !out[r][c];
    }
  }
  // Format bits: level M (00) and the mask, protected by a BCH code.
  let bits = mask;
  for (let i = 0; i < 10; i += 1) bits = (bits << 1) ^ ((bits >> 9) * 0x537);
  const format = ((mask << 10) | bits) ^ 0x5412;
  const bit = (i: number) => ((format >> i) & 1) === 1;
  for (let i = 0; i <= 5; i += 1) out[i][8] = bit(i);
  out[7][8] = bit(6);
  out[8][8] = bit(7);
  out[8][7] = bit(8);
  for (let i = 9; i < 15; i += 1) out[8][14 - i] = bit(i);
  for (let i = 0; i < 8; i += 1) out[8][size - 1 - i] = bit(i);
  for (let i = 8; i < 15; i += 1) out[size - 15 + i][8] = bit(i);
  return out;
}

/** The standard's four penalties. The mask with the lowest total scans best. */
function penalty(m: boolean[][]): number {
  const size = m.length;
  let total = 0;
  const lines = [m, m[0].map((_, c) => m.map((row) => row[c]))];
  for (const grid of lines) {
    for (const line of grid) {
      let run = 1;
      for (let i = 1; i <= size; i += 1) {
        if (i < size && line[i] === line[i - 1]) {
          run += 1;
          continue;
        }
        if (run >= 5) total += run - 2;
        run = 1;
      }
      const text = line.map((on) => (on ? "1" : "0")).join("");
      for (const pattern of ["10111010000", "00001011101"]) {
        for (
          let at = text.indexOf(pattern);
          at >= 0;
          at = text.indexOf(pattern, at + 1)
        )
          total += 40;
      }
    }
  }
  let dark = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (m[r][c]) dark += 1;
      if (
        r + 1 < size &&
        c + 1 < size &&
        m[r][c] === m[r][c + 1] &&
        m[r][c] === m[r + 1][c] &&
        m[r][c] === m[r + 1][c + 1]
      ) {
        total += 3;
      }
    }
  }
  total += Math.floor(Math.abs((dark * 20) / (size * size) - 10)) * 10;
  return total;
}

/** The code as rows of modules, true for dark. No quiet border. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  while (
    version <= 20 &&
    dataCapacity(version) * 8 < 4 + (version < 10 ? 8 : 16) + bytes.length * 8
  ) {
    version += 1;
  }
  if (version > 20) throw new Error("The text is too long for a QR code here.");
  const grid = emptyGrid(version);
  drawFixed(grid, version);
  drawData(grid, codewords(bytes, version));
  let best: boolean[][] | null = null;
  let lowest = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = masked(grid, mask);
    const score = penalty(candidate);
    if (score < lowest) {
      lowest = score;
      best = candidate;
    }
  }
  return best as boolean[][];
}

/** An SVG path of the code with a four-module quiet border, and its side. */
export function qrPath(text: string): { path: string; size: number } {
  const matrix = qrMatrix(text);
  const quiet = 4;
  let path = "";
  matrix.forEach((row, r) => {
    row.forEach((on, c) => {
      if (on) path += `M${c + quiet} ${r + quiet}h1v1h-1z`;
    });
  });
  return { path, size: matrix.length + quiet * 2 };
}
