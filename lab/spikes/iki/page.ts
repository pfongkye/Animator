import { IkiMotion, IkiPlayer } from '@ikijs/engine';
import { loadIkiModel, StandardParameter as P } from '@ikijs/format';

// Rhubarb mouth shape -> [open 0..1, form -1..1]
const SHAPE: Record<string, [number, number]> = {
  A: [0, 0], B: [0.3, 0], C: [0.6, 0.1], D: [1, 0.2], E: [0.5, -0.5],
  F: [0.3, -1], G: [0.2, 0], H: [0.45, 0], X: [0, 0],
};
const queue: FrameRequestCallback[] = [];
window.requestAnimationFrame = (cb) => (queue.push(cb), queue.length);
const canvas = document.getElementById('c') as HTMLCanvasElement;
const model = loadIkiModel(await (await fetch('./' + (new URLSearchParams(location.search).get('model') ?? 'mint.iki'))).text());
const cues: { start: number; end: number; value: string }[] = (await (await fetch('./cues.json')).json()).mouthCues;
const player = new IkiPlayer(canvas);
await player.load(model);
const motion = new IkiMotion(model, (id) => player.getParameter(id), (id, v) => player.setParameter(id, v));
let t = 0; let open = 0; let form = 0;
const tick = (now: number) => {
  motion.update(now);
  const cue = cues.find((c) => t >= c.start && t < c.end);
  const [o, f] = SHAPE[cue?.value ?? 'X'];
  open += (o - open) * 0.5; form += (f - form) * 0.5; // light smoothing so shapes don't pop
  player.setParameter(P.MouthOpen, open);
  player.setParameter(P.MouthForm, form);
  queue.push(tick as FrameRequestCallback);
};
queue.push(tick as FrameRequestCallback);
player.start();
(window as any).__ready = true;
(window as any).__motion = motion;
(window as any).__player = player;
(window as any).__step = (seconds: number) => {
  t = seconds - 0.5; // voice track starts 0.5s into the clip
  const cbs = queue.splice(0); // run exactly the callbacks queued for this frame
  for (const cb of cbs) cb(seconds * 1000);
  return canvas.toDataURL('image/png').split(',')[1];
};
(window as any).__setView = (v: any) => player.setView(v);
