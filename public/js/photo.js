// Photo spot-the-difference. Pixel work only — nothing here sends the image anywhere.

import { RULES, mulberry32 } from "./puzzle.js";

const LEVEL = {
  easy: { css: 26, moveCss: 22, hue: [78, 120], sticker: 1.12, moleCss: 5.5, scale: 1.22 },
  normal: { css: 16, moveCss: 14, hue: [36, 58], sticker: 0.92, moleCss: 4.4, scale: 1.12 },
  hard: { css: 10, moveCss: 8, hue: [18, 30], sticker: 0.72, moleCss: 3.3, scale: 1.06 },
};

function mixSeed(seed, id) {
  const tag = id.split("").reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return (Math.imul(seed >>> 0, 0x9e3779b1) ^ Math.imul(tag, 0x85ebca6b)) >>> 0;
}

function shuffle(list, rng) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function isSkin(r, g, b) {
  if (r < 70 || g < 30 || b < 15 || r <= g || r <= b || r - g <= 10) return false;
  const max = Math.max(r, g, b);
  if ((max - Math.min(r, g, b)) / max < 0.22) return false;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return cb > 85 && cb < 135 && cr > 135 && cr < 180;
}

function idx(w, x, y) {
  return (y * w + x) * 4;
}

function read(data, w, h, x, y) {
  const xx = Math.max(0, Math.min(w - 1, x | 0));
  const yy = Math.max(0, Math.min(h - 1, y | 0));
  const i = idx(w, xx, yy);
  return [data[i], data[i + 1], data[i + 2], data[i + 3]];
}

function blend(data, w, h, x, y, rgba, amount) {
  const xx = x | 0;
  const yy = y | 0;
  if (xx < 0 || yy < 0 || xx >= w || yy >= h || amount <= 0) return;
  const i = idx(w, xx, yy);
  const a = Math.max(0, Math.min(1, amount));
  data[i] = data[i] + (rgba[0] - data[i]) * a;
  data[i + 1] = data[i + 1] + (rgba[1] - data[i + 1]) * a;
  data[i + 2] = data[i + 2] + (rgba[2] - data[i + 2]) * a;
}

function feather(dx, dy, r, innerRatio = 0.52) {
  const d = Math.hypot(dx, dy);
  if (d >= r) return 0;
  const inner = r * innerRatio;
  if (d <= inner) return 1;
  const t = (d - inner) / (r - inner);
  const s = t * t * (3 - 2 * t);
  return 1 - s;
}

function featureRects(face) {
  if (!face) return [];
  return [
    {
      x: face.x + face.w * 0.14,
      y: face.y + face.h * 0.16,
      w: face.w * 0.72,
      h: face.h * 0.22,
    },
    {
      x: face.x + face.w * 0.28,
      y: face.y + face.h * 0.55,
      w: face.w * 0.44,
      h: face.h * 0.2,
    },
  ];
}

function hitsFeatures(x, y, rad, face) {
  return featureRects(face).some((rect) => circleHitsRect(x, y, rad, rect));
}

function headZone(face) {
  if (!face) return null;
  const up = face.h * 0.48;
  return {
    x: face.x - face.w * 0.06,
    y: Math.max(0, face.y - up),
    w: face.w * 1.12,
    h: face.h + up,
  };
}

function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h, s, l) {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p, q, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function inRect(x, y, rect) {
  return !!rect && x >= rect.x && y >= rect.y && x <= rect.x + rect.w && y <= rect.y + rect.h;
}

export function analyzePhoto(data, w, h) {
  const cell = Math.max(8, Math.round(Math.min(w, h) / 36));
  const cols = Math.ceil(w / cell);
  const rows = Math.ceil((h * 0.82) / cell);
  const skin = new Uint16Array(cols * rows);
  const seenCount = new Uint16Array(cols * rows);
  const yLimit = Math.min(h, rows * cell);
  for (let y = 0; y < yLimit; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const gx = Math.min(cols - 1, Math.floor(x / cell));
      const gy = Math.min(rows - 1, Math.floor(y / cell));
      const p = gy * cols + gx;
      seenCount[p] += 1;
      const i = idx(w, x, y);
      if (isSkin(data[i], data[i + 1], data[i + 2])) skin[p] += 1;
    }
  }
  let best = -1;
  let bestScore = 0;
  for (let i = 0; i < skin.length; i += 1) {
    const score = seenCount[i] ? skin[i] / seenCount[i] : 0;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  if (best < 0 || bestScore < 0.45) return { face: null, core: null };
  const seen = new Uint8Array(skin.length);
  const stack = [best];
  seen[best] = 1;
  let minX = best % cols;
  let maxX = minX;
  let minY = Math.floor(best / cols);
  let maxY = minY;
  while (stack.length) {
    const p = stack.pop();
    const gx = p % cols;
    const gy = Math.floor(p / cols);
    if (gx < minX) minX = gx;
    if (gx > maxX) maxX = gx;
    if (gy < minY) minY = gy;
    if (gy > maxY) maxY = gy;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = gx + dx;
      const ny = gy + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const np = ny * cols + nx;
      if (seen[np]) continue;
      const ratio = seenCount[np] ? skin[np] / seenCount[np] : 0;
      if (ratio < 0.3) continue;
      seen[np] = 1;
      stack.push(np);
    }
  }
  const face = {
    x: minX * cell,
    y: minY * cell,
    w: Math.min(w - minX * cell, (maxX - minX + 1) * cell),
    h: Math.min(h - minY * cell, (maxY - minY + 1) * cell),
  };
  if (face.w < 24 || face.h < 24 || face.w * face.h > w * h * 0.42) return { face: null, core: null };
  const core = {
    x: face.x + face.w * 0.22,
    y: face.y + face.h * 0.1,
    w: face.w * 0.56,
    h: face.h * 0.74,
  };
  return { face, core };
}

function sampleWindow(data, w, h, x, y, rad) {
  let mag = 0;
  let skin = 0;
  let color = 0;
  let n = 0;
  const x0 = Math.max(1, Math.round(x - rad));
  const x1 = Math.min(w - 2, Math.round(x + rad));
  const y0 = Math.max(1, Math.round(y - rad));
  const y1 = Math.min(h - 2, Math.round(y + rad));
  const step = Math.max(1, Math.round(rad / 6));
  for (let yy = y0; yy <= y1; yy += step) {
    for (let xx = x0; xx <= x1; xx += step) {
      const i = idx(w, xx, yy);
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const ir = idx(w, xx + 1, yy);
      const idn = idx(w, xx, yy + 1);
      mag += Math.abs(r - data[ir]) + Math.abs(g - data[ir + 1]) + Math.abs(b - data[ir + 2]);
      mag += Math.abs(r - data[idn]) + Math.abs(g - data[idn + 1]) + Math.abs(b - data[idn + 2]);
      if (isSkin(r, g, b)) skin += 1;
      color += Math.max(r, g, b) - Math.min(r, g, b);
      n += 1;
    }
  }
  if (!n) return { detail: 0, skin: 0, color: 0 };
  return { detail: mag / n, skin: skin / n, color: color / n };
}

function cssToImage(cssPx, width, height) {
  const fit = Math.min(340 / width, 280 / height);
  const shown = Math.max(110, width * fit);
  return cssPx * (width / shown);
}

function deckFor(difficulty, rng) {
  const count = RULES[difficulty].count;
  const base = {
    easy: ["recolor", "erase", "sticker"],
    normal: ["recolor", "erase", "mole", "move", "sticker"],
    hard: ["recolor", "erase", "mole", "move", "flip", "move", "recolor"],
  }[difficulty];
  const deck = shuffle(base.slice(0, count), rng);
  while (deck.length < count) deck.push(rng() < 0.5 ? "recolor" : "sticker");
  return deck.slice(0, count);
}

function zonesOf(spot) {
  const zones = [{ x: spot.x, y: spot.y, r: spot.r }];
  if (spot.dx || spot.dy) {
    zones.push({
      x: spot.x + spot.dx,
      y: spot.y + spot.dy,
      r: spot.r * (spot.scale || 1),
    });
  }
  return zones;
}

function overlaps(spot, others, gap) {
  const left = zonesOf(spot);
  return others.some((other) => zonesOf(other).some((b) => left.some((a) => Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r + gap)));
}

function circleHitsRect(cx, cy, rad, rect) {
  if (!rect) return false;
  const x = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const y = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  return Math.hypot(cx - x, cy - y) < rad + 3;
}

function asymmetry(data, w, h, cx, cy, r) {
  let diff = 0;
  let n = 0;
  const step = Math.max(2, Math.round(r / 7));
  const y0 = Math.max(0, Math.round(cy - r * 0.7));
  const y1 = Math.min(h - 1, Math.round(cy + r * 0.7));
  const x1 = Math.min(w - 1, Math.round(cx + r * 0.75));
  for (let y = y0; y <= y1; y += step) {
    for (let x = Math.round(cx) + step; x <= x1; x += step) {
      const a = read(data, w, h, x, y);
      const b = read(data, w, h, cx - (x - cx), y);
      diff += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
      n += 1;
    }
  }
  return n ? diff / n : 0;
}

function isCheek(x, y, face, core) {
  if (!face) return false;
  if (!inRect(x, y, face)) return false;
  if (inRect(x, y, core)) return false;
  return y > face.y + face.h * 0.32;
}

function placeTyped(type, data, w, h, analysis, existing, rng, difficulty, relax) {
  const level = LEVEL[difficulty];
  const minSide = Math.min(w, h);
  const shrink = relax ? 0.78 : 1;
  const radius = Math.max(8, Math.min(minSide * 0.16, cssToImage(level.css, w, h) * shrink));
  const moleR = Math.max(4, cssToImage(level.moleCss, w, h));
  const step = Math.max(8, Math.round(minSide / 24));
  const detailMin = relax ? 7 : 13;
  const skinLimit = (type === "recolor" ? 0.48 : 0.24) + (relax ? 0.08 : 0);
  const cells = [];
  for (let y = step; y < h - step; y += step) {
    for (let x = step; x < w - step; x += step) {
      const r = type === "mole" ? moleR : radius;
      const win = sampleWindow(data, w, h, x, y, r * 0.75);
      cells.push({ x, y, ...win });
    }
  }
  const ordered = shuffle(cells, rng);
  for (const cell of ordered) {
    if (type === "mole") {
      if (cell.skin < 0.62) continue;
      if (!isCheek(cell.x, cell.y, analysis.face, analysis.core)) continue;
      if (featureRects(analysis.face).some((rect) => inRect(cell.x, cell.y, rect))) continue;
      const spot = { type, x: cell.x, y: cell.y, r: moleR };
      if (overlaps(spot, existing, 8)) continue;
      return spot;
    }
    const r = type === "sticker" ? radius * level.sticker : radius;
    if (cell.x < r + 2 || cell.y < r + 2 || cell.x > w - r - 2 || cell.y > h - r - 2) continue;
    if (cell.detail < detailMin) continue;
    if (type === "recolor" && cell.color < 14) continue;
    if (cell.skin > skinLimit) continue;
    if (circleHitsRect(cell.x, cell.y, r, analysis.core)) continue;
    if (hitsFeatures(cell.x, cell.y, r, analysis.face)) continue;
    if (type !== "sticker" && circleHitsRect(cell.x, cell.y, r, headZone(analysis.face))) continue;
    const spot = { type, x: cell.x, y: cell.y, r };
    if (type === "recolor") {
      const [hueMin, hueMax] = level.hue;
      spot.hue = hueMin + Math.floor(rng() * (hueMax - hueMin + 1));
    }
    if (type === "flip" && asymmetry(data, w, h, cell.x, cell.y, r) < 18) continue;
    if (type === "move") {
      const dist = cssToImage(level.moveCss, w, h) * (relax ? 0.85 : 1);
      const ang = rng() * Math.PI * 2;
      spot.dx = Math.round(Math.cos(ang) * dist);
      spot.dy = Math.round(Math.sin(ang) * dist);
      spot.scale = 1;
      const nx = spot.x + spot.dx;
      const ny = spot.y + spot.dy;
      if (nx < r || ny < r || nx > w - r || ny > h - r) continue;
      if (circleHitsRect(nx, ny, r, analysis.core)) continue;
      if (hitsFeatures(nx, ny, r, analysis.face)) continue;
      if (circleHitsRect(nx, ny, r, headZone(analysis.face))) continue;
      const from = patchMean(data, w, h, cell.x, cell.y, r);
      const to = patchMean(data, w, h, nx, ny, r);
      const drift = Math.abs(from[0] - to[0]) + Math.abs(from[1] - to[1]) + Math.abs(from[2] - to[2]);
      if (drift > 130) continue;
    }
    if (type === "sticker") {
      spot.kind = ["star", "heart", "snowflake", "ribbon"][Math.floor(rng() * 4)];
    }
    if (overlaps(spot, existing, Math.max(6, r * 0.12))) continue;
    return spot;
  }
  return null;
}

function withMark(spot, width, height) {
  const minR = cssToImage(14, width, height);
  return { ...spot, mark: { cx: spot.x, cy: spot.y, r: Math.max(spot.r * 0.72, minR) } };
}

export function createPhotoPuzzle(data, width, height, difficulty, seed) {
  const rules = RULES[difficulty];
  if (!rules) throw new Error(`unknown difficulty ${difficulty}`);
  const numericSeed = seed >>> 0;
  const rng = mulberry32(mixSeed(numericSeed, `photo-${difficulty}`));
  const analysis = analyzePhoto(data, width, height);
  const deck = deckFor(difficulty, rng);
  const diffs = [];
  for (const type of deck) {
    let spot = placeTyped(type, data, width, height, analysis, diffs, rng, difficulty, 0)
      || placeTyped(type, data, width, height, analysis, diffs, rng, difficulty, 1);
    if (!spot && type === "mole") {
      spot = placeTyped("sticker", data, width, height, analysis, diffs, rng, difficulty, 1);
    }
    if (!spot && type !== "sticker") {
      spot = placeTyped("sticker", data, width, height, analysis, diffs, rng, difficulty, 1)
        || placeTyped("recolor", data, width, height, analysis, diffs, rng, difficulty, 1);
    }
    if (spot) diffs.push(withMark(spot, width, height));
  }
  if (diffs.length < rules.count) {
    throw new Error(`could not place ${rules.count} photo differences`);
  }
  return {
    seed: numericSeed,
    difficulty,
    width,
    height,
    diffs: diffs.slice(0, rules.count),
    face: analysis.face,
    core: analysis.core,
  };
}

export function spotAtPoint(data, width, height, x, y, difficulty, existing) {
  const analysis = analyzePhoto(data, width, height);
  const rng = mulberry32((Math.round(x) * 73856093 ^ Math.round(y) * 19349663 ^ existing.length * 83492791) >>> 0);
  const here = read(data, width, height, x, y);
  const win = sampleWindow(data, width, height, x, y, 8);
  let type = "sticker";
  if (isCheek(x, y, analysis.face, analysis.core) && (isSkin(here[0], here[1], here[2]) || win.skin > 0.45)) type = "mole";
  else if (win.skin < 0.35 && win.color > 18) type = "recolor";
  else if (win.detail > 12 && win.skin < 0.3) type = rng() < 0.5 ? "erase" : "move";
  const level = LEVEL[difficulty];
  const radius = type === "mole"
    ? Math.max(4, cssToImage(level.moleCss, width, height))
    : Math.max(8, cssToImage(level.css, width, height));
  if (type !== "mole" && circleHitsRect(x, y, radius, analysis.core)) return null;
  if (type !== "mole" && hitsFeatures(x, y, radius, analysis.face)) return null;
  if (type === "mole" && featureRects(analysis.face).some((rect) => inRect(x, y, rect))) return null;
  const spot = { type, x, y, r: radius };
  if (type === "recolor") spot.hue = level.hue[0] + 8;
  if (type === "move") {
    spot.dx = Math.round(cssToImage(level.moveCss, width, height));
    spot.dy = 0;
    spot.scale = 1;
    if (circleHitsRect(x + spot.dx, y, radius, analysis.core)) return null;
    if (hitsFeatures(x + spot.dx, y, radius, analysis.face)) return null;
  }
  if (type === "sticker") spot.kind = "star";
  if (overlaps(spot, existing, 6)) return null;
  if (x - radius < 2 || y - radius < 2 || x + radius > width - 2 || y + radius > height - 2) return null;
  return withMark(spot, width, height);
}

function recolor(src, dst, w, h, diff) {
  const { x: cx, y: cy, r, hue } = diff;
  const base = read(src, w, h, cx, cy);
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(h - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const f = feather(x - cx, y - cy, r, 0.94);
      if (f <= 0) continue;
      const px = read(src, w, h, x, y);
      if (isSkin(px[0], px[1], px[2])) continue;
      const [hh, s, l] = rgbToHsl(px[0], px[1], px[2]);
      if (s < 0.12) continue;
      const colorDist = Math.abs(px[0] - base[0]) + Math.abs(px[1] - base[1]) + Math.abs(px[2] - base[2]);
      const match = colorDist < 40 ? 1 : colorDist < 78 ? 1 - (colorDist - 40) / 38 : 0;
      if (match <= 0) continue;
      const rgb = hslToRgb((hh + hue / 360) % 1, Math.min(1, s * 1.12), l);
      blend(dst, w, h, x, y, rgb, f * match);
    }
  }
}

function patchMean(src, w, h, cx, cy, r) {
  let rs = 0;
  let gs = 0;
  let bs = 0;
  let n = 0;
  const step = Math.max(1, Math.round(r / 6));
  for (let y = cy - r; y <= cy + r; y += step) {
    for (let x = cx - r; x <= cx + r; x += step) {
      if (Math.hypot(x - cx, y - cy) > r) continue;
      const px = read(src, w, h, x, y);
      if (isSkin(px[0], px[1], px[2])) continue;
      rs += px[0];
      gs += px[1];
      bs += px[2];
      n += 1;
    }
  }
  if (!n) return [128, 128, 128];
  return [rs / n, gs / n, bs / n];
}

function flatDonor(src, w, h, cx, cy, r) {
  const gap = Math.max(10, r * 1.75);
  const options = [[gap, 0], [-gap, 0], [0, gap], [0, -gap], [gap * 0.65, gap * 0.65], [-gap * 0.65, gap * 0.65]];
  let best = null;
  let bestDetail = Infinity;
  for (const [dx, dy] of options) {
    const sx = cx + dx;
    const sy = cy + dy;
    if (sx < r || sy < r || sx > w - r || sy > h - r) continue;
    const win = sampleWindow(src, w, h, sx, sy, Math.max(4, r * 0.65));
    if (win.skin > 0.12) continue;
    if (win.detail < bestDetail) {
      bestDetail = win.detail;
      best = [dx, dy];
    }
  }
  if (!best || bestDetail > 26) return null;
  return best;
}

function matchedSample(sample, fromMean, toMean) {
  return [
    sample[0] + (toMean[0] - fromMean[0]),
    sample[1] + (toMean[1] - fromMean[1]),
    sample[2] + (toMean[2] - fromMean[2]),
  ];
}

function erase(src, dst, w, h, diff) {
  const { x: cx, y: cy, r } = diff;
  const donor = flatDonor(src, w, h, cx, cy, r);
  const ring = patchMean(src, w, h, cx, cy, r * 1.2);
  const donorMean = donor ? patchMean(src, w, h, cx + donor[0], cy + donor[1], r * 0.7) : ring;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(h - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const f = feather(x - cx, y - cy, r, 0.34);
      if (f <= 0) continue;
      let rgb;
      if (donor) {
        rgb = matchedSample(read(src, w, h, x + donor[0], y + donor[1]), donorMean, ring);
      } else {
        const grain = read(src, w, h, cx + (x - cx) * 1.2, cy + (y - cy) * 1.2);
        rgb = [
          ring[0] * 0.78 + grain[0] * 0.22,
          ring[1] * 0.78 + grain[1] * 0.22,
          ring[2] * 0.78 + grain[2] * 0.22,
        ];
      }
      blend(dst, w, h, x, y, rgb, f);
    }
  }
}

function movePatch(src, dst, w, h, diff) {
  erase(src, dst, w, h, diff);
  const { x: cx, y: cy, r, dx = 0, dy = 0 } = diff;
  const nx = cx + dx;
  const ny = cy + dy;
  const srcMean = patchMean(src, w, h, cx, cy, r * 0.75);
  const destMean = patchMean(src, w, h, nx, ny, r);
  const x0 = Math.max(0, Math.floor(nx - r));
  const x1 = Math.min(w - 1, Math.ceil(nx + r));
  const y0 = Math.max(0, Math.floor(ny - r));
  const y1 = Math.min(h - 1, Math.ceil(ny + r));
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const f = feather(x - nx, y - ny, r, 0.4);
      if (f <= 0) continue;
      const sample = read(src, w, h, cx + (x - nx), cy + (y - ny));
      blend(dst, w, h, x, y, matchedSample(sample, srcMean, destMean), f);
    }
  }
}

function flipPatch(src, dst, w, h, diff) {
  const { x: cx, y: cy, r } = diff;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(h - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const f = feather(x - cx, y - cy, r, 0.46);
      if (f <= 0) continue;
      const mx = cx - (x - cx);
      blend(dst, w, h, x, y, read(src, w, h, mx, y), f);
    }
  }
}

function insidePolygon(x, y, pts) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const yi = pts[i][1];
    const yj = pts[j][1];
    const xi = pts[i][0];
    const xj = pts[j][0];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 0.00001) + xi;
    if (intersect) hit = !hit;
  }
  return hit;
}

function fillPolygon(data, w, h, pts, rgba, falloff) {
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const x0 = Math.max(0, Math.floor(minX));
  const y0 = Math.max(0, Math.floor(minY));
  const x1 = Math.min(w - 1, Math.ceil(maxX));
  const y1 = Math.min(h - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      if (!insidePolygon(x + 0.5, y + 0.5, pts)) continue;
      let amount = 1;
      if (falloff) {
        amount = feather(x + 0.5 - falloff.cx, y + 0.5 - falloff.cy, falloff.r, 0.48);
        if (amount <= 0) continue;
      }
      blend(data, w, h, x, y, rgba, amount);
    }
  }
}

function starPoints(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 10; i += 1) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? r : r * 0.42;
    pts.push([cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad]);
  }
  return pts;
}

function drawStar(data, w, h, cx, cy, r) {
  fillPolygon(data, w, h, starPoints(cx, cy, r), [15, 61, 46, 255], { cx, cy, r });
  fillPolygon(data, w, h, starPoints(cx, cy, r * 0.78), [244, 196, 48, 255], { cx, cy, r: r * 0.9 });
}

function drawHeart(data, w, h, cx, cy, r) {
  const pts = [];
  for (let i = 0; i <= 40; i += 1) {
    const t = (i / 40) * Math.PI * 2;
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push([cx + (x / 17) * r, cy - (y / 17) * r * 0.95]);
  }
  fillPolygon(data, w, h, pts, [15, 61, 46, 255], { cx, cy, r });
  const inner = pts.map(([x, y]) => [cx + (x - cx) * 0.78, cy + (y - cy) * 0.78]);
  fillPolygon(data, w, h, inner, [215, 38, 61, 255], { cx, cy, r: r * 0.9 });
}

function drawLine(data, w, h, x0, y0, x1, y1, radius, rgba) {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const steps = Math.ceil(len);
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t;
    for (let yy = -radius; yy <= radius; yy += 1) {
      for (let xx = -radius; xx <= radius; xx += 1) {
        if (xx * xx + yy * yy <= radius * radius) blend(data, w, h, x + xx, y + yy, rgba, 1);
      }
    }
  }
}

function drawSnowflake(data, w, h, cx, cy, r) {
  for (let i = 0; i < 6; i += 1) {
    const ang = (i / 6) * Math.PI * 2;
    const x = cx + Math.cos(ang) * r;
    const y = cy + Math.sin(ang) * r;
    drawLine(data, w, h, cx, cy, x, y, Math.max(1, r * 0.08), [15, 61, 46, 255]);
    const bx = cx + Math.cos(ang) * r * 0.62;
    const by = cy + Math.sin(ang) * r * 0.62;
    drawLine(data, w, h, bx, by, bx + Math.cos(ang + 0.7) * r * 0.28, by + Math.sin(ang + 0.7) * r * 0.28, 1, [244, 196, 48, 255]);
    drawLine(data, w, h, bx, by, bx + Math.cos(ang - 0.7) * r * 0.28, by + Math.sin(ang - 0.7) * r * 0.28, 1, [244, 196, 48, 255]);
  }
}

function drawRibbon(data, w, h, cx, cy, r) {
  const fall = { cx, cy, r: r * 1.05 };
  const loop = (ox, oy) => {
    const pts = [];
    for (let i = 0; i <= 24; i += 1) {
      const t = (i / 24) * Math.PI * 2;
      pts.push([cx + ox + Math.cos(t) * r * 0.42, cy + oy + Math.sin(t) * r * 0.32]);
    }
    fillPolygon(data, w, h, pts, [215, 38, 61, 255], fall);
  };
  loop(-r * 0.28, -r * 0.05);
  loop(r * 0.28, -r * 0.05);
  fillPolygon(data, w, h, [
    [cx - r * 0.16, cy],
    [cx + r * 0.16, cy],
    [cx + r * 0.42, cy + r * 0.85],
    [cx + r * 0.08, cy + r * 0.7],
  ], [244, 196, 48, 255], fall);
  fillPolygon(data, w, h, [
    [cx - r * 0.16, cy],
    [cx + r * 0.16, cy],
    [cx - r * 0.42, cy + r * 0.85],
    [cx - r * 0.08, cy + r * 0.7],
  ], [27, 127, 76, 255], fall);
  fillPolygon(data, w, h, starPoints(cx, cy + r * 0.05, r * 0.2), [15, 61, 46, 255], fall);
}

function drawSticker(data, w, h, diff) {
  const kind = diff.kind || "star";
  if (kind === "heart") drawHeart(data, w, h, diff.x, diff.y, diff.r);
  else if (kind === "snowflake") drawSnowflake(data, w, h, diff.x, diff.y, diff.r);
  else if (kind === "ribbon") drawRibbon(data, w, h, diff.x, diff.y, diff.r);
  else drawStar(data, w, h, diff.x, diff.y, diff.r);
}

function drawMole(data, w, h, diff) {
  const { x: cx, y: cy, r } = diff;
  for (let y = Math.floor(cy - r); y <= cy + r; y += 1) {
    for (let x = Math.floor(cx - r); x <= cx + r; x += 1) {
      const f = feather((x - cx) / 0.82, (y - cy) / 1.15, r);
      if (f <= 0) continue;
      blend(data, w, h, x, y, [48, 32, 26], f * 0.9);
    }
  }
}

export function applyPhotoDiffs(pixels, width, height, diffs) {
  const dst = new Uint8ClampedArray(pixels);
  for (const diff of diffs) {
    if (diff.type === "recolor") recolor(pixels, dst, width, height, diff);
    else if (diff.type === "erase") erase(pixels, dst, width, height, diff);
    else if (diff.type === "move") movePatch(pixels, dst, width, height, diff);
    else if (diff.type === "flip") flipPatch(pixels, dst, width, height, diff);
    else if (diff.type === "sticker") drawSticker(dst, width, height, diff);
    else if (diff.type === "mole") drawMole(dst, width, height, diff);
  }
  return dst;
}

export function pickPhotoDiff(x, y, diffs, extra) {
  let best = null;
  let bestD = Infinity;
  for (const diff of diffs) {
    const d = Math.hypot(x - diff.x, y - diff.y);
    const limit = diff.r + extra;
    if (d < bestD && d <= limit) {
      bestD = d;
      best = diff;
    }
  }
  return best;
}

export async function fileToPixels(file, maxSide = 1280) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(2, Math.round(bitmap.width * scale));
  const height = Math.max(2, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  const image = ctx.getImageData(0, 0, width, height);
  return { canvas, image, width, height };
}

export function pixelsToCanvas(pixels, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
  return canvas;
}
