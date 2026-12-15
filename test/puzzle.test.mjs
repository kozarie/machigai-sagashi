import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  createPuzzle,
  normalizeScene,
  partView,
  pickDifference,
  RULES,
} from "../public/js/puzzle.js";

const scene = normalizeScene(
  JSON.parse(readFileSync(new URL("../public/scenes/christmas-room/layout.json", import.meta.url), "utf8")),
);
const byId = new Map(scene.parts.map((part) => [part.id, part]));

function assertInside(rect) {
  assert.ok(rect.x >= -0.5 && rect.y >= -0.5, "origin");
  assert.ok(rect.x + rect.w <= scene.canvas[0] + 0.5, "right");
  assert.ok(rect.y + rect.h <= scene.canvas[1] + 0.5, "bottom");
}

test("christmas scene matches the art layout", () => {
  assert.deepEqual(scene.canvas, [1152, 864]);
  assert.equal(scene.parts.length, 16);
  assert.equal(scene.background, "room_bg.jpg");
  for (const part of scene.parts) {
    assertInside(part);
    assert.equal(part.file, `parts/${part.id}.png`);
  }
});

test("every difficulty builds a seeded puzzle", () => {
  for (const id of ["easy", "normal", "hard"]) {
    const rules = RULES[id];
    for (let seed = 1; seed <= 25; seed += 1) {
      const puzzle = createPuzzle(scene, id, seed);
      const again = createPuzzle(scene, id, seed);
      assert.deepEqual(puzzle, again);
      assert.equal(puzzle.diffs.length, rules.count);
      const ids = new Set(puzzle.diffs.map((diff) => diff.partId));
      assert.equal(ids.size, rules.count);
      for (const diff of puzzle.diffs) {
        const part = byId.get(diff.partId);
        const view = partView(part, diff);
        if (diff.type !== "remove") assertInside(view);
        if (id === "easy") assert.ok(diff.type === "remove" || diff.type === "recolor");
        if (id === "hard") {
          assert.equal(diff.type, "move");
          assert.ok(part.area <= rules.maxArea);
          assert.ok(Math.hypot(diff.dx, diff.dy) >= 60);
        }
        if (id === "normal" && diff.type === "recolor") {
          assert.ok(diff.hue >= 52 && diff.hue <= 78);
        }
        if (id === "easy" && diff.type === "recolor") {
          assert.ok(diff.hue >= 150 && diff.hue <= 205);
          assert.ok(part.area >= rules.minArea);
        }
        const plain = partView(part, null);
        assert.equal(plain.x, part.x);
        assert.equal(plain.hidden, false);
        assert.equal(plain.flip, false);
      }
      const types = new Set(puzzle.diffs.map((diff) => diff.type));
      if (id === "easy") {
        assert.ok(types.has("remove") && types.has("recolor"));
      }
    }
  }
});

test("picture A is unchanged and taps land on the changed part", () => {
  const puzzle = createPuzzle(scene, "easy", 4);
  const diffs = puzzle.diffs.map((diff) => ({ ...diff, found: false }));
  for (const diff of diffs) {
    const part = byId.get(diff.partId);
    const before = partView(part, null);
    assert.equal(before.filter, "none");
    const hit = pickDifference(part.x + part.w / 2, part.y + part.h / 2, diffs, scene.parts, 20);
    assert.equal(hit.partId, diff.partId);
  }
  const miss = pickDifference(20, 20, diffs, scene.parts, 30);
  assert.equal(miss, null);
});
