import assert from "node:assert/strict";
import test from "node:test";
import { photoPageLayout } from "../public/js/export.js";
import {
  analyzePhoto,
  applyPhotoDiffs,
  createPhotoPuzzle,
  isSkin,
  pickPhotoDiff,
  spotAtPoint,
} from "../public/js/photo.js";
import { RULES } from "../public/js/puzzle.js";

const W = 360;
const H = 480;

function paint(x, y, data, rgb) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  data[i] = rgb[0];
  data[i + 1] = rgb[1];
  data[i + 2] = rgb[2];
  data[i + 3] = 255;
}

function fillRect(data, x0, y0, x1, y1, rgb) {
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) paint(x, y, data, rgb);
  }
}

function fillEllipse(data, cx, cy, rx, ry, rgb) {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y += 1) {
    for (let x = Math.floor(cx - rx); x <= cx + rx; x += 1) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) paint(x, y, data, rgb);
    }
  }
}

function makePortrait() {
  const data = new Uint8ClampedArray(W * H * 4);
  fillRect(data, 0, 0, W, 110, [186, 214, 232]);
  fillRect(data, 0, 110, W, 360, [168, 176, 184]);
  fillRect(data, 0, 360, W, H, [92, 138, 96]);
  for (let y = 360; y < H; y += 18) fillRect(data, 0, y, W, y + 3, [70, 110, 74]);
  fillEllipse(data, 70, 250, 36, 70, [34, 120, 64]);
  fillEllipse(data, 48, 300, 10, 10, [196, 48, 48]);
  fillRect(data, 64, 310, 76, 360, [120, 78, 40]);
  fillRect(data, 292, 300, 344, 370, [196, 48, 60]);
  fillRect(data, 314, 300, 322, 370, [244, 196, 48]);
  fillRect(data, 292, 330, 344, 338, [27, 127, 76]);
  fillEllipse(data, 180, 150, 62, 74, [42, 30, 26]);
  fillEllipse(data, 180, 168, 46, 56, [224, 176, 144]);
  fillRect(data, 166, 214, 194, 255, [214, 164, 132]);
  fillEllipse(data, 164, 158, 5, 4, [60, 42, 36]);
  fillEllipse(data, 196, 158, 5, 4, [60, 42, 36]);
  fillEllipse(data, 180, 196, 8, 4, [176, 96, 96]);
  for (let y = 250; y < 450; y += 1) {
    const stripe = Math.floor((y - 250) / 12) % 2 === 0;
    fillRect(data, 108, y, 252, y + 1, stripe ? [32, 86, 168] : [78, 156, 198]);
  }
  fillRect(data, 118, 300, 158, 348, [20, 60, 120]);
  fillRect(data, 118, 300, 158, 308, [244, 196, 48]);
  for (const cy of [286, 332, 378]) {
    fillEllipse(data, 180, cy, 9, 9, [244, 196, 48]);
    fillEllipse(data, 180, cy, 4, 4, [15, 61, 46]);
  }
  fillEllipse(data, 248, 118, 18, 14, [215, 38, 61]);
  fillEllipse(data, 268, 132, 12, 16, [244, 196, 48]);
  fillRect(data, 256, 128, 264, 168, [215, 38, 61]);
  fillEllipse(data, 128, 196, 7, 7, [244, 196, 48]);
  fillEllipse(data, 128, 196, 3, 3, [15, 61, 46]);
  return data;
}

const portrait = makePortrait();

function changedCount(src, dst) {
  let n = 0;
  for (let i = 0; i < src.length; i += 4) {
    if (Math.abs(src[i] - dst[i]) + Math.abs(src[i + 1] - dst[i + 1]) + Math.abs(src[i + 2] - dst[i + 2]) > 18) {
      n += 1;
    }
  }
  return n;
}

function nearDiff(x, y, diff) {
  const zones = [{ x: diff.x, y: diff.y, r: diff.r + 6 }];
  if (diff.type === "move") {
    zones.push({
      x: diff.x + (diff.dx || 0),
      y: diff.y + (diff.dy || 0),
      r: diff.r * (diff.scale || 1) + 6,
    });
  }
  return zones.some((zone) => Math.hypot(x - zone.x, y - zone.y) <= zone.r);
}

test("skin detector keeps clothes and accepts a range of skin tones", () => {
  assert.equal(isSkin(224, 176, 144), true);
  assert.equal(isSkin(140, 96, 70), true);
  assert.equal(isSkin(90, 62, 46), true);
  assert.equal(isSkin(32, 86, 168), false);
  assert.equal(isSkin(220, 200, 40), false);
  assert.equal(isSkin(200, 40, 40), false);
  assert.equal(isSkin(180, 180, 180), false);
  assert.equal(isSkin(243, 226, 196), false);
  assert.equal(isSkin(240, 190, 160), true);
});

test("portrait analysis finds a face and leaves the flat sky alone", () => {
  const { face, core } = analyzePhoto(portrait, W, H);
  assert.ok(face, "face");
  assert.ok(core, "core");
  assert.ok(core.x > face.x && core.y > face.y);
  assert.ok(core.x + core.w < face.x + face.w);
});

test("every difficulty builds a seeded photo puzzle", () => {
  const seen = new Set();
  for (const id of ["easy", "normal", "hard"]) {
    for (let seed = 1; seed <= 6; seed += 1) {
      const puzzle = createPhotoPuzzle(portrait, W, H, id, seed);
      const again = createPhotoPuzzle(portrait, W, H, id, seed);
      assert.deepEqual(puzzle.diffs, again.diffs);
      assert.equal(puzzle.diffs.length, RULES[id].count);
      for (let i = 0; i < puzzle.diffs.length; i += 1) {
        for (let j = i + 1; j < puzzle.diffs.length; j += 1) {
          const a = puzzle.diffs[i];
          const b = puzzle.diffs[j];
          assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r, `${id} ${seed} overlap`);
        }
        const diff = puzzle.diffs[i];
        seen.add(diff.type);
        const inCore = diff.x >= puzzle.core.x && diff.x <= puzzle.core.x + puzzle.core.w
          && diff.y >= puzzle.core.y && diff.y <= puzzle.core.y + puzzle.core.h;
        assert.equal(inCore, false, `${id} ${diff.type} sits on the face core`);
        if (diff.type === "mole") {
          assert.ok(diff.r < 12, "mole stays small");
          assert.ok(diff.x >= puzzle.face.x && diff.x <= puzzle.face.x + puzzle.face.w);
          assert.ok(diff.y >= puzzle.face.y && diff.y <= puzzle.face.y + puzzle.face.h);
        }
      }
      const altered = applyPhotoDiffs(portrait, W, H, puzzle.diffs);
      const changed = changedCount(portrait, altered);
      assert.ok(changed > 80, `${id} changed ${changed}`);
      assert.ok(changed < W * H * 0.28, `${id} changed too much ${changed}`);
      let stray = 0;
      for (let y = 0; y < H; y += 4) {
        for (let x = 0; x < W; x += 4) {
          const i = (y * W + x) * 4;
          const delta = Math.abs(portrait[i] - altered[i]) + Math.abs(portrait[i + 1] - altered[i + 1]) + Math.abs(portrait[i + 2] - altered[i + 2]);
          if (delta > 24 && !puzzle.diffs.some((diff) => nearDiff(x, y, diff))) stray += 1;
        }
      }
      assert.equal(stray, 0, `${id} seed ${seed} stray ${stray}`);
    }
  }
  for (const type of ["recolor", "erase", "move", "mole", "sticker"]) {
    assert.ok(seen.has(type), type);
  }
  const easy = createPhotoPuzzle(portrait, W, H, "easy", 2);
  const hard = createPhotoPuzzle(portrait, W, H, "hard", 2);
  const easyR = Math.max(...easy.diffs.map((diff) => diff.r));
  const hardR = Math.max(...hard.diffs.filter((diff) => diff.type !== "mole").map((diff) => diff.r));
  assert.ok(easyR > hardR, `easy ${easyR} hard ${hardR}`);
  const other = createPhotoPuzzle(portrait, W, H, "easy", 9);
  assert.notDeepEqual(easy.diffs.map((diff) => [diff.x, diff.y]), other.diffs.map((diff) => [diff.x, diff.y]));
});

test("a blank photo cannot invent differences", () => {
  const blank = new Uint8ClampedArray(96 * 96 * 4);
  blank.fill(180);
  assert.throws(() => createPhotoPuzzle(blank, 96, 96, "easy", 1));
});

test("tap tweak adds a cheek mole and refuses the face core", () => {
  const { face, core } = analyzePhoto(portrait, W, H);
  let mole = null;
  for (let y = Math.round(face.y + face.h * 0.4); y < face.y + face.h && !mole; y += 3) {
    for (let x = face.x; x < face.x + face.w && !mole; x += 3) {
      const i = (y * W + x) * 4;
      if (!isSkin(portrait[i], portrait[i + 1], portrait[i + 2])) continue;
      if (x >= core.x && x <= core.x + core.w && y >= core.y && y <= core.y + core.h) continue;
      const spot = spotAtPoint(portrait, W, H, x, y, "normal", []);
      if (spot && spot.type === "mole") mole = spot;
    }
  }
  assert.equal(mole && mole.type, "mole");
  const blocked = spotAtPoint(portrait, W, H, core.x + core.w / 2, core.y + core.h / 2, "normal", []);
  assert.equal(blocked, null);
  const hit = pickPhotoDiff(mole.x, mole.y, [mole], 4);
  assert.equal(hit, mole);
});

test("print layout stacks portraits and pairs landscapes", () => {
  assert.equal(photoPageLayout(540, 720), "stack");
  assert.equal(photoPageLayout(720, 480), "side");
});
