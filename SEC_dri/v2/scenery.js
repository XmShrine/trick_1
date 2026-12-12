import * as T from "../lib/three.module.min.js";
import { earcut } from "../lib/vector.mjs";
import { nearest, distance, overlaps } from "./world.js";
const tau = Math.PI * 2;
function texture(w, h, paint) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d"), w, h);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
const night = { value: 0 },
  day = { value: 0 },
  focus = { value: 0 };
export function sceneLight(mode) {
  night.value = +(mode === "night");
  day.value = +(mode === "day");
}
export function cameraFocus(d) {
  focus.value = d;
}
const windows = texture(256, 256, (c) => {
  c.fillStyle = "#fef9ee";
  c.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32)
    for (let x = 0; x < 256; x += 32) {
      c.fillStyle = "#b3a8b8";
      c.fillRect(x, y, 32, 3);
      c.fillStyle =
        Math.random() < 0.24
          ? "#ffe2a1"
          : ["#555b78", "#6a7089", "#444e70"][Math.floor(Math.random() * 3)];
      c.fillRect(x + 3, y + 7, 26, 18);
      c.fillStyle = "#ffffff50";
      c.fillRect(x + 4, y + 7, 25, 2);
      c.fillStyle = "#514765";
      c.fillRect(x + 15, y + 7, 1, 18);
    }
});
const asphalt = texture(256, 256, (c) => {
  c.fillStyle = "#e5e5eb";
  c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 36000; i++) {
    c.fillStyle = i % 2 ? "#ffffff48" : "#15142718";
    c.fillRect(Math.random() * 256, Math.random() * 256, 1, 1);
  }
});
const surface = (map = null, basic = false) =>
  new (basic ? T.MeshBasicMaterial : T.MeshLambertMaterial)({
    vertexColors: true,
    side: T.DoubleSide,
    map,
  });
const materials = {
  land: surface(),
  road: surface(asphalt),
  wall: surface(windows),
  paint: surface(null, true),
  props: surface(),
  lit: surface(null, true),
};
materials.wall.onBeforeCompile = (shader) => {
  shader.uniforms.night = night;
  shader.fragmentShader =
    "uniform float night;\n" +
    shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
  float windowGlow = smoothstep(.24,.46,texture2D(map,vMapUv).r-texture2D(map,vMapUv).b);
  outgoingLight+=night*vec3(1.,.55,.2)*windowGlow;
  #include <opaque_fragment>
 `,
    );
};
const pool = new T.MeshBasicMaterial({
  color: 0xffbb58,
  transparent: true,
  opacity: 0.18,
  depthWrite: false,
  blending: T.AdditiveBlending,
});
pool.onBeforeCompile = (shader) => {
  shader.uniforms.night = night;
  shader.defines = { ...shader.defines, USE_UV: 1 };
  shader.fragmentShader =
    "uniform float night;\n" +
    shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
  diffuseColor.a*=night*(1.-smoothstep(.02,.5,length(vUv-.5)));
  #include <opaque_fragment>
 `,
    );
};
materials.pool = pool;
const colors = new Map();
function rgb(color) {
  if (!colors.has(color)) colors.set(color, new T.Color(color));
  return colors.get(color);
}
// Batch nearby objects by surface, so the renderer can cull whole blocks.
class Batch {
  pos = [];
  color = [];
  uv = [];
  idx = [];
  vert(x, y, z, c, u = 0, v = 0) {
    this.pos.push(x, y, z);
    const col = rgb(c);
    this.color.push(col.r, col.g, col.b);
    this.uv.push(u, v);
  }
  quad(a, b, c, d, color, w = 1, h = 1) {
    const i = this.pos.length / 3;
    this.vert(...a, color);
    this.vert(...b, color, w, 0);
    this.vert(...c, color, w, h);
    this.vert(...d, color, 0, h);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  box(x, y, z, w, h, d, color) {
    let a = [x - w / 2, y, z - d / 2],
      b = [x + w / 2, y, z - d / 2],
      c = [x + w / 2, y, z + d / 2],
      e = [x - w / 2, y, z + d / 2];
    const top = ([x, y, z]) => [x, y + h, z];
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, e],
      [e, a],
    ])
      this.quad(p, q, top(q), top(p), color);
    this.quad(top(a), top(e), top(c), top(b), color);
  }
  disk(p, r, y, c, n = 14) {
    const i = this.pos.length / 3;
    for (let j = 0; j < n; j++) {
      const x = Math.cos((tau * j) / n) * r,
        z = Math.sin((tau * j) / n) * r;
      this.vert(p.x + x, y, p.z + z, c, x / 9, z / 9);
      if (j > 1) this.idx.push(i, i + j, i + j - 1);
    }
  }
  leaf(x, y, z, r, c) {
    const pt = (j, h) => [
      x + Math.cos((j * tau) / 7) * r * (h ? 0.63 : 1),
      y + h * r,
      z + Math.sin((j * tau) / 7) * r * (h ? 0.63 : 1),
    ];
    for (let j = 0; j < 7; j++) {
      this.quad(pt(j, 0), pt(j + 1, 0), pt(j + 1, 1), pt(j, 1), c);
      this.quad(
        pt(j, 1),
        pt(j + 1, 1),
        [x, y + 1.4 * r, z],
        [x, y + 1.4 * r, z],
        c,
      );
      this.quad(
        pt(j + 1, 0),
        pt(j, 0),
        [x, y - 0.55 * r, z],
        [x, y - 0.55 * r, z],
        c,
      );
    }
  }
  build(mat) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.color, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return new T.Mesh(g, mat);
  }
}
const towerColors = [
  0x97a1b8, 0xc2aac0, 0xeac5ac, 0x93b7bf, 0xd7b4ad, 0xbdbac7,
];
function building(rings, height, tint, wall, ground) {
  let flat = [],
    holes = [];
  for (const r of rings) {
    if (flat.length) holes.push(flat.length / 2);
    for (let i = 1; i < r.length; i++) {
      const a = r[i - 1],
        b = r[i];
      flat.push(a.x, a.z);
      if (!height) continue;
      const row = (h) => [a.x, h, a.z],
        end = (h) => [b.x, h, b.z];
      wall.quad(
        row(0),
        end(0),
        end(height),
        row(height),
        tint,
        distance(a, b) / 24,
        height / 26,
      );
      ground.quad(
        row(height - 0.45),
        end(height - 0.45),
        end(height + 0.12),
        row(height + 0.12),
        0xf3d5c8,
      );
      ground.quad(row(0.05), end(0.05), end(1.1), row(1.1), 0x575675);
    }
  }
  const start = ground.pos.length / 3;
  for (let i = 0; i < flat.length; i += 2)
    ground.vert(flat[i], height || 0.01, flat[i + 1], height ? 0x918a9d : tint);
  for (const i of earcut(flat, holes)) ground.idx.push(start + i);
}
const seed = (x, z) => {
  const v = Math.sin(x * 31.42 + z * 17.79) * 43758.5453;
  return v - Math.floor(v);
};
const signals = [
  new T.MeshBasicMaterial({ color: 0xff5252 }),
  new T.MeshBasicMaterial({ color: 0x53ffbb }),
];
// Fade obstructing roadside objects close to the camera.
for (const mat of [materials.props, materials.lit, ...signals]) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.focus = focus;
    shader.vertexShader =
      "varying float cameraDepth;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        "#include <project_vertex>\ncameraDepth = -mvPosition.z;",
      );
    shader.fragmentShader =
      "uniform float focus; varying float cameraDepth;\n" +
      shader.fragmentShader.replace(
        "#include <clipping_planes_fragment>",
        "#include <clipping_planes_fragment>\nif(cameraDepth<focus)discard;",
      );
  };
}
export function changeSignals(t) {
  const go = t % 14 < 7;
  signals[0].color.setHex(go ? 0x53ffbb : 0xff4141);
  signals[1].color.setHex(go ? 0xff4141 : 0x53ffbb);
}
export function scenery(tile) {
  const group = new T.Group(),
    chunks = new Map();
  function batch(p, kind) {
    const key = [Math.floor(p.x / 280), Math.floor(p.z / 280), kind].join(":");
    if (!chunks.has(key)) chunks.set(key, { data: new Batch(), kind });
    return chunks.get(key).data;
  }
  const roadColor = 0x535669;
  const junctions = new Set(
    tile.joins
      .filter((j) => j.degree >= 3)
      .map((j) => j.p.x.toFixed(2) + "," + j.p.z.toFixed(2)),
  );
  const clearance = (p) =>
    !tile.grid.get(p).some((s) => nearest(p, [s]).d < s.half + 1) &&
    !tile.solids.get(p).some((b) => overlaps(p, b, 2));
  for (const { rings, h, kind } of tile.blocks) {
    const p = rings[0][0],
      random = seed(p.x, p.z);
    const height = h === 5 ? 7 + Math.floor(random * 10) * 3 : h;
    building(
      rings,
      height,
      h
        ? towerColors[Math.floor(random * 6)]
        : kind === "water"
          ? 0x489db1
          : 0x739d83,
      batch(p, "wall"),
      batch(p, "land"),
    );
  }
  const planted = new Set();
  for (const s of tile.roads) {
    const { a, dx, dz, len, half: w } = s;
    const road = batch(a, "road"),
      paint = batch(a, "paint"),
      props = batch(a, "props"),
      lit = batch(a, "lit");
    const point = (t, d, h) => [
      a.x + dx * t - dz * d,
      a.y + ((s.b.y - a.y) * t) / len + h,
      a.z + dz * t + dx * d,
    ];
    function strip(layer, t, end, d, r, y, color) {
      layer.quad(
        point(t, d - r, y),
        point(end, d - r, y),
        point(end, d + r, y),
        point(t, d + r, y),
        color,
        len / 9,
        (r * 2) / 9,
      );
    }
    strip(road, 0, len, 0, w + 0.12, 0.079, roadColor);
    strip(road, 0, len, 0, w + 1.65, 0.034, 0xb6a6a5);
    if (len < 4) continue;
    const connected = (p) =>
      junctions.has(p.x.toFixed(2) + "," + p.z.toFixed(2));
    const lo = connected(a) ? Math.min(len, 7) : 0,
      hi = connected(s.b) ? len - 7 : len;
    for (const side of [-1, 1]) {
      if (hi > lo)
        strip(paint, lo, hi, side * (w - 0.34), 0.075, 0.103, 0xffede0);
      // Keep the spacing continuous across bends, leaving intersections clear.
      if (w >= 4.5)
        for (let t = 1 - (a.at % 6); t + 0.42 < hi; t += 6)
          if (t >= lo)
            strip(lit, t, t + 0.42, side * (w - 0.15), 0.105, 0.115, 0xffcd78);
      if (s.bridge)
        strip(props, 0, len, side * (w + 0.25), 0.22, 0.44, 0xbebab1);
    }
    if (w >= 4.5)
      for (let j = 3 - (a.at % 7); j < len; j += 7)
        if (Math.min(hi, j + 3) > Math.max(j, lo))
          strip(
            paint,
            Math.max(j, lo),
            Math.min(j + 3, hi),
            0,
            0.092,
            0.102,
            0xffdf94,
          );
    if (w >= 6)
      for (let k of [-1, 1])
        for (let j = 1; j < len; j += 9)
          strip(
            paint,
            j,
            Math.min(j + 3, len),
            k * w * 0.5,
            0.065,
            0.102,
            0xe8edef,
          );
    if (w >= 4.5 && len > 23) {
      for (const [p, at] of [
        [a, 8],
        [s.b, len - 8],
      ]) {
        if (!junctions.has(p.x.toFixed(2) + "," + p.z.toFixed(2))) continue;
        for (let r = -w + 0.6; r < w - 0.35; r += 0.85)
          strip(paint, at - 1.25, at + 1.25, r, 0.25, 0.116, 0xeee7d6);
      }
    }
    // Keep underground routes traversable on the simplified ground plane.
    // Above-ground walls here would also bisect parallel surface streets.
    if (s.tunnel && len > 10) {
      for (const side of [-1, 1])
        for (let i = 1; i < len; i += 8)
          strip(
            lit,
            i,
            Math.min(i + 1.1, len),
            side * (w - 0.55),
            0.065,
            0.118,
            0x6fffe1,
          );
    }
    if (s.bridge || s.tunnel || w < 4.5) continue;
    for (let t = 7; t < len - 1; t += 14) {
      for (const side of [-1, 1]) {
        const [x, , z] = point(t, side * (w + 1.15), 0),
          p = { x, z };
        const id = Math.floor(x / 6) + "," + Math.floor(z / 6);
        if (planted.has(id) || !clearance(p)) continue;
        planted.add(id);
        const rand = seed(x, z);
        const shadow = batch(p, "land");
        shadow.quad(
          [x - 0.19, 0.062, z],
          [x + 0.19, 0.062, z],
          [x - 1.5, 0.062, z + 2],
          [x - 1.88, 0.062, z + 2],
          0x6d7473,
        );
        if (rand > 0.65) {
          props.box(x, 0, z, 0.13, 7, 0.13, 0x42405a);
          const ex = x + dz * side * 1.85,
            ez = z - dx * side * 1.85;
          props.box(
            (x + ex) / 2,
            6.9,
            (z + ez) / 2,
            Math.abs(x - ex) + 0.12,
            0.11,
            Math.abs(z - ez) + 0.12,
            0x56516a,
          );
          lit.box(ex, 6.78, ez, 0.68, 0.17, 0.62, 0xffe3a2);
          batch(p, "pool").quad(
            [ex - 4, 0.132, ez - 4],
            [ex + 4, 0.132, ez - 4],
            [ex + 4, 0.132, ez + 4],
            [ex - 4, 0.132, ez + 4],
            0xffffff,
          );
        } else {
          props.box(x, 0, z, 0.3, 3, 0.3, 0x684858);
          props.leaf(
            x,
            2.6 + rand,
            z,
            1.12 + rand * 1.35,
            rand > 0.49 ? 0xd77d54 : rand > 0.22 ? 0x50877c : 0x367477,
          );
          props.leaf(
            x + 0.55,
            3.5 + rand,
            z - 0.33,
            0.94 + rand * 0.63,
            rand > 0.49 ? 0xe9945f : rand > 0.22 ? 0x689d88 : 0x408574,
          );
          shadow.disk(
            { x: x - 1.55, z: z + 1.94 },
            1.18 + rand,
            0.063,
            0x6d7a6a,
            10,
          );
          props.disk({ x, z }, 0.65, 0.061, 0x685e61, 9);
        }
      }
    }
  }
  for (const { p, half, degree } of tile.joins) {
    batch(p, "road").disk(p, half + 0.12, p.y + 0.079, roadColor);
    if (degree < 3 || half < 5) continue;
    const props = batch(p, "props");
    let x, z;
    for (let i = 0; i < 12; i++) {
      const a = (i * tau) / 12;
      x = p.x + Math.sin(a) * (half + 3.8);
      z = p.z + Math.cos(a) * (half + 3.8);
      if (clearance({ x, z })) break;
    }
    if (!clearance({ x, z })) continue;
    props.box(x, p.y, z, 0.17, 4.8, 0.17, 0x39394d);
    props.box(x, p.y + 3.9, z, 0.6, 1.35, 0.6, 0x28263b);
    batch(p, seed(x, z) > 0.5 ? "red" : "green").box(
      x,
      p.y + 4.35,
      z,
      0.625,
      0.34,
      0.625,
      0xffffff,
    );
  }
  for (const { data, kind } of chunks.values())
    if (data.idx.length)
      group.add(data.build(materials[kind] || signals[+(kind === "green")]));
  return group;
}
export function skyline() {
  // Distant, non-colliding silhouettes recede into the haze.
  const b = new Batch();
  for (let i = 0; i < 180; i++) {
    const a = (tau * i) / 180,
      d = 340 + seed(i, 1) * 125,
      x = d * Math.sin(a),
      z = d * Math.cos(a),
      h = 21 + seed(i, 2) ** 4 * 88;
    b.box(x, -2, z, 13 + seed(i, 3) * 25, h, 24, 0x807ca1);
    if (h > 90) b.box(x, h - 4, z, 6, 10, 9, 0x807ca1);
  }
  return b.build(materials.props);
}
export function sky() {
  const geo = new T.SphereGeometry(1100, 64, 32);
  const mat = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: { night, day },
    vertexShader:
      "varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `uniform float day,night; varying vec3 dir;
 void main(){
 vec3 d=normalize(dir);
 float h=max(0.,d.y);
 vec3 col=mix(vec3(1.,.59,.41),vec3(.35,.42,.70),smoothstep(0.,.38,h));
 col=mix(col,vec3(.075,.19,.4),smoothstep(.32,.88,h));
 float r=distance(d,normalize(vec3(.63,.192,-.78)));
 col=mix(col,mix(vec3(.82,.89,.94),vec3(.075,.41,.84),smoothstep(0.,.52,h)),day);
 vec2 cell=floor(vec2(atan(d.x,d.z),asin(d.y))*310.);
 float star=step(.998,fract(sin(dot(cell,vec2(27.59,19.91)))*1583.42))*smoothstep(.09,.3,h);
 col=mix(col,mix(vec3(.073,.093,.19),vec3(.003,.006,.041),smoothstep(0.,.42,h))+vec3(star*.6),night);
 col+=mix(vec3(.7,.31,.075),vec3(.045,.06,.105),night)*exp(-r*5.);
 col=mix(col,mix(vec3(1.,.93,.67),vec3(.83,.93,1.),night),1.-smoothstep(.059,.061,r));
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
 }`,
  });
  return new T.Mesh(geo, mat);
}
export { texture };
