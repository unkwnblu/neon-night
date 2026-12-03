/**
 * A small synthesised club loop, so the page has sound without needing a
 * licensed track. It starts muffled, as if heard through the wall, and the
 * low-pass filter opens as the visitor walks towards the dance floor.
 */
export const BPM = 128;
const STEP = 60 / BPM / 4;
const ROOTS = [55, 55, 43.65, 49];
const BASS_STEPS = new Set([2, 3, 6, 7, 10, 11, 14]);
const LEVEL = 0.5;
/**
 * How far ahead notes are queued. Generous on purpose: switching the lights on
 * and walking into the hall both make the page briefly busy, and a short queue
 * would run dry and leave a hole in the beat.
 */
const LOOKAHEAD = 0.6;

type Engine = {
  ctx: AudioContext;
  master: GainNode;
  filter: BiquadFilterNode;
  /** The synthesised loop's own volume, so a song can take over from it. */
  synthBus: GainNode;
  noise: AudioBuffer;
  step: number;
  nextTime: number;
  origin: number;
  /** True once the loop has been given its start time. */
  begun: boolean;
  /** True while the engine is awake but told not to play yet. */
  held: boolean;
  /** Steps that were never played because the scheduler ran late. */
  dropped: number;
  /** Stops the timer, removes listeners and closes the audio context. */
  dispose: () => void;
};

/** A song playing in place of the loop (see playTrack). */
type Playing = { src: string; source: AudioBufferSourceNode; gain: GainNode };

// Kept on globalThis so a hot reload in development reuses the one engine
// instead of leaving the old loop playing underneath a new one.
const state = ((
  globalThis as unknown as {
    __neonNightAudio?: { engine: Engine | null; muted: boolean; playing: Playing | null; want: string | null };
  }
).__neonNightAudio ??= { engine: null, muted: false, playing: null, want: null });
// Older hot-reloaded state objects may lack the newer fields.
state.playing ??= null;
state.want ??= null;

function burst(e: Engine, t: number, type: BiquadFilterType, freq: number, level: number, dur: number, out: AudioNode) {
  const { ctx } = e;
  const src = ctx.createBufferSource();
  src.buffer = e.noise;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(level, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(out);
  src.start(t, Math.random() * 0.5, dur + 0.02);
}

function kick({ ctx, filter }: Engine, t: number) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  g.gain.setValueAtTime(1, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
  o.connect(g).connect(filter);
  o.start(t);
  o.stop(t + 0.36);
}

function bass({ ctx, filter }: Engine, t: number, freq: number) {
  const o = ctx.createOscillator();
  o.type = "sawtooth";
  o.frequency.value = freq;
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.setValueAtTime(700, t);
  f.frequency.exponentialRampToValueAtTime(180, t + STEP);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.3, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + STEP * 0.95);
  o.connect(f).connect(g).connect(filter);
  o.start(t);
  o.stop(t + STEP);
}

function schedule(e: Engine) {
  const { ctx } = e;
  if (!e.begun || ctx.state !== "running") return;
  if (e.nextTime < ctx.currentTime) {
    // Fell behind (tab was in the background): skip ahead on the beat grid.
    const missed = Math.ceil((ctx.currentTime + 0.05 - e.nextTime) / STEP);
    e.nextTime += missed * STEP;
    e.step += missed;
    e.dropped += missed;
  }
  while (e.nextTime < ctx.currentTime + LOOKAHEAD) {
    const s = e.step % 16;
    if (s % 4 === 0) kick(e, e.nextTime);
    if (s % 4 === 2) burst(e, e.nextTime, "highpass", 8000, 0.16, 0.05, e.filter);
    if (s === 4 || s === 12) burst(e, e.nextTime, "bandpass", 1500, 0.32, 0.14, e.filter);
    if (BASS_STEPS.has(s)) bass(e, e.nextTime, ROOTS[Math.floor(e.step / 16) % ROOTS.length]);
    e.nextTime += STEP;
    e.step++;
  }
}

/** The crackle of a neon tube catching, played once at switch-on. */
function zap(e: Engine, t: number) {
  const { ctx, master } = e;
  for (const [at, dur] of [[0, 0.05], [0.09, 0.04], [0.24, 0.09], [0.52, 0.06]]) {
    burst(e, t + at, "bandpass", 3200, 0.22, dur, master);
  }
  const hum = ctx.createOscillator();
  hum.type = "sawtooth";
  // A2: in key with the bass line it plays over. A mains-style 100Hz hum clashed with it.
  hum.frequency.value = 110;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.05, t + 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
  hum.connect(g).connect(master);
  hum.start(t);
  hum.stop(t + 2.7);
}

/** Starts the crackle and the first kick together, timed off the audio clock. */
function begin(e: Engine) {
  if (e.held || e.begun || e.ctx.state !== "running") return;
  e.begun = true;
  // A short lead so nothing is clipped while the output device wakes up.
  const t = e.ctx.currentTime + 0.06;
  zap(e, t);
  e.origin = e.nextTime = t;
  schedule(e);
}

function build(): Engine | null {
  const AC =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  // iPhones mute web audio when the ring/silent switch is on silent unless the
  // page declares itself as media playback, the way a music or video site does.
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = "playback";
  const ctx = new AC();
  const master = ctx.createGain();
  master.gain.value = state.muted ? 0 : LEVEL;
  master.connect(ctx.destination);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 160;
  filter.Q.value = 0.9;
  const synthBus = ctx.createGain();
  filter.connect(synthBus).connect(master);
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const e: Engine = {
    ctx, master, filter, synthBus, noise, step: 0, nextTime: 0, origin: 0, begun: false, held: false, dropped: 0,
    dispose: () => undefined,
  };

  const timer = window.setInterval(() => schedule(e), 40);

  // Browsers can leave the context suspended (first load, returning to the
  // tab, a phone call). Any later tap or key press wakes it and, if the loop
  // never got going, starts it then.
  const wake = () => {
    if (document.hidden) return;
    if (ctx.state === "running") begin(e);
    else void ctx.resume().then(() => begin(e), () => undefined);
  };
  const onVisibility = () => {
    if (document.hidden) void ctx.suspend();
    else wake();
  };
  window.addEventListener("pointerdown", wake);
  window.addEventListener("keydown", wake);
  document.addEventListener("visibilitychange", onVisibility);
  e.dispose = () => {
    window.clearInterval(timer);
    window.removeEventListener("pointerdown", wake);
    window.removeEventListener("keydown", wake);
    document.removeEventListener("visibilitychange", onVisibility);
    void ctx.close().catch(() => undefined);
  };
  return e;
}

async function wake(e: Engine) {
  if (e.ctx.state === "running") return;
  try {
    await e.ctx.resume();
  } catch {
    // Still blocked; the wake listeners will retry on the next interaction.
  }
}

/**
 * Call from the tap itself. Browsers only let audio start inside a tap, so this
 * wakes the engine there and holds it silent until startAudio() is called.
 */
export async function armAudio() {
  const e = state.engine ?? (state.engine = build());
  if (!e) return;
  e.held = true;
  await wake(e);
}

/**
 * Starts the music. Resolves once sound is actually running, so the caller can
 * fire visuals on the same moment. Needs a tap, or an earlier armAudio() in one.
 */
export async function startAudio() {
  const e = state.engine ?? (state.engine = build());
  if (!e) return;
  e.held = false;
  await wake(e);
  begin(e);
}

/** Silences everything at once. The next startAudio() begins again from the top. */
export function stopAudio() {
  const e = state.engine;
  state.engine = null;
  state.playing = null;
  state.want = null;
  if (!e) return;
  // An engine left over from before a hot reload may predate dispose().
  if (typeof e.dispose === "function") e.dispose();
  else void e.ctx.close().catch(() => undefined);
}

export function setMuted(value: boolean) {
  state.muted = value;
  const e = state.engine;
  if (e) e.master.gain.setTargetAtTime(value ? 0 : LEVEL, e.ctx.currentTime, 0.08);
}

/** 0 = outside, hearing it through the wall. 1 = standing on the floor. */
export function setOpenness(amount: number) {
  const e = state.engine;
  if (!e) return;
  const a = Math.min(1, Math.max(0, amount));
  e.filter.frequency.setTargetAtTime(160 * Math.pow(90, a), e.ctx.currentTime, 0.12);
}

/** Beats elapsed since the loop started, or null when no audio is running. */
export function beatClock() {
  const e = state.engine;
  if (!e || !e.begun || e.ctx.state !== "running" || e.ctx.currentTime < e.origin) return null;
  return ((e.ctx.currentTime - e.origin) * BPM) / 60;
}

// ---------- Songs that take over from the loop (e.g. on an artist's stop) ----------

const FADE = 0.9;
const fetched = new Map<string, Promise<ArrayBuffer>>();
const decoded = new WeakMap<AudioContext, Map<string, Promise<AudioBuffer>>>();

function bytes(src: string) {
  let p = fetched.get(src);
  if (!p) {
    p = fetch(src).then((r) => {
      if (!r.ok) throw new Error(`Couldn't load ${src}: ${r.status}`);
      return r.arrayBuffer();
    });
    p.catch(() => fetched.delete(src));
    fetched.set(src, p);
  }
  return p;
}

function buffer(ctx: AudioContext, src: string) {
  let perCtx = decoded.get(ctx);
  if (!perCtx) decoded.set(ctx, (perCtx = new Map()));
  let p = perCtx.get(src);
  if (!p) {
    // decodeAudioData detaches the bytes it's given, so hand it a copy and keep the original cached.
    p = bytes(src).then((b) => ctx.decodeAudioData(b.slice(0)));
    p.catch(() => perCtx!.delete(src));
    perCtx.set(src, p);
  }
  return p;
}

/** Downloads (and, once audio is running, decodes) a song early so switching to it is instant. */
export function preloadTrack(src: string) {
  const e = state.engine;
  void (e ? buffer(e.ctx, src) : bytes(src)).catch(() => undefined);
}

/**
 * Fades the loop out and the song in. Starts `startAt` seconds into the song, and loops back to there.
 * Calling it again for the song already playing does nothing.
 */
export async function playTrack(src: string, startAt = 0) {
  state.want = src;
  const e = state.engine;
  if (!e || state.playing?.src === src) return;
  let buf: AudioBuffer;
  try {
    buf = await buffer(e.ctx, src);
  } catch {
    return; // Couldn't load it: the loop just keeps playing.
  }
  // The visitor may have moved on (or audio stopped) while it loaded.
  if (state.want !== src || state.engine !== e || state.playing?.src === src) return;
  fadeOutPlaying(e);
  const t = e.ctx.currentTime;
  const gain = e.ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(1, t + FADE);
  const source = e.ctx.createBufferSource();
  const offset = Math.min(Math.max(startAt, 0), Math.max(buf.duration - 1, 0));
  source.buffer = buf;
  source.loop = true;
  // When it reaches the end it goes back to the start point (e.g. the chorus), not the intro.
  source.loopStart = offset;
  source.loopEnd = buf.duration;
  source.connect(gain).connect(e.master);
  source.start(t, offset);
  state.playing = { src, source, gain };
  e.synthBus.gain.cancelScheduledValues(t);
  e.synthBus.gain.setTargetAtTime(0, t, FADE / 3);
}

/** Fades the song out and brings the loop back. */
export function stopTrack() {
  state.want = null;
  const e = state.engine;
  if (!e || !state.playing) return;
  fadeOutPlaying(e);
  const t = e.ctx.currentTime;
  e.synthBus.gain.cancelScheduledValues(t);
  e.synthBus.gain.setTargetAtTime(1, t, FADE / 3);
}

function fadeOutPlaying(e: Engine) {
  const p = state.playing;
  if (!p) return;
  state.playing = null;
  const t = e.ctx.currentTime;
  p.gain.gain.cancelScheduledValues(t);
  p.gain.gain.setValueAtTime(Math.max(p.gain.gain.value, 0.0001), t);
  p.gain.gain.exponentialRampToValueAtTime(0.0001, t + FADE);
  p.source.stop(t + FADE + 0.05);
}
