// Seeded spot-the-difference generator.
// Picture A is always the scene as authored. Picture B gets the differences.

export const RULES = {
  easy: {
    id: "easy",
    label: "かんたん",
    blurb: "3つのちがい・時間制限なし・ヒント無制限",
    detail: "大きなものが消えたり、色が大きく変わったりします。",
    count: 3,
    seconds: null,
    hints: null,
    minArea: 7000,
    minCenter: 70,
    mix: "easy",
  },
  normal: {
    id: "normal",
    label: "ふつう",
    blurb: "5つのちがい・60秒",
    detail: "色が近い色に変わります。大きさや左右が変わるものも混ざります。",
    count: 5,
    seconds: 60,
    hints: null,
    minCenter: 120,
    deck: [
      { type: "recolor", hueMin: 52, hueMax: 78, saturate: 1.65 },
      { type: "recolor", hueMin: 52, hueMax: 78, saturate: 1.65 },
      { type: "recolor", hueMin: 52, hueMax: 78, saturate: 1.65 },
      { type: "resize" },
      { type: "flip" },
    ],
  },
  hard: {
    id: "hard",
    label: "むずかしい",
    blurb: "7つのちがい・45秒・ヒント1回",
    detail: "小さなものが、少しだけ動きます。",
    count: 7,
    seconds: 45,
    hints: 1,
    maxArea: 8200,
    minCenter: 100,
    deck: Array.from({ length: 7 }, () => ({
      type: "move",
      distMin: 62,
      distMax: 90,
    })),
  },
};

const DRASTIC = { type: "recolor", hueMin: 150, hueMax: 205, saturate: 1.9, brightness: 1.12 };
const REMOVE = { type: "remove" };

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizeScene(data) {
  if (!data || !Array.isArray(data.canvas) || data.canvas.length !== 2) {
    throw new Error("scene.canvas must be [width, height]");
  }
  if (typeof data.background !== "string" || !Array.isArray(data.parts) || data.parts.length === 0) {
    throw new Error("scene needs a background and at least one part");
  }
  const ids = new Set();
  const parts = data.parts.map((part, index) => {
    for (const key of ["id", "file", "x", "y", "w", "h"]) {
      if (part[key] == null || part[key] === "") throw new Error(`part missing ${key}`);
    }
    const id = String(part.id);
    if (ids.has(id)) throw new Error(`duplicate part id ${id}`);
    ids.add(id);
    const x = Number(part.x);
    const y = Number(part.y);
    const w = Number(part.w);
    const h = Number(part.h);
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) {
      throw new Error(`bad box for ${id}`);
    }
    return {
      id,
      file: String(part.file),
      x,
      y,
      w,
      h,
      z: Number.isFinite(Number(part.z)) ? Number(part.z) : index,
      flip: part.flip !== false,
      area: w * h,
    };
  });
  return {
    id: data.id ? String(data.id) : "scene",
    title: data.title ? String(data.title) : "シーン",
    canvas: [Number(data.canvas[0]), Number(data.canvas[1])],
    background: String(data.background),
    parts,
  };
}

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

function rectOf(part) {
  return { x: part.x, y: part.y, w: part.w, h: part.h };
}

function centerOf(rect) {
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
}

function intersectionArea(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return w * h;
}

function coverage(rect, other) {
  const area = rect.w * rect.h;
  if (area <= 0) return 0;
  return intersectionArea(rect, other) / area;
}

function inside(rect, canvas, margin = 1) {
  return (
    rect.x >= margin &&
    rect.y >= margin &&
    rect.x + rect.w <= canvas[0] - margin &&
    rect.y + rect.h <= canvas[1] - margin
  );
}

export function partView(part, diff) {
  const base = {
    hidden: false,
    x: part.x,
    y: part.y,
    w: part.w,
    h: part.h,
    filter: "none",
    flip: false,
  };
  if (!diff) return base;
  if (diff.type === "remove") return { ...base, hidden: true };
  if (diff.type === "recolor") {
    const bright = diff.brightness ? ` brightness(${diff.brightness})` : "";
    return {
      ...base,
      filter: `hue-rotate(${diff.hue}deg) saturate(${diff.saturate})${bright}`,
    };
  }
  if (diff.type === "flip") return { ...base, flip: true };
  if (diff.type === "move") {
    return { ...base, x: part.x + diff.dx, y: part.y + diff.dy };
  }
  if (diff.type === "resize") {
    const w = part.w * diff.scale;
    const h = part.h * diff.scale;
    return {
      ...base,
      w,
      h,
      x: part.x + (part.w - w) / 2,
      y: part.y + (part.h - h) / 2,
    };
  }
  return base;
}

export function hitRects(part, diff) {
  const original = rectOf(part);
  if (!diff || diff.type === "remove" || diff.type === "recolor" || diff.type === "flip") {
    return [original];
  }
  const view = partView(part, diff);
  return [original, { x: view.x, y: view.y, w: view.w, h: view.h }];
}

export function markGeometry(part, diff) {
  if (diff.type === "move") {
    const a = centerOf(rectOf(part));
    const view = partView(part, diff);
    const b = centerOf(view);
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    return {
      cx: (a.x + b.x) / 2,
      cy: (a.y + b.y) / 2,
      r: Math.max(40, dist / 2 + 12),
    };
  }
  const minSide = Math.min(part.w, part.h);
  return {
    cx: part.x + part.w / 2,
    cy: part.y + part.h / 2,
    r: Math.max(36, Math.min(88, minSide * 0.42)),
  };
}

export function distToRect(x, y, rect) {
  const cx = Math.max(rect.x, Math.min(x, rect.x + rect.w));
  const cy = Math.max(rect.y, Math.min(y, rect.y + rect.h));
  return Math.hypot(x - cx, y - cy);
}

// Closest difference whose region is within radius. Caller ignores already-found ones
// when the closest match was already found.
export function pickDifference(x, y, diffs, parts, radius) {
  const byId = new Map(parts.map((part) => [part.id, part]));
  let best = null;
  let bestD = Infinity;
  for (const diff of diffs) {
    const part = byId.get(diff.partId);
    if (!part) continue;
    let d = Infinity;
    for (const rect of hitRects(part, diff)) d = Math.min(d, distToRect(x, y, rect));
    if (d < bestD) {
      bestD = d;
      best = diff;
    }
  }
  if (!best || bestD > radius) return null;
  return best;
}

function viewRect(part, diff) {
  const view = partView(part, diff);
  return { x: view.x, y: view.y, w: view.w, h: view.h };
}

function zones(part, diff) {
  const original = rectOf(part);
  if (!diff || diff.type === "remove" || diff.type === "recolor" || diff.type === "flip") {
    return [original];
  }
  return [original, viewRect(part, diff)];
}

function tooHidden(rect, part, parts) {
  let cover = 0;
  for (const other of parts) {
    if (other.z <= part.z) continue;
    cover += coverage(rect, rectOf(other));
  }
  return cover > 0.4;
}

function crowded(rect, part, parts) {
  for (const other of parts) {
    if (other.id === part.id) continue;
    if (coverage(rect, rectOf(other)) > 0.22) return true;
  }
  return false;
}

function conflicts(part, diff, chosen) {
  const mine = zones(part, diff);
  for (const other of chosen) {
    const theirs = zones(other.part, other.diff);
    for (const a of mine) {
      for (const b of theirs) {
        const smaller = Math.min(a.w * a.h, b.w * b.h);
        if (smaller > 0 && intersectionArea(a, b) / smaller > 0.08) return true;
      }
    }
  }
  return false;
}

function centersTooClose(part, chosen, minCenter) {
  if (!minCenter) return false;
  const a = centerOf(rectOf(part));
  for (const other of chosen) {
    const b = centerOf(rectOf(other.part));
    if (Math.hypot(a.x - b.x, a.y - b.y) < minCenter) return true;
  }
  return false;
}

function accept(diff, part, parts, chosen, canvas, rules) {
  if (tooHidden(rectOf(part), part, parts)) return false;
  if (diff.type === "flip" && part.flip === false) return false;
  const rect = viewRect(part, diff);
  if (diff.type !== "remove") {
    if (!inside(rect, canvas, 1)) return false;
    if (tooHidden(rect, part, parts)) return false;
  }
  if (diff.type === "move" || diff.type === "resize") {
    if (crowded(rect, part, parts)) return false;
    if (diff.type === "move" && Math.hypot(diff.dx, diff.dy) < (diff.distMin || 62) - 2) return false;
  }
  if (conflicts(part, diff, chosen)) return false;
  if (centersTooClose(part, chosen, rules.minCenter)) return false;
  return true;
}

function candidatesFor(spec, part, rng) {
  if (spec.type === "remove") return [{ partId: part.id, type: "remove" }];
  if (spec.type === "flip") {
    if (part.flip === false) return [];
    return [{ partId: part.id, type: "flip" }];
  }
  if (spec.type === "recolor") {
    const span = spec.hueMax - spec.hueMin + 1;
    const hue = spec.hueMin + Math.floor(rng() * span);
    const diff = { partId: part.id, type: "recolor", hue, saturate: spec.saturate };
    if (spec.brightness) diff.brightness = spec.brightness;
    return [diff];
  }
  if (spec.type === "resize") {
    const scales = shuffle([1.46, 1.34, 0.64, 0.72], rng);
    return scales.map((scale) => ({ partId: part.id, type: "resize", scale }));
  }
  if (spec.type === "move") {
    const list = [];
    const distances = [
      spec.distMin,
      Math.round((spec.distMin + spec.distMax) / 2),
      spec.distMax,
    ];
    const turn = rng() * Math.PI * 2;
    for (const dist of distances) {
      for (let k = 0; k < 16; k += 1) {
        const ang = turn + (k / 16) * Math.PI * 2;
        const dx = Math.round(Math.cos(ang) * dist);
        const dy = Math.round(Math.sin(ang) * dist);
        if (Math.hypot(dx, dy) < spec.distMin - 1) continue;
        list.push({
          partId: part.id,
          type: "move",
          dx,
          dy,
          distMin: spec.distMin,
        });
      }
    }
    return list;
  }
  return [];
}

function buildDeck(rules, rng) {
  if (rules.mix === "easy") {
    const heavyRemove = rng() < 0.5;
    const specs = heavyRemove
      ? [REMOVE, REMOVE, DRASTIC]
      : [REMOVE, DRASTIC, DRASTIC];
    return shuffle(specs.map((spec) => ({ ...spec })), rng);
  }
  return shuffle((rules.deck || []).map((spec) => ({ ...spec })), rng);
}

function solve(pool, slotCands, parts, canvas, rules) {
  const rotations = Math.max(pool.length, 1);
  for (let rot = 0; rot < rotations; rot += 1) {
    const order = pool.slice(rot).concat(pool.slice(0, rot));
    const chosen = [];
    let ok = true;
    for (let slot = 0; slot < slotCands.length; slot += 1) {
      let placed = false;
      for (const part of order) {
        if (chosen.some((item) => item.part.id === part.id)) continue;
        const options = slotCands[slot][part.id] || [];
        for (const diff of options) {
          if (!accept(diff, part, parts, chosen, canvas, rules)) continue;
          chosen.push({ diff, part });
          placed = true;
          break;
        }
        if (placed) break;
      }
      if (!placed) {
        ok = false;
        break;
      }
    }
    if (ok) return chosen.map((item) => item.diff);
  }
  return null;
}

export function createPuzzle(sceneInput, difficulty, seed) {
  const scene = sceneInput.parts && sceneInput.parts[0] && sceneInput.parts[0].area != null
    ? sceneInput
    : normalizeScene(sceneInput);
  const rules = typeof difficulty === "string" ? RULES[difficulty] : difficulty;
  if (!rules) throw new Error(`unknown difficulty ${difficulty}`);
  const numericSeed = seed >>> 0;
  const rng = mulberry32(mixSeed(numericSeed, rules.id || "custom"));
  const parts = scene.parts;
  let pool = parts.filter((part) => {
    if (rules.minArea != null && part.area < rules.minArea) return false;
    if (rules.maxArea != null && part.area > rules.maxArea) return false;
    return true;
  });
  pool = shuffle(pool, rng);
  const deck = buildDeck(rules, rng);
  if (deck.length !== rules.count) {
    throw new Error(`${rules.id} deck length ${deck.length} != count ${rules.count}`);
  }
  const slotCands = deck.map((spec) => {
    const byPart = {};
    for (const part of pool) byPart[part.id] = candidatesFor(spec, part, rng);
    return byPart;
  });
  let diffs = solve(pool, slotCands, parts, scene.canvas, rules);
  if (!diffs && rules.minCenter) {
    diffs = solve(pool, slotCands, parts, scene.canvas, { ...rules, minCenter: 0 });
  }
  if (!diffs || diffs.length !== rules.count) {
    throw new Error(`could not build ${rules.id} puzzle for seed ${numericSeed}`);
  }
  return {
    seed: numericSeed,
    difficulty: rules.id,
    diffs,
  };
}

export function formatTime(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}
