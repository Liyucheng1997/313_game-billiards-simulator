/* ============================================================
 * levels.js — 技巧闯关：每关一个残局，练一种杆法
 *   goal.pot   要打进的球号        goal.order 必须按顺序进
 *   goal.hit   只要求首先碰到它    goal.first 首先必须碰到它
 *   goal.zone  白球最后要停进圈里  goal.kick / bank / combo / jump / curve 指定打法
 * ============================================================ */

const LEVELS = [
  { name: '直球', skill: '瞄准入门', tip: '白球、1 号球、袋口在一条直线上，对正中心轻轻推过去。',
    cue: [1300, 480], balls: [[1, 1907, 862]], shots: 1, goal: { pot: [1] } },
  { name: '中袋直球', skill: '控制力度', tip: '中袋吃角度也吃力度，太大力会弹出来。',
    cue: [1270, 260], balls: [[2, 1270, 800]], shots: 1, goal: { pot: [2] } },
  { name: '三十度切球', skill: '切球', tip: '让白圈（白球碰撞时的位置）落在目标球背对袋口的一侧。',
    cue: [1157, 832], balls: [[3, 2100, 950]], shots: 1, goal: { pot: [3] } },
  { name: '薄球', skill: '大角度切球', tip: '薄球分到的力很小，要比平时多用点力。',
    cue: [1275, 628], balls: [[4, 2200, 640]], shots: 1, goal: { pot: [4] } },
  { name: '定杆', skill: '中低杆', tip: '击球点放在中心略偏下，白球撞完就停。白球要停进金圈。',
    cue: [1000, 400], balls: [[5, 1611, 740]], shots: 1, goal: { pot: [5], zone: { x: 1562, y: 713, r: 95 } } },
  { name: '跟进', skill: '高杆', tip: '击球点往上，白球撞完会继续向前跟。',
    cue: [900, 500], balls: [[6, 1354, 709]], shots: 1, goal: { pot: [6], zone: { x: 1700, y: 868, r: 150 } } },
  { name: '拉杆', skill: '低杆', tip: '击球点放到最下面，出杆要干脆，白球会往回缩。',
    cue: [1500, 620], balls: [[7, 1883, 856]], shots: 1, goal: { pot: [7], zone: { x: 1400, y: 558, r: 175 } } },
  { name: '回到台中', skill: '走位', tip: '进球后让白球吃库弹回台面中央，力度比杆法更重要。',
    cue: [1700, 800], balls: [[1, 2250, 1100]], shots: 1, goal: { pot: [1], zone: { x: 1270, y: 635, r: 210 } } },
  { name: '贴库球', skill: '贴库', tip: '同时碰到球和库边，球就会沿着库边滚进底袋。',
    cue: [1250, 900], balls: [[3, 1800, 1240.8]], shots: 1, goal: { pot: [3] } },
  { name: '翻袋', skill: '借库进球', tip: '直接的线路被挡住了，让 2 号球先撞对面库边再进袋。',
    cue: [1500, 560], balls: [[2, 1560, 900], [10, 1445, 1090], [11, 1800, 1000]], shots: 1, goal: { pot: [2], bank: true } },
  { name: '传球', skill: '组合球', tip: '先打 1 号，让它把黑 8 顶进去。瞄 1 号时想象它要撞向黑 8 的哪一侧。',
    cue: [1500, 480], balls: [[1, 2110, 930], [8, 2215, 1012]], shots: 1, goal: { pot: [8], first: 1 } },
  { name: '解球', skill: '一库解球', tip: '去路被堵死了。让白球先吃一库，绕过去碰到 1 号就算过关。',
    cue: [500, 635], balls: [[8, 780, 635], [10, 780, 694], [11, 780, 576], [1, 1950, 700]], shots: 1, goal: { hit: 1, kick: true } },
  { name: '弧线球', skill: '抬杆加塞', tip: '按 E 抬高球杆，击球点打到最左或最右，白球会画弧线绕过 8 号。抬 30° 左右、中等力度最容易控制。',
    cue: [560, 635], balls: [[8, 1180, 635], [1, 1960, 635]], shots: 1, goal: { hit: 1, curve: true } },
  { name: '跳球', skill: '抬杆扎跳', tip: '按 E 把杆抬到 40° 左右，用力向下扎，白球会从 10 号球头上飞过去。',
    cue: [900, 500], balls: [[10, 1250, 657], [1, 2430, 1185]], shots: 1, goal: { hit: 1, jump: true } },
  { name: '三球连进', skill: '连续走位', tip: '三杆三球，不限顺序。出杆前先想好下一颗打谁。',
    cue: [900, 640], balls: [[1, 1500, 950], [2, 1950, 420], [3, 2250, 960]], shots: 3, goal: { pot: [1, 2, 3] } },
  { name: '黑八绝杀', skill: '残局', tip: '先清两颗全色球，最后打黑 8。一共五杆，黑 8 提前进袋就失败。',
    cue: [700, 500], balls: [[1, 1300, 1020], [5, 2020, 300], [8, 1750, 800], [11, 1600, 420], [13, 2200, 900]], shots: 5, goal: { pot: [1, 5, 8], order: 'eightLast' } },
];

/* 判一杆。state = {left:剩余杆数, done:已进的目标球}，返回 {result:'win'|'fail'|'go', msg} */
function judgeLevel(lv, ev, world, state) {
  const g = lv.goal, F = (msg) => ({ result: 'fail', msg });
  state.left--;
  if (ev.cuePotted) return F(ev.cueOffTable ? '白球飞出台面' : '白球落袋');
  if (ev.ballOff.length) return F('目标球飞出台面');
  const curveOK = () => ev.cueRailsBefore === 0 && !ev.jumped;
  if (g.hit) {
    if (ev.firstHit !== g.hit) return F(ev.firstHit === null ? '没有碰到目标球' : `先碰到了 ${ev.firstHit} 号球`);
    if (g.kick && !ev.cueRailsBefore) return F('要先吃一库');
    if (g.jump && !ev.jumped) return F('白球没有跳起来');
    if (g.curve && !curveOK()) return F('要用弧线绕过去，不能吃库或跳起');
    return { result: 'win', msg: '漂亮' };
  }
  if (g.first && ev.firstHit !== g.first) return F(`要先碰到 ${g.first} 号球`);
  for (const id of ev.potted) {
    if (!g.pot.includes(id)) { if (id === 8) return F('黑 8 提前进袋'); continue; }
    if (g.order === 'eightLast' && id === 8 && g.pot.some(o => o !== 8 && !state.done.includes(o) && !ev.potted.includes(o))) return F('黑 8 提前进袋');
    if (g.bank && !ev.objRails[id]) return F('要先碰一库再进袋');
    state.done.push(id);
  }
  const all = g.pot.every(id => state.done.includes(id));
  if (all && g.zone) {
    const c = world.cue, d = Math.hypot(c.x - g.zone.x, c.y - g.zone.y);
    if (d > g.zone.r) return F(`球进了，但白球离金圈还差 ${Math.round((d - g.zone.r) / 10)} 厘米`);
  }
  if (all) return { result: 'win', msg: '过关' };
  if (state.left <= 0) return F('杆数用完了');
  return { result: 'go', msg: `还剩 ${state.left} 杆` };
}
