import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  boxOnSurface,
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

function surfaceOf(part) {
  return scene.surfaces.find((surface) => surface.id === part.surface);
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

function pictureB(diffs) {
  const map = new Map(diffs.filter((diff) => diff.type !== "add").map((diff) => [diff.partId, diff]));
  const boxes = [];
  for (const part of scene.parts) {
    const diff = map.get(part.id) || null;
    const view = partView(part, diff);
    if (view.hidden) continue;
    boxes.push({ id: part.id, box: view, part, diff });
  }
  for (const diff of diffs) {
    if (diff.type !== "add") continue;
    boxes.push({
      id: diff.partId,
      box: { x: diff.x, y: diff.y, w: diff.w, h: diff.h },
      part: byId.get(diff.sourceId),
      diff,
    });
  }
  return boxes;
}

test("every anchor slot sits on its surface", () => {
  for (const part of scene.parts) {
    const surface = surfaceOf(part);
    assert.ok(surface, part.id);
    assert.ok(part.slots.includes(part.x), `${part.id} home slot`);
    assert.ok(boxOnSurface(part, part, surface), `${part.id} home`);
  }
  for (const opening of scene.openings) {
    const source = byId.get(opening.source);
    const surface = scene.surfaces.find((item) => item.id === opening.surface);
    const probe = { ...source, rest: "bottom", contact: surface.y };
    assert.ok(boxOnSurface(opening, probe, surface), opening.id);
  }
});

test("every difficulty builds a seeded puzzle that stays on the furniture", () => {
  for (const id of ["easy", "normal", "hard"]) {
    const rules = RULES[id];
    for (let seed = 1; seed <= 30; seed += 1) {
      const puzzle = createPuzzle(scene, id, seed);
      const again = createPuzzle(scene, id, seed);
      assert.deepEqual(puzzle, again);
      assert.equal(puzzle.diffs.length, rules.count);
      const ids = puzzle.diffs.map((diff) => diff.partId);
      assert.equal(new Set(ids).size, rules.count);
      const boxes = pictureB(puzzle.diffs);
      for (const item of boxes) {
        assertInside(item.box);
        if (item.diff && item.diff.type === "add") {
          const surface = scene.surfaces.find((entry) => entry.id === item.diff.surface);
          const probe = { ...item.part, rest: "bottom", contact: surface.y };
          assert.ok(boxOnSurface(item.box, probe, surface), `${id} ${seed} add`);
        } else if (!item.diff || item.diff.type === "move" || item.diff.type === "resize" || item.diff.type === "swap") {
          assert.ok(boxOnSurface(item.box, item.part, surfaceOf(item.part)), `${id} ${seed} ${item.id}`);
        }
      }
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i].box;
          const b = boxes[j].box;
          const overlapW = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
          const overlapH = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          const area = overlapW > 0 && overlapH > 0 ? overlapW * overlapH : 0;
          const homeA = byId.get(boxes[i].id);
          const homeB = byId.get(boxes[j].id);
          let allowance = 0;
          if (homeA && homeB) {
            const ow = Math.min(homeA.x + homeA.w, homeB.x + homeB.w) - Math.max(homeA.x, homeB.x);
            const oh = Math.min(homeA.y + homeA.h, homeB.y + homeB.h) - Math.max(homeA.y, homeB.y);
            allowance = ow > 0 && oh > 0 ? ow * oh : 0;
          }
          assert.ok(area <= allowance + 20, `${id} ${seed} overlap ${boxes[i].id} ${boxes[j].id}`);
          if (allowance === 0) {
            assert.ok(gapBetween(a, b) >= 6, `${id} ${seed} touch ${boxes[i].id} ${boxes[j].id}`);
          }
        }
      }
      for (let i = 0; i < puzzle.diffs.length; i += 1) {
        for (let j = i + 1; j < puzzle.diffs.length; j += 1) {
          const da = puzzle.diffs[i];
          const db = puzzle.diffs[j];
          const boxOf = (diff) => {
            if (diff.type === "add") return { x: diff.x, y: diff.y, w: diff.w, h: diff.h };
            const part = byId.get(diff.partId);
            const view = partView(part, diff);
            if (diff.type === "remove" || diff.type === "recolor" || diff.type === "flip") {
              return { x: part.x, y: part.y, w: part.w, h: part.h };
            }
            const x = Math.min(part.x, view.x);
            const y = Math.min(part.y, view.y);
            return {
              x,
              y,
              w: Math.max(part.x + part.w, view.x + view.w) - x,
              h: Math.max(part.y + part.h, view.y + view.h) - y,
            };
          };
          assert.ok(gapBetween(boxOf(da), boxOf(db)) >= rules.gap, `${id} ${seed} diffs touch`);
        }
        const diff = puzzle.diffs[i];
        if (diff.type === "move") {
          assert.equal(diff.dy, 0);
          assert.ok(Math.abs(diff.dx) >= 10 && Math.abs(diff.dx) <= 32, `${id} move ${diff.dx}`);
        }
        if (diff.type === "recolor" && id === "easy") assert.ok(diff.hue >= 150 && diff.hue <= 200);
        if (diff.type === "recolor" && id === "hard") assert.ok(diff.hue >= 18 && diff.hue <= 30);
        if (diff.type !== "add") {
          const plain = partView(byId.get(diff.partId), null);
          assert.equal(plain.hidden, false);
          assert.equal(plain.flip, false);
        }
      }
      const types = new Set(puzzle.diffs.map((diff) => diff.type));
      if (id === "easy") {
        assert.ok(types.has("remove") && types.has("recolor"));
        assert.equal(types.has("move"), false);
      }
      if (id === "hard") {
        assert.ok(types.has("move") || types.has("resize") || types.has("recolor"));
        for (const diff of puzzle.diffs) {
          if (diff.type === "move") assert.ok(Math.abs(diff.dx) <= 18);
          if (diff.type === "resize") assert.ok(Math.abs(diff.scale - 1) <= 0.09);
        }
      }
    }
  }
});

test("picture A is unchanged and taps land on the changed part", () => {
  const puzzle = createPuzzle(scene, "easy", 4);
  const diffs = puzzle.diffs.map((diff) => ({ ...diff, found: false }));
  for (const diff of diffs) {
    const point = diff.type === "add"
      ? { x: diff.x + diff.w / 2, y: diff.y + diff.h / 2 }
      : (() => {
        const part = byId.get(diff.partId);
        const before = partView(part, null);
        assert.equal(before.filter, "none");
        return { x: part.x + part.w / 2, y: part.y + part.h / 2 };
      })();
    const hit = pickDifference(point.x, point.y, diffs, scene.parts, 20);
    assert.equal(hit.partId, diff.partId);
  }
  const miss = pickDifference(20, 20, diffs, scene.parts, 30);
  assert.equal(miss, null);
});
