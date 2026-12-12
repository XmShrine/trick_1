import { clamp } from "./world.js";
const approach = (v, to, step) => v + clamp(to - v, -step, step);
export class Driver {
  x = 0;
  z = 0;
  y = 0;
  v = 0;
  yaw = 0;
  steer = 0;
  meters = 0;
  on = true;
  brake = false;
  sport = true;
  gear = 1;
  load = 0;
  roll = 0;
  pitch = 0;
  pitchRate = 0;
  place(p) {
    Object.assign(this, {
      x: p.x,
      z: p.z,
      y: p.y || 0,
      yaw: p.yaw ?? this.yaw,
      v: 0,
      steer: 0,
      on: true,
      brake: false,
      gear: 1,
      load: 0,
      roll: 0,
      pitch: 0,
      pitchRate: 0,
    });
    this.safe = { ...p };
  }
  step(dt, keys, tune, world) {
    const gas = +keys.has("up") - keys.has("down"),
      turn = +keys.has("right") - keys.has("left");
    this.sport = tune.mode !== "comfort";
    const previous = this.v,
      speed = Math.abs(previous);
    if (this.sport) {
      // A finite steering rack reaches centre exactly. Counter-steer unwinds it first.
      const rate = !turn ? 2.65 : this.steer * turn < 0 ? 2.95 : 1.34;
      this.steer = approach(this.steer, turn, dt * tune.response * rate);
    } else
      this.steer += (turn - this.steer) * (1 - Math.exp(-dt * tune.response));
    this.brake = keys.has("stop") || gas * this.v < 0;
    this.load = !this.brake && gas !== 0 ? 1 : 0;
    if (this.brake)
      this.v = approach(
        this.v,
        0,
        dt * (keys.has("stop") ? (this.sport ? 21 : 17) : 11),
      );
    else if (!gas) this.v = approach(this.v, 0, dt * tune.drag);
    else
      this.v +=
        gas *
        dt *
        (gas > 0 ? (this.sport ? 10.2 : 8.4) : 4.2) *
        (1 - (0.62 * speed) / 35);
    this.v = clamp(this.v, -10, 35);
    if (!this.on && Math.abs(this.v) > 9)
      this.v = approach(this.v, Math.sign(this.v) * 9, dt * 21);
    const fast = clamp((speed - 10) / 25, 0, 1);
    // Tight city corners at low speed, smaller steering lock at highway speed.
    const lock = this.sport ? 1.11 - 0.52 * fast : 1;
    const rate = (this.steer * tune.turn * this.v * lock) / (6 + speed * 1.65);
    if (this.sport && !this.brake)
      this.v = approach(this.v, 0, dt * fast * rate * rate * 3.1);
    const yaw = this.yaw + rate * dt;
    const x = this.x + Math.sin(yaw) * this.v * dt,
      z = this.z - Math.cos(yaw) * this.v * dt;
    const hit = world.at({ x, z });
    if (hit.obstacle) this.v = 0;
    // Integrate suspension at the same 100 Hz as the tyres. No camera noise at rest.
    const target = clamp((this.v - previous) / dt, -24, 12) * 0.0027;
    this.pitchRate += dt * (380 * (target - this.pitch) - 24 * this.pitchRate);
    this.pitch += dt * this.pitchRate;
    this.roll +=
      (clamp(this.v * rate * 0.0038, -0.085, 0.085) - this.roll) *
      (1 - Math.exp(-dt * 15));
    const shift = [0, 9, 16, 23, 30, Infinity];
    if (this.v <= 0) this.gear = 1;
    while (this.v > shift[this.gear]) this.gear++;
    while (this.gear > 1 && this.v < shift[this.gear - 1] - 1.7) this.gear--;
    if (hit.obstacle) {
      this.load = 0;
      return hit.obstacle;
    }
    this.meters += Math.abs(this.v) * dt;
    Object.assign(this, { x, z, yaw, on: hit.on });
    this.y = approach(this.y, hit.on ? hit.road.y : 0, dt * 9);
    if (this.on && hit.road.d < 2.5) this.safe = { x, z, y: this.y, yaw };
  }
}
