import { decode } from "../lib/vector.mjs";
const n = 16384,
  pi = Math.PI,
  rad = pi / 180;
export const home = [39.1365, 117.2103];
export const clamp = (x, l, h) => Math.max(l, Math.min(h, x));
const tileXY = (lat, lon) => [
  ((lon + 180) * n) / 360,
  ((1 - Math.asinh(Math.tan(lat * rad)) / pi) * n) / 2,
];
export function projection(lat, lon) {
  const [u, v] = tileXY(lat, lon),
    scale = (40075016.686 * Math.cos(lat * rad)) / n;
  function local(x, y) {
    return { x: (x - u) * scale, z: (y - v) * scale };
  }
  return {
    scale,
    local,
    tile: (x, z) => [Math.floor(x / scale + u), Math.floor(z / scale + v)],
    project: (a, b) => local(...tileXY(a, b)),
    geo: (x, z) => [
      Math.atan(Math.sinh(pi * (1 - (2 * (z / scale + v)) / n))) / rad,
      ((x / scale + u) * 360) / n - 180,
    ],
  };
}
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export function nearest(p, segments, prefer = 0) {
  let best = null,
    score = Infinity;
  for (const s of segments) {
    const t = clamp((p.x - s.a.x) * s.dx + (p.z - s.a.z) * s.dz, 0, s.len);
    const x = s.a.x + s.dx * t,
      z = s.a.z + s.dz * t,
      d = Math.hypot(p.x - x, p.z - z);
    const cost = d + prefer * (s.tunnel ? 400 : s.half < 4 ? 30 : 0);
    if (cost < score) {
      score = cost;
      best = {
        x,
        z,
        d,
        s,
        y: s.a.y + ((s.b.y - s.a.y) * t) / s.len,
        yaw: Math.atan2(s.dx, -s.dz),
      };
    }
  }
  return best;
}
function inside(p, ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (
      a.z > p.z != b.z > p.z &&
      p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x
    )
      hit = !hit;
  }
  return hit;
}
const widths = {
  motorway: 8,
  trunk: 7,
  primary: 6.5,
  secondary: 6,
  tertiary: 5.5,
  minor: 4.6,
  service: 3.4,
  track: 3,
  living_street: 4,
  busway: 4,
};
const cell = 48;
class Grid {
  bins = new Map();
  add(item, points, pad) {
    const xs = points.map((p) => p.x),
      zs = points.map((p) => p.z);
    for (
      let x = Math.floor((Math.min(...xs) - pad) / cell);
      x <= Math.floor((Math.max(...xs) + pad) / cell);
      x++
    )
      for (
        let z = Math.floor((Math.min(...zs) - pad) / cell);
        z <= Math.floor((Math.max(...zs) + pad) / cell);
        z++
      ) {
        const k = x + "," + z;
        if (!this.bins.has(k)) this.bins.set(k, []);
        this.bins.get(k).push(item);
      }
  }
  get(p) {
    return (
      this.bins.get(Math.floor(p.x / cell) + "," + Math.floor(p.z / cell)) || []
    );
  }
}
export function parse(bytes, x, z, proj) {
  const l = decode(bytes),
    roads = [],
    names = [],
    blocks = [],
    grid = new Grid(),
    solids = new Grid(),
    joins = new Map();
  const origin = proj.local(x, z);
  function each(layer, fn) {
    const set = l[layer];
    if (!set) return;
    for (let i = 0; i < set.length; i++) {
      const f = set.feature(i);
      const rings = f
        .loadGeometry()
        .map((r) =>
          r.map((p) => proj.local(x + p.x / f.extent, z + p.y / f.extent)),
        );
      fn(f.properties, rings, f.type);
    }
  }
  each("transportation", (tag, lines, type) => {
    const half = widths[tag.class];
    if (!half || type !== 2) return;
    for (const points of lines) {
      let len = 0;
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        if (i) len += distance(p, points[i - 1]);
        p.at = len;
      }
      for (let i = 0; i < points.length; i++) {
        const b = points[i];
        b.y =
          tag.brunnel === "bridge"
            ? Math.min(4.6, b.at * 0.12, (len - b.at) * 0.12)
            : 0;
        if (!i) continue;
        const a = points[i - 1],
          length = distance(a, b);
        if (length < 0.15) continue;
        const s = {
          a,
          b,
          len: length,
          dx: (b.x - a.x) / length,
          dz: (b.z - a.z) / length,
          half,
          kind: tag.class,
          bridge: tag.brunnel === "bridge",
          tunnel: tag.brunnel === "tunnel",
        };
        roads.push(s);
        grid.add(s, [a, b], 16);
        for (const p of [a, b]) {
          const key = p.x.toFixed(2) + "," + p.z.toFixed(2);
          const j = joins.get(key) || { p, degree: 0, half: 0 };
          j.degree++;
          j.half = Math.max(j.half, half);
          joins.set(key, j);
        }
      }
    }
  });
  each("transportation_name", (tag, lines) => {
    const name = tag["name:zh"] || tag.name || tag.ref;
    if (!name || !widths[tag.class]) return;
    for (const points of lines)
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i],
          len = distance(a, b);
        if (len > 0.1)
          names.push({
            name,
            a,
            b,
            len,
            dx: (b.x - a.x) / len,
            dz: (b.z - a.z) / len,
          });
      }
  });
  for (const layer of ["building", "water", "landcover", "landuse"])
    each(layer, (tag, rings, type) => {
      if (
        type !== 3 ||
        (layer === "landuse" &&
          ![
            "park",
            "grass",
            "recreation_ground",
            "cemetery",
            "forest",
          ].includes(tag.class))
      )
        return;
      if (layer === "building" && tag.render_min_height > 0) return;
      let block;
      for (const r of rings) {
        if (r.length < 4) continue;
        let area = 0;
        for (let i = 1; i < r.length; i++)
          area += r[i - 1].x * r[i].z - r[i].x * r[i - 1].z;
        if (area < 0 && block) {
          block.rings.push(r);
          continue;
        }
        if (area < 3) continue;
        const h =
          layer === "building" ? clamp(+tag.render_height || 7, 3, 220) : 0;
        block = { rings: [r], h, kind: layer };
        blocks.push(block);
        if (h || layer === "water") solids.add(block, r, 2);
      }
    });
  return {
    origin,
    roads,
    blocks,
    names,
    grid,
    solids,
    joins: [...joins.values()],
  };
}
async function get(url, signal, ms = 10000) {
  const ctrl = new AbortController(),
    stop = () => ctrl.abort();
  if (signal.aborted) throw new Error("cancelled");
  signal.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw Error(String(r.status));
    return await r.arrayBuffer();
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}
let template;
export class World {
  tiles = new Map();
  pending = new Map();
  failed = new Map();
  ctrl = new AbortController();
  constructor(lat, lon, title) {
    if (
      !Number.isFinite(lat + lon) ||
      Math.abs(lat) > 85 ||
      Math.abs(lon) > 180
    )
      throw Error("坐标超出地图范围");
    this.proj = projection(lat, lon);
    this.title = title;
  }
  async load(x, z) {
    const key = x + "-" + z;
    if (this.tiles.has(key)) return this.tiles.get(key);
    if (this.pending.has(key)) return this.pending.get(key);
    const run = async () => {
      const local = Math.abs(x - 13526) <= 1 && Math.abs(z - 6253) <= 1;
      const signal = this.ctrl.signal;
      if (!local && !template) {
        const meta = JSON.parse(
          new TextDecoder().decode(
            await get("https://tiles.openfreemap.org/planet", signal, 6500),
          ),
        );
        const url = meta.tiles?.[0];
        if (!url?.startsWith("https://tiles.openfreemap.org/"))
          throw Error("地图源不可用");
        template = url;
      }
      const data = await get(
        local
          ? "./tiles/" + key + ".pbf"
          : template
              .replace("{z}", 14)
              .replace("{x}", (x + n) % n)
              .replace("{y}", z),
        signal,
      );
      const tile = parse(data, x, z, this.proj);
      if (signal.aborted) return;
      this.tiles.set(key, tile);
      this.failed.delete(key);
      return tile;
    };
    const task = run()
      .catch((e) => {
        if (!this.ctrl.signal.aborted) template = null;
        this.failed.set(key, Date.now() + 30000);
        throw e;
      })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, task);
    return task;
  }
  async start() {
    const [x, z] = this.proj.tile(0, 0);
    await this.load(x, z);
    let spawn = this.snap({ x: 0, z: 0 }, 1);
    if (!spawn || spawn.d > 320 || spawn.s.tunnel) {
      await Promise.allSettled(
        [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].map(([a, b]) => this.load(x + a, z + b)),
      );
      spawn = this.snap({ x: 0, z: 0 }, 1);
    }
    if (!spawn || spawn.d > 1300) throw Error("附近没有可驾驶道路，请换个位置");
    return spawn;
  }
  stream(p, add, remove, warn) {
    const { scale, tile } = this.proj,
      [u, v] = tile(p.x, p.z);
    for (const [key, until] of this.failed)
      if (until < Date.now()) this.failed.delete(key);
    for (const [key, t] of this.tiles) {
      const d =
        Math.max(
          Math.abs(p.x - t.origin.x - scale / 2),
          Math.abs(p.z - t.origin.z - scale / 2),
        ) -
        scale / 2;
      if (d > Math.max(770, scale * 0.63)) {
        remove(t);
        this.tiles.delete(key);
      }
    }
    for (let x = u - 1; x <= u + 1; x++)
      for (let z = v - 1; z <= v + 1; z++) {
        const k = x + "-" + z;
        if (
          this.tiles.has(k) ||
          this.pending.has(k) ||
          this.failed.get(k) > Date.now() ||
          this.pending.size >= 2
        )
          continue;
        const o = this.proj.local(x, z);
        if (
          Math.max(
            Math.abs(p.x - o.x - scale / 2),
            Math.abs(p.z - o.z - scale / 2),
          ) >
          scale / 2 + Math.min(540, scale * 0.8)
        )
          continue;
        this.load(x, z)
          .then((t) => {
            if (t && !this.ctrl.signal.aborted) add(t);
          })
          .catch(() => {
            if (!this.ctrl.signal.aborted) warn();
          });
      }
  }
  snap(p, prefer = 0) {
    return nearest(
      p,
      [...this.tiles.values()].flatMap((t) => t.roads),
      prefer,
    );
  }
  at(p) {
    const nearby = [],
      blocks = [];
    let loaded = false;
    for (const t of this.tiles.values()) {
      const x = p.x - t.origin.x,
        z = p.z - t.origin.z;
      if (x >= 0 && x < this.proj.scale && z >= 0 && z < this.proj.scale)
        loaded = true;
      nearby.push(...t.grid.get(p));
      blocks.push(...t.solids.get(p));
    }
    let road = nearest(p, nearby);
    if (road && road.d > road.s.half + 0.45)
      road =
        nearest(
          p,
          nearby
            .filter((s) => s.half > road.s.half)
            .filter((s) => nearest(p, [s]).d <= s.half + 0.45),
        ) || road;
    const on = !!road && road.d <= road.s.half + 0.45;
    const obstacle = !loaded
      ? "edge"
      : on
        ? null
        : blocks.find((b) => {
            if (
              inside(p, b.rings[0]) &&
              !b.rings.slice(1).some((r) => inside(p, r))
            )
              return true;
            // Leave clearance for the body instead of allowing its centre to touch a wall.
            const r = b.rings[0];
            for (let i = 1; i < r.length; i++) {
              const a = r[i - 1],
                dx = r[i].x - a.x,
                dz = r[i].z - a.z;
              const u = clamp(
                ((p.x - a.x) * dx + (p.z - a.z) * dz) /
                  (dx * dx + dz * dz || 1),
                0,
                1,
              );
              if ((a.x + u * dx - p.x) ** 2 + (a.z + u * dz - p.z) ** 2 < 2.56)
                return true;
            }
            return false;
          })?.kind;
    return { road, on, obstacle };
  }
  street(p) {
    const hit = nearest(
      p,
      [...this.tiles.values()].flatMap((t) => t.names),
    );
    return hit && hit.d < 16 ? hit.s.name : "";
  }
  dispose() {
    this.ctrl.abort();
  }
}
