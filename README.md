# 間違い探し

A mobile-first spot-the-difference game. One tap on a difficulty makes a new puzzle in the Christmas room. Everything runs in the browser: no account, no server, no image upload.

## Play

Open `public/index.html` through a local web server (ES modules do not load from `file://`):

```bash
cd public
python3 -m http.server 8765 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8765`.

| Button | Differences | What changes | Time | Hints |
| --- | --- | --- | --- | --- |
| かんたん | 3 | A big part disappears, or its color shifts a lot | none | unlimited |
| ふつう | 5 | Color, size, a removal, and one flip, swap, or short slide | 60s | unlimited |
| むずかしい | 7 | Small color shifts, a short slide along a surface, a flip | 45s | 1 |

Only picture 2（その2）is modified. Tap either picture. A correct tap draws a gold circle (`#F4C430`) with a dark-green outline (`#0F3D2E`) on both pictures. The same seed and difficulty rebuild the same puzzle (`?d=easy&s=123456`).

When time runs out the screen says 時間切れ, the remaining spots are circled, and もう一問 starts another puzzle.

## Scene files

The Christmas room is the default theme:

```
public/scenes/themes.json
public/scenes/christmas-room/layout.json
public/scenes/christmas-room/room_bg.jpg
public/scenes/christmas-room/parts/*.png
```

`layout.json` is the scene config. Coordinates are pixels on the background (`canvas` is `[1152, 864]`). Later parts paint on top.

```json
{
  "id": "tree",
  "file": "parts/tree.png",
  "x": 95,
  "y": 450,
  "w": 261,
  "h": 338,
  "surface": "floor-tree",
  "rest": "bottom",
  "slots": [82, 95]
}
```

`surfaces` are the shelf, mantel, rug, floor, hook, and wall. A part’s `slots` are the only left-edge positions it may slide to, and its bottom (or the stocking’s top) stays on that surface. `openings` are empty spots where a small extra part may be added. `mirror: false` skips a flip when the mirrored picture would look the same.

### Replace the art

1. Export a transparent PNG (or replace `room_bg.jpg`).
2. Drop it in `parts/` using the same file name, or add a new file and a new `parts` entry.
3. Set `x`, `y`, `w`, `h` to the box it should fill on the background. Match the image’s aspect ratio so it is not stretched.
4. Set `surface`, `rest` (`bottom`, `top`, or `pin`), and `slots` so the part sits on a real surface. Optional `"mirror": false` if a mirror image would look the same. Optional `"z"` overrides paint order (higher draws in front). Default order is the array order.

No code change is required for a new part or a replaced file, as long as the new part names a surface and slots that keep it on that surface. Reload the page.

### Add another theme

1. Copy `public/scenes/christmas-room` to a new folder.
2. Swap the background, the PNGs, and `layout.json`.
3. Add an entry to `public/scenes/themes.json`:

```json
{ "id": "my-theme", "scene": "my-theme/layout.json" }
```

The first entry in that list is the theme the game loads.

## Difference types

The generator only changes picture 2, and only in ways that still look like the same room. A layout that floats an object, overlaps a neighbor, or leaves its surface is thrown away and built again.

| Type | In the game | How it is drawn |
| --- | --- | --- |
| 色を変える | かんたん is a big shift, むずかしい is a small one | CSS `hue-rotate` / `saturate` on that PNG |
| 消す | any difficulty, bigger objects on かんたん | The part is left out, so the background shows through |
| 入れ替える | a similar part on the same surface | The other PNG, same footprint, still resting on that surface |
| 足す | a listed empty opening | A small extra copy, sitting in that free spot |
| 大きさを変える | bigger on かんたん, barely on むずかしい | Scale from the resting edge, so it stays on the surface |
| ちょっと動かす | a short slide on ふつう and むずかしい | Another `slots` entry on the same surface, never up or down |
| 左右反転 | a part that does not look the same mirrored | `scaleX(-1)` in place |

Differences are spread across the picture and do not touch.

`node --test test/puzzle.test.mjs` checks that every seed rebuilds the same puzzle.

## 写真でつくる

写真でつくる keeps the picture on the phone. The file is read with `createImageBitmap`, resized on a canvas, and never sent anywhere — there is no upload request and nothing is written to `localStorage`. The upload screen says so: 「写真はスマホの中でだけ処理され、どこにも送られません」.

Pick かんたん (3), ふつう (5), or むずかしい (7). 作り直す rolls a new set from the same photo. 調整する lets a tap add or remove a spot. Play uses the same timer, hints, and gold circles as the Christmas room.

Differences are chosen on detailed areas and kept off the eyes and mouth. Clothes, accessories, and background objects are preferred. Each change is feathered into the surrounding color and texture, so it does not leave a hard box or a smeared patch.

| Type | What it does |
| --- | --- |
| recolor | Shifts the hue of a colorful patch, skipping skin-colored pixels |
| erase | Fills a patch from a neighboring area |
| move | Shifts that patch and scales it slightly |
| flip | Mirrors a patch that is not already symmetric |
| mole | Adds a small dark dot on a cheek |
| sticker | Draws an original star, heart, snowflake, or ribbon |

かんたん uses large recolor, erase, and sticker changes. ふつう adds a mole and a move. むずかしい keeps the same kinds of change, smaller.

画像で保存 writes one PNG with both pictures, the title 間違い探し, and 間違いは○つ. 答えも保存 draws the gold `#F4C430` circles with a `#0F3D2E` outline. PDFを保存 builds a two-page A4 file in the browser (problem, then answer). Portrait photos are stacked; landscape photos sit side by side. On iPhone the file opens the share sheet when the browser allows it, and otherwise shows an image you can long-press.

`node --test test/photo.test.mjs` checks placement. Sample pictures live in `test/fixtures/` and are drawn for tests — they are not photographs of real people.
