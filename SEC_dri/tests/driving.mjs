import fs from "node:fs";
import assert from "node:assert/strict";
import { Driver } from "../v2/drive.js";
import { parse, projection, nearest, home, World } from "../v2/world.js";
const tune = { response: 7, drag: 1.8, turn: 2.8 };
let driver = new Driver(),
  plain = {
    at() {
      return { on: true, road: { y: 0, d: 0 } };
    },
  };
function hold(seconds, ...keys) {
  let k = new Set(keys);
  for (let i = 0; i < seconds * 100; i++) driver.step(0.01, k, tune, plain);
}
hold(20, "up");
assert.equal(driver.v, 35);
assert.equal(driver.x, 0);
assert(driver.z < 0);
hold(3, "up", "stop");
assert.equal(driver.v, 0);
hold(1, "stop");
assert.equal(driver.v, 0);
hold(5, "down");
assert.equal(driver.v, -10);
hold(0.5, "down", "right");
assert(driver.yaw < 0);
hold(2, "stop");
assert.equal(driver.v, 0);
driver.place({ x: 2, z: 2, yaw: 0 });
hold(0.5, "up", "right");
assert(driver.yaw > 0);
const old = driver.x;
driver.step(0.01, new Set(["up"]), tune, {
  at() {
    return { obstacle: "building" };
  },
});
assert.equal(driver.x, old);
assert.equal(driver.v, 0);
const w = new World(...home, "天津站");
for (const f of fs
  .readdirSync(new URL("../tiles/", import.meta.url))
  .filter((s) => s.endsWith(".pbf"))) {
  const key = f.split(".")[0],
    [x, z] = key.split("-").map(Number);
  const tile = parse(
    fs.readFileSync(new URL("../tiles/" + f, import.meta.url)),
    x,
    z,
    w.proj,
  );
  assert(tile.roads.length);
  w.tiles.set(key, tile);
  for (const seg of tile.roads) {
    const mid = { x: (seg.a.x + seg.b.x) / 2, z: (seg.a.z + seg.b.z) / 2 };
    assert(nearest(mid, [seg]).d < 1e-6);
    assert(tile.grid.get(mid).includes(seg));
  }
  console.log(key, tile.roads.length, tile.blocks.length);
}
for (const o of [home, [0, 0], [-40, 50], [72, 140]]) {
  const proj = projection(...o);
  for (const p of [
    [450, 370],
    [-800, 320],
    [10000, 10000],
  ]) {
    const v = proj.project(...proj.geo(...p));
    assert(Math.abs(v.x - p[0]) + Math.abs(v.z - p[1]) < 0.0001);
  }
}
let road = nearest(
  { x: -12, z: 28 },
  [...w.tiles.values()]
    .flatMap((t) => t.roads)
    .filter((s) => s.half >= 5.5 && s.len > 80 && s.dx > 0.55 && s.dz < 0),
);
driver.place(road);
for (let i = 0; i < 550; i++) {
  driver.step(0.01, new Set(["up"]), tune, w);
  assert(driver.on);
}
assert.equal(w.street(driver), "华捷道");
assert.equal(w.at({ x: 20000, z: 1000 }).obstacle, "edge");
const blocks = [...w.tiles.values()].flatMap((t) => t.blocks);
for (const k of ["water", "building"]) {
  const b = blocks.filter((b) => b.kind === k);
  assert(b.some((o) => w.at(o.rings[0][0]).obstacle === k));
}
const fixture = fs.readFileSync(
  new URL("../tiles/13526-6253.pbf", import.meta.url),
);
global.fetch = async (url) =>
  url.endsWith("/planet")
    ? Response.json({
        tiles: ["https://tiles.openfreemap.org/test/{z}/{x}/{y}.pbf"],
      })
    : new Response(fixture);
let a = new World(...home, "a"),
  b = new World(...home, "b");
const first = a.start().catch(() => null);
a.dispose();
await b.start();
await first;
assert.equal(a.tiles.size, 0);
assert.equal(b.tiles.size, 1);
global.fetch = async () => new Response('{"error":"invalid"}');
await assert.rejects(new World(...home, "error").start());
console.log(
  "Passed: braking, steering, collisions, 9 tiles, projection, spawn, abort and bad map response",
);
const streamWorld = new World(...home, "streaming");
global.fetch = async (url) =>
  url.endsWith("/planet")
    ? Response.json({
        tiles: ["https://tiles.openfreemap.org/test/{z}/{x}/{y}.pbf"],
      })
    : new Response(fixture);
await streamWorld.load(13526, 6253);
const centre = streamWorld.proj.local(13526.98, 6253.5);
const calls = [],
  removed = [];
function stream(p) {
  streamWorld.stream(
    p,
    (t) => calls.push(t),
    (t) => removed.push(t),
    () => assert.fail("tile load"),
  );
}
stream(centre);
stream(centre);
await Promise.all([...streamWorld.pending.values()]);
await new Promise((r) => setImmediate(r));
assert.equal(calls.length, 1);
stream(streamWorld.proj.local(13527.82, 6253.5));
assert.equal(removed.length, 1);
await Promise.all([...streamWorld.pending.values()]);
streamWorld.dispose();
console.log("Passed: tile request deduplication and unloading");

function response(mode) {
  const car = new Driver();
  car.v = 120 / 3.6;
  const step = (...keys) =>
    car.step(0.01, new Set(keys), { ...tune, mode }, plain);
  let rise = 0,
    release = 0;
  while (car.steer < 0.9 && rise < 1000) {
    step("right");
    rise += 10;
  }
  assert.equal(car.gear, 5);
  if (mode === "sport") assert(car.yaw < Math.PI / 30);
  car.steer = 1;
  while (car.steer > 0.01 && release < 1000) {
    step();
    release += 10;
  }
  car.v = 29;
  step();
  assert.equal(car.gear, 5);
  car.v = 28;
  step();
  assert.equal(car.gear, 4);
  car.place({ x: 0, z: 0 });
  assert.equal(car.gear, 1);
  assert.equal(car.pitch, 0);
  assert.equal(car.roll, 0);
  return { rise, release };
}
const sport = response("sport"),
  comfort = response("comfort");
console.log("Steering ms", { sport, comfort });
assert(sport.rise <= 110 && sport.release <= 70);
assert(comfort.rise >= 320 && comfort.release >= 650);
