/* ============================================================
 * ai.js — AI 对手
 *   1. 几何枚举（目标球 × 袋口）线路，按切角 / 距离 / 风险粗排
 *   2. 把靠前的线路配上不同力度和高低杆，用真实物理引擎推演，
 *      看球进没进、白球停在哪、下一杆好不好打（走位意识），选期望最高的
 *   3. 没有进攻线路时推演防守和解球：先保证合法，再把白球留在对手难打的地方
 *   4. 出杆时按难度加入瞄准 / 力度误差
 * plan() 是生成器：每推演一杆就让出一次，主循环按帧分片执行，不卡画面
 * ============================================================ */

const AI_LEVELS = [
  { name: '新手', angleErr: 0.0170, powerErr: 0.16, maxCut: 60, thinkMs: [800, 1400], lines: 2, variants: 1 },
  { name: '进阶', angleErr: 0.0052, powerErr: 0.08, maxCut: 72, thinkMs: [800, 1300], lines: 4, variants: 2 },
  { name: '大师', angleErr: 0.0013, powerErr: 0.03, maxCut: 80, thinkMs: [700, 1100], lines: 6, variants: 5 },
];

class BilliardAI {
  constructor(world, game, level) {
    this.world = world;
    this.game = game;
    this.cfg = AI_LEVELS[level];
  }

  /* 路径 a→b 是否被其他球阻挡（走廊宽 2R），忽略 ignore 中的球 */
  pathBlocked(ax, ay, bx, by, ignore) {
    const R = TABLE.R;
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 1) return false;
    const ux = dx / len, uy = dy / len;
    for (const b of this.world.activeBalls()) {
      if (ignore.includes(b.id)) continue;
      const ox = b.x - ax, oy = b.y - ay;
      const proj = ox * ux + oy * uy;
      if (proj < -R || proj > len + R) continue;
      const perp = Math.abs(ox * uy - oy * ux);
      if (perp < 2 * R - 2) return true;
    }
    return false;
  }

  /* 枚举所有可行进攻，返回按分数排序的候选列表 */
  findShots(cueX, cueY) {
    const R = TABLE.R;
    const targets = this.game.legalTargets(this.game.current);
    const shots = [];
    for (const tid of targets) {
      const ball = this.world.balls.find(b => b.id === tid && !b.potted);
      if (!ball) continue;
      for (let pi = 0; pi < TABLE.pockets.length; pi++) {
        const p = TABLE.pockets[pi];
        // 瞄向袋口（喉部中心）
        const pdx = p.ax - ball.x, pdy = p.ay - ball.y;
        const pdist = Math.hypot(pdx, pdy);
        if (pdist < R * 2) continue;
        const pux = pdx / pdist, puy = pdy / pdist;
        // 假想球位置
        const gx = ball.x - pux * 2 * R;
        const gy = ball.y - puy * 2 * R;
        const cdx = gx - cueX, cdy = gy - cueY;
        const cdist = Math.hypot(cdx, cdy);
        if (cdist < R) continue;
        const cux = cdx / cdist, cuy = cdy / cdist;
        // 切角
        const cosCut = cux * pux + cuy * puy;
        const cutDeg = Math.acos(Math.max(-1, Math.min(1, cosCut))) * 180 / Math.PI;
        if (cutDeg > this.cfg.maxCut) continue;
        // 路径检查
        if (this.pathBlocked(cueX, cueY, gx, gy, [0, tid])) continue;
        if (this.pathBlocked(ball.x, ball.y, p.ax, p.ay, [0, tid])) continue;
        // 中袋对入射角更挑剔
        if (!p.corner) {
          const inAng = Math.abs(pux) ; // 中袋在上下边，理想入射沿 y
          if (Math.abs(puy) < 0.45) continue;
        }
        // 评分：距离越短、切角越小越好
        let score =
          1000
          - cutDeg * 9
          - cdist * 0.10
          - pdist * 0.14
          + (p.corner ? 40 : 0)
          + (this.game.onlyEightLeft(this.game.current) && tid === 8 ? 100 : 0);
        // 风险1：目标球线路附近有黑8，可能连带撞进（直接判负）
        if (tid !== 8) {
          const eight = this.world.balls.find(b => b.id === 8 && !b.potted);
          if (eight) {
            const perp = Math.abs((eight.x - ball.x) * puy - (eight.y - ball.y) * pux);
            const along = (eight.x - ball.x) * pux + (eight.y - ball.y) * puy;
            if (along > 0 && along < pdist && perp < 3.2 * R) score -= 320;
          }
        }
        // 风险2：白球碰撞后的分离/跟进方向正对某个袋口 → 洗袋风险
        const tanx = cux - pux * cosCut, tany = cuy - puy * cosCut;
        const tl = Math.hypot(tanx, tany);
        const scatterDirs = tl > 0.1
          ? [[tanx / tl, tany / tl]]          // 有切角：白球沿切线走
          : [[pux, puy]];                     // 直球：白球易跟进目标球方向
        for (const [sx2, sy2] of scatterDirs) {
          for (const q of TABLE.pockets) {
            const qdx = q.x - gx, qdy = q.y - gy;
            const qd = Math.hypot(qdx, qdy);
            if (qd > 950) continue;
            const cosQ = (qdx * sx2 + qdy * sy2) / qd;
            if (cosQ > 0.985) score -= 160;
          }
        }
        // 力度估算：需要目标球滚行 pdist，白球滚行 cdist 后仍有足够动能
        const need = Math.sqrt(2 * Phys.MU_ROLL * Phys.G * (pdist + 250));
        const vGhost = need / Math.max(0.25, cosCut);        // 切角损耗补偿
        const vCue = Math.sqrt(vGhost * vGhost + 2 * Phys.MU_SLIDE * Phys.G * 0.25 * cdist);
        const power = Math.max(0.14, Phys.powerOf(vCue * 1.35 + 420));
        shots.push({
          angle: Math.atan2(cuy, cux),
          power, score, cutDeg, target: tid, pocket: pi,
          cueDist: cdist, ballDist: pdist,
        });
      }
    }
    shots.sort((a, b) => b.score - a.score);
    return shots;
  }

  /* 开球 */
  breakShot(cue) {
    // 瞄准球堆顶球，微小偏移让球堆炸开更自然
    const ang = Math.atan2(TABLE.H / 2 - cue.y, TABLE.FOOT_X - cue.x);
    return { angle: ang + (Math.random() - 0.5) * 0.01, power: 1.0, spinA: 0, spinB: -0.1 };
  }

  /* 自由球摆位：采样若干位置选进攻分最高的 */
  placeCueBall() {
    let best = { x: TABLE.HEAD_X, y: TABLE.H / 2, score: -Infinity };
    const restrictLine = this.game.behindLine;
    for (let i = 0; i < 60; i++) {
      const x = restrictLine
        ? TABLE.R * 2 + Math.random() * (TABLE.HEAD_X - TABLE.R * 4)
        : TABLE.R * 2 + Math.random() * (TABLE.W - TABLE.R * 4);
      const y = TABLE.R * 2 + Math.random() * (TABLE.H - TABLE.R * 4);
      if (!this.world.canPlace(x, y)) continue;
      const shots = this.findShots(x, y);
      const s = shots.length ? shots[0].score : -500;
      if (s > best.score) best = { x, y, score: s };
    }
    return best;
  }

  /* 推演一杆并打分 */
  evaluate(shot) {
    const g = this.game, me = g.current, legal = g.legalTargets(me);
    return this.world.simulate(shot, { onEnd: (w, ev) => {
      if (ev.firstHit === null || !legal.includes(ev.firstHit)) return -900;
      let s = 0;
      const own = ev.potted.filter(id => legal.includes(id)), eight = ev.potted.includes(8);
      if (eight && !legal.includes(8)) return -6000;
      if (ev.cuePotted) return eight ? -6000 : -850;
      if (eight) return 6000;
      if (ev.ballOff.length) return -800;
      if (!own.length) {
        if (!ev.potted.length && !ev.railAfterContact) return -700;
        // 没进球：看给对手留下多好的机会
        g.current = 1 - me;
        const opp = this.findShots(w.cue.x, w.cue.y);
        g.current = me;
        return -(opp.length ? 120 + Math.max(0, opp[0].score) * 0.35 : 0);
      }
      s += 900 + own.length * 40;
      // 走位：停球后下一杆的最佳线路评分
      const next = this.findShots(w.cue.x, w.cue.y);
      s += next.length ? Math.max(-100, next[0].score) * 0.55 + Math.min(3, next.length) * 15 : -260;
      const c = w.cue, edge = Math.min(c.x, TABLE.W - c.x, c.y, TABLE.H - c.y);
      if (edge < TABLE.R * 1.5) s -= 60;                // 贴库不好发力
      return s;
    } });
  }

  /* 决策一杆（生成器）。结果 {angle, power, spinA, spinB, elev, desc} */
  *plan() {
    const cue = this.world.cue, C = this.cfg;
    if (this.game.breakShot) return { ...this.breakShot(cue), desc: '开球' };
    const shots = this.findShots(cue.x, cue.y).slice(0, C.lines);
    let best = null, bestS = -Infinity;
    const V = [[1, 0], [1.25, -0.35], [1.35, 0.45], [1.7, -0.6], [0.85, 0.15]].slice(0, C.variants);
    for (const s of shots) {
      for (const [pk, sb] of V) {
        // 投掷效应会让几何瞄准略偏：在附近试几个微调角，取能进球的那段的中点
        const base = { power: Math.min(0.9, s.power * pk), spinA: 0, spinB: s.cutDeg < 12 && sb === 0 ? -0.2 : sb };
        const step = Math.min(0.006, 9 / s.cueDist) * 0.5, ok = [];
        for (const k of C.variants > 1 ? [0, -1, 1, -2, 2] : [0]) {
          const v = this.evaluate({ ...base, angle: s.angle + k * step });
          yield;
          if (v > 600) ok.push([k, v]);
          else if (v > bestS) { bestS = v; best = { ...base, angle: s.angle + k * step, target: s.target, pot: false }; }
          if (k === 1 && ok.length === 3) break;
        }
        if (ok.length) {
          const mid = ok.reduce((q, o) => q + o[0], 0) / ok.length, val = ok.reduce((q, o) => q + o[1], 0) / ok.length;
          const sc = val - (3 - Math.min(3, ok.length)) * (C.angleErr > 0.003 ? 90 : 40);     // 容错越小越冒险
          if (sc > bestS) { bestS = sc; best = { ...base, angle: s.angle + mid * step, target: s.target, pot: true }; }
        }
      }
    }
    if (best && best.pot) return this.finish(best, `瞄准 ${best.target} 号球`);

    // 防守 / 解球：朝各目标球附近和一圈方向撒点推演
    const legal = this.game.legalTargets(this.game.current), cand = [];
    for (const id of legal) {
      const b = this.world.balls.find(o => o.id === id); const a = Math.atan2(b.y - cue.y, b.x - cue.x), d = Math.hypot(b.x - cue.x, b.y - cue.y);
      for (const f of [-0.8, -0.4, 0.05, 0.4, 0.8]) cand.push(a + Math.asin(Math.min(0.99, 2 * TABLE.R * f / d)));
    }
    const ring = C.angleErr > 0.01 ? 24 : 72;
    for (let i = 0; i < ring; i++) cand.push(i / ring * Math.PI * 2 + 0.011);
    for (const angle of cand) for (const power of C.angleErr > 0.01 ? [0.34] : [0.22, 0.38]) {
      const sh = { angle, power, spinA: 0, spinB: 0 }, v = this.evaluate(sh);
      yield;
      if (v > bestS) { bestS = v; best = sh; }
    }
    const kick = !legal.some(id => { const b = this.world.balls.find(o => o.id === id); return !this.pathBlocked(cue.x, cue.y, b.x, b.y, [0, id]); });
    return this.finish(best || { angle: Math.random() * 6.28, power: 0.4, spinA: 0, spinB: 0 }, bestS > 600 ? '冒险一搏' : kick ? '解球' : '防守');
  }

  finish(s, desc) {
    return { angle: s.angle + gauss() * this.cfg.angleErr, power: Math.max(0.08, Math.min(1, s.power * (1 + gauss() * this.cfg.powerErr))),
             spinA: s.spinA, spinB: s.spinB, elev: 0, desc };
  }

  /* 一次性算完（测试用） */
  decide() { const it = this.plan(); let r; do { r = it.next(); } while (!r.done); return r.value; }

  thinkTime() {
    const [a, b] = this.cfg.thinkMs;
    return a + Math.random() * (b - a);
  }
}

function gauss() {
  let s = 0;
  for (let i = 0; i < 4; i++) s += Math.random();
  return (s - 2) / 1.0;
}
