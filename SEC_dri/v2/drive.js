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
    });
    this.safe = { ...p };
  }
  step(dt, keys, tune, world) {
    const gas = +keys.has("up") - keys.has("down"),
      turn = +keys.has("right") - keys.has("left");
    this.steer += (turn - this.steer) * (1 - Math.exp(-dt * tune.response));
    const speed = Math.abs(this.v);
    this.brake = keys.has("stop") || gas * this.v < 0;
    if (this.brake)
      this.v = approach(this.v, 0, dt * (keys.has("stop") ? 17 : 11));
    else if (!gas) this.v = approach(this.v, 0, dt * tune.drag);
    else this.v += gas * dt * (gas > 0 ? 8.4 : 4.2) * (1 - (0.62 * speed) / 35);
    this.v = clamp(this.v, -10, 35);
    if (!this.on && Math.abs(this.v) > 9)
      this.v = approach(this.v, Math.sign(this.v) * 9, dt * 21);
    const yaw =
      this.yaw + (this.steer * tune.turn * dt * this.v) / (6 + speed * 1.65);
    const x = this.x + Math.sin(yaw) * this.v * dt,
      z = this.z - Math.cos(yaw) * this.v * dt;
    const hit = world.at({ x, z });
    if (hit.obstacle) {
      this.v = 0;
      return hit.obstacle;
    }
    this.meters += Math.abs(this.v) * dt;
    Object.assign(this, { x, z, yaw, on: hit.on });
    this.y = approach(this.y, hit.on ? hit.road.y : 0, dt * 9);
    if (this.on && hit.road.d < 2.5) this.safe = { x, z, y: this.y, yaw };
  }
}
