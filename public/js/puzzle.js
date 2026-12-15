// Seeded spot-the-difference generator.
// Picture A is the scene as authored. Picture B changes objects only
// along the anchor slots in the layout, so everything still sits on a surface.

export const RULES = {
  easy: {
    id: "easy",
    label: "かんたん",
    blurb: "3つのちがい・時間制限なし・ヒント無制限",
    detail: "大きなものが消えたり、色が大きく変わったりします。",
    count: 3,
    seconds: null,
    hints: null,
    gap: 16,
    minCenter: 150,
  },
  normal: {
    id: "normal",
    label: "ふつう",
    blurb: "5つのちがい・60秒",
    detail: "色や大きさ、なくなるもの、向きが変わります。",
    count: 5,
    seconds: 60,
    hints: null,
    gap: 12,
    minCenter: 108,
  },
  hard: {
    id: "hard",
    label: "むずかしい",
    blurb: "7つのちがい・45秒・ヒント1回",
    detail: "小さな色の変化や、台の上で少し動くもの、向きの変化です。",
    count: 7,
    seconds: 45,
    hints: 1,
    gap: 8,
    minCenter: 72,
  },
};

const TYPE_ORDER = ["move", "flip", "swap", "add", "remove", "resize", "recolor"];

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

function surfaceById(scene, id) {
  return scene.surfaces.find((surface) => surface.id === id) || null;
}

function contactLine(part, surface) {
  return part.contact != null ? part.contact : surface.y;
}

export function boxAt(part, x, surface) {
  if (part.rest === "pin") {
    return { x: part.x, y: part.y, w: part.w, h: part.h };
  }
  const line = contactLine(part, surface);
  if (part.rest === "top") return { x, y: line, w: part.w, h: part.h };
  return { x, y: line - part.h, w: part.w, h: part.h };
}

export function boxOnSurface(box, part, surface) {
  if (!surface) return false;
  if (part.rest === "pin") {
    return box.x >= surface.x0 - 0.5
      && box.y >= surface.y0 - 0.5
      && box.x + box.w <= surface.x1 + 0.5
      && box.y + box.h <= surface.y1 + 0.5;
  }
  const line = contactLine(part, surface);
  const contact = part.rest === "top" ? box.y : box.y + box.h;
  if (Math.abs(contact - line) > 0.6) return false;
  return box.x >= surface.x0 - 0.5 && box.x + box.w <= surface.x1 + 0.5;
}

function openingBox(opening, source, surface) {
  return {
    x: opening.x,
    y: surface.y - source.h,
    w: source.w,
    h: source.h,
  };
}

export function normalizeScene(data) {
  if (!data || !Array.isArray(data.canvas) || data.canvas.length !== 2) {
    throw new Error("scene.canvas must be [width, height]");
  }
  if (typeof data.background !== "string" || !Array.isArray(data.parts) || data.parts.length === 0) {
    throw new Error("scene needs a background and at least one part");
  }
  if (!Array.isArray(data.surfaces) || data.surfaces.length === 0) {
    throw new Error("scene needs surfaces");
  }
  const surfaces = data.surfaces.map((surface) => {
    if (!surface || !surface.id || !surface.kind) throw new Error("surface needs id and kind");
    return { ...surface };
  });
  const ids = new Set();
  const parts = data.parts.map((part, index) => {
    for (const key of ["id", "file", "x", "y", "w", "h", "surface"]) {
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
    const rest = part.rest === "top" || part.rest === "pin" ? part.rest : "bottom";
    const slots = Array.isArray(part.slots) ? part.slots.map(Number) : [x];
    if (!slots.some((slot) => slot === x)) slots.unshift(x);
    const normalized = {
      id,
      file: String(part.file),
      x,
      y,
      w,
      h,
      z: Number.isFinite(Number(part.z)) ? Number(part.z) : index,
      mirror: part.mirror !== false && part.flip !== false,
      rest,
      surface: String(part.surface),
      contact: part.contact == null ? null : Number(part.contact),
      slots: [...new Set(slots)],
      area: w * h,
    };
    const surface = surfaces.find((item) => item.id === normalized.surface);
    if (!surface) throw new Error(`${id} has no surface ${normalized.surface}`);
    const home = boxAt(normalized, x, surface);
    if (home.x !== x || home.y !== y) {
      throw new Error(`${id} does not sit on ${surface.id}`);
    }
    if (!boxOnSurface({ x, y, w, h }, normalized, surface)) {
      throw new Error(`${id} sticks out of ${surface.id}`);
    }
    for (const slot of normalized.slots) {
      const moved = boxAt(normalized, slot, surface);
      if (!boxOnSurface(moved, normalized, surface)) {
        throw new Error(`${id} slot ${slot} leaves ${surface.id}`);
      }
    }
    return normalized;
  });
  const openings = (data.openings || []).map((opening) => {
    const source = parts.find((part) => part.id === opening.source);
    const surface = surfaces.find((item) => item.id === opening.surface);
    if (!source || !surface) throw new Error(`bad opening ${opening.id}`);
    const box = openingBox(opening, source, surface);
    const probe = { ...source, rest: "bottom", contact: surface.y, surface: surface.id };
    if (!boxOnSurface(box, probe, surface)) throw new Error(`opening ${opening.id} is off its surface`);
    return {
      id: String(opening.id),
      surface: surface.id,
      source: source.id,
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      file: source.file,
    };
  });
  return {
    id: data.id ? String(data.id) : "scene",
    title: data.title ? String(data.title) : "シーン",
    canvas: [Number(data.canvas[0]), Number(data.canvas[1])],
    background: String(data.background),
    surfaces,
    openings,
    parts,
  };
}

function mixSeed(seed, id) {
  const tag = String(id).split("").reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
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

function unionBox(a, b) {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
}

function inside(rect, canvas, margin = 1) {
  return (
    rect.x >= margin &&
    rect.y >= margin &&
    rect.x + rect.w <= canvas[0] - margin &&
    rect.y + rect.h <= canvas[1] - margin
  );
}

function gapBetween(a, b) {
  const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  const sepX = overlapX > 0 ? 0 : -overlapX;
  const sepY = overlapY > 0 ? 0 : -overlapY;
  if (overlapX > 0 && overlapY > 0) return -Math.min(overlapX, overlapY);
  if (overlapX > 0) return sepY;
  if (overlapY > 0) return sepX;
  return Math.hypot(sepX, sepY);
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
    file: part.file,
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
    return { ...base, x: part.x + diff.dx, y: part.y + (diff.dy || 0) };
  }
  if (diff.type === "resize") {
    const w = part.w * diff.scale;
    const h = part.h * diff.scale;
    const rest = part.rest || "bottom";
    if (rest === "top") {
      return { ...base, w, h, x: part.x + (part.w - w) / 2, y: part.y };
    }
    if (rest === "pin") {
      return {
        ...base,
        w,
        h,
        x: part.x + (part.w - w) / 2,
        y: part.y + (part.h - h) / 2,
      };
    }
    return { ...base, w, h, x: part.x + (part.w - w) / 2, y: part.y + part.h - h };
  }
  if (diff.type === "swap" || diff.type === "add") {
    return {
      ...base,
      x: diff.x,
      y: diff.y,
      w: diff.w,
      h: diff.h,
      file: diff.file || part.file,
    };
  }
  return base;
}

export function hitRects(part, diff) {
  if (diff && (diff.type === "swap" || diff.type === "add")) {
    return [{ x: diff.x, y: diff.y, w: diff.w, h: diff.h }];
  }
  const original = rectOf(part);
  if (!diff || diff.type === "remove" || diff.type === "recolor" || diff.type === "flip") {
    return [original];
  }
  const view = partView(part, diff);
  return [original, { x: view.x, y: view.y, w: view.w, h: view.h }];
}

export function markGeometry(part, diff) {
  if (diff && (diff.type === "add" || diff.type === "swap")) {
    const minSide = Math.min(diff.w, diff.h);
    return {
      cx: diff.x + diff.w / 2,
      cy: diff.y + diff.h / 2,
      r: Math.max(36, Math.min(88, minSide * 0.42)),
    };
  }
  if (diff && diff.type === "move") {
    const a = centerOf(rectOf(part));
    const view = partView(part, diff);
    const b = centerOf(view);
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const minSide = Math.min(part.w, part.h);
    return {
      cx: (a.x + b.x) / 2,
      cy: (a.y + b.y) / 2,
      r: Math.max(Math.min(88, minSide * 0.46), dist / 2 + 18, 36),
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

export function pickDifference(x, y, diffs, parts, radius) {
  const byId = new Map(parts.map((part) => [part.id, part]));
  let best = null;
  let bestD = Infinity;
  for (const diff of diffs) {
    let d = Infinity;
    if (diff.type === "add") {
      d = distToRect(x, y, { x: diff.x, y: diff.y, w: diff.w, h: diff.h });
    } else {
      const part = byId.get(diff.partId);
      if (!part) continue;
      for (const rect of hitRects(part, diff)) d = Math.min(d, distToRect(x, y, rect));
    }
    if (d < bestD) {
      bestD = d;
      best = diff;
    }
  }
  if (!best || bestD > radius) return null;
  return best;
}

function viewBox(part, diff) {
  const view = partView(part, diff);
  return { x: view.x, y: view.y, w: view.w, h: view.h, hidden: view.hidden };
}

function changeBox(scene, diff) {
  if (diff.type === "add") return { x: diff.x, y: diff.y, w: diff.w, h: diff.h };
  const part = scene.parts.find((item) => item.id === diff.partId);
  const before = rectOf(part);
  if (diff.type === "remove" || diff.type === "recolor" || diff.type === "flip") return before;
  const after = viewBox(part, diff);
  return unionBox(before, after);
}

function visibleBoxes(scene, diffs) {
  const map = new Map(diffs.filter((diff) => diff.type !== "add").map((diff) => [diff.partId, diff]));
  const boxes = [];
  for (const part of scene.parts) {
    const diff = map.get(part.id) || null;
    const view = viewBox(part, diff);
    if (view.hidden) continue;
    boxes.push({ id: part.id, box: view });
  }
  for (const diff of diffs) {
    if (diff.type !== "add") continue;
    boxes.push({ id: diff.partId, box: { x: diff.x, y: diff.y, w: diff.w, h: diff.h } });
  }
  return boxes;
}

function homeOverlap(scene, idA, idB) {
  const a = scene.parts.find((part) => part.id === idA);
  const b = scene.parts.find((part) => part.id === idB);
  if (!a || !b) return 0;
  return intersectionArea(rectOf(a), rectOf(b));
}

function overlapsOk(scene, diffs) {
  const boxes = visibleBoxes(scene, diffs);
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const area = intersectionArea(boxes[i].box, boxes[j].box);
      const allowance = homeOverlap(scene, boxes[i].id, boxes[j].id);
      if (area > allowance + 20) return false;
    }
  }
  return true;
}

function spreadOk(scene, diffs, rules) {
  for (let i = 0; i < diffs.length; i += 1) {
    for (let j = i + 1; j < diffs.length; j += 1) {
      const a = changeBox(scene, diffs[i]);
      const b = changeBox(scene, diffs[j]);
      if (gapBetween(a, b) < rules.gap) return false;
      const ca = centerOf(a);
      const cb = centerOf(b);
      if (Math.hypot(ca.x - cb.x, ca.y - cb.y) < rules.minCenter) return false;
    }
  }
  return true;
}

function placementOk(scene, diff) {
  const canvas = scene.canvas;
  if (diff.type === "add") {
    const box = { x: diff.x, y: diff.y, w: diff.w, h: diff.h };
    const source = scene.parts.find((part) => part.id === diff.sourceId);
    const surface = surfaceById(scene, diff.surface);
    const probe = { ...source, rest: "bottom", contact: surface.y };
    return inside(box, canvas, 1) && boxOnSurface(box, probe, surface);
  }
  const part = scene.parts.find((item) => item.id === diff.partId);
  const surface = surfaceById(scene, part.surface);
  if (diff.type === "move") {
    if (diff.dy) return false;
    const box = viewBox(part, diff);
    if (Math.abs(box.y + (part.rest === "top" ? 0 : box.h) - (part.rest === "top" ? part.y : part.y + part.h)) > 0.6 && part.rest !== "pin") {
      return false;
    }
    return inside(box, canvas, 1) && boxOnSurface(box, part, surface);
  }
  if (diff.type === "resize" || diff.type === "swap") {
    const box = viewBox(part, diff);
    return inside(box, canvas, 1) && boxOnSurface(box, part, surface);
  }
  return true;
}

function layoutOk(scene, diffs, rules) {
  if (!diffs || diffs.length !== rules.count) return false;
  const ids = diffs.map((diff) => diff.partId);
  if (new Set(ids).size !== ids.length) return false;
  for (const diff of diffs) {
    if (!placementOk(scene, diff)) return false;
  }
  return overlapsOk(scene, diffs) && clearanceOk(scene, diffs) && spreadOk(scene, diffs, rules);
}

function clearanceOk(scene, diffs) {
  const boxes = visibleBoxes(scene, diffs);
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      if (homeOverlap(scene, boxes[i].id, boxes[j].id) > 0) continue;
      if (gapBetween(boxes[i].box, boxes[j].box) < 6) return false;
    }
  }
  return true;
}

function similarSize(a, b) {
  const hr = a.h / b.h;
  const wr = a.w / b.w;
  return hr > 0.72 && hr < 1.4 && wr > 0.62 && wr < 1.6;
}

function fitSwap(target, source) {
  const aspect = source.w / source.h;
  let h = target.h;
  let w = h * aspect;
  const maxW = target.w * 1.18;
  if (w > maxW) {
    w = maxW;
    h = w / aspect;
  }
  const cx = target.x + target.w / 2;
  if (target.rest === "top") {
    return { x: cx - w / 2, y: target.y, w, h, file: source.file };
  }
  if (target.rest === "pin") {
    return {
      x: target.x + (target.w - w) / 2,
      y: target.y + (target.h - h) / 2,
      w,
      h,
      file: source.file,
    };
  }
  return { x: cx - w / 2, y: target.y + target.h - h, w, h, file: source.file };
}

function areaOk(part, band) {
  if (band === "large") return part.area >= 10000;
  if (band === "medium") return part.area >= 5000 && part.area < 20000;
  if (band === "small") return part.area <= 4200;
  return true;
}

function candidatesFor(scene, spec, chosen, rng) {
  const used = new Set(chosen.map((diff) => diff.partId));
  const list = [];
  if (spec.type === "remove") {
    for (const part of scene.parts) {
      if (used.has(part.id) || !areaOk(part, spec.band)) continue;
      list.push({ partId: part.id, type: "remove" });
    }
    return list;
  }
  if (spec.type === "recolor") {
    const span = spec.hueMax - spec.hueMin + 1;
    for (const part of scene.parts) {
      if (used.has(part.id)) continue;
      const hue = spec.hueMin + Math.floor(rng() * span);
      list.push({ partId: part.id, type: "recolor", hue, saturate: spec.saturate });
    }
    return list;
  }
  if (spec.type === "flip") {
    for (const part of scene.parts) {
      if (used.has(part.id) || !part.mirror) continue;
      if (spec.maxArea && part.area > spec.maxArea) continue;
      list.push({ partId: part.id, type: "flip" });
    }
    return list;
  }
  if (spec.type === "resize") {
    for (const part of scene.parts) {
      if (used.has(part.id)) continue;
      for (const scale of spec.scales) {
        list.push({ partId: part.id, type: "resize", scale });
      }
    }
    return list;
  }
  if (spec.type === "move") {
    for (const part of scene.parts) {
      if (used.has(part.id) || part.rest === "pin") continue;
      for (const slot of part.slots) {
        const dx = slot - part.x;
        const dist = Math.abs(dx);
        if (dist < spec.min || dist > spec.max) continue;
        list.push({ partId: part.id, type: "move", dx, dy: 0 });
      }
    }
    return list;
  }
  if (spec.type === "swap") {
    for (const target of scene.parts) {
      if (used.has(target.id)) continue;
      for (const source of scene.parts) {
        if (source.id === target.id || source.surface !== target.surface) continue;
        if (!similarSize(target, source)) continue;
        if (chosen.some((diff) => diff.type === "remove" && diff.partId === source.id)) continue;
        const fitted = fitSwap(target, source);
        const surface = surfaceById(scene, target.surface);
        if (!boxOnSurface(fitted, target, surface)) continue;
        if (!inside(fitted, scene.canvas, 1)) continue;
        list.push({
          partId: target.id,
          type: "swap",
          with: source.id,
          file: fitted.file,
          x: fitted.x,
          y: fitted.y,
          w: fitted.w,
          h: fitted.h,
        });
      }
    }
    return list;
  }
  if (spec.type === "add") {
    for (const opening of scene.openings) {
      if (used.has(`add:${opening.id}`)) continue;
      if (chosen.some((diff) => diff.partId === opening.source || diff.sourceId === opening.source)) continue;
      list.push({
        type: "add",
        partId: `add:${opening.id}`,
        sourceId: opening.source,
        surface: opening.surface,
        file: opening.file,
        x: opening.x,
        y: opening.y,
        w: opening.w,
        h: opening.h,
      });
    }
    return list;
  }
  return list;
}

function buildDeck(rules, rng) {
  let deck;
  if (rules.id === "easy") {
    const third = shuffle([
      { type: "resize", scales: [1.32, 0.76] },
      { type: "swap" },
      { type: "add" },
    ], rng)[0];
    deck = [
      { type: "remove", band: "large" },
      { type: "recolor", hueMin: 150, hueMax: 200, saturate: 1.75 },
      third,
    ];
  } else if (rules.id === "normal") {
    const extra = shuffle([
      { type: "flip" },
      { type: "swap" },
      { type: "move", min: 14, max: 32 },
      { type: "add" },
    ], rng)[0];
    deck = [
      { type: "recolor", hueMin: 46, hueMax: 72, saturate: 1.5 },
      { type: "recolor", hueMin: 46, hueMax: 72, saturate: 1.5 },
      { type: "remove", band: "medium" },
      { type: "resize", scales: [1.16, 0.86] },
      extra,
    ];
  } else {
    const extra = shuffle([
      { type: "swap" },
      { type: "add" },
      { type: "recolor", hueMin: 18, hueMax: 30, saturate: 1.28 },
    ], rng)[0];
    deck = [
      { type: "recolor", hueMin: 18, hueMax: 30, saturate: 1.28 },
      { type: "recolor", hueMin: 18, hueMax: 30, saturate: 1.28 },
      { type: "resize", scales: [1.08, 0.93] },
      { type: "move", min: 10, max: 18 },
      { type: "flip", maxArea: 16000 },
      { type: "remove", band: "small" },
      extra,
    ];
  }
  return deck.slice().sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));
}

function separationScore(scene, chosen, diff) {
  if (!chosen.length) return 0;
  const box = changeBox(scene, diff);
  const c = centerOf(box);
  let nearest = Infinity;
  for (const other of chosen) {
    const o = centerOf(changeBox(scene, other));
    nearest = Math.min(nearest, Math.hypot(c.x - o.x, c.y - o.y));
  }
  return nearest;
}

function greedy(scene, rules, rng) {
  const deck = buildDeck(rules, rng);
  const chosen = [];
  for (const spec of deck) {
    const options = candidatesFor(scene, spec, chosen, rng)
      .filter((diff) => placementOk(scene, diff) && layoutOk(scene, chosen.concat(diff), { ...rules, count: chosen.length + 1 }));
    if (!options.length) return null;
    const ranked = options
      .map((diff) => ({ diff, score: separationScore(scene, chosen, diff) }))
      .sort((a, b) => b.score - a.score);
    const pool = ranked.slice(0, Math.min(4, ranked.length));
    chosen.push(pool[Math.floor(rng() * pool.length)].diff);
  }
  return chosen;
}

export function createPuzzle(sceneInput, difficulty, seed) {
  const scene = sceneInput.surfaces && sceneInput.parts && sceneInput.parts[0] && sceneInput.parts[0].area != null
    ? sceneInput
    : normalizeScene(sceneInput);
  const rules = typeof difficulty === "string" ? RULES[difficulty] : difficulty;
  if (!rules) throw new Error(`unknown difficulty ${difficulty}`);
  const numericSeed = seed >>> 0;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const rng = mulberry32(mixSeed(numericSeed, `${rules.id}:${attempt}`));
    const diffs = greedy(scene, rules, rng);
    if (diffs && layoutOk(scene, diffs, rules)) {
      return { seed: numericSeed, difficulty: rules.id, diffs };
    }
  }
  throw new Error(`could not build ${rules.id} puzzle for seed ${numericSeed}`);
}

export function formatTime(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}
