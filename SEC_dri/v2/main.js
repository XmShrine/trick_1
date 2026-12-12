import { World, home, nearest, distance, clamp } from "./world.js";
import { Driver } from "./drive.js";
import { View } from "./view.js";
const $ = (id) => document.getElementById(id);
const canvas = $("world"),
  driver = new Driver(),
  held = new Set(),
  pointers = new Map(),
  tune = { response: 7, turn: 2.8, drag: 1.8 };
let light = "dusk";
const ui = {
  place: $("mapDialog"),
  settings: $("options"),
  pause: $("paused"),
};
const presets = [
  ["天津站", ...home],
  ["上海外滩", 31.2382, 121.4867],
  ["东京塔", 35.6586, 139.7454],
];
let view,
  world,
  next,
  goal,
  leaflet,
  choice,
  playerPin,
  destinationPin,
  searchRequest,
  lastSearch = 0,
  drag,
  clock = 0,
  toastTimer,
  muted = true,
  audio;
let lastAlert = "",
  lastWarn = -5,
  accum = 0,
  last = 0,
  drawAt = 0,
  streamAt = 0,
  streetAt = 0,
  frame = 0;
function toast(text, ms = 2300) {
  clearTimeout(toastTimer);
  $("toast").textContent = text;
  $("toast").hidden = false;
  toastTimer = setTimeout(() => ($("toast").hidden = true), ms);
}
function warn(msg) {
  if (msg !== lastAlert || clock - lastWarn > 3) {
    toast(msg);
    lastAlert = msg;
    lastWarn = clock;
  }
}
function store() {
  try {
    localStorage.setItem(
      "jelly-drive-v2",
      JSON.stringify({ ...tune, light, mobile: $("mobile").checked }),
    );
  } catch {}
}
function lighting(mode) {
  light = ["day", "night", "dusk"].includes(mode) ? mode : "dusk";
  for (const button of document.querySelectorAll("[data-sky]"))
    button.setAttribute("aria-pressed", button.dataset.sky === light);
  if (view) {
    view.lighting(light);
    if (paused()) view.render(driver, world, 0, clock);
    store();
  }
}
for (const button of document.querySelectorAll("[data-sky]"))
  button.onclick = () => lighting(button.dataset.sky);
function handling(mode) {
  tune.mode = mode === "comfort" ? "comfort" : "sport";
  driver.sport = tune.mode === "sport";
  for (const b of document.querySelectorAll("[data-handling]"))
    b.setAttribute("aria-pressed", b.dataset.handling === tune.mode);
  store();
}
for (const b of document.querySelectorAll("[data-handling]"))
  b.onclick = () => handling(b.dataset.handling);
function configure(saved = {}) {
  handling(saved.mode);
  lighting(saved.light);
  for (const [id, def] of Object.entries({
    response: 7,
    turn: 2.8,
    drag: 1.8,
  })) {
    const slider = $(id);
    slider.oninput = () => {
      tune[id] = slider.valueAsNumber;
      slider.previousElementSibling.value = tune[id].toFixed(1);
      store();
    };
    slider.value = Number.isFinite(saved[id]) ? saved[id] : def;
    slider.oninput();
  }
  $("mobile").checked =
    typeof saved.mobile === "boolean"
      ? saved.mobile
      : matchMedia("(pointer:coarse)").matches || navigator.maxTouchPoints > 0;
  $("mobile").onchange = () => {
    release();
    document.body.classList.toggle("mobile", $("mobile").checked);
    store();
  };
  $("mobile").onchange();
}
function sound() {
  if (!audio) {
    const ctx = new AudioContext(),
      gain = ctx.createGain(),
      osc = ctx.createOscillator(),
      filter = ctx.createBiquadFilter();
    osc.type = "triangle";
    filter.frequency.value = 240;
    gain.gain.value = 0;
    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.start();
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const air = ctx.createBufferSource(),
      wind = ctx.createGain(),
      cut = ctx.createBiquadFilter();
    air.buffer = noise;
    air.loop = true;
    wind.gain.value = 0;
    air.connect(cut).connect(wind).connect(ctx.destination);
    air.start();
    audio = { ctx, gain, osc, filter, wind, cut };
  }
  audio.ctx.resume();
  muted = !muted;
  $("audio").setAttribute("aria-pressed", !muted);
  volume();
  toast(muted ? "引擎声已关闭" : "引擎声已开启");
}
function volume() {
  if (!audio) return;
  const { ctx, gain, osc } = audio,
    now = ctx.currentTime;
  const velocity = Math.abs(driver.v),
    fast = velocity / 35;
  const ratio = [0, 13, 8, 6, 4.9, 4.2][driver.gear];
  const silent = muted || paused() || document.hidden;
  osc.frequency.setTargetAtTime(
    driver.sport
      ? 38 + velocity * ratio + driver.load * 7
      : 44 + velocity * 3.4,
    now,
    0.045,
  );
  audio.filter.frequency.setTargetAtTime(
    driver.sport ? 220 + driver.load * 350 + fast * 220 : 240,
    now,
    0.05,
  );
  audio.cut.frequency.setTargetAtTime(350 + 1350 * fast, now, 0.08);
  audio.wind.gain.setTargetAtTime(
    silent || !driver.sport ? 0 : fast ** 2 * 0.16,
    now,
    0.06,
  );
  gain.gain.setTargetAtTime(
    muted || paused() || document.hidden
      ? 0
      : 0.035 + Math.abs(driver.v) * 0.001,
    now,
    0.04,
  );
}
function release() {
  held.clear();
  pointers.clear();
  drag = null;
  document
    .querySelectorAll("[data-key]")
    .forEach((el) => el.classList.remove("active"));
}
function paused() {
  return !!document.querySelector("dialog[open]");
}
function openDialog(id) {
  if (!view || !world || paused() || !$("boot").hidden) return;
  release();
  ui[id].showModal();
  volume();
  if (id === "place") openAtlas();
  if (id === "pause")
    $("summary").textContent =
      world.title + " · 本次行驶 " + (driver.meters / 1000).toFixed(2) + " km";
}
function resetTimers() {
  last = performance.now();
  accum = drawAt = streamAt = streetAt = 0;
}
for (const [id, el] of Object.entries(ui)) {
  $(id).onclick = () => openDialog(id);
  el.onclose = () => {
    release();
    resetTimers();
    volume();
    if (id === "place") {
      searchRequest?.abort();
      searchRequest = null;
      next?.dispose();
      next = null;
      setButtons();
    }
    document.activeElement?.blur();
  };
  el.querySelectorAll(".close").forEach((b) => (b.onclick = () => el.close()));
}
function teleport(p) {
  release();
  driver.place(p);
  view.reset();
  resetTimers();
}
function recover() {
  const p = world.snap(driver);
  if (!p || p.d > 100 || world.at(p).obstacle) {
    teleport(driver.safe);
    toast("已返回上次经过的公路");
    return;
  }
  if (Math.cos(p.yaw - driver.yaw) < 0) p.yaw += Math.PI;
  teleport(p);
  toast("已回到公路");
}
function camera(mode = (view.mode + 1) % 3) {
  if (!view) return;
  view.mode = mode;
  view.reset();
  $("mode").textContent = ["跟车", "车头", "环绕"][mode];
  toast(
    $("mode").textContent +
      "视角" +
      (mode === 2 ? " · 拖动旋转，滚轮缩放" : ""),
    1500,
  );
}
const mapKeys = {
  KeyW: "up",
  KeyS: "down",
  KeyA: "left",
  KeyD: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Space: "stop",
};
window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.altKey || e.ctrlKey || !world || !$("boot").hidden) return;
  if (paused()) {
    if (ui.pause.open && e.code === "KeyP" && !e.repeat) ui.pause.close();
    return;
  }
  if (e.target.matches("input,textarea,select,[contenteditable]")) return;
  if (
    e.code === "Space" &&
    e.target.closest("button") &&
    e.target.matches(":focus-visible") &&
    !held.size
  )
    return;
  if (mapKeys[e.code]) {
    e.preventDefault();
    held.add(e.code);
    return;
  }
  if (e.repeat) return;
  switch (e.code) {
    case "KeyM":
      openDialog("place");
      break;
    case "KeyP":
    case "Escape":
      e.preventDefault();
      openDialog("pause");
      break;
    case "KeyC":
      camera();
      break;
    case "KeyL":
      lighting({ day: "dusk", dusk: "night", night: "day" }[light]);
      toast({ day: "白天", dusk: "黄昏", night: "夜晚" }[light]);
      break;
    case "KeyR":
      recover();
      break;
  }
});
window.addEventListener("keyup", (e) => held.delete(e.code));
window.addEventListener("blur", () => {
  release();
  if (Math.abs(driver.v) > 0.01) openDialog("pause");
});
document.addEventListener("visibilitychange", () => {
  release();
  resetTimers();
  if (document.hidden && Math.abs(driver.v) > 0.01) openDialog("pause");
  volume();
});
for (const b of document.querySelectorAll("[data-key]")) {
  b.onpointerdown = (e) => {
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, b.dataset.key);
    b.classList.add("active");
  };
  b.onpointerup =
    b.onpointercancel =
    b.onlostpointercapture =
      (e) => {
        pointers.delete(e.pointerId);
        if (![...pointers.values()].includes(b.dataset.key))
          b.classList.remove("active");
      };
  b.oncontextmenu = (e) => e.preventDefault();
}
canvas.onpointerdown = (e) => {
  if (!world || drag || e.button !== 0) return;
  document.activeElement?.blur();
  canvas.setPointerCapture(e.pointerId);
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, rotated: false };
};
canvas.onpointermove = (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y;
  if (!drag.rotated && Math.hypot(dx, dy) < 6) return;
  if (view.mode !== 2) camera(2);
  drag.rotated = true;
  view.orbit -= dx * 0.009;
  view.pitch = clamp(view.pitch + dy * 0.007, 0.09, 1.49);
  drag.x = e.clientX;
  drag.y = e.clientY;
};
canvas.onlostpointercapture =
  canvas.onpointerup =
  canvas.onpointercancel =
    (e) => {
      if (drag?.id === e.pointerId) drag = null;
    };
canvas.onwheel = (e) => {
  if (!view) return;
  e.preventDefault();
  if (view.mode !== 2) camera(2);
  view.radius = clamp(
    view.radius * Math.exp(clamp(e.deltaY, -160, 160) * 0.002),
    4,
    90,
  );
};
canvas.ondblclick = (e) => {
  if (!world) return;
  const point = view.pick(e.clientX, e.clientY);
  if (!point || distance(point, driver) > 500) return toast("请双击附近的地面");
  const p = world.snap(point);
  if (!p || p.d > 38 || world.at(p).obstacle) return toast("附近没有道路");
  teleport(p);
  toast("已传送到公路");
};
$("cam").onclick = () => camera();
$("reset").onclick = () => world && recover();
$("audio").onclick = sound;
$("defaults").onclick = () => configure();
$("radar").onclick = $("bearing").onclick = () => openDialog("place");
$("cancelGoal").onclick = () => {
  goal = null;
  $("guide").hidden = true;
};
for (const b of document.querySelectorAll("header button, #radar"))
  b.addEventListener("click", (e) => {
    if (e.detail) b.blur();
  });
function setButtons() {
  $("go").disabled = $("waypoint").disabled = !choice || !!next;
  $("go").textContent = next ? "正在获取路网…" : "从这里出发";
}
function choose(lat, lon, title, zoom = true) {
  if (
    !Number.isFinite(lat + lon) ||
    Math.abs(lat) > 85 ||
    Math.abs(lon) > 180
  ) {
    $("selection").textContent = "请输入有效的纬度（±85）和经度（±180）";
    return;
  }
  searchRequest?.abort();
  searchRequest = null;
  $("results").replaceChildren();
  if (next) {
    next.dispose();
    next = null;
  }
  choice = { lat, lon, title: title || "地图选点" };
  setButtons();
  $("selection").textContent =
    choice.title + " · " + lat.toFixed(5) + ", " + lon.toFixed(5);
  if (!leaflet) return;
  if (destinationPin) destinationPin.remove();
  destinationPin = L.circleMarker([lat, lon], {
    radius: 8,
    weight: 3,
    color: "#fff",
    fillColor: "#ff5336",
    fillOpacity: 1,
  }).addTo(leaflet);
  if (zoom) leaflet.setView([lat, lon], 16);
}
function center() {
  const coords = world.proj.geo(driver.x, driver.z);
  if (leaflet) {
    leaflet.setView(coords, 16, { animate: false });
    playerPin?.remove();
    playerPin = L.circleMarker(coords, {
      radius: 7,
      weight: 3,
      color: "#102439",
      fillColor: "#23e7c4",
      fillOpacity: 1,
    })
      .addTo(leaflet)
      .bindTooltip("车辆位置");
  }
}
async function openAtlas() {
  choice = null;
  $("query").value = "";
  setButtons();
  $("results").replaceChildren();
  $("selection").textContent = "点地图选择新起点，或设为直线指引的目的地";
  try {
    if (!window.L) await import("../lib/leaflet/leaflet.js");
    if (!ui.place.open) return;
    if (!leaflet) {
      leaflet = L.map("atlas", {
        worldCopyJump: true,
        attributionControl: true,
      }).setView(home, 15);
      const tiles = L.tileLayer(
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        {
          maxZoom: 19,
          attribution:
            '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
        },
      ).addTo(leaflet);
      let loaded = false;
      tiles.on("tileload", () => (loaded = true));
      tiles.on("tileerror", () => {
        if (!loaded && !choice)
          $("selection").textContent = "底图暂不可用，可输入坐标或选择天津站";
      });
      leaflet.on("click", (e) => {
        const { lat, lng } = e.latlng.wrap();
        choose(lat, lng, null, false);
      });
    }
    leaflet.invalidateSize();
    center();
    destinationPin?.remove();
    if (goal) choose(goal.lat, goal.lon, goal.title, false);
  } catch {
    $("selection").textContent = "底图加载失败，请使用搜索或坐标";
  }
}
$("locate").onclick = center;
for (const b of document.querySelectorAll("[data-preset]"))
  b.onclick = () => {
    const [title, a, c] = presets[b.dataset.preset];
    $("query").value = "";
    choose(a, c, title);
  };
$("search").onsubmit = async (e) => {
  e.preventDefault();
  const q = $("query").value.trim();
  if (!q) return;
  searchRequest?.abort();
  searchRequest = null;
  $("results").replaceChildren();
  if (next) {
    next.dispose();
    next = null;
  }
  choice = null;
  destinationPin?.remove();
  setButtons();
  const coords = q
    .split(/[,，\s]+/)
    .filter(Boolean)
    .map(Number);
  if (coords.length === 2 && coords.every(Number.isFinite))
    return choose(...coords);
  const preset = presets.find(([name]) => name === q);
  if (preset) return choose(preset[1], preset[2], preset[0]);
  if (Date.now() - lastSearch < 1100) {
    $("selection").textContent = "请稍候再搜索";
    return;
  }
  lastSearch = Date.now();
  const ctrl = (searchRequest = new AbortController());
  const timer = setTimeout(() => ctrl.abort(), 9000);
  $("selection").textContent = "正在搜索…";
  try {
    const r = await fetch(
      "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=zh&q=" +
        encodeURIComponent(q),
      { signal: ctrl.signal },
    );
    if (!r.ok) throw Error();
    const results = await r.json();
    if (ctrl !== searchRequest || !ui.place.open) return;
    if (!Array.isArray(results) || !results.length) {
      $("selection").textContent = "没有找到地点，请试试更完整的地名";
      return;
    }
    for (const item of results) {
      const button = document.createElement("button");
      button.textContent = item.display_name;
      button.onclick = () => {
        choose(
          +item.lat,
          +item.lon,
          item.name || item.display_name.split(",")[0],
        );
        $("results").replaceChildren();
      };
      $("results").append(button);
    }
    $("selection").textContent = "请选择搜索结果";
  } catch {
    if (ctrl === searchRequest && ui.place.open)
      $("selection").textContent = "搜索暂不可用，请直接点选地图或输入坐标";
  } finally {
    clearTimeout(timer);
  }
};
$("waypoint").onclick = () => {
  goal = { ...choice, ...world.proj.project(choice.lat, choice.lon) };
  ui.place.close();
  toast("已开启目的地方向和直线距离指引");
};
$("go").onclick = async () => {
  if (!choice || next) return;
  searchRequest?.abort();
  searchRequest = null;
  const pending = (next = new World(choice.lat, choice.lon, choice.title));
  setButtons();
  try {
    const spawn = await pending.start();
    if (pending !== next || !ui.place.open) return;
    const old = world;
    for (const t of pending.tiles.values()) view.add(t);
    for (const t of old.tiles.values()) view.remove(t);
    old.dispose();
    world = pending;
    next = null;
    goal = null;
    $("guide").hidden = true;
    $("city").textContent = world.title;
    teleport(spawn);
    ui.place.close();
    toast("已驶入 " + world.title);
  } catch (err) {
    for (const t of pending.tiles.values()) view.remove(t);
    pending.dispose();
    if (next !== pending) return;
    next = null;
    setButtons();
    $("selection").textContent = err.message.startsWith("附近")
      ? err.message
      : "地图暂时不可用，已保留原位置。可重试或选择天津站";
  }
};
const ctx = $("mini").getContext("2d");
function mini() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#192c40";
  ctx.fillRect(0, 0, 450, 350);
  ctx.translate(225, 175);
  const zoom = 1.58 - Math.abs(driver.v) * 0.015;
  ctx.scale(zoom, zoom);
  ctx.translate(-driver.x, -driver.z);
  for (const t of world.tiles.values()) {
    for (const b of t.blocks) {
      if (b.kind === "building") continue;
      ctx.fillStyle = b.kind === "water" ? "#315c7a" : "#28474a";
      ctx.beginPath();
      for (const ring of b.rings) {
        ctx.moveTo(ring[0].x, ring[0].z);
        for (const p of ring) ctx.lineTo(p.x, p.z);
      }
      ctx.fill("evenodd");
    }
    ctx.lineCap = "round";
    for (const major of [false, true]) {
      ctx.beginPath();
      for (const s of t.roads) {
        if (
          s.half >= 5.5 !== major ||
          Math.max(s.a.x, s.b.x) < driver.x - 225 ||
          Math.min(s.a.x, s.b.x) > driver.x + 225 ||
          Math.max(s.a.z, s.b.z) < driver.z - 180 ||
          Math.min(s.a.z, s.b.z) > driver.z + 180
        )
          continue;
        ctx.moveTo(s.a.x, s.a.z);
        ctx.lineTo(s.b.x, s.b.z);
      }
      ctx.lineWidth = major ? 10 : 5;
      ctx.strokeStyle = major ? "#91a5b8" : "#536c82";
      ctx.stroke();
    }
  }
  ctx.translate(driver.x, driver.z);
  ctx.scale(1 / zoom, 1 / zoom);
  const labels = new Set(),
    occupied = [];
  ctx.font = "bold 21px system-ui";
  ctx.textAlign = "center";
  ctx.lineWidth = 6;
  ctx.strokeStyle = "#192c40";
  ctx.fillStyle = "#f4f8ff";
  for (const t of world.tiles.values())
    for (const s of t.names) {
      if (labels.size >= 4 || s.len < 30 || labels.has(s.name)) continue;
      const x = ((s.a.x + s.b.x) / 2 - driver.x) * zoom,
        y = ((s.a.z + s.b.z) / 2 - driver.z) * zoom;
      if (
        Math.abs(x) > 160 ||
        Math.abs(y) > 137 ||
        Math.hypot(x, y) < 62 ||
        occupied.some((p) => Math.abs(p.x - x) < 126 && Math.abs(p.y - y) < 40)
      )
        continue;
      labels.add(s.name);
      occupied.push({ x, y });
      ctx.strokeText(s.name, x, y, 130);
      ctx.fillText(s.name, x, y, 130);
    }
  ctx.textAlign = "start";
  if (goal) {
    const x = (goal.x - driver.x) * zoom,
      z = (goal.z - driver.z) * zoom;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(x, z);
    ctx.strokeStyle = "#ffcc76";
    ctx.lineWidth = 4;
    ctx.setLineDash([9, 9]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#ffcc76";
    ctx.beginPath();
    ctx.arc(x, z, 11, 0, 7);
    ctx.fill();
  }
  ctx.fillStyle = "#fff";
  ctx.font = "bold 23px system-ui";
  ctx.fillText("N", 181, -136);
  ctx.rotate(driver.yaw);
  ctx.fillStyle = "#61ffe2";
  ctx.strokeStyle = "#0c202a";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, -23);
  ctx.lineTo(16, 16);
  ctx.lineTo(0, 10);
  ctx.lineTo(-16, 16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}
function hud() {
  const speed = Math.round(Math.abs(driver.v) * 3.6);
  $("classicRush").style.opacity = driver.sport
    ? "0"
    : String(clamp((speed - 76) / 50, 0, 1) * 0.48);
  $("speed").textContent = speed;
  $("gear").textContent = driver.brake
    ? "刹车"
    : speed === 0
      ? "N"
      : driver.v < 0
        ? "R"
        : driver.sport
          ? "D" + driver.gear
          : "D";
  $("arc").style.strokeDasharray = speed + " 126";
  $("trip").textContent = (driver.meters / 1000).toFixed(2) + " km";
  $("tips").style.opacity = speed > 9 ? 0 : 1;
  if (clock >= drawAt) {
    mini();
    drawAt = clock + 0.075;
    volume();
  }
  if (clock >= streetAt) {
    $("road").textContent = driver.on
      ? world.street(driver) || "未命名道路"
      : "驶离道路 · R 返回";
    streetAt = clock + 0.35;
  }
  if (goal) {
    const d = distance(driver, goal);
    if (d < 24) {
      goal = null;
      $("guide").hidden = true;
      toast("已到达目的地！");
    } else {
      const turn =
        Math.atan2(goal.x - driver.x, driver.z - goal.z) - driver.yaw;
      $("guide").hidden = false;
      $("bearing").title = goal.title;
      $("bearing").textContent =
        "↑↗→↘↓↙←↖"[((Math.round((turn * 4) / Math.PI) % 8) + 8) % 8] +
        "  " +
        (d < 1000 ? Math.round(d) + " m" : (d / 1000).toFixed(2) + " km") +
        " · 直线";
    }
  }
}
function run(now) {
  if (paused() || document.hidden) {
    last = now;
    frame = requestAnimationFrame(run);
    return;
  }
  const dt = clamp((now - last) * 0.001, 0, 0.2);
  last = now;
  accum += dt;
  clock += dt;
  const keys = new Set([
    ...pointers.values(),
    ...[...held].map((code) => mapKeys[code]),
  ]);
  while (accum >= 1 / 100) {
    const stop = driver.step(0.01, keys, tune, world);
    if (stop)
      warn(
        {
          edge: "前方地图尚未就绪，可按 R 返回",
          building: "前方是建筑，请倒车或按 R",
          water: "前方是水域，请沿桥面通行",
        }[stop],
      );
    accum -= 0.01;
  }
  if (clock >= streamAt) {
    world.stream(
      driver,
      (t) => view.add(t),
      (t) => view.remove(t),
      () => warn("相邻街区加载失败，稍后自动重试"),
    );
    streamAt = clock + 0.7;
  }
  view.render(driver, world, dt, clock);
  hud();
  frame = requestAnimationFrame(run);
}
function fatal(error) {
  console.error(error);
  cancelAnimationFrame(frame);
  release();
  muted = true;
  volume();
  $("boot").hidden = false;
  $("boot").innerHTML =
    '无法启动三维场景，请检查 WebGL 或网络。 <button onclick="location.reload()">重试</button> · <a href="classic.html">旧版</a>';
}
async function init() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem("jelly-drive-v2")) || {};
  } catch {}
  configure(saved || {});
  for (let i = 0; i <= 28; i++) {
    const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
    line.setAttribute("d", "M100 20v" + (i % 4 === 0 ? 9 : 4));
    line.setAttribute(
      "transform",
      "rotate(" + (-113.4 + i * 8.1) + " 100 100)",
    );
    $("ticks").append(line);
  }
  world = new World(...home, "天津站");
  view = new View(canvas);
  view.lighting(light);
  const spawn = await world.start();
  for (const t of world.tiles.values()) view.add(t);
  const mainRoad = nearest(
    { x: -12, z: 28 },
    [...world.tiles.values()]
      .flatMap((t) => t.roads)
      .filter((s) => s.half >= 5.5 && s.len > 80 && s.dx > 0.55 && s.dz < 0),
  );
  if (mainRoad && mainRoad.d < 150) {
    // Start on the right of the centreline, just past the junction.
    mainRoad.x += mainRoad.s.dx * 18 - mainRoad.s.dz * 2.3;
    mainRoad.z += mainRoad.s.dz * 18 + mainRoad.s.dx * 2.3;
    teleport(mainRoad);
  } else teleport(spawn);
  $("boot").hidden = true;
  $("mode").textContent = "跟车";
  window.addEventListener("resize", () => {
    view.resize();
    if (paused()) view.render(driver, world, 0, clock);
    if (ui.place.open) leaflet?.invalidateSize();
  });
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    fatal(Error("WebGL context lost"));
  });
  frame = requestAnimationFrame(run);
}
init().catch(fatal);
