/* ============================================================
 * sound.js — WebAudio 实时合成（无外部资源）
 *   每种碰撞按「激励噪声 + 若干共振模态」合成，响度、亮度随碰撞速度变化；
 *   按画面左右和远近摆位，再送进一段房间混响，所以远处的球听起来真的远
 * ============================================================ */

const Sound = (() => {
  let ctx = null, master, room, noise, brown, rollG, rollF, rollP;
  let volume = 0.8, voices = 0;
  let locate = null;               // (x, y) → {pan, dist}
  const last = {};

  function ac() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.002; comp.release.value = 0.16;
      master = ctx.createGain(); master.gain.value = volume;
      master.connect(comp).connect(ctx.destination);
      // 房间混响：木地板 + 软包家具的小厅，约 0.9 秒
      const sr = ctx.sampleRate, n = (sr * 0.95) | 0, ir = ctx.createBuffer(2, n, sr);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c); let lp = 0;
        for (let i = 0; i < n; i++) { const t = i / sr, k = 0.75 - 0.6 * Math.min(1, t / 0.5); lp += ((Math.random() * 2 - 1) - lp) * k; d[i] = lp * Math.exp(-t * 7.2) * (t < 0.008 ? 0 : 1); }
        for (const [t, g] of [[0.011, 0.5], [0.017, 0.42], [0.026, 0.34], [0.037, 0.22]]) d[((t + c * 0.0013) * sr) | 0] += g;
      }
      const cv = ctx.createConvolver(); cv.buffer = ir;
      room = ctx.createGain(); room.gain.value = 0.5; room.connect(cv).connect(master);
      noise = ctx.createBuffer(1, sr, sr); { const d = noise.getChannelData(0); for (let i = 0; i < sr; i++) d[i] = Math.random() * 2 - 1; }
      brown = ctx.createBuffer(1, sr * 2, sr); { const d = brown.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = b * 3.5; } for (let i = 0; i < 2000; i++) { const f = i / 2000; d[i] = d[i] * f + d[d.length - 2000 + i] * (1 - f); } }
      // 滚动声（常驻，音量随球速）
      const src = ctx.createBufferSource(); src.buffer = brown; src.loop = true;
      rollF = ctx.createBiquadFilter(); rollF.type = 'bandpass'; rollF.frequency.value = 320; rollF.Q.value = 0.5;
      rollG = ctx.createGain(); rollG.gain.value = 0; rollP = ctx.createStereoPanner();
      src.connect(rollF).connect(rollG).connect(rollP).connect(master); src.start();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function out(x, y, wet = 0.35) {
    const at = x !== undefined && locate ? locate(x, y) : { pan: 0, dist: 1 };
    const g = ctx.createGain(), p = ctx.createStereoPanner();
    g.gain.value = 1 / (0.55 + at.dist * 0.42); p.pan.value = at.pan * 0.8;
    g.connect(p); p.connect(master);
    const s = ctx.createGain(); s.gain.value = wet * (0.6 + at.dist * 0.18); p.connect(s); s.connect(room);
    return g;
  }
  function burst(dst, t, { f = 2000, q = 1, type = 'bandpass', g = 0.5, d = 0.02, a = 0.0004 }) {
    const s = ctx.createBufferSource(); s.buffer = noise;
    const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const e = ctx.createGain(); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + a); e.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    s.connect(fl).connect(e).connect(dst); s.start(t, Math.random() * 0.9); s.stop(t + d + 0.02);
  }
  function mode(dst, t, f, g, d, f2 = 0) {
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    const e = ctx.createGain(); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + 0.0006); e.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(e).connect(dst); o.start(t); o.stop(t + d + 0.02);
  }

  const S = {
    // 酚醛树脂球相撞：极短的硬脆声，越快越亮
    ball(v, x, y) {
      const t = ctx.currentTime, o = out(x, y, 0.42), g = Math.pow(v, 0.72), j = 0.97 + Math.random() * 0.06;
      burst(o, t, { f: 3200 + v * 3600, q: 0.7, g: g * 1.25, d: 0.006 + v * 0.006 });
      for (const [f, a, d] of [[2280, 0.50, 0.020], [3920, 0.42, 0.013], [6150, 0.28 * (0.3 + v), 0.009], [8700, 0.18 * v, 0.006]]) mode(o, t, f * j, g * a, d);
      if (v > 0.25) mode(o, t, 210, v * 0.30, 0.05, 130);
    },
    // 开球：一整堆球炸开
    rack(v, x, y) {
      for (let i = 0; i < 9; i++) setTimeout(() => S.ball(v * (0.9 - i * 0.085), x, y), i * 9 + Math.random() * 7);
      const o = out(x, y, 0.6), t = ctx.currentTime; mode(o, t, 95, v * 0.9, 0.22, 48); burst(o, t, { type: 'lowpass', f: 700, g: v * 0.7, d: 0.10 });
    },
    // 库边：橡胶的闷响 + 台身木头的一点回应
    cushion(v, x, y) {
      const t = ctx.currentTime, o = out(x, y, 0.30), g = Math.pow(v, 0.85);
      mode(o, t, 118, g * 0.95, 0.10, 62); mode(o, t, 236, g * 0.28, 0.05); burst(o, t, { type: 'lowpass', f: 420 + v * 900, q: 0.4, g: g * 0.75, d: 0.045 });
    },
    // 皮头击球：干燥的“哒”，带杆身的木质共鸣
    strike(v, x, y) {
      const t = ctx.currentTime, o = out(x, y, 0.28), g = 0.22 + v * 0.95;
      burst(o, t, { f: 1250 + v * 1500, q: 0.9, g: g * 1.0, d: 0.014 }); mode(o, t, 640, g * 0.42, 0.034); mode(o, t, 1180, g * 0.30, 0.020); mode(o, t, 190, g * 0.40, 0.055, 120); mode(o, t, 2700, g * 0.18, 0.012);
    },
    miss() { const t = ctx.currentTime, o = out(); burst(o, t, { f: 900, g: 0.12, d: 0.03 }); },
    // 落袋：撞皮垫 → 掉进袋底 → 顺着球道滚走
    pocket(v, x, y) {
      const t = ctx.currentTime, o = out(x, y, 0.5);
      burst(o, t, { type: 'lowpass', f: 900, g: 0.45 * v + 0.1, d: 0.05 });
      mode(o, t + 0.10, 150, 0.75, 0.13, 72); burst(o, t + 0.10, { type: 'lowpass', f: 650, g: 0.55, d: 0.07 }); mode(o, t + 0.105, 410, 0.20, 0.05); mode(o, t + 0.19, 130, 0.28, 0.09, 80);
      const s = ctx.createBufferSource(); s.buffer = brown; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 260; f.Q.value = 0.8;
      const e = ctx.createGain(); e.gain.setValueAtTime(0.0001, t + 0.24); e.gain.exponentialRampToValueAtTime(0.30, t + 0.34); e.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
      s.connect(f).connect(e).connect(o); s.start(t + 0.2); s.stop(t + 1.15);
    },
    leather(v, x, y) { const t = ctx.currentTime, o = out(x, y, 0.3); mode(o, t, 140, v * 0.7, 0.08, 80); burst(o, t, { type: 'lowpass', f: 700, g: v * 0.6, d: 0.04 }); },
    bed(v, x, y) { const t = ctx.currentTime, o = out(x, y, 0.4); mode(o, t, 165, v * 0.9, 0.09, 90); burst(o, t, { type: 'lowpass', f: 1100, g: v * 0.6, d: 0.03 }); mode(o, t, 2280, v * 0.10, 0.012); },
    floor(v, x, y) { let d = 0.30, k = 1; for (let i = 0, at = 280; i < 5; i++) { const kk = k; setTimeout(() => { const t = ctx.currentTime, o = out(x, y, 0.7); mode(o, t, 240, 0.7 * kk, 0.08, 150); mode(o, t, 780, 0.25 * kk, 0.03); burst(o, t, { f: 1600, g: 0.35 * kk, d: 0.02 }); }, at); at += d * 1000; d *= 0.68; k *= 0.62; } },
    tray(v) { const t = ctx.currentTime, o = out(TABLE.W / 2 + 300, -200, 0.3); burst(o, t, { f: 3000, q: 0.8, g: 0.22, d: 0.006 }); mode(o, t, 2280, 0.12, 0.014); mode(o, t, 300, 0.10, 0.04); },
    // 过关 / 获胜：颤音琴和弦
    win() { const t = ctx.currentTime, o = out(undefined, undefined, 0.8); [392, 493.9, 587.3, 784].forEach((f, i) => { mode(o, t + i * 0.09, f, 0.20, 1.3); mode(o, t + i * 0.09, f * 4, 0.035, 0.35); }); },
    lose() { const t = ctx.currentTime, o = out(undefined, undefined, 0.8); [311, 233].forEach((f, i) => mode(o, t + i * 0.16, f, 0.16, 0.8)); },
    star() { const t = ctx.currentTime, o = out(undefined, undefined, 0.7); mode(o, t, 1046, 0.12, 0.5); mode(o, t, 2093, 0.05, 0.3); },
  };
  const GAP = { ball: 7, cushion: 35, pocket: 60, leather: 60, bed: 40 };

  function play(type, v = 0.5, x, y) {
    try {
      ac();
      if (!S[type] || volume <= 0) return;
      const now = performance.now(), q = last[type] || { t: 0, v: 0 };
      if (GAP[type] && now - q.t < GAP[type] && v < q.v * 1.6) return;
      last[type] = { t: now, v };
      if (voices > 26) return;
      voices++; setTimeout(() => voices--, 90);
      S[type](Math.max(0.02, Math.min(1, v)), x, y);
    } catch (e) { /* 音频不可用时静默 */ }
  }

  /* 每帧喂入正在滚动的球：总速度（mm/s）与重心位置 */
  function roll(speed, x, y) {
    if (!ctx) return;
    const v = Math.min(1, speed / 5200), at = locate && speed > 0 ? locate(x, y) : { pan: 0, dist: 2 };
    rollG.gain.setTargetAtTime(v > 0.002 ? 0.30 * Math.pow(v, 0.8) / (0.6 + at.dist * 0.4) : 0, ctx.currentTime, 0.05);
    rollF.frequency.setTargetAtTime(210 + v * 620, ctx.currentTime, 0.05);
    rollP.pan.setTargetAtTime(at.pan * 0.6, ctx.currentTime, 0.05);
  }

  return { play, roll, unlock: ac, setVolume(v) { volume = v; if (master) master.gain.value = v; }, setLocator(f) { locate = f; } };
})();
