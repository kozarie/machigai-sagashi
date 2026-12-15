import { RULES, formatTime } from "./puzzle.js";
import {
  applyPhotoDiffs,
  createPhotoPuzzle,
  fileToPixels,
  pickPhotoDiff,
  pixelsToCanvas,
  spotAtPoint,
} from "./photo.js";
import { buildPdf, canvasToPng, renderPrintPage, renderSheet, shareOrPreview } from "./export.js";

const SVG_NS = "http://www.w3.org/2000/svg";

let session = null;
let play = null;

function halt() {
  if (!play) return;
  clearInterval(play.timer);
  clearTimeout(play.hintTimer);
  play = null;
}

function paintView(canvas, pixels, width, height) {
  const ctx = canvas.getContext("2d");
  ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
}

function makePicture(side, pixels) {
  const box = document.createElement("div");
  box.className = "scene photo";
  box.dataset.side = side;
  const canvas = document.createElement("canvas");
  canvas.width = session.width;
  canvas.height = session.height;
  canvas.className = "photo-view";
  paintView(canvas, pixels, session.width, session.height);
  const marks = document.createElementNS(SVG_NS, "svg");
  marks.setAttribute("class", "marks");
  marks.setAttribute("viewBox", `0 0 ${session.width} ${session.height}`);
  marks.setAttribute("preserveAspectRatio", "none");
  box.append(canvas, marks);
  return box;
}

function addCircle(root, geom, className) {
  const outer = Math.max(10, session.width * 0.028);
  const inner = outer * 0.55;
  for (const marks of root.querySelectorAll("svg.marks")) {
    const group = document.createElementNS(SVG_NS, "g");
    group.setAttribute("class", className);
    for (const [stroke, width] of [["#0F3D2E", String(outer)], ["#F4C430", String(inner)]]) {
      const circle = document.createElementNS(SVG_NS, "circle");
      circle.setAttribute("cx", geom.cx);
      circle.setAttribute("cy", geom.cy);
      circle.setAttribute("r", geom.r);
      circle.setAttribute("fill", "none");
      circle.setAttribute("stroke", stroke);
      circle.setAttribute("stroke-width", width);
      group.append(circle);
    }
    marks.append(group);
  }
}

function clearCircles(root) {
  root.querySelectorAll("svg.marks").forEach((marks) => {
    marks.replaceChildren();
  });
}

function showGuides(root, diffs) {
  clearCircles(root);
  for (const diff of diffs) addCircle(root, diff.mark, "mark");
}

function bindTap(box, handler) {
  let start = null;
  box.addEventListener("pointerdown", (event) => {
    if (event.button != null && event.button !== 0) return;
    start = { x: event.clientX, y: event.clientY, id: event.pointerId };
  });
  box.addEventListener("pointerup", (event) => {
    if (!start || start.id !== event.pointerId) return;
    const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
    start = null;
    if (moved > 16) return;
    const rect = box.getBoundingClientRect();
    if (rect.width < 2) return;
    const x = ((event.clientX - rect.left) / rect.width) * session.width;
    const y = ((event.clientY - rect.top) / rect.height) * session.height;
    handler(x, y, box);
  });
  box.addEventListener("pointercancel", () => {
    start = null;
  });
  box.addEventListener("contextmenu", (event) => event.preventDefault());
}

function redrawAltered(root) {
  const pixels = applyPhotoDiffs(session.pixels, session.width, session.height, session.diffs);
  const canvas = root.querySelector('.scene[data-side="b"] canvas');
  paintView(canvas, pixels, session.width, session.height);
  session.altered = pixels;
}

function publishDebug(status) {
  window.__machigai = {
    ...(window.__machigai || {}),
    ready: true,
    mode: "photo",
    status,
    difficulty: session && session.difficulty,
    seed: session && session.seed,
    width: session && session.width,
    height: session && session.height,
    hintsLeft: play && play.hintsLeft,
    endReason: play && play.endReason,
    diffs: session ? session.diffs.map((diff) => ({ ...diff })) : [],
    face: session && session.face,
    core: session && session.core,
    expire() {
      if (!play || play.seconds == null) return;
      play.started = Date.now() - (play.seconds + 1) * 1000;
      play.tick();
    },
  };
}

function showPreview(blob, filename) {
  const sheet = document.createElement("section");
  sheet.className = "save-sheet";
  const card = document.createElement("div");
  card.className = "save-card";
  const title = document.createElement("p");
  title.className = "note";
  title.textContent = blob.type === "application/pdf"
    ? "PDFをひらいて保存できます"
    : "画像を長押しして保存できます";
  card.append(title);
  if (blob.type.startsWith("image/")) {
    const img = document.createElement("img");
    img.alt = "書き出した間違い探し";
    img.src = URL.createObjectURL(blob);
    card.append(img);
  }
  const link = document.createElement("a");
  link.className = "btn";
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.textContent = "ダウンロード";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "btn cream";
  close.textContent = "とじる";
  close.addEventListener("click", () => sheet.remove());
  card.append(link, close);
  sheet.append(card);
  document.body.append(sheet);
}

async function saveSheet(kind) {
  const original = pixelsToCanvas(session.pixels, session.width, session.height);
  const altered = pixelsToCanvas(session.altered, session.width, session.height);
  if (kind === "pdf") {
    const problem = renderPrintPage(original, altered, session.diffs, { answers: false });
    const answer = renderPrintPage(original, altered, session.diffs, { answers: true });
    const blob = await buildPdf(problem, answer);
    await shareOrPreview(blob, "machigai.pdf", showPreview);
    return;
  }
  const sheet = renderSheet(original, altered, session.diffs, { answers: kind === "answer" });
  const blob = await canvasToPng(sheet);
  const name = kind === "answer" ? "machigai-answer.png" : "machigai.png";
  await shareOrPreview(blob, name, showPreview);
}

function resultButtons(panel) {
  const problem = document.createElement("button");
  problem.type = "button";
  problem.className = "btn";
  problem.textContent = "画像で保存";
  problem.addEventListener("click", () => saveSheet("problem"));
  const answer = document.createElement("button");
  answer.type = "button";
  answer.className = "btn gold";
  answer.textContent = "答えも保存";
  answer.addEventListener("click", () => saveSheet("answer"));
  const pdf = document.createElement("button");
  pdf.type = "button";
  pdf.className = "btn cream";
  pdf.textContent = "PDFを保存";
  pdf.addEventListener("click", () => saveSheet("pdf"));
  panel.append(problem, answer, pdf);
}

function finish(reason, goMenu) {
  if (!play || play.endReason) return;
  play.endReason = reason;
  clearInterval(play.timer);
  play.root.querySelectorAll(".hint-ring").forEach((node) => node.remove());
  const elapsed = (Date.now() - play.started) / 1000;
  if (reason !== "clear") {
    for (const diff of session.diffs) {
      if (diff.found) continue;
      diff.found = true;
      addCircle(play.root, diff.mark, "mark");
    }
  }
  play.actions.hidden = true;
  const panel = document.createElement("section");
  panel.className = "result photo-result";
  const title = document.createElement("h2");
  title.textContent = reason === "clear" ? "クリア！" : reason === "timeout" ? "時間切れ" : "答え";
  const line = document.createElement("p");
  line.className = "time-big";
  line.textContent = reason === "clear"
    ? `タイム ${formatTime(elapsed)}`
    : reason === "timeout"
      ? "のこりの答えを表示しました"
      : `経過 ${formatTime(elapsed)}`;
  panel.append(title, line);
  resultButtons(panel);
  const again = document.createElement("button");
  again.type = "button";
  again.className = "btn";
  again.textContent = "作り直す";
  again.addEventListener("click", () => rebuild(goMenu));
  const back = document.createElement("button");
  back.type = "button";
  back.className = "btn cream";
  back.textContent = "メニュー";
  back.addEventListener("click", () => {
    halt();
    session = null;
    goMenu();
  });
  panel.append(again, back);
  play.root.append(panel);
  if (play.count) play.count.textContent = "あと0つ";
  publishDebug(reason);
}

function startPlay(goMenu) {
  halt();
  const rules = RULES[session.difficulty];
  session.diffs = session.diffs.map((diff) => ({ ...diff, found: false }));
  session.altered = applyPhotoDiffs(session.pixels, session.width, session.height, session.diffs);
  const app = document.querySelector("#app");
  app.replaceChildren();
  const root = document.createElement("main");
  root.className = "app";
  const top = document.createElement("header");
  top.className = "top";
  const menuBtn = document.createElement("button");
  menuBtn.type = "button";
  menuBtn.className = "ghost";
  menuBtn.textContent = "メニュー";
  menuBtn.addEventListener("click", () => {
    halt();
    session = null;
    goMenu();
  });
  const count = document.createElement("p");
  count.className = "count";
  count.textContent = `あと${session.diffs.length}つ`;
  const time = document.createElement("p");
  time.className = "time";
  time.textContent = rules.seconds == null ? "0:00" : formatTime(rules.seconds);
  top.append(menuBtn, count, time);
  const which = document.createElement("p");
  which.className = "which";
  which.textContent = "下の絵（その2）だけが変わっています";
  const pictures = document.createElement("div");
  pictures.className = "pictures photo-pictures";
  const figA = document.createElement("figure");
  const capA = document.createElement("figcaption");
  capA.textContent = "その1　もとの絵";
  const sceneA = makePicture("a", session.pixels);
  figA.append(capA, sceneA);
  const figB = document.createElement("figure");
  const capB = document.createElement("figcaption");
  capB.textContent = "その2　ちがう絵";
  const sceneB = makePicture("b", session.altered);
  figB.append(capB, sceneB);
  pictures.append(figA, figB);
  for (const scene of pictures.querySelectorAll(".scene")) {
    const frame = document.createElement("div");
    frame.className = "frame";
    scene.parentElement.insertBefore(frame, scene);
    frame.append(scene);
  }
  const actions = document.createElement("div");
  actions.className = "actions";
  const hintBtn = document.createElement("button");
  hintBtn.type = "button";
  hintBtn.className = "btn gold";
  const answerBtn = document.createElement("button");
  answerBtn.type = "button";
  answerBtn.className = "btn red";
  answerBtn.textContent = "答えを見る";
  actions.append(hintBtn, answerBtn);
  const redo = document.createElement("button");
  redo.type = "button";
  redo.className = "btn cream";
  redo.textContent = "作り直す";
  root.append(top, which, pictures, actions, redo);
  app.append(root);

  play = {
    root,
    actions,
    count,
    time,
    hintBtn,
    seconds: rules.seconds,
    hints: rules.hints,
    hintsLeft: rules.hints == null ? null : rules.hints,
    started: Date.now(),
    endReason: null,
    locked: false,
    confirming: false,
    timer: 0,
    hintTimer: 0,
    tick() {
      if (!play || play.endReason) return;
      const elapsed = (Date.now() - play.started) / 1000;
      if (play.seconds == null) {
        play.time.textContent = formatTime(elapsed);
        return;
      }
      const left = play.seconds - elapsed;
      if (left <= 0) {
        play.time.textContent = "0:00";
        finish("timeout", goMenu);
        return;
      }
      play.time.textContent = formatTime(Math.ceil(left));
      play.time.classList.toggle("urgent", left <= 10);
    },
  };

  const updateHud = () => {
    const left = session.diffs.filter((diff) => !diff.found).length;
    count.textContent = `あと${left}つ`;
    if (play.hints == null) {
      hintBtn.textContent = "ヒント";
      hintBtn.disabled = left === 0 || play.endReason != null;
    } else {
      hintBtn.textContent = `ヒント（${play.hintsLeft}）`;
      hintBtn.disabled = play.hintsLeft <= 0 || left === 0 || play.endReason != null;
    }
  };

  const onTap = (x, y, box) => {
    if (!play || play.endReason || play.locked) return;
    play.confirming = false;
    answerBtn.textContent = "答えを見る";
    const extra = 34 * (session.width / box.getBoundingClientRect().width);
    const hit = pickPhotoDiff(x, y, session.diffs, extra);
    if (hit && hit.found) return;
    play.locked = true;
    setTimeout(() => {
      if (play) play.locked = false;
    }, 280);
    if (!hit) {
      box.parentElement.classList.remove("shake");
      void box.parentElement.offsetWidth;
      box.parentElement.classList.add("shake");
      const mark = document.createElement("div");
      mark.className = "miss-x";
      mark.textContent = "×";
      mark.style.left = `${(x / session.width) * 100}%`;
      mark.style.top = `${(y / session.height) * 100}%`;
      box.append(mark);
      setTimeout(() => mark.remove(), 450);
      return;
    }
    hit.found = true;
    addCircle(root, hit.mark, "mark");
    updateHud();
    publishDebug("play");
    if (session.diffs.every((diff) => diff.found)) finish("clear", goMenu);
  };
  bindTap(sceneA, onTap);
  bindTap(sceneB, onTap);
  hintBtn.addEventListener("click", () => {
    if (!play || play.endReason) return;
    const left = session.diffs.filter((diff) => !diff.found);
    if (!left.length) return;
    if (play.hints != null && play.hintsLeft <= 0) return;
    if (play.hints != null) play.hintsLeft -= 1;
    root.querySelectorAll(".hint-ring").forEach((node) => node.remove());
    const diff = left[Math.floor(Math.random() * left.length)];
    addCircle(root, diff.mark, "hint-ring");
    play.hintTimer = setTimeout(() => {
      root.querySelectorAll(".hint-ring").forEach((node) => node.remove());
    }, 1600);
    updateHud();
    publishDebug("play");
  });
  answerBtn.addEventListener("click", () => {
    if (!play || play.endReason) return;
    if (!play.confirming) {
      play.confirming = true;
      answerBtn.textContent = "もう一度タップ";
      return;
    }
    finish("reveal", goMenu);
  });
  redo.addEventListener("click", () => rebuild(goMenu));
  updateHud();
  play.timer = setInterval(() => play && play.tick(), 200);
  publishDebug("play");
}

function showAdjust(goMenu) {
  halt();
  session.altered = applyPhotoDiffs(session.pixels, session.width, session.height, session.diffs);
  const app = document.querySelector("#app");
  app.replaceChildren();
  const root = document.createElement("main");
  root.className = "app menu";
  const title = document.createElement("h1");
  title.textContent = "できあがり";
  const note = document.createElement("p");
  note.className = "privacy";
  note.textContent = "丸がついているところが、その2のちがいです。";
  const pictures = document.createElement("div");
  pictures.className = "pictures photo-pictures";
  const sceneA = makePicture("a", session.pixels);
  const sceneB = makePicture("b", session.altered);
  const frame = (scene, caption) => {
    const fig = document.createElement("figure");
    const cap = document.createElement("figcaption");
    cap.textContent = caption;
    const box = document.createElement("div");
    box.className = "frame";
    box.append(scene);
    fig.append(cap, box);
    return fig;
  };
  pictures.append(frame(sceneA, "その1"), frame(sceneB, "その2"));
  const playBtn = document.createElement("button");
  playBtn.type = "button";
  playBtn.className = "btn";
  playBtn.textContent = "この問題ではじめる";
  playBtn.addEventListener("click", () => startPlay(goMenu));
  const redo = document.createElement("button");
  redo.type = "button";
  redo.className = "btn gold";
  redo.textContent = "作り直す";
  redo.addEventListener("click", () => rebuild(goMenu));
  let adjusting = false;
  const tweak = document.createElement("button");
  tweak.type = "button";
  tweak.className = "btn cream";
  tweak.textContent = "調整する";
  const help = document.createElement("p");
  help.className = "privacy";
  help.hidden = true;
  help.textContent = "その2をタップすると、ちがいを足したり消したりできます。";
  tweak.addEventListener("click", () => {
    adjusting = !adjusting;
    tweak.textContent = adjusting ? "調整ちゅう" : "調整する";
    help.hidden = !adjusting;
  });
  bindTap(sceneB, (x, y) => {
    if (!adjusting) return;
    const hit = pickPhotoDiff(x, y, session.diffs, 0);
    if (hit) {
      if (session.diffs.length <= 1) return;
      session.diffs = session.diffs.filter((diff) => diff !== hit);
    } else {
      const spot = spotAtPoint(session.pixels, session.width, session.height, x, y, session.difficulty, session.diffs);
      if (!spot) return;
      session.diffs = session.diffs.concat(spot);
    }
    redrawAltered(pictures);
    showGuides(pictures, session.diffs);
    publishDebug("adjust");
  });
  const levelBtn = document.createElement("button");
  levelBtn.type = "button";
  levelBtn.className = "btn cream";
  levelBtn.textContent = "むずかしさを変える";
  levelBtn.addEventListener("click", () => showDifficulties(goMenu));
  const back = document.createElement("button");
  back.type = "button";
  back.className = "btn cream";
  back.textContent = "メニュー";
  back.addEventListener("click", () => {
    session = null;
    goMenu();
  });
  const saves = document.createElement("div");
  saves.className = "saves";
  resultButtons(saves);
  root.append(title, note, pictures, playBtn, redo, tweak, help, saves, levelBtn, back);
  app.append(root);
  showGuides(pictures, session.diffs);
  publishDebug("adjust");
}

function rebuild(goMenu) {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  const seed = (buf[0] % 900000) + 100000;
  try {
    const puzzle = createPhotoPuzzle(session.pixels, session.width, session.height, session.difficulty, seed);
    session.diffs = puzzle.diffs;
    session.seed = puzzle.seed;
    session.face = puzzle.face;
    session.core = puzzle.core;
    showAdjust(goMenu);
  } catch (error) {
    console.error(error);
  }
}

function showDifficulties(goMenu) {
  const app = document.querySelector("#app");
  app.replaceChildren();
  const root = document.createElement("main");
  root.className = "app menu";
  const title = document.createElement("h1");
  title.textContent = "むずかしさ";
  const preview = document.createElement("canvas");
  preview.width = session.width;
  preview.height = session.height;
  preview.className = "photo-thumb";
  paintView(preview, session.pixels, session.width, session.height);
  const cards = document.createElement("div");
  cards.className = "cards";
  for (const id of ["easy", "normal", "hard"]) {
    const rules = RULES[id];
    const button = document.createElement("button");
    button.type = "button";
    button.className = `btn ${id === "normal" ? "gold" : id === "hard" ? "red" : ""}`;
    button.append(document.createTextNode(rules.label));
    const small = document.createElement("small");
    small.textContent = id === "easy"
      ? "3つ・大きめ・時間なし"
      : id === "normal"
        ? "5つ・60秒"
        : "7つ・小さめ・45秒・ヒント1回";
    button.append(small);
    button.addEventListener("click", () => {
      try {
        const buf = new Uint32Array(1);
        crypto.getRandomValues(buf);
        const puzzle = createPhotoPuzzle(session.pixels, session.width, session.height, id, (buf[0] % 900000) + 100000);
        session.difficulty = id;
        session.diffs = puzzle.diffs;
        session.seed = puzzle.seed;
        session.face = puzzle.face;
        session.core = puzzle.core;
        showAdjust(goMenu);
      } catch (error) {
        console.error(error);
        const err = document.createElement("p");
        err.className = "note";
        err.textContent = "この写真では問題を作れませんでした。別の写真を選んでください。";
        root.append(err);
      }
    });
    cards.append(button);
  }
  const back = document.createElement("button");
  back.type = "button";
  back.className = "btn cream";
  back.textContent = "メニュー";
  back.addEventListener("click", () => {
    session = null;
    goMenu();
  });
  root.append(title, preview, cards, back);
  app.append(root);
  publishDebug("choose");
}

export function openPhotoMode({ goMenu }) {
  halt();
  session = null;
  const app = document.querySelector("#app");
  app.replaceChildren();
  const root = document.createElement("main");
  root.className = "app menu";
  const title = document.createElement("h1");
  title.textContent = "写真でつくる";
  const lead = document.createElement("p");
  lead.className = "lede";
  lead.textContent = "写真を選ぶと、ちがいを自動で作ります。";
  const label = document.createElement("label");
  label.className = "btn file-btn";
  label.append(document.createTextNode("写真を選ぶ"));
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  label.append(input);
  const privacy = document.createElement("p");
  privacy.className = "privacy";
  privacy.textContent = "写真はスマホの中でだけ処理され、どこにも送られません";
  const status = document.createElement("p");
  status.className = "note";
  input.addEventListener("change", async () => {
    const file = input.files && input.files[0];
    input.value = "";
    if (!file) return;
    status.textContent = "よみこんでいます…";
    try {
      const loaded = await fileToPixels(file);
      session = {
        pixels: loaded.image.data,
        width: loaded.width,
        height: loaded.height,
        diffs: [],
      };
      showDifficulties(goMenu);
    } catch (error) {
      console.error(error);
      status.textContent = "この写真は開けませんでした。";
    }
  });
  const back = document.createElement("button");
  back.type = "button";
  back.className = "btn cream";
  back.textContent = "メニュー";
  back.addEventListener("click", () => goMenu());
  root.append(title, lead, label, privacy, status, back);
  app.append(root);
  publishDebug("upload");
}
