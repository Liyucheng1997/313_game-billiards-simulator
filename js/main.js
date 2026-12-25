/* ============================================================
 * main.js — 主循环、输入、流程与 UI
 *   左键拖动：瞄准（慢移更细）/ 调视角高度      滚轮：远近
 *   右键下拉后松开：按拉杆距离出杆
 *   右键下拉后猛地前推：按鼠标真实速度出杆（像握着杆一样）
 * ============================================================ */

(async () => {
  const $ = (id) => document.getElementById(id);
  const show = (id) => $(id).classList.remove('hidden'), hide = (id) => $(id).classList.add('hidden');

  /* ================= 存档 ================= */
  const KEY = 'billiards313.v3';
  const save = Object.assign({ stars: {}, record: [[0, 0], [0, 0], [0, 0]], best: 0, shots: 0,
    set: {} }, (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })());
  const set = save.set = Object.assign({ quality: 'high', auto: true, cloth: 'green', cue: 'classic', guide: 2, sens: 1, vol: 0.8, slowmo: true, race: 1, diff: 0 }, save.set);
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* 隐私模式下不存 */ } };

  const canvas = $('table');
  let renderer;
  try {
    renderer = new Renderer3D(canvas, { quality: set.quality });
    renderer.table.setCloth(set.cloth); renderer.setCue(set.cue);
    await renderer.init();
  } catch (e) {
    $('loading-text').textContent = '无法启动 3D 画面：请确认浏览器已开启硬件加速（' + e.message + '）';
    throw e;
  }

  const world = new PhysicsWorld();
  world.onSound = (t, i, x, y) => {
    if (rec) rec.snd.push([rec.t, t, i, x, y]);
    if (t === 'ball' && breaking && i > 0.45) { breaking = false; Sound.play('rack', i, x, y); renderer.kick(1.3); return; }
    Sound.play(t, i, x, y);
  };
  Sound.setLocator((x, y) => renderer.hear(x, y));
  Sound.setVolume(set.vol);
  renderer.onTray = () => Sound.play('tray', 0.5);

  /* ================= 状态 ================= */
  let game = null, ai = null, mode = 'ai';          // mode: ai | pvp | free | level
  let scores = [0, 0], stats = null, matchOver = false;
  let level = null, lvState = null, lvTries = 0;    // 闯关

  const aim = { angle: 0, power: 0 };
  let lastPower = 0.34;
  const spin = { a: 0, b: 0 };
  let elev = 0;
  let charging = null;         // null | 'mouse' | 'key'
  let pull = null;             // {y, px, max, hist:[[t,y]…]}
  let dragAim = null, dragBall = null;
  let shotActive = false, breaking = false;
  let placingBall = false, ghost = null;
  let viewMode = 'aim';
  let stroke = null;           // 自动送杆动画
  let follow = null;           // 击球后的随杆 {t, power, angle, …}
  let shotCam = { angle: 0, x: 0, y: 0 };
  let sinceShot = 0, snapCam = 0, breath = 0, timeScale = 1;
  let undo = null, shotInfo = null, shotHuman = true;
  let predict = null, predKey = '', predT = 0;
  const keys = {};

  /* ================= 回放 ================= */
  let rec = null, lastRec = null, replay = null;
  function recStart() { rec = { t: 0, frames: [], snd: [], ids: world.balls.map(b => b.id) }; recFrame(); }
  function recFrame() {
    const f = new Float32Array(world.balls.length * 8);
    world.balls.forEach((b, i) => f.set([b.x, b.y, b.potted && b.sink >= 1 ? -999 : b.z, b.qx, b.qy, b.qz, b.qw, b.sink], i * 8));
    rec.frames.push([rec.t, f]);
  }
  function startReplay(auto = false) {
    if (!lastRec || lastRec.frames.length < 10 || shotActive || stroke) return;
    const R = lastRec, hero = R.hero;
    replay = { R, i: 0, t: 0, s: 0, auto, angle: 0, balls: R.ids.map(id => ({ id, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, sink: 0, potted: false })), pocket: hero ? hero.pocket : null, cut: true };
    renderer.trayInstant = true;
    if (!auto) $('replay-tag').classList.remove('hidden');
  }
  function stopReplay() { replay = null; renderer.trayInstant = false; hide('replay-tag'); }
  function stepReplay(dt) {
    const p = replay, F = p.R.frames, end = F[F.length - 1][0], hero = p.R.hero;
    // 目标球快到袋口时放慢
    const slow = hero && p.t > hero.t - 0.55 && p.t < hero.t + 0.25 ? 0.22 : 0.62;
    p.s += (slow - p.s) * Math.min(1, dt * 6);
    const t0 = p.t; p.t += dt * p.s;
    for (const [t, ty, i, x, y] of p.R.snd) if (t >= t0 && t < p.t && !p.auto) Sound.play(ty, i, x, y);
    if (p.t > (hero ? Math.min(end, hero.t + 1.3) : end)) { if (p.auto) { p.t = 0; p.i = 0; p.cut = true; } else { stopReplay(); return null; } }
    while (p.i < F.length - 2 && F[p.i + 1][0] < p.t) p.i++;
    const A = F[p.i], B = F[Math.min(F.length - 1, p.i + 1)], k = B[0] > A[0] ? Math.min(1, (p.t - A[0]) / (B[0] - A[0])) : 0;
    p.balls.forEach((b, j) => {
      const o = j * 8, a = A[1], c = B[1], g = (n) => a[o + n] + (c[o + n] - a[o + n]) * k;
      b.potted = a[o + 2] < -900 || c[o + 2] < -900; b.sink = b.potted ? 1 : 0; b.x = g(0); b.y = g(1); b.z = b.potted ? 0 : g(2);
      let dot = 0; for (let n = 3; n < 7; n++) dot += a[o + n] * c[o + n]; const s = dot < 0 ? -1 : 1;
      const q = [3, 4, 5, 6].map(n => a[o + n] + (c[o + n] * s - a[o + n]) * k), l = Math.hypot(...q) || 1; [b.qx, b.qy, b.qz, b.qw] = q.map(v => v / l);
    });
    return p;
  }
  function replayCam(p) {
    const V = (x, y, z) => renderer.P(x, y, z), hero = p.R.hero;
    let cam;
    if (hero) {
      const P = TABLE.pockets[hero.pocket], b = p.balls.find(o => o.id === hero.id);
      const bx = b.potted ? P.x : b.x, by = b.potted ? P.y : b.y, side = P.corner ? 0.55 : 0.9;
      const ox = P.ox * Math.cos(side) - P.oy * Math.sin(side), oy = P.ox * Math.sin(side) + P.oy * Math.cos(side);
      cam = { mode: 'free', pos: V(P.x + ox * 420, P.y + oy * 420, 330), tgt: V(P.x * 0.55 + bx * 0.45, P.y * 0.55 + by * 0.45, 0), fov: 38, f0: 2.2, rate: 5 };
    } else {
      const c = p.balls.find(o => o.id === 0), a = p.R.angle;
      cam = { mode: 'free', pos: V(p.R.x - Math.cos(a) * 700 - Math.sin(a) * 260, p.R.y - Math.sin(a) * 700 + Math.cos(a) * 260, 420), tgt: V(c.x, c.y, 0), fov: 40, f0: 3, rate: 3 };
    }
    cam.cut = p.cut; p.cut = false;
    return cam;
  }

  /* ================= 流程 ================= */

  function resetTurn() {
    shotActive = false; charging = null; pull = null; stroke = null; follow = null; aiPhase = null; aiShot = null; undo = null; predict = null; breaking = false;
    lastRec = null; rec = null; timeScale = 1; if (replay) stopReplay();
    spin.a = spin.b = 0; elev = 0; aim.power = 0; dragBall = null;
    updateSpin(); updatePower(0);
  }
  const newStats = () => [0, 1].map(() => ({ shots: 0, pots: 0, balls: 0, fouls: 0, run: 0, best: 0 }));

  function startGame(m, starter = 0, keep = false) {
    mode = m; level = null;
    if (!keep) { scores = [0, 0]; stats = newStats(); matchOver = false; }
    game = new EightBallGame(world, m, starter);
    ai = m === 'ai' ? new BilliardAI(world, game, set.diff) : null;
    resetTurn();
    aim.angle = 0;
    placingBall = game.ballInHand && isHumanTurn(); ghost = null;
    ['menu', 'gameover', 'help', 'levels', 'settings', 'level-end'].forEach(hide);
    document.body.dataset.mode = m;
    updateHUD();
    if (m === 'free') toast('自由练习：俯视时可以直接拖动球摆残局');
    else toast(placingBall ? '开球：在开球线后放好白球' : `${game.playerName(starter)}开球`);
  }

  function startLevel(i, retry = false) {
    mode = 'level';
    if (!retry) lvTries = 0;
    lvTries++;
    level = { ...LEVELS[i], i }; lvState = { left: level.shots, done: [] };
    game = new EightBallGame(world, 'free'); ai = null;
    world.setupLayout(level.cue, level.balls);
    resetTurn();
    placingBall = false; stats = newStats();
    ['menu', 'gameover', 'help', 'levels', 'settings', 'level-end'].forEach(hide);
    document.body.dataset.mode = 'level';
    const g = level.goal, t = world.balls.find(b => b.id === (g.first || g.hit || g.pot[0]));
    aim.angle = Math.atan2(t.y - world.cue.y, t.x - world.cue.x);
    updateHUD();
  }

  const isHumanTurn = () => !!game && !game.over && (mode !== 'ai' || game.current === 0);
  const idle = () => !shotActive && !world.anyMoving && !stroke && !replay;
  const modal = () => document.querySelector('.overlay:not(.hidden)');
  const canAim = () => game && !game.over && isHumanTurn() && idle() && !placingBall && !modal() && !!world.cue && !world.cue.potted;

  /* ================= 出杆 ================= */

  const pullFor = (p) => 16 + p * 270;               // 拉杆力度 → 杆头离球距离 mm
  const powerFromPull = (px) => Math.pow(Math.max(0, Math.min(1, px / (290 / set.sens))), 1.35);
  const powerFromSpeed = (v) => Math.max(0.05, Math.min(1, Math.pow(Math.max(0, v) * set.sens / 5200, 0.85)));

  // 松手出杆：球杆先加速前送，杆头碰到球的瞬间才真正击球
  function beginStroke(s) {
    if (!world.cue || world.cue.potted) return;
    charging = null; pull = null;
    stroke = { t: 0, dur: 0.15 - 0.085 * s.power, from: pullFor(s.power), elev: 0, a: 0, b: 0, ...s };
  }

  function fireShot(s) {
    const cue = world.cue;
    charging = null; pull = null; stroke = null;
    shotHuman = isHumanTurn();
    // 记录这一杆的几何，赛后点评用
    const tr = world.traceAim(cue, s.angle);
    shotInfo = { dist: tr.dist, id: tr.type === 'ball' ? tr.targetBall.id : null, bx: tr.targetBall ? tr.targetBall.x : 0, by: tr.targetBall ? tr.targetBall.y : 0, ax: Math.cos(s.angle), ay: Math.sin(s.angle), power: s.power };
    if (mode === 'free') undo = { st: world.save(), angle: s.angle, a: s.a, b: s.b, elev: s.elev };
    breaking = !!game.breakShot && mode !== 'level' || (mode === 'free' && world.activeBalls().length === 16);
    shotCam = { angle: s.angle, x: cue.x, y: cue.y };
    recStart(); rec.angle = s.angle; rec.x = cue.x; rec.y = cue.y;
    if (rec) rec.snd.push([0, 'strike', s.power, cue.x, cue.y]);
    Sound.play('strike', s.power, cue.x, cue.y);
    renderer.kick(0.25 + s.power * s.power * 1.5);
    world.strike(cue, s.angle, s.power, s.a, s.b, s.elev);
    shotActive = true; sinceShot = 0; predict = null;
    follow = { t: 0, x: cue.x, y: cue.y, angle: s.angle, a: s.a, b: s.b, elev: s.elev, power: s.power };
    lastPower = s.power;
    aim.power = 0; updatePower(0);
    if (shotHuman) { save.shots++; $('speed').textContent = (Phys.speedOf(s.power) / 1000).toFixed(1) + ' m/s'; }
  }

  /* 点评：给难度高的进球一个名字 */
  function praise(ev) {
    const pots = ev.potted.filter(id => id !== 0);
    if (!pots.length || ev.cuePotted) return null;
    if (ev.jumped && ev.firstHit !== null) return '跳球得分！';
    const id = pots[0];
    if (ev.objRails[id] && id === shotInfo.id) return `翻袋！${ev.objRails[id] > 1 ? ev.objRails[id] + ' 库' : ''}`;
    if (ev.cueRailsBefore) return '解球还进了！';
    if (id !== shotInfo.id && !breakJudged) return '传球命中！';
    if (pots.length >= 3) return `一杆 ${pots.length} 球！`;
    const b = world.balls.find(o => o.id === id);
    if (b && b.sinkPocket !== null && id === shotInfo.id) {
      const p = TABLE.pockets[b.sinkPocket], dx = p.x - shotInfo.bx, dy = p.y - shotInfo.by, d = Math.hypot(dx, dy);
      const cut = Math.acos(Math.max(-1, Math.min(1, (dx * shotInfo.ax + dy * shotInfo.ay) / d))) * 180 / Math.PI, total = (shotInfo.dist + d) / 1000;
      if (cut > 55) return `好薄！切角 ${Math.round(cut)}°`;
      if (total > 2.1) return `长台命中，全程 ${total.toFixed(1)} 米`;
      if (cut > 40) return '漂亮的切球';
    }
    return null;
  }

  let breakJudged = false;
  function onShotSettled() {
    shotActive = false; follow = null; timeScale = 1;
    const ev = world.events, me = game.current;
    if (rec) { recFrame(); lastRec = rec; rec = null; attachHero(lastRec, ev); }
    spin.a = spin.b = 0; elev = 0; updateSpin();
    breakJudged = game.breakShot;
    if (mode === 'level') return settleLevel(ev);

    const verdict = game.judge(ev);
    const good = shotHuman && !verdict.foul ? praise(ev) : null;
    // 统计
    if (mode !== 'free' && stats) {
      const s = stats[me], n = ev.potted.length;
      if (!breakJudged) { s.shots++; if (!verdict.foul && !verdict.switchTurn && n) s.pots++; }
      if (verdict.foul) { s.fouls++; s.run = 0; }
      else if (n && !verdict.switchTurn) { s.run += n; s.balls += n; s.best = Math.max(s.best, s.run); if (me === 0 && s.best > save.best) save.best = s.best; } else s.run = 0;
      if (!verdict.foul && !verdict.switchTurn && s.run >= 3) verdict.msg = `${good ? good + ' ' : ''}连进 ${s.run} 球`;
      else if (good) verdict.msg = good + (verdict.msg.includes('确定为') ? '　' + verdict.msg.split('；')[0] : '');
    } else if (good) verdict.msg = good;
    if (verdict.msg) toast(verdict.msg, verdict.foul ? 'bad' : good ? 'good' : '');
    $('btn-replay').classList.toggle('glow', !!good);
    updateHUD(); persist();
    if (verdict.gameOver) return frameOver();

    placingBall = game.ballInHand && isHumanTurn(); ghost = null;
    if (!world.cue || world.cue.potted) game.placeCueSafe();
    if (placingBall) setTimeout(() => { if (placingBall) toast(game.behindLine ? '自由球：放在开球线后' : '自由球：点台面任意位置放白球'); }, 1300);
    if (isHumanTurn() && !placingBall) autoAim();
  }

  function attachHero(R, ev) {
    const ids = ev.potted.filter(i => i !== 0); if (!ids.length) return;
    const id = ids[ids.length - 1], j = R.ids.indexOf(id), b = world.balls.find(o => o.id === id);
    if (!b || b.sinkPocket === null) return;
    const f = R.frames.find(q => q[1][j * 8 + 2] < -1); if (f) R.hero = { id, pocket: b.sinkPocket, t: f[0] };
  }

  /* 轮到玩家时把瞄准方向转向最近的、没被挡住的合法目标球 */
  function autoAim() {
    const cue = world.cue; if (!cue || cue.potted) return;
    let best = null, bd = Infinity;
    for (const b of world.activeBalls()) {
      if (!game.legalTargets(game.current).includes(b.id)) continue;
      const a = Math.atan2(b.y - cue.y, b.x - cue.x), tr = world.traceAim(cue, a);
      const d = Math.hypot(b.x - cue.x, b.y - cue.y) + (tr.targetBall === b ? 0 : 5000);
      if (d < bd) { bd = d; best = a; }
    }
    if (best !== null) aim.angle = best;
  }

  /* ---------- 一局 / 一场结束 ---------- */
  function frameOver() {
    const w = game.winner; scores[w]++;
    matchOver = scores[w] >= set.race || mode === 'free';
    const mine = mode !== 'ai' || w === 0;
    if (mode === 'ai' && matchOver) save.record[set.diff][w === 0 ? 0 : 1]++;
    persist(); updateHUD();
    $('go-title').textContent = mode === 'ai' ? (mine ? (matchOver ? '你赢了' : '拿下这一局') : (matchOver ? '这场输了' : '丢掉一局')) : `${game.playerName(w)}${matchOver ? '获胜' : '拿下这一局'}`;
    $('go-score').textContent = set.race > 1 ? `${scores[0]} : ${scores[1]}` : '';
    $('go-detail').textContent = game.winReason;
    const pct = (s) => s.shots ? Math.round(s.pots / s.shots * 100) + '%' : '无';
    $('go-stats').innerHTML = `<tr><th></th><th>${game.playerName(0)}</th><th>${game.playerName(1)}</th></tr>` +
      [['进攻成功率', pct], ['打进球数', s => s.balls], ['最长连杆', s => s.best], ['犯规', s => s.fouls]].map(([n, f]) => `<tr><td>${n}</td><td>${f(stats[0])}</td><td>${f(stats[1])}</td></tr>`).join('');
    $('btn-rematch').textContent = matchOver ? '再来一场' : '下一局';
    Sound.play(mine ? 'win' : 'lose');
    setTimeout(() => { if (game && game.over) { show('gameover'); startReplay(true); } }, 1100);
  }

  function settleLevel(ev) {
    const r = judgeLevel(level, ev, world, lvState);
    updateHUD();
    if (r.result === 'go') { toast(r.msg); autoAim(); return; }
    const win = r.result === 'win', st = win ? (lvTries === 1 ? 3 : lvTries <= 3 ? 2 : 1) : 0;
    if (win) { save.stars[level.i] = Math.max(save.stars[level.i] || 0, st); persist(); }
    Sound.play(win ? 'win' : 'lose');
    if (!win) { toast(r.msg, 'bad'); const i = level.i; setTimeout(() => { if (mode === 'level' && level && level.i === i && !modal() && idle()) startLevel(i, true); }, 1500); return; }
    $('le-title').textContent = praise(ev) || r.msg;
    $('le-sub').textContent = `${level.name}　第 ${lvTries} 次尝试`;
    [...$('le-stars').children].forEach((s, i) => { s.classList.remove('on'); if (i < st) setTimeout(() => { s.classList.add('on'); Sound.play('star'); }, 350 + i * 230); });
    $('btn-next').classList.toggle('hidden', level.i >= LEVELS.length - 1);
    setTimeout(() => { if (mode === 'level') { show('level-end'); startReplay(true); } }, 650);
  }

  /* ================= AI 回合 ================= */
  let aiPhase = null, aiTimer = 0, aiShot = null, aiFrom = 0, aiPlan = null, aiDur = 0;
  function updateAI(dt) {
    if (!ai || game.over || !idle() || game.current !== 1 || modal()) return;
    if (aiPhase === null) {
      if (game.ballInHand) { const p = ai.placeCueBall(); world.respotCue(p.x, p.y); game.ballInHand = false; }
      aiPhase = 'think'; aiTimer = ai.thinkTime() / 1000; aiPlan = ai.plan(); aiShot = null; setMsg('AI 正在看球'); return;
    }
    aiTimer -= dt;
    if (aiPhase === 'think') {
      if (!aiShot) { const t = performance.now(); while (performance.now() - t < 7) { const r = aiPlan.next(); if (r.done) { aiShot = r.value; break; } } }
      if (aiShot && aiTimer <= 0) { aiPhase = 'aim'; aiDur = aiTimer = 0.95; aiFrom = aim.angle; setMsg(`AI：${aiShot.desc}`); }
    } else if (aiPhase === 'aim') {
      aim.angle = lerpAngle(aiFrom, aiShot.angle, ease(1 - Math.max(0, aiTimer) / aiDur));
      if (aiTimer <= 0) { aiPhase = 'feather'; aiDur = aiTimer = 1.15; }
    } else if (aiPhase === 'feather') {
      if (aiTimer <= 0) { aiPhase = 'draw'; aiDur = aiTimer = 0.42 + aiShot.power * 0.35; }
    } else if (aiPhase === 'draw') {
      const p = aiShot.power * ease(1 - Math.max(0, aiTimer) / aiDur); aim.power = p; updatePower(p);
      if (aiTimer <= 0) { aiPhase = null; beginStroke({ angle: aiShot.angle, power: aiShot.power, a: aiShot.spinA || 0, b: aiShot.spinB || 0, elev: 0 }); }
    }
  }

  /* 制胜球慢动作 */
  function drama() {
    if (!set.slowmo || !shotHuman) return 1;
    let id = null;
    if (mode === 'level') { const g = level.goal; if (!g.pot) return 1; const left = g.pot.filter(i => !lvState.done.includes(i) && !world.events.potted.includes(i)); if (left.length === 1) id = left[0]; }
    else if (mode !== 'free' && game.onlyEightLeft(game.current) && !world.events.potted.includes(8)) id = 8;
    if (id === null) return 1;
    const b = world.balls.find(o => o.id === id); if (!b || b.potted || b.speed < 60) return 1;
    for (const p of TABLE.pockets) {
      const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy);
      if (d < 330 && (dx * b.vx + dy * b.vy) / d / b.speed > 0.93) return 0.28;
    }
    return 1;
  }

  /* ================= 主循环 ================= */
  let lastT = performance.now(), slowN = 0, frameN = 0;
  function loop(now) {
    const raw = (now - lastT) / 1000, dt = Math.min(0.05, raw); lastT = now;
    try { frame(dt); } catch (e) { console.error(e); }
    autoQuality(raw);
    requestAnimationFrame(loop);
  }

  function frame(dt) {
    breath += dt; if (snapCam > 0) snapCam -= dt;
    const st = { world, cue: null, guide: null, ghost: null, predict: null, goal: null, mark: null, behindLine: false, cam: { mode: 'orbit', shift: true } };

    if (replay) {
      const p = stepReplay(dt);
      if (p) { st.world = p; st.cam = replayCam(p); }
      renderer.draw(st, dt); Sound.roll(0); return;
    }
    if (game) {
      holdKeys(dt);
      if (charging === 'key' && canAim()) { aim.power = Math.min(1, aim.power + dt / 1.7); updatePower(aim.power); }
      if (stroke) { stroke.t += dt; if (stroke.t >= stroke.dur) fireShot(stroke); }
      if (shotActive || world.anyMoving) {
        sinceShot += dt;
        const want = drama(); timeScale += (want - timeScale) * Math.min(1, dt * 9);
        world.update(dt * timeScale);
        if (rec) { rec.t += dt * timeScale; recFrame(); }
        if (shotActive && !world.anyMoving) onShotSettled();
      } else if (!stroke) updateAI(dt);

      const cue = world.cue, ok = cue && !cue.potted && !game.over, mine = canAim() || (stroke && isHumanTurn());
      const aiOn = ok && !isHumanTurn() && (aiPhase && aiPhase !== 'think' || stroke);
      if (ok && (mine || aiOn)) {
        let d, s = { angle: aim.angle, a: spin.a, b: spin.b, elev };
        if (stroke) { s = stroke; const k = Math.min(1, stroke.t / stroke.dur); d = stroke.from * (1 - k * k); }
        else if (aiOn) {
          s = { angle: aim.angle, a: aiShot.spinA || 0, b: aiShot.spinB || 0, elev: 0 };
          d = aiPhase === 'feather' ? 18 + (1 - Math.cos((1 - aiTimer / aiDur) * Math.PI * 4)) * 38 : pullFor(aim.power);
        } else if (charging === 'mouse') d = 6 + Math.max(0, pull.px) / (290 / set.sens) * 280;
        else d = pullFor(aim.power) + (aim.power === 0 ? Math.sin(breath * 2) * 4 : 0);
        st.cue = { x: cue.x, y: cue.y, angle: s.angle, pull: Math.min(310, d), a: s.a, b: s.b, elev: s.elev };
      } else if (follow) {
        // 随杆：杆头穿过球的位置继续送出去，停住，再收回
        follow.t += dt; const f = follow, L = 45 + f.power * 130, t = f.t;
        const out = L * (1 - Math.exp(-t * 16)), backT = Math.max(0, t - 0.55);
        if (t < 1.0) st.cue = { x: f.x, y: f.y, angle: f.angle, pull: -out + backT * backT * 2600, a: f.a, b: f.b, elev: f.elev }; else follow = null;
      }
      const predictOn = mode === 'free' && set.guide === 2;
      if (ok && !stroke && set.guide > 0 && (canAim() || aiOn)) {
        st.guide = { angle: aim.angle, full: set.guide === 2 || mode === 'free' };
        if (predictOn && canAim()) st.predict = predicted(dt);
      }
      if (placingBall && !modal()) { st.ghost = ghost; st.behindLine = game.behindLine; }
      if (level && mode === 'level') { st.goal = level.goal.zone || null; const g = level.goal, id = g.hit || g.first; if (id && canAim()) st.mark = world.balls.find(b => b.id === id && !b.potted); }

      const c = st.cam;
      if (game.over) { c.mode = 'orbit'; c.shift = false; }
      else if (!$('menu').classList.contains('hidden')) c.mode = 'orbit';
      else if (placingBall || viewMode === 'top') c.mode = 'top';
      else if (shotActive || world.anyMoving) {
        if (!shotHuman) c.mode = 'side';
        else Object.assign(c, { mode: sinceShot < (shotInfo.power < 0.25 ? 1.0 : 0.62) ? 'hold' : 'shot', angle: shotCam.angle, x: shotCam.x, y: shotCam.y, elev: follow ? follow.elev : 0 });
      } else if (!isHumanTurn()) c.mode = 'side';
      else if (ok) Object.assign(c, { mode: 'aim', angle: stroke ? stroke.angle : aim.angle, x: cue.x, y: cue.y, snap: snapCam > 0, elev: stroke ? stroke.elev : elev, charge: stroke ? 1 : charging ? Math.min(1, 0.25 + aim.power) : 0 });
      else c.mode = 'side';
    }
    // 滚动声
    let sp = 0, sx = 0, sy = 0; for (const b of world.balls) if (!b.potted && b.z === 0) { const v = b.speed; sp += v; sx += b.x * v; sy += b.y * v; }
    Sound.roll(shotActive ? sp : 0, sp ? sx / sp : 0, sp ? sy / sp : 0);
    renderer.draw(st, dt);
  }

  /* 走位预测（练习模式）：用同一套物理提前推演 */
  function predicted(dt) {
    predT -= dt;
    const p = aim.power || lastPower, key = [aim.angle.toFixed(5), p.toFixed(2), spin.a.toFixed(2), spin.b.toFixed(2), elev.toFixed(2), world.cue.x | 0, world.cue.y | 0].join();
    if (key !== predKey && predT <= 0) {
      predKey = key; predT = 0.05;
      const c = [], o = []; let oid = null;
      world.simulate({ angle: aim.angle, power: p, spinA: spin.a, spinB: spin.b, elev }, { dt: Phys.DT, maxT: 7, traceEvery: 12, trace: (w) => {
        const q = w.cue; if (!q.potted) c.push(q.x, q.y);
        if (oid === null) oid = w.events.firstHit;
        if (oid !== null) { const b = w.balls.find(k => k.id === oid); if (!b.potted || b.falling) o.push(b.x, b.y); }
      }, onEnd: (w) => { predict = { cue: c, obj: o, stop: w.cue.potted ? null : { x: w.cue.x, y: w.cue.y } }; } });
    }
    return predict;
  }

  /* 连续掉帧时自动降一档画质 */
  function autoQuality(raw) {
    if (!set.auto || document.hidden || raw > 0.25 || raw <= 0) return;
    frameN++; if (raw > 0.027) slowN++;
    if (frameN >= 150) {
      if (slowN > 95 && renderer.quality !== 'low') { const q = renderer.quality === 'high' ? 'mid' : 'low'; renderer.setQuality(q); set.quality = q; persist(); syncSettings(); toast(`已自动调到${q === 'mid' ? '均衡' : '流畅'}画质`); }
      frameN = slowN = 0;
    }
  }

  /* ================= 输入 ================= */

  function startCharge(y) {
    if (!canAim()) return;
    charging = 'mouse'; pull = { y, px: 0, max: 0, hist: [[performance.now(), y]] };
    aim.power = 0; Sound.unlock();
  }
  function moveCharge(y) {
    const now = performance.now(), h = pull.hist;
    h.push([now, y]); while (h.length > 2 && now - h[0][0] > 60) h.shift();
    pull.px = y - pull.y; pull.max = Math.max(pull.max, pull.px);
    if (pull.px > 0) { aim.power = powerFromPull(pull.px); updatePower(aim.power); return; }
    // 杆头到球了：够快就是真推，太慢只是试杆
    const v = pushSpeed();
    if (pull.max > 22 && v > 420) { const p = powerFromSpeed(v); updatePower(p); fireShot({ angle: aim.angle, power: p, a: spin.a, b: spin.b, elev }); }
    else { pull.y = y; pull.px = 0; pull.max = 0; aim.power = 0; updatePower(0); }
  }
  // 向前推的速度（屏幕像素 / 秒）
  function pushSpeed() { const h = pull.hist, a = h[0], b = h[h.length - 1]; return b[0] - a[0] < 4 ? 0 : (a[1] - b[1]) / (b[0] - a[0]) * 1000; }
  function releaseCharge() {
    if (!charging) return;
    const v = charging === 'mouse' ? pushSpeed() : 0, s = { angle: aim.angle, a: spin.a, b: spin.b, elev };
    const p = v > 900 && pull.max > 22 ? powerFromSpeed(v) : aim.power;
    charging = null; pull = null;
    if (p > 0.015 && canAim()) beginStroke({ ...s, power: p }); else { aim.power = 0; updatePower(0); }
  }
  function cancelCharge() { charging = null; pull = null; aim.power = 0; updatePower(0); }

  function aimAtPointer(e) {
    const cue = world.cue, p = renderer.pick(e.clientX, e.clientY);
    if (p && cue && Math.hypot(p.x - cue.x, p.y - cue.y) > TABLE.R) aim.angle = Math.atan2(p.y - cue.y, p.x - cue.x);
  }
  function validPlacement(x, y) { return world.canPlace(x, y) && !(game.behindLine && x > TABLE.HEAD_X); }

  window.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('mousedown', e => {
    if (replay && !replay.auto) { stopReplay(); return; }
    if (!game || game.over || modal()) return;
    Sound.unlock();
    if (placingBall) {
      if (e.button !== 0) return;
      const p = renderer.pick(e.clientX, e.clientY);
      if (p && validPlacement(p.x, p.y)) {
        world.respotCue(p.x, p.y); game.ballInHand = false; placingBall = false; ghost = null; Sound.play('bed', 0.18, p.x, p.y); autoAim(); updateHUD();
      } else toast('这里放不下', 'bad');
      return;
    }
    if (e.button === 2) { if (charging) return; startCharge(e.clientY); return; }
    if (e.button !== 0) return;
    if (charging === 'mouse') { cancelCharge(); toast('已收杆'); return; }
    if (viewMode === 'top' && mode === 'free' && idle()) {
      const p = renderer.pick(e.clientX, e.clientY), b = p && world.activeBalls().find(o => Math.hypot(o.x - p.x, o.y - p.y) < TABLE.R * 1.25);
      if (b) { dragBall = b; return; }
    }
    dragAim = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (viewMode === 'top' && canAim()) aimAtPointer(e);
  });
  window.addEventListener('mousemove', e => {
    if (!game || game.over) return;
    if (placingBall) { if (e.target !== canvas) return; const p = renderer.pick(e.clientX, e.clientY); ghost = p ? { x: p.x, y: p.y, valid: validPlacement(p.x, p.y) } : null; return; }
    if (charging === 'mouse') { moveCharge(e.clientY); return; }
    if (dragBall) { const p = renderer.pick(e.clientX, e.clientY); if (p && world.canPlace(p.x, p.y, dragBall.id)) { dragBall.x = p.x; dragBall.y = p.y; predKey = ''; } return; }
    if (!dragAim) return;
    const now = performance.now(), dx = e.clientX - dragAim.x, dy = e.clientY - dragAim.y, v = Math.abs(dx) / Math.max(4, now - dragAim.t);
    dragAim = { x: e.clientX, y: e.clientY, t: now };
    if (viewMode === 'top') { if (canAim()) aimAtPointer(e); return; }
    // 慢移精细、快移灵活：微调时一像素约 0.03 度
    const k = e.shiftKey ? 0.00018 : 0.00055 + 0.0030 * Math.min(1, v / 1.1);
    if (canAim()) { aim.angle -= dx * k; snapCam = 0.25; } else if (shotActive) shotCam.angle -= dx * 0.004;
    if (!e.shiftKey) renderer.orbit(dy * 0.0032);
  });
  window.addEventListener('mouseup', e => {
    if (e.button === 0) { dragAim = null; if (dragBall) { dragBall = null; Sound.play('bed', 0.15); } }
    if (charging === 'mouse' && (e.button === 2 || pull.bar)) releaseCharge();
  });
  window.addEventListener('blur', () => { if (charging) cancelCharge(); dragAim = dragBall = null; for (const k in keys) keys[k] = false; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); if (!charging) renderer.zoom(e.deltaY > 0 ? 1.08 : 1 / 1.08); }, { passive: false });
  $('pull').addEventListener('mousedown', e => { if (e.button !== 0) return; startCharge(e.clientY); if (pull) pull.bar = true; e.preventDefault(); });

  // 按住生效的键：瞄准微调、击球点、抬杆
  function holdKeys(dt) {
    if (!canAim() || charging === 'mouse') return;
    const f = keys.Shift ? 0.02 : 0.16;
    if (keys.ArrowLeft) { aim.angle += f * dt; snapCam = 0.2; }
    if (keys.ArrowRight) { aim.angle -= f * dt; snapCam = 0.2; }
    if (keys.ArrowUp) renderer.orbit(0.6 * dt); if (keys.ArrowDown) renderer.orbit(-0.6 * dt);
    const sx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0), sy = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
    if (sx || sy) setSpin(spin.a + sx * dt * 1.3, spin.b + sy * dt * 1.3);
    const el = (keys.KeyE ? 1 : 0) - (keys.KeyQ ? 1 : 0);
    if (el) { elev = Math.max(0, Math.min(1.15, elev + el * dt * 0.7)); updateSpin(); }
  }
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') { if (replay && !replay.auto) stopReplay(); else if (charging) cancelCharge(); else if (!$('settings').classList.contains('hidden')) hide('settings'); else if (!$('help').classList.contains('hidden')) hide('help'); else if (!$('levels').classList.contains('hidden')) { hide('levels'); show('menu'); } else if (game && !game.over && !modal()) openMenu(); else if (game && !$('menu').classList.contains('hidden')) hide('menu'); return; }
    keys[e.code] = true; keys[e.key] = true;
    if (e.repeat || modal()) return;
    if (e.code === 'KeyV') toggleView(); else if (e.code === 'KeyG') toggleGuide();
    else if (e.code === 'KeyR') { if (replay) stopReplay(); else startReplay(); }
    else if (e.code === 'KeyZ') redo(); else if (e.code === 'KeyT' && mode === 'free' && idle()) { world.setupRack(); undo = null; predKey = ''; autoAim(); }
    else if (e.code === 'KeyX') { elev = 0; setSpin(0, 0); }
    else if (e.code === 'Space') { e.preventDefault(); if (replay) { stopReplay(); return; } if (!charging && canAim()) { Sound.unlock(); charging = 'key'; aim.power = 0; } }
    if (e.key.startsWith('Arrow')) e.preventDefault();
  });
  window.addEventListener('keyup', e => { keys[e.code] = false; keys[e.key] = false; if (e.code === 'Space' && charging === 'key') releaseCharge(); });

  /* 重打：练习退回上一杆，闯关重来 */
  function redo() {
    if (!idle()) return;
    if (mode === 'level' && level) { startLevel(level.i, true); return; }
    if (mode !== 'free' || !undo) return;
    world.load(undo.st); world.reset(); aim.angle = undo.angle; elev = undo.elev; setSpin(undo.a, undo.b); undo = null; predKey = ''; toast('已退回上一杆');
  }
  function toggleView() { viewMode = viewMode === 'aim' ? 'top' : 'aim'; $('btn-view').textContent = viewMode === 'aim' ? '俯视' : '杆后'; }
  function toggleGuide() { set.guide = (set.guide + 2) % 3; persist(); syncSettings(); toast(['辅助线：关闭', '辅助线：短线', '辅助线：完整'][set.guide]); }

  /* ---------- 击球点与抬杆 ---------- */
  function setSpin(a, b) { const r = Math.hypot(a, b); if (r > 1) { a /= r; b /= r; } spin.a = a; spin.b = b; updateSpin(); }
  function updateSpin() {
    $('spin-dot').style.left = (50 + spin.a * 38) + '%'; $('spin-dot').style.top = (50 - spin.b * 38) + '%';
    const v = spin.b > 0.15 ? '高杆' : spin.b < -0.15 ? '低杆' : '', h = spin.a > 0.15 ? '右塞' : spin.a < -0.15 ? '左塞' : '';
    const deg = Math.round(elev * 180 / Math.PI);
    $('spin-text').textContent = v + h || '中心'; $('elev-text').textContent = deg + '°';
    $('elev-stick').style.transform = `rotate(${deg}deg)`; $('elev').classList.toggle('on', deg > 2);
  }
  const drag = (el, fn) => el.addEventListener('mousedown', e => {
    if (e.button !== 0) return; fn(e); e.preventDefault(); Sound.unlock();
    const mv = ev => fn(ev), up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
  });
  drag($('spin-ball'), e => { const r = $('spin-ball').getBoundingClientRect(); setSpin((e.clientX - r.left - r.width / 2) / (r.width * 0.38), -(e.clientY - r.top - r.height / 2) / (r.height * 0.38)); });
  $('spin-ball').addEventListener('dblclick', () => setSpin(0, 0));
  drag($('elev'), e => { const r = $('elev').getBoundingClientRect(); elev = Math.max(0, Math.min(1.15, (r.bottom - 14 - e.clientY) / (r.height - 28) * 1.15)); updateSpin(); });
  $('elev').addEventListener('dblclick', () => { elev = 0; updateSpin(); });

  /* ================= HUD ================= */
  function updateHUD() {
    if (!game) return;
    const duel = mode === 'ai' || mode === 'pvp';
    $('board').classList.toggle('hidden', !duel); $('solo').classList.toggle('hidden', duel);
    if (duel) {
      for (const i of [0, 1]) {
        $(`name-${i}`).textContent = mode === 'ai' && i === 1 ? `AI ${AI_LEVELS[set.diff].name}` : game.playerName(i);
        const g = game.groups[i]; $(`group-${i}`).textContent = g ? game.groupName(g).split(' ')[0] : '花色未定';
        $(`panel-${i}`).classList.toggle('active', game.current === i && !game.over);
        const el = $(`tray-${i}`); el.innerHTML = '';
        const ids = g ? [...(g === 'solid' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15]), 8] : [], alive = new Set(world.activeBalls().map(b => b.id));
        for (const id of ids) { const d = document.createElement('i'); d.className = (isStripe(id) ? 'stripe ' : '') + (alive.has(id) ? '' : 'done'); d.style.setProperty('--c', BALL_COLORS[id]); el.appendChild(d); }
      }
      $('score').textContent = `${scores[0]} : ${scores[1]}`; $('race').textContent = set.race > 1 ? `抢 ${set.race}` : '单局';
      setMsg(game.over ? '' : `${game.playerName(game.current)}击球`);
    } else if (mode === 'level') {
      $('solo-title').textContent = `${level.i + 1}. ${level.name}`; $('solo-tip').textContent = level.tip;
      $('solo-side').textContent = level.shots > 1 ? `剩 ${lvState.left} 杆` : level.skill;
    } else { $('solo-title').textContent = '自由练习'; $('solo-tip').textContent = 'Z 退回上一杆，T 重新摆球，俯视（V）时可以拖动任意球'; $('solo-side').textContent = `台面 ${world.activeBalls().length - 1} 球`; }
    $('btn-redo').classList.toggle('hidden', duel);
  }
  const setMsg = (t) => { $('game-msg').textContent = t; };
  let toastTimer = null;
  function toast(t, cls = '') { const el = $('toast'); el.textContent = t; el.className = 'glass show ' + cls; clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2400); }
  function updatePower(p) { $('pull-knob').style.top = $('pull-fill').style.height = (p * 100) + '%'; $('power-pct').textContent = Math.round(p * 100); $('pull').classList.toggle('live', p > 0); }

  /* ================= 菜单 / 设置 ================= */
  function openMenu() { if (replay) stopReplay(); syncMenu(); show('menu'); }
  function syncMenu() {
    $('btn-resume').classList.toggle('hidden', !game || game.over || mode === 'level' && !level);
    const r = save.record[set.diff], n = Object.values(save.stars).reduce((a, b) => a + b, 0);
    $('menu-record').textContent = `对 AI ${AI_LEVELS[set.diff].name}：${r[0]} 胜 ${r[1]} 负　最长连杆 ${save.best}`;
    $('level-stars').textContent = `${n} / ${LEVELS.length * 3} 星`;
    seg('seg-diff', set.diff); seg('seg-race', set.race);
  }
  function seg(id, v) { $(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === String(v))); }
  function bindSeg(id, fn) { $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; fn(b.dataset.v); persist(); syncMenu(); syncSettings(); }); }
  function syncSettings() {
    seg('seg-quality', set.auto && set.quality === 'high' ? 'high' : set.quality); seg('seg-cloth', set.cloth); seg('seg-cue', set.cue); seg('seg-guide', set.guide); seg('seg-slow', set.slowmo ? 1 : 0);
    $('rng-sens').value = set.sens; $('rng-vol').value = set.vol;
  }
  function openLevels() {
    const box = $('level-grid'); box.innerHTML = '';
    LEVELS.forEach((l, i) => {
      const s = save.stars[i] || 0, open = i < 3 || save.stars[i] || save.stars[i - 1] || save.stars[i - 2], b = document.createElement('button');
      b.className = 'lv' + (open ? '' : ' lock'); b.disabled = !open;
      b.innerHTML = `<b>${i + 1}</b><span>${l.name}</span><small>${open ? l.skill : '先过前一关'}</small><em>${'★'.repeat(s)}<u>${'★'.repeat(3 - s)}</u></em>`;
      b.addEventListener('click', () => startLevel(i)); box.appendChild(b);
    });
    hide('menu'); show('levels');
  }

  bindSeg('seg-diff', v => { set.diff = +v; }); bindSeg('seg-race', v => { set.race = +v; });
  bindSeg('seg-quality', v => { set.quality = v; set.auto = v === 'high'; renderer.setQuality(v); });
  bindSeg('seg-cloth', v => { set.cloth = v; renderer.setCloth(v); }); bindSeg('seg-cue', v => { set.cue = v; renderer.setCue(v); });
  bindSeg('seg-guide', v => { set.guide = +v; }); bindSeg('seg-slow', v => { set.slowmo = v === '1'; });
  $('rng-sens').addEventListener('input', e => { set.sens = +e.target.value; persist(); });
  $('rng-vol').addEventListener('input', e => { set.vol = +e.target.value; Sound.setVolume(set.vol); persist(); });
  $('rng-vol').addEventListener('change', () => Sound.play('ball', 0.6));

  const on = (id, f) => $(id).addEventListener('click', () => { Sound.unlock(); f(); $(id).blur(); });
  on('btn-ai', () => startGame('ai')); on('btn-pvp', () => startGame('pvp')); on('btn-free', () => startGame('free')); on('btn-levels', openLevels);
  on('btn-resume', () => hide('menu')); on('btn-menu', openMenu); on('btn-view', toggleView); on('btn-guide', toggleGuide); on('btn-redo', redo); on('btn-replay', () => (replay ? stopReplay() : startReplay()));
  for (const id of ['btn-help', 'btn-help2']) on(id, () => show('help'));
  for (const id of ['btn-set', 'btn-set2']) on(id, () => { syncSettings(); show('settings'); });
  on('btn-close-help', () => hide('help')); on('btn-close-set', () => hide('settings')); on('btn-close-levels', () => { hide('levels'); syncMenu(); show('menu'); });
  on('btn-rematch', () => { stopReplay(); matchOver ? startGame(mode) : startGame(mode, game.winner, true); });
  on('btn-backmenu', () => { stopReplay(); hide('gameover'); openMenu(); });
  on('btn-next', () => { stopReplay(); startLevel(level.i + 1); }); on('btn-again', () => { stopReplay(); startLevel(level.i); }); on('btn-lvmenu', () => { stopReplay(); hide('level-end'); openLevels(); });

  /* ================= 工具 ================= */
  function lerpAngle(a, b, t) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; }
  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  /* ================= 启动 ================= */
  window.addEventListener('resize', () => renderer.resize());
  world.setupRack();
  syncMenu(); syncSettings(); updateSpin();
  $('loading').classList.add('done'); setTimeout(() => $('loading').remove(), 700);
  requestAnimationFrame((t) => { lastT = t; loop(t); });

  // 自动化测试入口
  window.__pool = { world, renderer, aim, spin, save, get game() { return game; }, get replay() { return replay; }, get level() { return level; }, get state() { return { shotActive, stroke, charging, placingBall, aiPhase, timeScale, idle: idle(), canAim: !!canAim(), lastRec, stats, scores }; },
    beginStroke, fireShot, startGame, startLevel, setElev(v) { elev = v; updateSpin(); }, place(x, y) { world.respotCue(x, y); game.ballInHand = false; placingBall = false; autoAim(); } };
})();
