import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const configPath = path.join(__dirname, 'config.json');
const dataPath = path.join(__dirname, 'data', 'github.json');
const avatarPath = path.join(__dirname, 'avatar.jpg');
const cardsDir = path.join(__dirname, 'cards');

const config = JSON.parse(await fs.readFile(configPath, 'utf8'));

// Load JetBrains Mono font binary from @fontsource/jetbrains-mono
const fontCandidates = [
  path.join(rootDir, 'node_modules', '@fontsource', 'jetbrains-mono', 'files', 'jetbrains-mono-latin-400-normal.woff2'),
  path.join(rootDir, 'node_modules', '@fontsource', 'jetbrains-mono', 'files', 'jetbrains-mono-latin-400-normal.woff'),
];
let rawFont = null;
for (const fp of fontCandidates) {
  try {
    rawFont = await fs.readFile(fp);
    break;
  } catch {}
}

const fontCache = new Map();
async function getFontCss(text) {
  if (!rawFont) return '';
  const uniqueChars = [...new Set(text + ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.-_/:()[]&,+@%#->|')].sort().join('');
  if (fontCache.has(uniqueChars)) return fontCache.get(uniqueChars);
  try {
    const subset = await subsetFont(rawFont, uniqueChars, { targetFormat: 'woff2' });
    const b64 = Buffer.from(subset).toString('base64');
    const css = `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:400 700;src:url('data:font/woff2;base64,${b64}') format('woff2');}`;
    fontCache.set(uniqueChars, css);
    return css;
  } catch {
    return '';
  }
}

// Helpers
const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const shortHash = (text) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 7);

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function getIconSvgPath(slug) {
  if (!slug) return null;
  const key = 'si' + slug.charAt(0).toUpperCase() + slug.slice(1).toLowerCase();
  const icon = simpleIcons[key] || Object.values(simpleIcons).find((i) => i && i.slug === slug);
  return icon ? icon.path : null;
}

const FALLBACK_ICON_PATH = 'M12 2L2 7l10 5 10-5-10-5zm0 9l-10-5v6l10 5 10-5V6l-10 5z';

// Sample data fallback when github.json doesn't exist
function buildSampleData() {
  const rand = seededRand(42);
  const weeks = [];
  const start = new Date('2025-12-29T00:00:00Z');
  let total = 0;
  let longest = { count: 0, start: '', end: '' };
  let cur = { count: 0, start: '', end: '' };
  for (let w = 0; w < 52; w += 1) {
    const contributionDays = [];
    for (let d = 0; d < 7; d += 1) {
      const dt = new Date(start.getTime() + (w * 7 + d) * 86400000);
      const iso = dt.toISOString().slice(0, 10);
      // Create a visible streak around weeks 20-23
      const inStreak = w >= 20 && w <= 22;
      const r = rand();
      let count = 0;
      if (inStreak) count = 2 + Math.floor(r * 6);
      else if (r > 0.42) count = 1 + Math.floor(r * 5);
      total += count;
      const level = count === 0 ? 'NONE' : count < 2 ? 'FIRST_QUARTILE' : count < 4 ? 'SECOND_QUARTILE' : count < 6 ? 'THIRD_QUARTILE' : 'FOURTH_QUARTILE';
      contributionDays.push({ date: iso, contributionCount: count, contributionLevel: level });
      if (count > 0) {
        if (cur.count === 0) cur.start = iso;
        cur.count += 1;
        cur.end = iso;
        if (cur.count > longest.count) longest = { ...cur };
      } else {
        cur = { count: 0, start: '', end: '' };
      }
    }
    weeks.push({ contributionDays });
  }
  return {
    sample: true,
    username: config.username,
    stats: {
      commits: 412,
      prs: 28,
      issues: 14,
      stars: 19,
      repos: 18,
      followers: 24,
    },
    languages: [
      { name: 'Python', size: 42000 },
      { name: 'SQL', size: 18000 },
      { name: 'Jupyter', size: 15000 },
      { name: 'JavaScript', size: 11000 },
      { name: 'Power BI', size: 8000 },
      { name: 'HTML/CSS', size: 6000 },
    ],
    calendar: {
      totalContributions: total,
      weeks,
      longestStreak: longest,
      currentStreak: { count: 5, start: '2026-12-26', end: '2026-12-30' },
    },
  };
}

let ghData;
try {
  ghData = JSON.parse(await fs.readFile(dataPath, 'utf8'));
} catch {
  ghData = buildSampleData();
}

// Color ramp helpers for 7-shade avatar
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function rgbToHex(r, g, b) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
function mixHex(a, b, t) {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  return rgbToHex(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}
function make7Shades(levels) {
  // levels = [empty, l1, l2, l3, l4]
  return [
    levels[0],
    mixHex(levels[0], levels[1], 0.6),
    levels[1],
    mixHex(levels[1], levels[2], 0.6),
    levels[2],
    levels[3],
    levels[4],
  ];
}

// Avatar 40x40 grid (uses sharp if avatar.jpg exists, else stylized pixel-art avatar)
async function getAvatarGrid() {
  const size = 40;
  try {
    await fs.access(avatarPath);
    const { data } = await sharp(avatarPath)
      .resize(size, size, { fit: 'cover', position: 'attention' })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const grid = [];
    for (let y = 0; y < size; y += 1) {
      const row = [];
      for (let x = 0; x < size; x += 1) {
        const lum = data[y * size + x] / 255; // 0 dark, 1 light
        // Plain light background -> 0 (empty square)
        if (lum > 0.88) row.push(0);
        else {
          const shade = Math.min(6, Math.max(1, Math.round((1 - lum) * 6)));
          row.push(shade);
        }
      }
      grid.push(row);
    }
    return { grid, isPlaceholder: false };
  } catch {
    // Clean geometric silhouette / monogram placeholder on 40x40 grid
    const grid = [];
    for (let y = 0; y < size; y += 1) {
      const row = [];
      for (let x = 0; x < size; x += 1) {
        const dx = (x - 19.5) / 16;
        const dy = (y - 19.5) / 16;
        const r = Math.hypot(dx, dy);
        // Subtle rounded head + shoulders silhouette
        const head = Math.hypot((x - 19.5) / 7.5, (y - 13.5) / 8.5) <= 1;
        const hair = head && y < 10.5 && Math.abs(x - 19.5) < 7.2;
        const neck = y >= 21 && y <= 24 && Math.abs(x - 19.5) <= 3;
        const shoulders = y >= 24 && y <= 38 && Math.hypot((x - 19.5) / 13, (y - 36) / 13) <= 1;
        const glassesL = y >= 13 && y <= 15 && x >= 14 && x <= 18;
        const glassesR = y >= 13 && y <= 15 && x >= 21 && x <= 25;
        const frame = r > 0.96 && r < 1.1;
        if (glassesL || glassesR) row.push(6);
        else if (hair) row.push(6);
        else if (head) row.push(y < 14 ? 4 : 3);
        else if (neck) row.push(4);
        else if (shoulders) row.push((x + y) % 5 === 0 ? 5 : 4);
        else if (frame) row.push(2);
        else if ((x + y) % 7 === 0 && r < 1.15) row.push(1);
        else row.push(0);
      }
      grid.push(row);
    }
    return { grid, isPlaceholder: true };
  }
}

// 5x7 pixel font for header short name
const FONT_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

function svgShell(width, height, title, mode, fontCss, extraCss, body) {
  const t = config.theme[mode];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <style>
    ${fontCss}
    svg { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; }
    .card { fill: ${t.card}; stroke: ${t.border}; stroke-width: 1.5; }
    .txt { fill: ${t.text}; }
    .muted { fill: ${t.muted}; }
    .badge-bg { fill: ${t.levels[0]}; stroke: ${t.border}; stroke-width: 1; }
    .badge-txt { fill: ${t.muted}; font-size: 11px; }
    @keyframes popIn {
      0% { opacity: 0; transform: scale(0.35); }
      10% { opacity: 1; transform: scale(1); }
      84% { opacity: 1; transform: scale(1); }
      94% { opacity: 0.15; transform: scale(0.8); }
      100% { opacity: 0; transform: scale(0.35); }
    }
    @keyframes fadeHold {
      0% { opacity: 0; transform: translateY(6px); }
      12% { opacity: 1; transform: translateY(0); }
      84% { opacity: 1; transform: translateY(0); }
      95% { opacity: 0; transform: translateY(-4px); }
      100% { opacity: 0; transform: translateY(6px); }
    }
    @keyframes sweep {
      0%, 15% { transform: translateX(-200px); opacity: 0; }
      30% { opacity: 0.35; }
      55% { transform: translateX(900px); opacity: 0; }
      100% { transform: translateX(900px); opacity: 0; }
    }
    @media (prefers-reduced-motion: reduce) {
      * { animation: none !important; opacity: 1 !important; transform: none !important; }
      .sweep-beam { display: none !important; }
    }
    ${extraCss}
  </style>
  <rect class="card" x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="16" />
  ${body}
</svg>\n`;
}

// 1. HEADER CARD (1280 x 420)
async function renderHeader(mode, avatar) {
  const t = config.theme[mode];
  const shades = make7Shades(t.levels);
  if (mode === 'light') {
    // Flip shades slightly for crispness on light card
    // already goes light -> dark
  }
  const rand = seededRand(101);
  const parts = [];

  // Avatar 40x40 grid on the left
  const cell = 7;
  const gap = 1.5;
  const ax0 = 42;
  const ay0 = 40;
  for (let y = 0; y < 40; y += 1) {
    for (let x = 0; x < 40; x += 1) {
      const s = avatar.grid[y][x];
      const px = (ax0 + x * (cell + gap)).toFixed(1);
      const py = (ay0 + y * (cell + gap)).toFixed(1);
      const color = shades[s];
      if (s === 0) {
        parts.push(`<rect x="${px}" y="${py}" width="${cell}" height="${cell}" rx="2" fill="${color}" opacity="0.55"/>`);
      } else {
        const delay = (((x + y) / 80) * 1.4).toFixed(2);
        parts.push(`<rect x="${px}" y="${py}" width="${cell}" height="${cell}" rx="2" fill="${color}" style="transform-box:fill-box;transform-origin:center;animation:popIn 12s ${delay}s ease-in-out infinite both"/>`);
      }
    }
  }

  // Name in 5x7 pixel font on the right
  const name = (config.shortName || config.username).toUpperCase().slice(0, 8);
  const cols = name.length * 6 - 1;
  const rows = 7;
  const padCols = 3;
  const gridCols = Math.max(cols + padCols * 2, 33);
  const gridRows = rows + 2;
  const nc = 19;
  const ng = 3.5;
  const nx0 = 435;
  const ny0 = 70;

  // Background random contribution squares
  for (let r = 0; r < gridRows; r += 1) {
    for (let c = 0; c < gridCols; c += 1) {
      const x = (nx0 + c * (nc + ng)).toFixed(1);
      const y = (ny0 + r * (nc + ng)).toFixed(1);
      const bgLvl = rand() > 0.72 ? t.levels[1] : t.levels[0];
      parts.push(`<rect x="${x}" y="${y}" width="${nc}" height="${nc}" rx="4" fill="${bgLvl}" opacity="${bgLvl === t.levels[0] ? '0.65' : '0.45'}"/>`);
    }
  }

  // Foreground lit squares for the name
  const startCol = Math.floor((gridCols - cols) / 2);
  const litColor = mode === 'dark' ? t.levels[4] : t.levels[3];
  for (let i = 0; i < name.length; i += 1) {
    const ch = FONT_5X7[name[i]] || FONT_5X7[' '];
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 5; c += 1) {
        if (ch[r][c] === '1') {
          const gc = startCol + i * 6 + c;
          const gr = r + 1;
          const x = (nx0 + gc * (nc + ng)).toFixed(1);
          const y = (ny0 + gr * (nc + ng)).toFixed(1);
          const delay = ((gc / gridCols) * 1.6 + 0.25).toFixed(2);
          const shade = r < 2 ? t.levels[4] : litColor;
          parts.push(`<rect x="${x}" y="${y}" width="${nc}" height="${nc}" rx="4" fill="${shade}" style="transform-box:fill-box;transform-origin:center;animation:popIn 12s ${delay}s ease-in-out infinite both"/>`);
        }
      }
    }
  }

  // Soft sweep beam across name
  parts.push(`<g clip-path="url(#nameClip)"><rect class="sweep-beam" x="${nx0}" y="${ny0}" width="120" height="${gridRows * (nc + ng)}" fill="url(#sweepGrad)" style="animation:sweep 12s ease-in-out infinite"/></g>`);

  const roleText = esc(config.role);
  const locText = esc(`@${config.username}  ·  ${config.location}`);
  const avatarNote = avatar.isPlaceholder ? `<text x="${ax0}" y="${ay0 + 356}" class="muted" font-size="11">Add profile/avatar.jpg to render photo</text>` : '';

  const defs = `<defs>
    <clipPath id="nameClip"><rect x="${nx0}" y="${ny0}" width="${gridCols * (nc + ng)}" height="${gridRows * (nc + ng)}" rx="8"/></clipPath>
    <linearGradient id="sweepGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${t.text}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${t.text}" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="${t.text}" stop-opacity="0"/>
    </linearGradient>
  </defs>`;

  const body = `${defs}
  ${parts.join('\n  ')}
  ${avatarNote}
  <text x="${nx0}" y="318" class="txt" font-size="24" font-weight="700" style="animation:fadeHold 12s 0.4s ease-in-out infinite both">${roleText}</text>
  <text x="${nx0}" y="352" class="muted" font-size="16" style="animation:fadeHold 12s 0.55s ease-in-out infinite both">${locText}</text>`;

  const fontCss = await getFontCss(config.role + config.username + config.location + 'Add profile/avatar.jpg to render photo');
  return svgShell(1280, 420, `${config.fullName} — Header`, mode, fontCss, '', body);
}

// 2. ABOUT CARD (1280 x 260) — git log --graph
async function renderAbout(mode) {
  const t = config.theme[mode];
  const commits = config.about;
  const rows = [];
  const startY = 82;
  const stepY = 44;

  // Vertical branch line
  const lineH = (commits.length - 1) * stepY;
  const extraCss = `
    @keyframes drawLine {
      0% { stroke-dashoffset: ${lineH}; }
      20% { stroke-dashoffset: 0; }
      84% { stroke-dashoffset: 0; }
      95% { stroke-dashoffset: ${lineH}; }
      100% { stroke-dashoffset: ${lineH}; }
    }
  `;

  rows.push(`<text x="36" y="42" class="muted" font-size="14" font-weight="700">$ git log --graph --oneline --decorate</text>`);
  rows.push(`<line x1="56" y1="${startY}" x2="56" y2="${startY + lineH}" stroke="${t.levels[3]}" stroke-width="3" stroke-dasharray="${lineH}" stroke-dashoffset="${lineH}" style="animation:drawLine 12s ease-in-out infinite"/>`);

  let allText = '$ git log --graph --oneline --decorate (HEAD -> main)';
  commits.forEach((c, i) => {
    const y = startY + i * stepY;
    const h = shortHash(c.message + c.date);
    const delay = (0.15 + i * 0.25).toFixed(2);
    const refBadge = i === 0 ? `  <tspan fill="${t.levels[4]}" font-weight="700">(HEAD -&gt; main)</tspan>` : '';
    rows.push(`<g style="animation:fadeHold 12s ${delay}s ease-in-out infinite both">
      <rect x="49" y="${y - 7}" width="14" height="14" rx="3" fill="${i === 0 ? t.levels[4] : t.levels[3]}" stroke="${t.card}" stroke-width="2"/>
      <text x="82" y="${y + 5}" fill="${t.levels[3]}" font-size="14" font-weight="700">${h}</text>
      <text x="164" y="${y + 5}" class="txt" font-size="15">${esc(c.message)}${refBadge}</text>
      <text x="1244" y="${y + 5}" class="muted" font-size="13" text-anchor="end">${esc(c.date)}</text>
    </g>`);
    allText += h + c.message + c.date;
  });

  const fontCss = await getFontCss(allText);
  return svgShell(1280, 260, 'About — git log', mode, fontCss, extraCss, rows.join('\n  '));
}

// 3. STACK CARD (1280 x 300) — 8 tiles per row
async function renderStack(mode) {
  const t = config.theme[mode];
  const stack = config.stack.slice(0, 16);
  const cols = 8;
  const tileW = 136;
  const tileH = 104;
  const gapX = 16;
  const gapY = 16;
  const x0 = 38;
  const y0 = 60;

  const extraCss = `
    @keyframes flipIn {
      0% { opacity: 0; transform: scaleX(0.1); }
      14% { opacity: 1; transform: scaleX(1); }
      84% { opacity: 1; transform: scaleX(1); }
      95% { opacity: 0; transform: scaleX(0.1); }
      100% { opacity: 0; transform: scaleX(0.1); }
    }
  `;

  const parts = [`<text x="38" y="38" class="muted" font-size="14" font-weight="700">TECH STACK</text>`];
  let allText = 'TECH STACK';

  stack.forEach((item, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = x0 + col * (tileW + gapX);
    const y = y0 + row * (tileH + gapY);
    const delay = (i * 0.08).toFixed(2);
    const iconPath = getIconSvgPath(item.slug) || FALLBACK_ICON_PATH;
    allText += item.name;
    parts.push(`<g style="transform-box:fill-box;transform-origin:center;animation:flipIn 12s ${delay}s ease-in-out infinite both">
      <rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="12" fill="${t.levels[0]}" stroke="${t.border}" stroke-width="1"/>
      <g transform="translate(${x + tileW / 2 - 18}, ${y + 20}) scale(1.5)">
        <path d="${iconPath}" fill="${t.levels[3]}"/>
      </g>
      <text x="${x + tileW / 2}" y="${y + 82}" class="txt" font-size="13" text-anchor="middle">${esc(item.name)}</text>
    </g>`);
  });

  const fontCss = await getFontCss(allText);
  return svgShell(1280, 300, 'Tech Stack', mode, fontCss, extraCss, parts.join('\n  '));
}

// 4. STATS CARD (630 x 300) — stacked block towers (log scale)
async function renderStats(mode) {
  const t = config.theme[mode];
  const s = ghData.stats;
  const metrics = [
    { label: 'Commits', value: s.commits },
    { label: 'PRs', value: s.prs },
    { label: 'Issues', value: s.issues },
    { label: 'Stars', value: s.stars },
    { label: 'Repos', value: s.repos },
  ];
  const maxLog = Math.max(...metrics.map((m) => Math.log10(m.value + 1)), 1);
  const maxBlocks = 10;
  const blockW = 68;
  const blockH = 12;
  const blockGap = 4;
  const baseY = 248;
  const startX = 72;
  const colStep = 104;

  const parts = [`<text x="32" y="38" class="muted" font-size="14" font-weight="700">GITHUB STATS</text>`];
  if (ghData.sample) {
    parts.push(`<rect class="badge-bg" x="504" y="20" width="96" height="24" rx="12"/><text class="badge-txt" x="552" y="36" text-anchor="middle">Sample data</text>`);
  }

  let allText = 'GITHUB STATS Sample data';
  metrics.forEach((m, ci) => {
    const blocks = Math.max(1, Math.round((Math.log10(m.value + 1) / maxLog) * maxBlocks));
    const cx = startX + ci * colStep;
    allText += m.label + m.value;
    for (let b = 0; b < blocks; b += 1) {
      const y = baseY - (b + 1) * (blockH + blockGap);
      const lvl = Math.min(4, 1 + Math.floor((b / maxBlocks) * 4));
      const delay = (ci * 0.14 + b * 0.06).toFixed(2);
      parts.push(`<rect x="${cx}" y="${y}" width="${blockW}" height="${blockH}" rx="3" fill="${t.levels[lvl]}" style="transform-box:fill-box;transform-origin:center;animation:popIn 12s ${delay}s ease-in-out infinite both"/>`);
    }
    const topY = baseY - blocks * (blockH + blockGap) - 12;
    parts.push(`<text x="${cx + blockW / 2}" y="${topY}" class="txt" font-size="16" font-weight="700" text-anchor="middle" style="animation:fadeHold 12s ${(ci * 0.14 + 0.3).toFixed(2)}s ease-in-out infinite both">${m.value}</text>`);
    parts.push(`<text x="${cx + blockW / 2}" y="274" class="muted" font-size="12" text-anchor="middle">${esc(m.label)}</text>`);
  });

  const fontCss = await getFontCss(allText);
  return svgShell(630, 300, 'GitHub Stats', mode, fontCss, '', parts.join('\n  '));
}

// 5. LANGUAGES CARD (630 x 300) — 10x10 grid (1 square = 1%)
async function renderLanguages(mode) {
  const t = config.theme[mode];
  const langs = ghData.languages.slice(0, 6);
  const totalSize = langs.reduce((sum, l) => sum + l.size, 0) || 1;
  const pcts = langs.map((l) => ({ name: l.name, pct: Math.max(1, Math.round((l.size / totalSize) * 100)) }));
  // Normalize to 100
  let diff = 100 - pcts.reduce((s, l) => s + l.pct, 0);
  if (pcts.length) pcts[0].pct = Math.max(1, pcts[0].pct + diff);

  const palette = mode === 'dark'
    ? ['#FF5A5E', '#E1141A', '#C84B31', '#9A1218', '#F08A80', '#5A0D12']
    : ['#9A0B10', '#E1141A', '#F08A80', '#C84B31', '#F7C6BF', '#7A5E5A'];

  const parts = [`<text x="32" y="38" class="muted" font-size="14" font-weight="700">LANGUAGES (1 SQ = 1%)</text>`];
  if (ghData.sample) {
    parts.push(`<rect class="badge-bg" x="504" y="20" width="96" height="24" rx="12"/><text class="badge-txt" x="552" y="36" text-anchor="middle">Sample data</text>`);
  }

  let idx = 0;
  const cell = 18;
  const gap = 3;
  const gx0 = 32;
  const gy0 = 62;
  pcts.forEach((l, li) => {
    const color = palette[li % palette.length];
    for (let k = 0; k < l.pct && idx < 100; k += 1) {
      const r = Math.floor(idx / 10);
      const c = idx % 10;
      const x = gx0 + c * (cell + gap);
      const y = gy0 + r * (cell + gap);
      const delay = (idx * 0.018).toFixed(2);
      parts.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="4" fill="${color}" style="transform-box:fill-box;transform-origin:center;animation:popIn 12s ${delay}s ease-in-out infinite both"/>`);
      idx += 1;
    }
  });

  // Legend
  let allText = 'LANGUAGES (1 SQ = 1%) Sample data';
  pcts.forEach((l, li) => {
    const ly = 86 + li * 31;
    const color = palette[li % palette.length];
    allText += l.name + l.pct + '%';
    parts.push(`<rect x="276" y="${ly - 11}" width="14" height="14" rx="3" fill="${color}"/>`);
    parts.push(`<text x="300" y="${ly + 1}" class="txt" font-size="14">${esc(l.name)}</text>`);
    parts.push(`<text x="594" y="${ly + 1}" class="muted" font-size="14" text-anchor="end">${l.pct}%</text>`);
  });

  const fontCss = await getFontCss(allText);
  return svgShell(630, 300, 'Languages', mode, fontCss, '', parts.join('\n  '));
}

// 6. STREAK CARD (1280 x 290)
async function renderStreak(mode) {
  const t = config.theme[mode];
  const cal = ghData.calendar;
  const levelMap = {
    NONE: 0,
    FIRST_QUARTILE: 1,
    SECOND_QUARTILE: 2,
    THIRD_QUARTILE: 3,
    FOURTH_QUARTILE: 4,
  };
  const cell = 13;
  const gap = 3;
  const gx0 = 36;
  const gy0 = 76;
  const ls = cal.longestStreak;

  const parts = [`<text x="36" y="38" class="muted" font-size="14" font-weight="700">CONTRIBUTION STREAK</text>`];
  if (ghData.sample) {
    parts.push(`<rect class="badge-bg" x="1148" y="20" width="96" height="24" rx="12"/><text class="badge-txt" x="1196" y="36" text-anchor="middle">Sample data</text>`);
  }

  let streakDayIdx = 0;
  cal.weeks.slice(-52).forEach((w, wi) => {
    w.contributionDays.forEach((d, di) => {
      const x = gx0 + wi * (cell + gap);
      const y = gy0 + di * (cell + gap);
      const lvl = levelMap[d.contributionLevel] ?? 0;
      const inLongest = ls.start && ls.end && d.date >= ls.start && d.date <= ls.end;
      if (inLongest) {
        const delay = (0.3 + streakDayIdx * 0.08).toFixed(2);
        streakDayIdx += 1;
        parts.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" fill="${t.levels[4]}" stroke="${t.text}" stroke-width="0.6" style="transform-box:fill-box;transform-origin:center;animation:popIn 12s ${delay}s ease-in-out infinite both"/>`);
      } else {
        parts.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" fill="${t.levels[lvl]}"/>`);
      }
    });
  });

  // Summary row underneath
  const summary = [
    { label: 'TOTAL CONTRIBUTIONS', value: String(cal.totalContributions), sub: 'Last 12 months' },
    { label: 'CURRENT STREAK', value: `${cal.currentStreak.count} days`, sub: cal.currentStreak.start ? `${cal.currentStreak.start} → ${cal.currentStreak.end}` : 'No active streak' },
    { label: 'LONGEST STREAK', value: `${ls.count} days`, sub: ls.start ? `${ls.start} → ${ls.end}` : '—' },
  ];
  let allText = 'CONTRIBUTION STREAK Sample data';
  summary.forEach((s, i) => {
    const sx = 36 + i * 320;
    allText += s.label + s.value + s.sub;
    parts.push(`<text x="${sx}" y="218" class="muted" font-size="11" font-weight="700">${esc(s.label)}</text>`);
    parts.push(`<text x="${sx}" y="248" class="txt" font-size="24" font-weight="700">${esc(s.value)}</text>`);
    parts.push(`<text x="${sx}" y="268" class="muted" font-size="12">${esc(s.sub)}</text>`);
  });

  const fontCss = await getFontCss(allText);
  return svgShell(1280, 290, 'Contribution Streak', mode, fontCss, '', parts.join('\n  '));
}

// 7. PROJECTS HEADING & CARDS
async function renderProjectsHeading(mode) {
  const t = config.theme[mode];
  const body = `
    <rect x="32" y="29" width="14" height="14" rx="3" fill="${t.levels[4]}"/>
    <text x="58" y="42" class="txt" font-size="16" font-weight="700">SELECTED PROJECTS</text>
    <text x="1248" y="41" class="muted" font-size="13" text-anchor="end">Click any card to open repository →</text>`;
  const fontCss = await getFontCss('SELECTED PROJECTS Click any card to open repository →');
  return svgShell(1280, 72, 'Selected Projects', mode, fontCss, '', body);
}

async function renderProjectCard(project, index, mode) {
  const t = config.theme[mode];
  const delay = (index * 0.16).toFixed(2);
  const tagParts = [];
  let tx = 28;
  for (const tag of project.tags.slice(0, 3)) {
    const w = tag.length * 8 + 20;
    tagParts.push(`<rect x="${tx}" y="122" width="${w}" height="24" rx="12" fill="${t.levels[0]}" stroke="${t.border}" stroke-width="1"/>`);
    tagParts.push(`<text x="${tx + w / 2}" y="138" class="muted" font-size="11" text-anchor="middle">${esc(tag)}</text>`);
    tx += w + 8;
  }

  // Wrap description at ~58 chars
  const words = project.description.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > 58) {
      lines.push(line.trim());
      line = w;
    } else line += ' ' + w;
  }
  if (line.trim()) lines.push(line.trim());

  const body = `<g style="animation:fadeHold 12s ${delay}s ease-in-out infinite both">
    <text x="28" y="42" class="txt" font-size="18" font-weight="700">${esc(project.name)}</text>
    <circle cx="540" cy="36" r="5" fill="${t.levels[3]}"/>
    <text x="552" y="41" class="muted" font-size="12">${esc(project.language)}</text>
    <text x="28" y="72" class="muted" font-size="13">${esc(lines[0] || '')}</text>
    <text x="28" y="92" class="muted" font-size="13">${esc(lines[1] || '')}</text>
    ${tagParts.join('\n    ')}
  </g>`;
  const fontCss = await getFontCss(project.name + project.description + project.language + project.tags.join(''));
  return svgShell(630, 170, project.name, mode, fontCss, '', body);
}

// 8. LINK BUTTONS (300 x 92)
async function renderLinkCard(link, index, mode) {
  const t = config.theme[mode];
  const iconPath = getIconSvgPath(link.slug) || FALLBACK_ICON_PATH;
  const delay = (index * 0.12).toFixed(2);
  const body = `<g style="animation:fadeHold 12s ${delay}s ease-in-out infinite both">
    <rect x="20" y="22" width="48" height="48" rx="12" fill="${t.levels[0]}" stroke="${t.border}" stroke-width="1"/>
    <g transform="translate(32, 34) scale(1)">
      <path d="${iconPath}" fill="${t.levels[3]}"/>
    </g>
    <text x="84" y="44" class="txt" font-size="15" font-weight="700">${esc(link.label)}</text>
    <text x="84" y="64" class="muted" font-size="12">${esc(link.value)}</text>
  </g>`;
  const fontCss = await getFontCss(link.label + link.value);
  return svgShell(300, 92, `${link.label} — ${link.value}`, mode, fontCss, '', body);
}

// 9. FOOTER CARD (1280 x 120)
async function renderFooter(mode) {
  const t = config.theme[mode];
  const blocks = 36;
  const bw = 20;
  const bg = 6;
  const bx0 = 36;
  const parts = [`<text x="36" y="40" class="muted" font-size="14" font-weight="700">$ git push origin main</text>`];
  for (let i = 0; i < blocks; i += 1) {
    const x = bx0 + i * (bw + bg);
    const delay = (i * 0.045).toFixed(2);
    const lvl = i > blocks - 6 ? 4 : i > blocks / 2 ? 3 : 2;
    parts.push(`<rect x="${x}" y="58" width="${bw}" height="18" rx="4" fill="${t.levels[lvl]}" style="transform-box:fill-box;transform-origin:center;animation:popIn 12s ${delay}s ease-in-out infinite both"/>`);
  }
  parts.push(`<text x="1244" y="72" class="txt" font-size="14" font-weight="700" text-anchor="end" style="animation:fadeHold 12s 1.7s ease-in-out infinite both">Everything up-to-date</text>`);
  const fontCss = await getFontCss('$ git push origin main Everything up-to-date');
  return svgShell(1280, 120, 'Footer — git push origin main', mode, fontCss, '', parts.join('\n  '));
}

// Generate all SVGs
await fs.mkdir(cardsDir, { recursive: true });
const avatar = await getAvatarGrid();

const tasks = [];
for (const mode of ['light', 'dark']) {
  tasks.push([`header-${mode}.svg`, await renderHeader(mode, avatar)]);
  tasks.push([`about-${mode}.svg`, await renderAbout(mode)]);
  tasks.push([`stack-${mode}.svg`, await renderStack(mode)]);
  tasks.push([`stats-${mode}.svg`, await renderStats(mode)]);
  tasks.push([`languages-${mode}.svg`, await renderLanguages(mode)]);
  tasks.push([`streak-${mode}.svg`, await renderStreak(mode)]);
  tasks.push([`projects-heading-${mode}.svg`, await renderProjectsHeading(mode)]);
  for (let i = 0; i < config.projects.length; i += 1) {
    tasks.push([`project-${i + 1}-${mode}.svg`, await renderProjectCard(config.projects[i], i, mode)]);
  }
  for (let i = 0; i < config.links.length; i += 1) {
    tasks.push([`link-${i + 1}-${mode}.svg`, await renderLinkCard(config.links[i], i, mode)]);
  }
  tasks.push([`footer-${mode}.svg`, await renderFooter(mode)]);
}

for (const [name, svg] of tasks) {
  await fs.writeFile(path.join(cardsDir, name), svg, 'utf8');
}

// Write README.md using <picture> with prefers-color-scheme
const pic = (base, alt, width) => `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${base}-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${base}-light.svg" />
  <img alt="${esc(alt)}" src="profile/cards/${base}-dark.svg" width="${width}" />
</picture>`;

const readme = `<div align="center">

${pic('header', `${config.fullName} — Header`, '100%')}

${pic('about', 'About — git log', '100%')}

${pic('stack', 'Tech Stack', '100%')}

${pic('stats', 'GitHub Stats', '49%')}
${pic('languages', 'Languages', '49%')}

${pic('streak', 'Contribution Streak', '100%')}

${pic('projects-heading', 'Selected Projects', '100%')}

<a href="${config.projects[0].url}">${pic('project-1', config.projects[0].name, '49%')}</a>
<a href="${config.projects[1].url}">${pic('project-2', config.projects[1].name, '49%')}</a>

<a href="${config.projects[2].url}">${pic('project-3', config.projects[2].name, '49%')}</a>
<a href="${config.projects[3].url}">${pic('project-4', config.projects[3].name, '49%')}</a>

<a href="${config.links[0].url}">${pic('link-1', config.links[0].label, '23%')}</a>
<a href="${config.links[1].url}">${pic('link-2', config.links[1].label, '23%')}</a>
<a href="${config.links[2].url}">${pic('link-3', config.links[2].label, '23%')}</a>
<a href="${config.links[3].url}">${pic('link-4', config.links[3].label, '23%')}</a>

${pic('footer', 'Footer — git push origin main', '100%')}

</div>
`;

await fs.writeFile(path.join(rootDir, 'README.md'), readme, 'utf8');
console.log(`Rendered ${tasks.length} SVG cards and README.md (${ghData.sample ? 'sample data' : 'live GitHub data'}).`);
