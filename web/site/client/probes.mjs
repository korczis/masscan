// The order of probes, drawn by p5: a column is an address, a row a port.
import p5 from 'p5';
import { shuffle } from './order.mjs';
import { color } from './theme-color.mjs';

/** `now` holds what the reader chose: bits, ports, seed, speed, plain, playing. It is told `says`. */
export function simulate(box, now) {
  let place;
  let sent;
  let hit;
  let due;
  let ink;
  const ips = () => 2 ** now.bits;
  const total = () => ips() * now.ports;
  const height = () => Math.max(160, Math.min(box.clientHeight > 480 ? box.clientHeight : 420, box.clientWidth / ips() * now.ports));
  const start = () => {
    const seed = Math.max(0, Math.trunc(now.seed) || 0);
    place = now.plain ? (i) => i : shuffle(total(), seed);
    [sent, due, hit] = [0, 0, new Map()];
    now.says = `${total().toLocaleString('en-US')} probes to send.`;
  };
  const send = () => {
    if (sent >= total()) { now.playing = false; return; }
    const at = place(sent);
    sent += 1;
    hit.set(at, sent);
    now.says = `Probe ${sent.toLocaleString('en-US')} of ${total().toLocaleString('en-US')}: 10.0.0.${at % ips()}, port ${Math.floor(at / ips()) + 1}`;
  };
  start();
  const sketch = new p5((s) => {
    s.setup = () => { s.createCanvas(box.clientWidth, height()); s.noStroke(); };
    s.draw = () => {
      if (now.playing) {
        due += (Math.min(s.deltaTime, 100) / 1000) * now.speed;
        for (; due >= 1; due -= 1) send();
      }
      s.background(ink.ground);
      const [w, h] = [s.width / ips(), s.height / now.ports];
      for (const [at, order] of hit) {
        const fresh = Math.max(0, 1 - (sent - order) / 40);
        s.fill(s.lerpColor(s.color(ink.old), s.color(ink.fresh), fresh));
        s.rect((at % ips()) * w + 0.5, Math.floor(at / ips()) * h + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));
      }
    };
  }, box);
  const resize = () => sketch.resizeCanvas(box.clientWidth, height());
  let wide = box.clientWidth;
  new ResizeObserver(() => { if (wide !== box.clientWidth) { wide = box.clientWidth; resize(); } }).observe(box);
  return {
    resize,
    step: send,
    again() { start(); resize(); },
    paint() { ink = { ground: color('neutral-secondary-soft'), old: color('brand-medium'), fresh: color('fg-danger') }; },
  };
}
