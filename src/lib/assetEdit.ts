export interface SoundEdit {
  start: number;
  end: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
}

export function renderWav(buffer: AudioBuffer, edit: SoundEdit): Blob {
  const { sampleRate, numberOfChannels } = buffer;
  const start = Math.round(edit.start * sampleRate);
  const end = Math.round(edit.end * sampleRate);
  const frames = end - start;
  if (!(frames > 0 && start >= 0 && end <= buffer.length)) throw new Error("시작과 끝을 확인하세요.");
  const size = frames * numberOfChannels * 2;
  if (size > 64 * 1024 * 1024) throw new Error("64MB 이내로 구간을 줄여 주세요.");
  const out = new DataView(new ArrayBuffer(44 + size));
  function ascii(offset: number, text: string) {
    for (let i = 0; i < text.length; i++) out.setUint8(offset + i, text.charCodeAt(i));
  }
  ascii(0, "RIFF");
  out.setUint32(4, size + 36, true);
  ascii(8, "WAVEfmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, numberOfChannels, true);
  out.setUint32(24, sampleRate, true);
  out.setUint32(28, sampleRate * numberOfChannels * 2, true);
  out.setUint16(32, numberOfChannels * 2, true);
  out.setUint16(34, 16, true);
  ascii(36, "data");
  out.setUint32(40, size, true);
  for (let c = 0; c < numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < frames; i++) {
      const fade = Math.min(
        1,
        edit.fadeIn ? i / (edit.fadeIn * sampleRate) : 1,
        edit.fadeOut ? (frames - i - 1) / (edit.fadeOut * sampleRate) : 1,
      );
      const sample = Math.max(-1, Math.min(1, (data[start + i] * fade * edit.gain) / 100));
      out.setInt16(44 + (i * numberOfChannels + c) * 2, Math.round(sample * 32767), true);
    }
  }
  return new Blob([out.buffer], { type: "audio/wav" });
}

export type AudioRole = "BGM" | "효과음" | "환경음" | "음성";
export interface LoopRegion {
  mode: "once" | "whole" | "region" | "intro";
  start: number;
  end: number;
  cross: number;
}
export interface AudioEditSpec extends SoundEdit, LoopRegion {
  role: AudioRole;
  speed: number;
  reverse: boolean;
  normalize: boolean;
  low: number;
  mid: number;
  high: number;
  highpass: number;
  lowpass: number;
  reverb: number;
  delay: number;
}
export function audioDefaults(duration: number, role: AudioRole = "효과음"): AudioEditSpec {
  return {
    role,
    start: 0,
    end: duration,
    mode: role === "BGM" || role === "환경음" ? "whole" : "once",
    cross: 0,
    gain: 100,
    fadeIn: 0,
    fadeOut: 0,
    speed: 1,
    reverse: false,
    normalize: false,
    low: 0,
    mid: 0,
    high: 0,
    highpass: 0,
    lowpass: 0,
    reverb: 0,
    delay: 0,
  };
}
export function playback(e: LoopRegion, duration: number) {
  const a = e.mode === "whole" ? 0 : e.start;
  const from = e.mode === "intro" ? 0 : a;
  const to = e.mode === "whole" ? duration : e.end;
  const loop = e.mode !== "once";
  return { from, to, repeat: loop ? a : 0, loop };
}
export function audioValid(e: AudioEditSpec, duration: number) {
  const { to, repeat, from, loop } = playback(e, duration);
  return (
    e.speed > 0 &&
    from >= 0 &&
    repeat >= 0 &&
    to <= duration &&
    to - Math.max(from, repeat) >= 0.001 &&
    (!loop || e.cross * 2 <= (to - repeat) / e.speed) &&
    !(e.mode === "intro" && e.reverse) &&
    !(e.lowpass && e.highpass >= e.lowpass)
  );
}
export function audioPath(path: string, e: LoopRegion, duration: number, baked = false) {
  const { from, to, repeat } = playback(e, duration);
  const parts: string[] = [];
  if (!baked && from) parts.push("from", String(from));
  if (!baked && to < duration) parts.push("to", String(to));
  if (e.mode === "intro" && repeat) parts.push("loop", String(repeat));
  return parts.length ? "<" + parts.join(" ") + ">" + path : path;
}
export function requiresRender(e: AudioEditSpec) {
  return !!(
    e.cross ||
    e.gain !== 100 ||
    e.speed !== 1 ||
    e.reverse ||
    e.normalize ||
    e.fadeIn ||
    e.fadeOut ||
    e.low ||
    e.mid ||
    e.high ||
    e.highpass ||
    e.lowpass ||
    e.delay ||
    e.reverb
  );
}
export function channels(b: AudioBuffer) {
  return Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
}
export function trimSilence(b: AudioBuffer) {
  const tracks = channels(b);
  const audible = (i: number) => tracks.some((t) => Math.abs(t[i]) > 0.005);
  let start = 0,
    end = b.length;
  while (start < end && !audible(start)) start++;
  while (end > start && !audible(end - 1)) end--;
  if (end === start) throw new Error("감지된 소리가 없습니다.");
  return {
    start: Math.floor((start / b.sampleRate) * 1000) / 1000,
    end: Math.min(b.duration, Math.ceil((end / b.sampleRate) * 1000) / 1000),
  };
}
export function nearestZero(b: AudioBuffer, time: number) {
  const tracks = channels(b),
    pos = Math.round(time * b.sampleRate),
    range = Math.round(0.015 * b.sampleRate);
  let best = Infinity,
    result = time;
  for (let i = Math.max(1, pos - range); i < Math.min(b.length, pos + range); i++) {
    if (tracks[0][i] * tracks[0][i - 1] > 0) continue;
    const cost = Math.max(...tracks.map((t) => Math.abs(t[i]))) + (0.04 * Math.abs(i - pos)) / range;
    if (cost < best) {
      result = i / b.sampleRate;
      best = cost;
    }
  }
  return Number(result.toFixed(6));
}
export function seamWarnings(buffer: AudioBuffer, a: number, b: number) {
  const first = Math.round(a * buffer.sampleRate),
    end = Math.round(b * buffer.sampleRate);
  const tracks = channels(buffer);
  const warnings = [];
  if (tracks.some((t) => Math.abs(t[first] - t[end - 1]) > 0.08)) warnings.push("접합부 클릭음 가능성");
  const span = Math.round(buffer.sampleRate * 0.05);
  if (
    end - first >= span &&
    [first, end - span].some((i) =>
      tracks.every((t) => t.subarray(i, i + span).every((v) => Math.abs(v) < 0.003)),
    )
  )
    warnings.push("경계에 50ms 이상 무음");
  return warnings;
}
// Blend the ending into the head, then skip that consumed head on subsequent passes.
export function joinLoop(track: Float32Array, first: number, count: number) {
  for (let i = 0; i < count; i++) {
    const blend = (i + 1) / count;
    const tail = track.length - count + i;
    track[tail] = track[tail] * (1 - blend) + track[first + i] * blend;
  }
}
export async function renderSound(b: AudioBuffer, e: AudioEditSpec) {
  if (!audioValid(e, b.duration)) throw new Error("구간과 필터 설정을 확인하세요.");
  const { from, to, loop, repeat } = playback(e, b.duration);
  const rate = b.sampleRate,
    frames = Math.round(((to - from) * rate) / e.speed);
  if (frames * b.numberOfChannels * 2 > 64 * 1024 * 1024)
    throw new Error("WAV 출력은 64MB까지 지원합니다. 구간을 줄이거나 원본 삽입을 사용하세요.");
  const ctx = new OfflineAudioContext(b.numberOfChannels, frames, rate);
  const src = ctx.createBufferSource();
  src.buffer = b;
  if (e.reverse) {
    const tracks = channels(b);
    const first = Math.round(from * rate),
      last = Math.round(to * rate);
    const reversed = ctx.createBuffer(b.numberOfChannels, last - first, rate);
    tracks.forEach((t, c) => reversed.getChannelData(c).set(t.slice(first, last).reverse()));
    src.buffer = reversed;
  }
  src.playbackRate.value = e.speed;
  let node: AudioNode = src;
  function filter(type: BiquadFilterType, frequency: number, gain = 0) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.gain.value = gain;
    node.connect(f);
    node = f;
  }
  if (e.low) filter("lowshelf", 200, e.low);
  if (e.mid) filter("peaking", 1200, e.mid);
  if (e.high) filter("highshelf", 5000, e.high);
  if (e.lowpass) filter("lowpass", e.lowpass);
  if (e.highpass) filter("highpass", e.highpass);
  node.connect(ctx.destination);
  function wet(fx: AudioNode, amount: number) {
    const mix = ctx.createGain();
    mix.gain.value = amount / 100;
    node.connect(fx).connect(mix).connect(ctx.destination);
  }
  if (e.delay) {
    const d = ctx.createDelay();
    d.delayTime.value = 0.24;
    wet(d, e.delay);
  }
  if (e.reverb) {
    const fx = ctx.createConvolver(),
      impulse = ctx.createBuffer(1, rate, rate);
    const samples = impulse.getChannelData(0);
    let seed = 13;
    for (let i = 0; i < rate; i++) {
      seed = (seed * 16807) % 2147483647;
      samples[i] = (seed / 1073741824 - 1) * (1 - i / rate) ** 3;
    }
    fx.buffer = impulse;
    wet(fx, e.reverb);
  }
  src.start(0, e.reverse ? 0 : from, to - from);
  const result = await ctx.startRendering();
  const first = loop ? Math.round(((repeat - from) * rate) / e.speed) : 0;
  const maxCount = Math.floor(Math.max(0, result.length - first) / 2);
  const count = loop ? Math.min(Math.round(e.cross * rate), maxCount) : 0;
  const tracks = channels(result);
  let peak = 0;
  for (const t of tracks) {
    joinLoop(t, first, count);
    for (let i = 0; i < t.length; i++) {
      t[i] *= Math.min(
        1,
        e.fadeIn ? i / (rate * e.fadeIn) : 1,
        e.fadeOut ? (t.length - 1 - i) / (rate * e.fadeOut) : 1,
      );
      peak = Math.max(peak, Math.abs(t[i]));
    }
  }
  const gain = (e.gain / 100) * (e.normalize && peak ? 0.89125 / peak : 1);
  for (const t of tracks) for (let i = 0; i < t.length; i++) t[i] = Math.min(1, Math.max(-1, t[i] * gain));
  return { buffer: result, loopStart: (first + count) / rate, clipped: peak * gain > 1 };
}
export function bakedRegion(e: AudioEditSpec, loopStart: number, duration: number): LoopRegion {
  return {
    start: loopStart,
    end: duration,
    mode: e.mode === "once" ? "once" : loopStart ? "intro" : "whole",
    cross: 0,
  };
}
