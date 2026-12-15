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
| かんたん | 3 | A big part is removed, or its color shifts a lot | none | unlimited |
| ふつう | 5 | Nearby color changes, plus one resize and one horizontal flip | 60s | unlimited |
| むずかしい | 7 | Small parts move a short distance | 45s | 1 |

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
  "h": 338
}
```

### Replace the art

1. Export a transparent PNG (or replace `room_bg.jpg`).
2. Drop it in `parts/` using the same file name, or add a new file and a new `parts` entry.
3. Set `x`, `y`, `w`, `h` to the box it should fill on the background. Match the image’s aspect ratio so it is not stretched.
4. Optional `"flip": false` if a mirror image would look the same. Optional `"z"` overrides paint order (higher draws in front). Default order is the array order.

No code change is required for a new part or a replaced file. Reload the page.

### Add another theme

1. Copy `public/scenes/christmas-room` to a new folder.
2. Swap the background, the PNGs, and `layout.json`.
3. Add an entry to `public/scenes/themes.json`:

```json
{ "id": "my-theme", "scene": "my-theme/layout.json" }
```

The first entry in that list is the theme the game loads.

## Difference types

The generator only uses these five, and only on picture 2:

| Type | In the game | How it is drawn |
| --- | --- | --- |
| 色を変える | かんたん (large shift), ふつう (nearby hue) | CSS `hue-rotate` / `saturate` on that PNG |
| 消す | かんたん | The part is left out of picture 2 |
| ちょっと動かす | むずかしい | `x` / `y` change, kept on the canvas and off other parts |
| 大きさを変える | ふつう | Width and height scale around the part’s center |
| 左右反転 | ふつう | `scaleX(-1)` |

Parts that would be mostly covered by something in front are not chosen. Two differences are not placed on overlapping parts.

`node --test test/puzzle.test.mjs` checks that every seed rebuilds the same puzzle.

## 写真でつくる

写真でつくる keeps the picture on the phone. The file is read with `createImageBitmap`, resized on a canvas, and never sent anywhere — there is no upload request and nothing is written to `localStorage`. The upload screen says so: 「写真はスマホの中でだけ処理され、どこにも送られません」.

Pick かんたん (3), ふつう (5), or むずかしい (7). 作り直す rolls a new set from the same photo. 調整する lets a tap add or remove a spot. Play uses the same timer, hints, and gold circles as the Christmas room.

Differences are chosen on detailed areas and kept off the middle of a detected face (eyes and mouth are not warped). Clothes, accessories, and background objects are preferred.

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
