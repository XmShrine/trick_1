import * as T from "../lib/three.module.min.js";
import {
  scenery,
  sky,
  skyline,
  texture,
  changeSignals,
  sceneLight,
  cameraFocus,
} from "./scenery.js";
import { clamp } from "./world.js";
const pi = Math.PI;
function carModel() {
  const root = new T.Group(),
    body = new T.Group();
  root.add(body);
  const basic = (color) => new T.MeshBasicMaterial({ color }),
    standard = (color, roughness = 0.5) =>
      new T.MeshStandardMaterial({ color, roughness, side: T.DoubleSide });
  const paint = standard(0x17dfce, 0.23),
    trim = standard(0x192338),
    glass = standard(0x243752, 0.14),
    tire = standard(0x161527),
    silver = standard(0xadbdcb),
    red = basic(0xff3d49),
    white = basic(0xfff5d6);
  function mesh(parent, geo, mat, x = 0, y = 0, z = 0) {
    const m = new T.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }
  const box = (p, m, x, y, z, w, h, d) =>
    mesh(p, new T.BoxGeometry(w, h, d), m, x, y, z);
  // Lofted fastback body and glazed cabin, front along -Z.
  function hull(rows, mat) {
    const pts = [],
      idx = [];
    rows.forEach(([z, w, y, h, top], i) => {
      const row = [
        [-w * 0.9, y],
        [-w, y + 0.08],
        [-w, h - 0.1],
        [-top, h],
        [top, h],
        [w, h - 0.1],
        [w, y + 0.08],
        [w * 0.9, y],
      ];
      for (const [x, v] of row) pts.push(x, v, z);
      if (i)
        for (let j = 0; j < 8; j++) {
          const a = (i - 1) * 8 + j,
            b = (i - 1) * 8 + ((j + 1) % 8);
          idx.push(a, b, a + 8, a + 8, b, b + 8);
        }
    });
    const e = 8 * (rows.length - 1);
    for (let i = 1; i < 7; i++) idx.push(0, i, i + 1, e, e + i + 1, e + i);
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    mesh(body, g, mat);
  }
  hull(
    [
      [-2.22, 0.92, 0.21, 0.73, 0.78],
      [-1.8, 1.02, 0.18, 0.87, 0.88],
      [-0.92, 1.01, 0.19, 0.91, 0.94],
      [0.42, 0.99, 0.2, 0.91, 0.92],
      [1.47, 1.06, 0.19, 0.99, 0.93],
      [2.13, 1, 0.24, 0.95, 0.88],
      [2.22, 0.94, 0.33, 0.86, 0.89],
    ],
    paint,
  );
  hull(
    [
      [-1.12, 0.88, 0.79, 0.95, 0.82],
      [-0.35, 0.86, 0.86, 1.42, 0.68],
      [0.52, 0.86, 0.89, 1.43, 0.7],
      [1.58, 0.9, 0.91, 1.01, 0.84],
    ],
    glass,
  );
  box(body, paint, 0, 1.436, 0.085, 1.39, 0.05, 0.9);
  box(body, trim, 0, 0.716, 2.223, 1.86, 0.245, 0.05);
  box(body, red, 0, 0.764, 2.254, 1.77, 0.048, 0.018);
  box(body, trim, 0, 0.28, 2.15, 1.83, 0.19, 0.12);
  box(body, trim, 0, 0.496, 2.219, 0.76, 0.226, 0.064);
  for (let i = -2; i <= 2; i++)
    box(body, trim, i * 0.186, 0.193, 2.15, 0.043, 0.118, 0.26);
  for (let j = 0; j < 6; j++)
    box(body, trim, 0, 1.365 - j * 0.06, 0.728 + j * 0.151, 1.4, 0.011, 0.015);
  box(body, red, 0, 1.39, 0.675, 0.62, 0.029, 0.02);
  box(body, trim, 0, 0.43, -2.226, 1.48, 0.21, 0.055);
  box(body, trim, 0, 1.09, 1.975, 2.04, 0.055, 0.21);
  const plate = texture(256, 80, (c) => {
    c.fillStyle = "#ffe39b";
    c.fillRect(0, 0, 256, 80);
    c.fillStyle = "#172338";
    c.font = "bold 47px monospace";
    c.textAlign = "center";
    c.fillText("JELLY 01", 128, 56);
  });
  mesh(
    body,
    new T.PlaneGeometry(0.59, 0.184),
    new T.MeshBasicMaterial({ map: plate }),
    0,
    0.5,
    2.26,
  );
  const wheels = [];
  for (const side of [-1, 1]) {
    const bar = box(body, paint, 0.797 * side, 1.188, 1.02, 0.095, 0.095, 1.19);
    bar.rotation.x = 0.408;
    const post = box(
      body,
      paint,
      0.798 * side,
      1.17,
      -0.73,
      0.085,
      0.085,
      0.97,
    );
    post.rotation.x = -0.57;
    box(body, trim, side * 0.88, 1.13, 0.32, 0.05, 0.48, 0.095);
    box(body, paint, side * 1.055, 1, -0.65, 0.24, 0.108, 0.16);
    box(body, trim, side * 1.022, 0.239, 0, 0.093, 0.116, 2.72);
    box(body, trim, side * 0.64, 1.01, 1.97, 0.067, 0.136, 0.15);
    box(body, white, side * 0.647, 0.638, -2.229, 0.46, 0.077, 0.024);
    for (let j = 0; j < 3; j++)
      box(
        body,
        red,
        side * (0.58 + j * 0.117),
        0.696,
        2.26,
        0.072,
        0.11,
        0.021,
      );
    mesh(
      body,
      new T.CylinderGeometry(0.083, 0.083, 0.15, 16),
      silver,
      0.69 * side,
      0.31,
      2.236,
    ).rotation.x = pi / 2;
    mesh(
      body,
      new T.CylinderGeometry(0.065, 0.065, 0.16, 16),
      trim,
      0.69 * side,
      0.31,
      2.237,
    ).rotation.x = pi / 2;
    for (const z of [-1.46, 1.43]) {
      const wheel = new T.Group();
      wheel.position.set(side * 0.963, 0.355, z);
      root.add(wheel);
      const hub = new T.Group();
      wheel.add(hub);
      for (const [r, w, mat] of [
        [0.36, 0.238, tire],
        [0.236, 0.246, silver],
        [0.184, 0.249, trim],
        [0.069, 0.27, silver],
      ])
        mesh(hub, new T.CylinderGeometry(r, r, w, 24), mat).rotation.z = pi / 2;
      for (let i = 0; i < 5; i++)
        box(hub, silver, 0.13 * side, 0, 0, 0.017, 0.038, 0.404).rotation.x =
          (i * pi) / 5;
      wheels.push({ wheel, hub, front: z < 0 });
    }
  }
  const shade = texture(128, 128, (c) => {
    let g = c.createRadialGradient(64, 64, 12, 64, 64, 64);
    g.addColorStop(0, "#101021ed");
    g.addColorStop(0.62, "#1211259c");
    g.addColorStop(1, "#12112500");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  const shadow = mesh(
    root,
    new T.PlaneGeometry(4.4, 7.5),
    new T.MeshBasicMaterial({
      map: shade,
      transparent: true,
      depthWrite: false,
    }),
    0,
    0.032,
    0,
  );
  shadow.rotation.x = -pi / 2;
  const glow = texture(128, 128, (c) => {
    let g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "#ff321dee");
    g.addColorStop(0.34, "#ff231961");
    g.addColorStop(1, "#ff211400");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  const lamps = new T.SpriteMaterial({
    map: glow,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  for (const s of [-1, 1]) {
    const m = new T.Sprite(lamps);
    body.add(m);
    m.position.set(0.71 * s, 0.72, 2.31);
    m.scale.set(1.2, 0.68, 1);
  }
  const beam = new T.SpotLight(0xffefd2, 85, 39, 0.61, 0.67, 1.5);
  beam.position.set(0, 0.85, -2.26);
  beam.target.position.set(0, 0, -12);
  body.add(beam, beam.target);
  return {
    root,
    beam,
    update(car, dt) {
      root.position.set(car.x, car.y + 0.115, car.z);
      root.rotation.y = -car.yaw;
      body.rotation.z = car.sport ? car.roll : car.steer * car.v * 0.0016;
      const rough = car.on ? 0.005 : 0.033;
      body.position.y = car.sport
        ? rough *
          Math.min(1, Math.abs(car.v) / 14) *
          (Math.sin(car.meters * 1.8) + 0.45 * Math.sin(car.meters * 3.3))
        : 0;
      body.rotation.x = car.sport
        ? car.pitch
        : T.MathUtils.damp(
            body.rotation.x,
            car.brake && car.v > 0.2 ? -0.039 : 0,
            8,
            dt,
          );
      lamps.opacity = car.brake ? 0.99 : 0.42;
      red.color.setHex(car.brake ? 0xff9570 : 0xff3146);
      for (const { wheel, hub, front } of wheels) {
        if (front) wheel.rotation.y = -car.steer * 0.42;
        hub.rotation.x -= (dt * car.v) / 0.36;
      }
    },
  };
}
export class View {
  scene = new T.Scene();
  camera = new T.PerspectiveCamera(59, 1, 0.075, 1600);
  groups = new Map();
  mode = 0;
  orbit = 0;
  pitch = 0.41;
  radius = 13;
  heading = null;
  reduced = matchMedia("(prefers-reduced-motion: reduce)");
  rush = document.getElementById("rush").getContext("2d");
  // Speed lines converge on the projected road, never on the instruments.
  wind(car, amount, centerX, centerY) {
    const ctx = this.rush;
    const { width: w, height: h } = ctx.canvas;
    ctx.clearRect(0, 0, w, h);
    if (!amount) return;
    ctx.strokeStyle = "#ffedd2";
    for (let i = 0; i < 72; i++) {
      const phase = (i * 0.618034 + car.meters * (0.033 + (i % 7) * 0.002)) % 1;
      const radius = 0.58 + 0.64 * phase * phase;
      const theta = i * 2.4;
      const x = Math.cos(theta) * w * 0.66,
        y = Math.sin(theta) * h * 0.76;
      const length = amount * phase * 0.22;
      ctx.globalAlpha =
        amount * (0.22 + 0.21 * (i % 3)) * Math.sin(Math.PI * phase);
      ctx.lineWidth = 0.65 + phase;
      ctx.beginPath();
      ctx.moveTo(centerX * w + x * radius, centerY * h + y * radius);
      ctx.lineTo(
        centerX * w + x * (radius + length),
        centerY * h + y * (radius + length),
      );
      ctx.stroke();
    }
  }
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.scene.fog = new T.FogExp2(0xefbdac, 0.0041);
    this.hemi = new T.HemisphereLight(0xfff6ef, 0xb5b9ef, 1.85);
    this.scene.add(this.hemi);
    const sun = new T.DirectionalLight(0xffdfa9, 2.04);
    sun.position.set(75, 69, -88);
    this.scene.add(sun);
    this.sun = sun;
    this.car = carModel();
    this.dome = sky();
    this.horizon = skyline();
    this.base = new T.Mesh(
      new T.PlaneGeometry(2600, 2600),
      new T.MeshLambertMaterial({ color: 0x91a890 }),
    );
    this.base.rotation.x = -Math.PI / 2;
    this.scene.add(this.car.root, this.dome, this.horizon, this.base);
    this.resize();
  }
  lighting(mode) {
    sceneLight(mode);
    const night = mode === "night",
      day = mode === "day";
    this.scene.fog.color.setHex(night ? 0x273151 : day ? 0xd0e6f7 : 0xefbdac);
    this.hemi.color.setHex(night ? 0x98adff : day ? 0xe2f6ff : 0xfff6ef);
    this.hemi.intensity = night ? 0.64 : day ? 2.24 : 1.85;
    this.sun.color.setHex(night ? 0xc6dfff : day ? 0xfffffb : 0xffdfa9);
    this.sun.intensity = night ? 0.52 : day ? 2.28 : 2.04;
    this.car.beam.intensity = night ? 310 : day ? 0 : 85;
  }
  resize() {
    const w = innerWidth,
      h = innerHeight;
    this.renderer.setPixelRatio(
      Math.min(devicePixelRatio, 1.8, Math.sqrt(3200000 / (w * h))),
    );
    this.renderer.setSize(w, h, false);
    this.rush.canvas.width = Math.min(1440, w);
    this.rush.canvas.height = Math.round((h * this.rush.canvas.width) / w);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  add(t) {
    const g = scenery(t);
    this.scene.add(g);
    this.groups.set(t, g);
  }
  remove(t) {
    const g = this.groups.get(t);
    if (!g) return;
    g.traverse((o) => o.geometry?.dispose());
    this.scene.remove(g);
    this.groups.delete(t);
  }
  clear() {
    for (const t of this.groups.keys()) this.remove(t);
  }
  reset() {
    this.heading = null;
    this.orbit = 0;
    this.pitch = 0.41;
    this.radius = 13;
  }
  pick(x, y) {
    const ray = new T.Raycaster();
    ray.setFromCamera(
      { x: (x / innerWidth) * 2 - 1, y: 1 - (y / innerHeight) * 2 },
      this.camera,
    );
    return ray.ray.intersectPlane(
      new T.Plane(new T.Vector3(0, 1, 0), 0),
      new T.Vector3(),
    );
  }
  render(car, world, dt, clock) {
    const c = this.camera,
      speed = Math.abs(car.v),
      portrait = c.aspect < 0.83;
    const sport = car.sport && this.mode !== 2;
    const flow = sport ? T.MathUtils.smoothstep(speed, 6, 35) : 0;
    const accel = sport && !this.reduced.matches ? car.pitch : 0;
    if (this.heading === null) this.heading = car.yaw;
    this.heading +=
      Math.atan2(
        Math.sin(car.yaw - this.heading),
        Math.cos(car.yaw - this.heading),
      ) *
      (1 - Math.exp(-dt * (sport ? 19 : 8.8)));
    const free = this.mode === 2,
      hood = this.mode === 1;
    const yaw = hood ? car.yaw : this.heading + (free ? this.orbit : 0),
      dx = Math.sin(yaw),
      dz = -Math.cos(yaw);
    // Keep the headlights on in hood view without showing the car body.
    for (const child of this.car.root.children)
      child.visible =
        !hood || child === this.car.beam || child === this.car.beam.target;
    this.car.update(car, dt);
    const height = car.y + 0.12;
    if (hood) {
      cameraFocus(1.5);
      c.position.set(
        car.x + dx * 0.93,
        height + 1.39 + accel * 0.6,
        car.z + dz * 0.93,
      );
      c.lookAt(car.x + dx * 15, height + 1, car.z + dz * 15);
    } else {
      const d = free
        ? this.radius * Math.cos(this.pitch)
        : (portrait ? 10.8 : 7.9) +
          (sport ? -flow * (portrait ? 2.6 : 2.24) + accel * 5 : speed * 0.046);
      const h = free
        ? this.radius * Math.sin(this.pitch)
        : (portrait ? 4.1 : 3.45) +
          (sport ? -flow * (portrait ? 1.55 : 1.34) : speed * 0.022);
      let ratio = 1;
      if (!free)
        for (let i = 2; i < d; i += 1) {
          if (
            world.at({ x: car.x - dx * i, z: car.z - dz * i }).obstacle ===
            "building"
          ) {
            ratio = Math.max(0.3, (i - 0.8) / d);
            break;
          }
        }
      cameraFocus(Math.max(2, Math.hypot(d * ratio, h) - 0.4));
      c.position.set(
        car.x - dx * d * ratio,
        height + h + (1 - ratio) * 2.3,
        car.z - dz * d * ratio,
      );
      c.lookAt(
        car.x + dx * (free ? 0 : 5.3),
        height +
          (free ? 0.84 : portrait ? 0.53 : 1.21) +
          flow * (portrait ? 0.63 : 0.32),
        car.z + dz * (free ? 0 : 5.3),
      );
    }
    const fov =
      (portrait ? 65 : 56) +
      (sport
        ? speed * 0.16 + flow * (this.reduced.matches ? 7 : hood ? 14 : 18)
        : speed * 0.32) +
      (hood ? 12 : 0);
    if (c.fov !== fov) {
      c.fov = fov;
      c.updateProjectionMatrix();
    }
    const wind = T.MathUtils.smoothstep(speed, 18, 35);
    if (wind || this.hasWind) {
      c.updateMatrixWorld();
      const vanish = new T.Vector3(
        car.x + 1000 * Math.sin(car.yaw),
        height,
        car.z - 1000 * Math.cos(car.yaw),
      ).project(c);
      this.wind(
        car,
        sport && !this.reduced.matches ? wind : 0,
        clamp(0.5 + 0.5 * vanish.x, 0.36, 0.64),
        clamp(0.5 - 0.5 * vanish.y, 0.25, 0.55),
      );
      this.hasWind = wind > 0;
    }
    this.dome.position.copy(c.position);
    this.horizon.position.set(car.x, 0, car.z);
    this.base.position.set(car.x, 0, car.z);
    changeSignals(clock);
    this.renderer.render(this.scene, c);
  }
}
