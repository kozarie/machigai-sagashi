import {
  RULES,
  createPuzzle,
  formatTime,
  markGeometry,
  normalizeScene,
  partView,
  pickDifference,
} from "./puzzle.js";
import { openPhotoMode } from "./photo-ui.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const app = document.querySelector("#app");

let scene = null;
let play = null;
let inPhoto = false;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function asset(file) {
  return new URL(file, scene.assetBase).href;
}

function preload(urls) {
  return Promise.all(urls.map((src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(src));
    img.src = src;
  })));
}

function randomSeed() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0] % 900000) + 100000;
}

function setQuery(difficulty, seed) {
  const url = new URL(location.href);
  if (!difficulty) {
    url.search = "";
  } else {
    url.searchParams.set("d", difficulty);
    url.searchParams.set("s", String(seed));
  }
  history.replaceState(null, "", url);
}

function halt() {
  if (!play) return;
  clearInterval(play.timer);
  clearTimeout(play.hintTimer);
}

function renderMenu(state = {}) {
  halt();
  play = null;
  app.replaceChildren();
  const root = el("main", "app menu");
  const hero = el("header", "hero");
  const badge = el("div", "mark-badge");
  badge.append(el("span"));
  hero.append(badge, el("h1", null, "間違い探し"));
  hero.append(el("p", "lede", scene ? scene.title : "クリスマスの部屋"));
  root.append(hero);

  const cards = el("div", "cards");
  for (const id of ["easy", "normal", "hard"]) {
    const rules = RULES[id];
    const button = el("button", `btn ${id === "normal" ? "gold" : id === "hard" ? "red" : ""}`);
    button.type = "button";
    button.disabled = !scene || state.loading;
    button.append(document.createTextNode(rules.label));
    button.append(el("small", null, rules.blurb));
    button.addEventListener("click", () => startGame(id, randomSeed()));
    cards.append(button);
  }
  const photoBtn = el("button", "btn cream");
  photoBtn.type = "button";
  photoBtn.append(document.createTextNode("写真でつくる"));
  photoBtn.append(el("small", null, "自分の写真から問題を作る"));
  photoBtn.addEventListener("click", () => {
    inPhoto = true;
    openPhotoMode({
      goMenu: () => {
        inPhoto = false;
        renderMenu();
      },
    });
  });
  cards.append(photoBtn);
  root.append(cards);
  if (state.loading) root.append(el("p", "note", "絵をととのえています…"));
  if (state.error) root.append(el("p", "note", "絵を読み込めませんでした。もう一度開いてください。"));
  app.append(root);
  publishDebug();
}

function place(node, view, canvas) {
  node.style.left = `${(view.x / canvas[0]) * 100}%`;
  node.style.top = `${(view.y / canvas[1]) * 100}%`;
  node.style.width = `${(view.w / canvas[0]) * 100}%`;
  node.style.height = `${(view.h / canvas[1]) * 100}%`;
}

function makeScene(side) {
  const canvas = scene.canvas;
  const box = el("div", "scene");
  box.dataset.side = side;
  const bg = document.createElement("img");
  bg.className = "bg";
  bg.alt = "";
  bg.draggable = false;
  bg.src = asset(scene.background);
  box.append(bg);
  const diffMap = new Map(play.diffs.map((diff) => [diff.partId, diff]));
  for (const part of scene.parts) {
    const diff = side === "b" ? diffMap.get(part.id) : null;
    const view = partView(part, diff);
    if (view.hidden) continue;
    const img = document.createElement("img");
    img.className = view.flip ? "part flip" : "part";
    img.alt = "";
    img.draggable = false;
    img.src = asset(part.file);
    img.style.zIndex = String(part.z + 1);
    if (view.filter !== "none") img.style.filter = view.filter;
    place(img, view, canvas);
    box.append(img);
  }
  const marks = document.createElementNS(SVG_NS, "svg");
  marks.setAttribute("class", "marks");
  marks.setAttribute("viewBox", `0 0 ${canvas[0]} ${canvas[1]}`);
  marks.setAttribute("preserveAspectRatio", "none");
  box.append(marks);
  box.addEventListener("pointerdown", (event) => {
    if (event.button != null && event.button !== 0) return;
    play.pointer = { x: event.clientX, y: event.clientY, id: event.pointerId };
  });
  box.addEventListener("pointerup", (event) => {
    const start = play.pointer;
    play.pointer = null;
    if (!start || start.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 16) return;
    onTap(event, box);
  });
  box.addEventListener("pointercancel", () => {
    play.pointer = null;
  });
  box.addEventListener("contextmenu", (event) => event.preventDefault());
  return box;
}

function addCircle(geom, className) {
  for (const marks of play.root.querySelectorAll("svg.marks")) {
    const group = document.createElementNS(SVG_NS, "g");
    group.setAttribute("class", className);
    for (const [stroke, width] of [["#0F3D2E", "34"], ["#F4C430", "18"]]) {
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

function updateHud() {
  const left = play.diffs.filter((diff) => !diff.found).length;
  play.count.textContent = `あと${left}つ`;
  if (play.hints == null) {
    play.hintBtn.textContent = "ヒント";
    play.hintBtn.disabled = left === 0 || play.endReason != null;
  } else {
    play.hintBtn.textContent = `ヒント（${play.hintsLeft}）`;
    play.hintBtn.disabled = play.hintsLeft <= 0 || left === 0 || play.endReason != null;
  }
}

function showMiss(box, x, y) {
  const frame = box.parentElement;
  frame.classList.remove("shake");
  void frame.offsetWidth;
  frame.classList.add("shake");
  const mark = el("div", "miss-x", "×");
  mark.style.left = `${(x / scene.canvas[0]) * 100}%`;
  mark.style.top = `${(y / scene.canvas[1]) * 100}%`;
  box.append(mark);
  setTimeout(() => mark.remove(), 450);
}

function onTap(event, box) {
  if (!play || play.endReason || play.locked) return;
  play.confirming = false;
  if (play.answerBtn) play.answerBtn.textContent = "答えを見る";
  const rect = box.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;
  const x = ((event.clientX - rect.left) / rect.width) * scene.canvas[0];
  const y = ((event.clientY - rect.top) / rect.height) * scene.canvas[1];
  const radius = 34 * (scene.canvas[0] / rect.width);
  const hit = pickDifference(x, y, play.diffs, scene.parts, radius);
  if (hit && hit.found) return;
  play.locked = true;
  setTimeout(() => {
    if (play) play.locked = false;
  }, 280);
  if (!hit) {
    showMiss(box, x, y);
    return;
  }
  hit.found = true;
  const part = scene.parts.find((item) => item.id === hit.partId);
  addCircle(markGeometry(part, hit), "mark");
  updateHud();
  publishDebug();
  if (play.diffs.every((diff) => diff.found)) finish("clear");
}

function clearHint() {
  if (play.hintTimer) clearTimeout(play.hintTimer);
  play.root.querySelectorAll(".hint-ring").forEach((node) => node.remove());
}

function useHint() {
  if (!play || play.endReason) return;
  const left = play.diffs.filter((diff) => !diff.found);
  if (left.length === 0) return;
  if (play.hints != null && play.hintsLeft <= 0) return;
  if (play.hints != null) play.hintsLeft -= 1;
  clearHint();
  const diff = left[Math.floor(Math.random() * left.length)];
  const part = scene.parts.find((item) => item.id === diff.partId);
  addCircle(markGeometry(part, diff), "hint-ring");
  play.hintTimer = setTimeout(clearHint, 1600);
  updateHud();
  publishDebug();
}

function revealRest() {
  for (const diff of play.diffs) {
    if (diff.found) continue;
    diff.found = true;
    const part = scene.parts.find((item) => item.id === diff.partId);
    addCircle(markGeometry(part, diff), "mark");
  }
  updateHud();
}

function finish(reason) {
  if (!play || play.endReason) return;
  play.endReason = reason;
  clearInterval(play.timer);
  clearHint();
  play.elapsed = (Date.now() - play.started) / 1000;
  if (reason !== "clear") revealRest();
  play.actions.hidden = true;
  const panel = el("section", "result");
  const title = reason === "clear" ? "クリア！" : reason === "timeout" ? "時間切れ" : "答え";
  panel.append(el("h2", null, title));
  if (reason === "clear") {
    panel.append(el("p", "time-big", `タイム ${formatTime(play.elapsed)}`));
  } else if (reason === "timeout") {
    panel.append(el("p", "time-big", "のこりの答えを表示しました"));
  } else {
    panel.append(el("p", "time-big", `経過 ${formatTime(play.elapsed)}`));
  }
  const again = el("button", "btn", "もう一問");
  again.type = "button";
  again.addEventListener("click", () => startGame(play.difficulty, randomSeed()));
  const back = el("button", "btn cream", "難易度を変える");
  back.type = "button";
  back.addEventListener("click", () => {
    setQuery(null);
    renderMenu();
  });
  panel.append(again, back);
  play.root.append(panel);
  publishDebug();
}

function tick() {
  if (!play || play.endReason) return;
  const elapsed = (Date.now() - play.started) / 1000;
  if (play.seconds == null) {
    play.time.textContent = formatTime(elapsed);
    return;
  }
  const left = play.seconds - elapsed;
  if (left <= 0) {
    play.time.textContent = "0:00";
    play.time.classList.add("urgent");
    finish("timeout");
    return;
  }
  play.time.textContent = formatTime(Math.ceil(left));
  play.time.classList.toggle("urgent", left <= 10);
}

function startGame(difficulty, seed) {
  halt();
  const rules = RULES[difficulty];
  let puzzle;
  let used = seed >>> 0;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      puzzle = createPuzzle(scene, difficulty, used);
      break;
    } catch (error) {
      used = (used + 1) >>> 0;
    }
  }
  if (!puzzle) {
    renderMenu({ error: true });
    return;
  }
  setQuery(difficulty, puzzle.seed);
  app.replaceChildren();
  const root = el("main", "app");
  const top = el("header", "top");
  const menuBtn = el("button", "ghost", "メニュー");
  menuBtn.type = "button";
  menuBtn.addEventListener("click", () => {
    setQuery(null);
    renderMenu();
  });
  const count = el("p", "count", `あと${rules.count}つ`);
  count.setAttribute("aria-live", "polite");
  const time = el("p", "time", rules.seconds == null ? "0:00" : formatTime(rules.seconds));
  time.setAttribute("aria-label", rules.seconds == null ? "経過時間" : "残り時間");
  top.append(menuBtn, count, time);
  const which = el("p", "which");
  which.append(el("span", "portrait-only", "下の絵（その2）だけが変わっています"));
  which.append(el("span", "wide-only", "右の絵（その2）だけが変わっています"));
  const pictures = el("div", "pictures");
  root.append(top, which, pictures);
  const actions = el("div", "actions");
  const hintBtn = el("button", "btn gold", "ヒント");
  hintBtn.type = "button";
  const answerBtn = el("button", "btn red", "答えを見る");
  answerBtn.type = "button";
  actions.append(hintBtn, answerBtn);
  root.append(actions, el("p", "seed", `No.${puzzle.seed}　${rules.detail}`));
  app.append(root);

  play = {
    root,
    difficulty,
    seconds: rules.seconds,
    hints: rules.hints,
    hintsLeft: rules.hints == null ? null : rules.hints,
    diffs: puzzle.diffs.map((diff) => ({ ...diff, found: false })),
    seed: puzzle.seed,
    started: Date.now(),
    endReason: null,
    locked: false,
    confirming: false,
    count,
    time,
    hintBtn,
    answerBtn,
    actions,
    timer: 0,
    hintTimer: 0,
    pointer: null,
  };
  const figA = el("figure");
  figA.append(el("figcaption", null, "その1　もとの絵"), makeScene("a"));
  const figB = el("figure");
  figB.append(el("figcaption", null, "その2　ちがう絵"), makeScene("b"));
  pictures.append(figA, figB);
  for (const frameHost of pictures.querySelectorAll(".scene")) {
    const frame = el("div", "frame");
    frameHost.parentElement.insertBefore(frame, frameHost);
    frame.append(frameHost);
  }
  hintBtn.addEventListener("click", useHint);
  answerBtn.addEventListener("click", () => {
    if (!play || play.endReason) return;
    if (!play.confirming) {
      play.confirming = true;
      answerBtn.textContent = "もう一度タップ";
      return;
    }
    finish("reveal");
  });
  updateHud();
  play.timer = setInterval(tick, 200);
  publishDebug();
}

function publishDebug() {
  window.__machigai = {
    ready: !!scene,
    sceneTitle: scene && scene.title,
    canvas: scene && scene.canvas,
    status: play ? (play.endReason || "play") : "menu",
    difficulty: play && play.difficulty,
    seed: play && play.seed,
    hintsLeft: play && play.hintsLeft,
    endReason: play && play.endReason,
    diffs: play ? play.diffs.map((diff) => {
      const part = scene.parts.find((item) => item.id === diff.partId);
      return { ...diff, mark: markGeometry(part, diff) };
    }) : [],
    expire() {
      if (!play || play.seconds == null) return;
      play.started = Date.now() - (play.seconds + 1) * 1000;
      tick();
    },
  };
}

async function boot() {
  renderMenu({ loading: true });
  try {
    const themesUrl = new URL("../scenes/themes.json", import.meta.url);
    const list = await fetch(themesUrl).then((response) => response.json());
    const sceneUrl = new URL(list[0].scene, themesUrl);
    const raw = await fetch(sceneUrl).then((response) => response.json());
    scene = normalizeScene(raw);
    scene.assetBase = sceneUrl;
    const urls = [asset(scene.background), ...scene.parts.map((part) => asset(part.file))];
    await preload(urls);
    const params = new URLSearchParams(location.search);
    const difficulty = params.get("d");
    const seed = Number(params.get("s"));
    if (inPhoto) return;
    if (RULES[difficulty] && Number.isInteger(seed) && seed > 0) startGame(difficulty, seed);
    else renderMenu();
  } catch (error) {
    console.error(error);
    scene = null;
    if (!inPhoto) renderMenu({ error: true });
  }
}

boot();
