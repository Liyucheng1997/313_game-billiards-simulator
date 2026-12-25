/* ============================================================
 * gfx/room3d.js — 球房
 *   -Z 墙：酒柜 + 大理石吧台 + 高脚凳        +X 墙：落地窗夜景 + 窗帘
 *   +Z 墙：拉扣沙发 + 茶几 + 落地灯 + 挂画   -X 墙：球杆架 + 记分牌 + 挂画
 * ============================================================ */

class RoomModel {
  constructor(lib, table) {
    this.lib = lib; this.T = table;
    this.W = 12; this.D = 9; this.H = 3.3; this.FY = -0.80;
    this.group = new THREE.Group();
    this.lights = [];
    let s = 20261; this.rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    this.materials();
    this.shell();
    this.bar();
    this.windows();
    this.lounge();
    this.cueWall();
    this.plants();
  }

  add(geo, mat, x = 0, y = 0, z = 0, { ry = 0, rx = 0, rz = 0, cast = false, recv = true, parent = this.group } = {}) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = cast; m.receiveShadow = recv;
    parent.add(m); return m;
  }
  light(color, power, dist, x, y, z) {
    const l = new THREE.PointLight(color, power, dist, 1.9); l.position.set(x, y, z);
    this.group.add(l); this.lights.push(l); return l;
  }

  materials() {
    const L = this.lib, St = (o) => new THREE.MeshStandardMaterial(o), Ph = (o) => new THREE.MeshPhysicalMaterial(o);
    const nv = (a) => new THREE.Vector2(a, a);
    this.mFloor = St({ map: tiled(L.floor, 5.2, 3.9), normalMap: tiled(L.floorN, 5.2, 3.9), normalScale: nv(0.35), roughness: 0.40, envMapIntensity: 0.75 });
    this.mWall = St({ color: 0x2c4a4e, normalMap: tiled(L.plasterN, 3, 1), normalScale: nv(0.35), roughness: 0.88, envMapIntensity: 0.55 });
    this.mPanel = Ph({ map: tiled(L.oakDark, 1.3, 1.3), normalMap: tiled(L.woodN, 1.3, 1.3), normalScale: nv(0.15), color: 0xffe2cc, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.35, envMapIntensity: 0.8 });
    this.mPanelV = this.mPanel.clone(); this.mPanelV.map = tiled(L.oakDark, 1.2, 1.2, Math.PI / 2); this.mPanelV.normalMap = tiled(L.woodN, 1.2, 1.2, Math.PI / 2);
    this.mTrim = Ph({ map: tiled(L.oakDark, 0.8, 5), color: 0xe8c8b0, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.3, envMapIntensity: 0.8 });
    this.mCeil = St({ color: 0x3a3631, roughness: 0.95, envMapIntensity: 0.35 });
    this.mBrass = this.T.brassPlain;
    this.mBlack = St({ color: 0x100f0f, metalness: 0.7, roughness: 0.42 });
    this.mLeather = Ph({ color: 0x5a2415, roughness: 0.42, normalMap: tiled(L.leatherN, 3, 3), normalScale: nv(0.5), clearcoat: 0.18, clearcoatRoughness: 0.4, envMapIntensity: 0.9 });
    this.mMarble = Ph({ map: tiled(L.marble, 1.2, 1.2), roughness: 0.16, clearcoat: 0.5, envMapIntensity: 1 });
    this.mGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.0, 0.95) });
    this.mGlowSoft = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 0.86, 0.38) });
    this.mShade = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.55, 1.02, 0.55), side: THREE.DoubleSide });
  }

  /* 墙体截面沿房间一圈放样：踢脚线、护墙板线条、顶角线 */
  shell() {
    const { W, D, H, FY } = this;
    const fl = new THREE.PlaneGeometry(W, D); fl.rotateX(-Math.PI / 2);
    this.add(fl, this.mFloor, 0, FY, 0);

    // 地毯
    const rug = this.lib.canvas(2048, 1450, (g, w, h) => {
      g.fillStyle = '#3a1519'; g.fillRect(0, 0, w, h);
      const border = (i, c, l) => { g.strokeStyle = c; g.lineWidth = l; g.strokeRect(i, i, w - 2 * i, h - 2 * i); };
      border(34, '#a5814a', 10); border(58, '#5c1d20', 26); border(84, '#a5814a', 4);
      border(168, '#a5814a', 5); border(186, '#1b2a2c', 20); border(206, '#a5814a', 4);
      const flower = (x, y, r, c1, c2) => { for (let k = 0; k < 8; k++) { g.save(); g.translate(x, y); g.rotate(k * Math.PI / 4); g.fillStyle = k % 2 ? c1 : c2; g.beginPath(); g.ellipse(0, -r * 0.6, r * 0.2, r * 0.44, 0, 0, 7); g.fill(); g.restore(); } g.fillStyle = '#c49a5a'; g.beginPath(); g.arc(x, y, r * 0.18, 0, 7); g.fill(); };
      const n = 22, m2 = 15;
      for (let i = 0; i <= n; i++) for (const y of [126, h - 126]) flower(126 + (w - 252) * i / n, y, 34, '#8c6a3c', '#6d2a2a');
      for (let i = 1; i < m2; i++) for (const x of [126, w - 126]) flower(x, 126 + (h - 252) * i / m2, 34, '#8c6a3c', '#6d2a2a');
      g.save(); g.beginPath(); g.rect(210, 210, w - 420, h - 420); g.clip();
      for (let y = 0; y < 14; y++) for (let x = 0; x < 22; x++) { const cx = 210 + x * 84 + (y % 2) * 42, cy = 226 + y * 84; g.strokeStyle = '#63302b'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, cy - 42); g.lineTo(cx + 42, cy); g.lineTo(cx, cy + 42); g.lineTo(cx - 42, cy); g.closePath(); g.stroke(); flower(cx, cy, 15, '#7d5434', '#5d2325'); }
      g.restore();
    });
    const rm = new THREE.MeshPhysicalMaterial({ map: rug, normalMap: tiled(this.lib.pileN, 22, 16), roughness: 1, sheen: 0.6, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x5a3a34), envMapIntensity: 0.4 });
    this.add(Geo.box(5.0, 0.014, 3.5, 0.006), rm, 0, FY + 0.007, 0);
    const top = new THREE.PlaneGeometry(4.98, 3.48); top.rotateX(-Math.PI / 2);
    this.add(top, rm, 0, FY + 0.0145, 0);

    // 四面墙
    const walls = [[W, 0, -D / 2, 0], [W, 0, D / 2, Math.PI], [D, W / 2, 0, -Math.PI / 2], [D, -W / 2, 0, Math.PI / 2]];
    const pf = [[-24, 0], [-22, 6], [-14, 9], [-6, 8], [0, 13], [7, 14], [15, 9], [20, 0]].map(a => [a[0] / 1000, a[1] / 1000]);
    walls.forEach(([len, x, z, ry], wi) => {
      const g = new THREE.Group(); g.position.set(x, FY, z); g.rotation.y = ry; this.group.add(g);
      const win = wi === 2;                       // +X 墙开窗，不做护墙板
      const o = { parent: g };
      if (!win) {
        const wp = new THREE.PlaneGeometry(len, H); { const uv = wp.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 3.3, uv.getY(i)); }
        this.add(wp, this.mWall, 0, H / 2, 0, o);
        this.add(new THREE.BoxGeometry(len, 1.02, 0.02), this.mPanelV, 0, 0.51, 0.01, o);
        const n = Math.round(len / 0.86), pw = len / n;
        const fg = Geo.frame(pw - 0.22, 0.62, pf);
        const inner = new THREE.PlaneGeometry(pw - 0.22, 0.62);
        for (let i = 0; i < n; i++) { const px = -len / 2 + pw * (i + 0.5); this.add(fg, this.mTrim, px, 0.55, 0.021, o); this.add(inner, this.mPanel, px, 0.55, 0.0215, o); }
        // 上墙细线框
        const thin = Geo.frame(1.9, 1.55, [[-12, 0], [-9, 7], [0, 9], [9, 7], [12, 0]].map(a => [a[0] / 1000, a[1] / 1000]));
        if (wi === 1 || wi === 3) { const k = Math.floor(len / 2.2); for (let i = 0; i < k; i++) this.add(thin, this.mWall, (i - (k - 1) / 2) * 2.2, 2.02, 0.001, o); }
      }
      const line = (prof, mat) => { const p = [{ x: -len / 2, z: 0, nx: 0, nz: 1 }, { x: len / 2, z: 0, nx: 0, nz: 1 }]; this.add(Geo.loft(p, prof.map(a => [a[0] / 1000, a[1] / 1000]), { flip: true }), mat, 0, 0, 0, o); };
      line([[0, 150], [16, 146], [22, 136], [24, 120], [30, 112], [30, 0]], this.mTrim);
      if (!win) line([[0, 1072], [30, 1070], [44, 1062], [46, 1050], [34, 1040], [26, 1024], [24, 1006], [20, 996]], this.mTrim);
      line([[116, 3300], [116, 3190], [112, 3160], [100, 3140], [58, 3108], [30, 3064], [20, 3040], [14, 3022], [0, 3020]], this.mTrim);
    });

    // 天花：藻井大梁 + 灯槽
    const cy = FY + H; this.ceilY = cy - 0.02;
    const ceil = new THREE.PlaneGeometry(W, D); ceil.rotateX(Math.PI / 2);
    this.add(ceil, this.mCeil, 0, cy, 0);
    for (const x of [-4, -2, 0, 2, 4]) if (x) this.add(Geo.box(0.17, 0.20, D, 0.012), this.mTrim, x, cy - 0.10, 0);
    for (const z of [-2.25, 2.25]) this.add(Geo.box(W, 0.17, 0.17, 0.012), this.mTrim, 0, cy - 0.085, z);
    const can = new THREE.CylinderGeometry(0.055, 0.055, 0.02, 20), lens = new THREE.CircleGeometry(0.042, 20); lens.rotateX(Math.PI / 2);
    for (const x of [-5, -3, 3, 5]) for (const z of [-3.3, 3.3]) { this.add(can, this.mBrass, x, cy - 0.008, z); this.add(lens, this.mGlow, x, cy - 0.0185, z); }
  }

  /* ---------- 酒柜与吧台 ---------- */
  bar() {
    const { FY, D } = this, z = -D / 2, g = new THREE.Group(); g.position.set(0, FY, z); this.group.add(g);
    const o = { parent: g };
    const BW = 4.4, bays = 4, bw = BW / bays;
    // 背板（发光层板之间的深色木背板）
    const back = this.lib.canvas(512, 512, (c, w, h) => { for (let i = 0; i < 4; i++) { const y0 = i * h / 4, gr = c.createLinearGradient(0, y0, 0, y0 + h / 4); gr.addColorStop(0, '#ffb765'); gr.addColorStop(0.35, '#9a5a26'); gr.addColorStop(1, '#2c1409'); c.fillStyle = gr; c.fillRect(0, y0, w, h / 4); } });
    const bm = new THREE.MeshBasicMaterial({ map: back, color: 0xb9a89a });
    this.add(new THREE.PlaneGeometry(BW, 1.6), bm, 0, 1.92, 0.05, o);
    this.add(Geo.box(BW + 0.24, 1.06, 0.42, 0.01), this.mPanel, 0, 0.53, 0.21, o);
    this.add(Geo.box(BW + 0.30, 0.04, 0.48, 0.008), this.mMarble, 0, 1.08, 0.23, o);
    this.add(Geo.box(BW + 0.34, 0.22, 0.42, 0.012), this.mTrim, 0, 2.83, 0.2, o);
    this.add(Geo.box(BW + 0.42, 0.05, 0.47, 0.012), this.mTrim, 0, 2.96, 0.22, o);
    for (let i = 0; i <= bays; i++) this.add(Geo.box(0.09, 1.66, 0.32, 0.01), this.mTrim, -BW / 2 + i * bw, 1.92, 0.17, o);
    const shelfY = [1.10, 1.50, 1.90, 2.30];
    for (const y of shelfY.slice(1)) { this.add(Geo.box(BW, 0.026, 0.27, 0.004), this.mTrim, 0, y, 0.17, o); this.add(new THREE.BoxGeometry(BW - 0.1, 0.006, 0.008), this.mGlow, 0, y - 0.017, 0.07, o); }
    this.add(new THREE.BoxGeometry(BW - 0.1, 0.006, 0.008), this.mGlow, 0, 2.715, 0.07, o);
    // 柜门线框
    const df = Geo.frame(bw - 0.26, 0.74, [[-14, 0], [-10, 8], [0, 11], [10, 8], [14, 0]].map(a => [a[0] / 1000, a[1] / 1000]));
    for (let i = 0; i < bays; i++) this.add(df, this.mTrim, -BW / 2 + bw * (i + 0.5), 0.55, 0.422, o);

    // 酒瓶：四种瓶型 × 实例化
    const shapes = [
      [[0, 0], [0.036, 0], [0.038, 0.006], [0.038, 0.175], [0.034, 0.2], [0.017, 0.232], [0.0145, 0.245], [0.0145, 0.292], [0.0165, 0.294], [0.0165, 0.306], [0, 0.307]],
      [[0, 0], [0.043, 0], [0.046, 0.008], [0.046, 0.13], [0.040, 0.162], [0.018, 0.182], [0.0155, 0.2], [0.0155, 0.226], [0.021, 0.228], [0.021, 0.254], [0, 0.256]],
      [[0, 0], [0.034, 0], [0.038, 0.01], [0.046, 0.09], [0.047, 0.115], [0.038, 0.15], [0.016, 0.182], [0.0145, 0.25], [0.0175, 0.252], [0.0175, 0.268], [0, 0.27]],
      [[0, 0], [0.030, 0], [0.032, 0.006], [0.032, 0.24], [0.029, 0.262], [0.0135, 0.29], [0.0135, 0.34], [0.0155, 0.342], [0.0155, 0.352], [0, 0.353]],
    ].map(p => new THREE.LatheGeometry(p.map(a => new THREE.Vector2(a[0], a[1])), 28));
    const tint = [0x7a3508, 0xa85a12, 0x10381c, 0x2c0d08, 0xb98a3a, 0x0e2a3c, 0x66200c, 0xc7b48c, 0x1c4a26, 0x8c4a10];
    const lab = this.lib.canvas(512, 256, (c, w, h) => {
      c.fillStyle = '#efe6d0'; c.fillRect(0, 0, w, h); c.strokeStyle = '#8a6a34'; c.lineWidth = 6; c.strokeRect(12, 12, w - 24, h - 24);
      c.fillStyle = '#2b1a10'; c.textAlign = 'center'; c.font = '700 60px Georgia'; c.fillText('RESERVE', w / 2, 110); c.font = 'italic 34px Georgia'; c.fillText('Aged 12 Years', w / 2, 170); c.fillRect(w * 0.3, 196, w * 0.4, 5);
    });
    const labM = new THREE.MeshStandardMaterial({ map: lab, roughness: 0.8 });
    const labG = new THREE.CylinderGeometry(1, 1, 0.075, 20, 1, true, -0.95, 1.9);
    const list = shapes.map(() => []), labels = [];
    const R = this.rnd, bodyR = [0.0384, 0.0464, 0.0464, 0.0324];
    for (const y of shelfY) for (let i = 0; i < bays; i++) {
      let x = -BW / 2 + i * bw + 0.11, k = (R() * 4) | 0;
      while (x < -BW / 2 + (i + 1) * bw - 0.10) {
        if (R() < 0.28) k = (R() * 4) | 0;
        if (R() < 0.9) { const s = 0.95 + R() * 0.08, zz = 0.18 + (R() - 0.5) * 0.05; list[k].push([x, y + 0.013, zz, s, tint[(R() * tint.length) | 0]]); if (R() < 0.8) labels.push([x, y + 0.013 + 0.075 * s, zz, bodyR[k] * s * 1.012]); }
        x += 0.098 + R() * 0.03;
      }
    }
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), C = new THREE.Color();
    list.forEach((a, k) => {
      const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.6 });
      const im = new THREE.InstancedMesh(shapes[k], mat, a.length);
      a.forEach(([x, y, zz, s, c], i) => { im.setMatrixAt(i, M.compose(new THREE.Vector3(x, y, zz), Q, new THREE.Vector3(s, s, s))); im.setColorAt(i, C.set(c)); });
      g.add(im);
    });
    const li = new THREE.InstancedMesh(labG, labM, labels.length);
    labels.forEach(([x, y, zz, r], i) => li.setMatrixAt(i, M.compose(new THREE.Vector3(x, y, zz), Q, new THREE.Vector3(r, 1, r))));
    g.add(li);

    // 吧台
    const bz = 1.28, BL = 3.7;
    this.add(Geo.box(BL, 1.04, 0.42, 0.012), this.mPanelV, 0, 0.52, bz, o);
    this.add(Geo.box(BL + 0.16, 0.05, 0.62, 0.014, 4), this.mMarble, 0, 1.07, bz + 0.02, o);
    this.add(new THREE.BoxGeometry(BL - 0.04, 0.012, 0.012), this.mGlow, 0, 1.035, bz + 0.235, o);
    const bf = Geo.frame(0.62, 0.62, pfScale([[-24, 0], [-20, 8], [-8, 9], [0, 14], [10, 14], [20, 0]]));
    for (let i = 0; i < 5; i++) this.add(bf, this.mTrim, (i - 2) * 0.72, 0.55, bz + 0.211, o);
    const rail = new THREE.CylinderGeometry(0.018, 0.018, BL - 0.1, 16); rail.rotateZ(Math.PI / 2);
    this.add(rail, this.mBrass, 0, 0.19, bz + 0.33, o);
    for (const x of [-1.6, -0.55, 0.55, 1.6]) this.add(new THREE.CylinderGeometry(0.01, 0.01, 0.13, 10).rotateX(Math.PI / 2), this.mBrass, x, 0.19, bz + 0.27, o);
    // 高脚凳
    const seat = Geo.turned([[0.075, 0.0001], [0.073, 0.12], [0.062, 0.168], [0.040, 0.182], [0.016, 0.176], [0.0, 0.158], [-0.004, 0.0001]], 40, null, 1.4);
    const stem = Geo.turned([[0.72, 0.028], [0.05, 0.022], [0.035, 0.06], [0.016, 0.19], [0.0, 0.205]], 36);
    const hoop = new THREE.TorusGeometry(0.15, 0.009, 10, 40); hoop.rotateX(Math.PI / 2);
    const spoke = new THREE.CylinderGeometry(0.006, 0.006, 0.3, 8); spoke.rotateZ(Math.PI / 2);
    for (const x of [-1.35, -0.45, 0.45, 1.35]) {
      const s = new THREE.Group(); s.position.set(x + (R() - 0.5) * 0.12, 0, bz + 0.72); s.rotation.y = R() * 3; g.add(s);
      this.add(seat, this.mLeather, 0, 0.72, 0, { parent: s, cast: true }); this.add(stem, this.mBrass, 0, 0, 0, { parent: s, cast: true });
      this.add(hoop, this.mBrass, 0, 0.30, 0, { parent: s }); this.add(spoke, this.mBrass, 0, 0.30, 0, { parent: s });
    }
    // 吧台上的玻璃杯和小台灯
    const glass = new THREE.LatheGeometry([[0, 0.004], [0.031, 0.004], [0.034, 0.0], [0.038, 0.09], [0.036, 0.09], [0.032, 0.012], [0, 0.011]].map(a => new THREE.Vector2(a[0], a[1])), 28);
    const gm = new THREE.MeshPhysicalMaterial({ color: 0xdfe9ea, roughness: 0.03, transparent: true, opacity: 0.28, envMapIntensity: 2, side: THREE.DoubleSide, depthWrite: false });
    const whisky = new THREE.CylinderGeometry(0.0335, 0.0318, 0.03, 24);
    const wm = new THREE.MeshPhysicalMaterial({ color: 0xb05a10, roughness: 0.05, emissive: 0x5a2404, emissiveIntensity: 0.5 });
    for (const [x, zz, f] of [[-0.95, 0.08, 1], [-0.82, 0.13, 0], [0.2, 0.1, 1], [1.05, 0.05, 0], [1.15, 0.13, 1]]) { this.add(glass, gm, x, 1.095, bz + zz, o); if (f) this.add(whisky, wm, x, 1.122, bz + zz, o); }
    for (const x of [-1.62, 1.62]) this.tableLamp(g, x, 1.095, bz, 0.8);
    this.light(0xffa858, 9, 7, 0, FY + 1.9, z + 0.75);
    this.light(0xffb870, 5, 6, 0, FY + 1.75, z + 2.1);

    // 霓虹招牌
    const neon = this.lib.canvas(1024, 512, (c, w, h) => {
      c.clearRect(0, 0, w, h); c.lineCap = 'round'; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const [bl, lw, a] of [[46, 16, 0.55], [16, 12, 0.9], [0, 6, 1]]) {
        c.shadowBlur = bl; c.shadowColor = '#ff7a2a'; c.strokeStyle = bl ? `rgba(255,120,40,${a})` : '#fff1dc'; c.lineWidth = lw;
        c.font = 'italic 700 190px Georgia'; c.strokeText('Eight', w / 2 - 70, h / 2);
        c.beginPath(); c.arc(w * 0.80, h / 2, 88, 0, 7); c.stroke(); c.font = '700 110px Arial'; c.strokeText('8', w * 0.80, h / 2 + 6);
      }
    });
    this.neon = this.add(new THREE.PlaneGeometry(1.24, 0.62), new THREE.MeshBasicMaterial({ map: neon, transparent: true, color: new THREE.Color(2.4, 2.1, 1.9), depthWrite: false }), 3.55, 2.15, 0.06, o);
    this.light(0xff7a35, 2.6, 5, 3.55, FY + 2.1, z + 0.5);
    // 左侧对称位置：挂画
    this.picture(g, -3.55, 2.05, 0.03, 1.15, 0.86, 'chart');
  }

  tableLamp(g, x, y, z, s = 1) {
    const l = new THREE.Group(); l.position.set(x, y, z); l.scale.setScalar(s); g.add(l);
    const o = { parent: l };
    this.add(Geo.turned([[0.24, 0.006], [0.10, 0.008], [0.08, 0.022], [0.055, 0.026], [0.03, 0.014], [0.016, 0.05], [0.0, 0.058]], 32), this.mBrass, 0, 0, 0, o);
    this.add(new THREE.CylinderGeometry(0.062, 0.105, 0.15, 36, 1, true), this.mShade, 0, 0.29, 0, o);
    for (const [r, yy] of [[0.063, 0.365], [0.106, 0.215]]) this.add(new THREE.TorusGeometry(r, 0.0022, 6, 40).rotateX(Math.PI / 2), this.mBrass, 0, yy, 0, o);
  }

  picture(g, x, y, z, w, h, kind) {
    const t = this.lib.canvas(1024, Math.round(1024 * h / w), (c, W, H) => {
      const R = this.rnd;
      if (kind === 'balls') {
        c.fillStyle = '#ddd0b6'; c.fillRect(0, 0, W, H);
        const r = H * 0.105; let n = 0; const ids = [1, 10, 3, 12, 8, 5, 14, 7, 9, 2];
        for (let row = 0; row < 4; row++) for (let i = 0; i <= row; i++) { const cx = W / 2 + (i - row / 2) * r * 2.04, cy = H * 0.24 + row * r * 1.77, id = ids[n++]; c.fillStyle = isStripe(id) ? '#f3ecdc' : BALL_COLORS[id]; c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fill(); if (isStripe(id)) { c.save(); c.clip(); c.fillStyle = BALL_COLORS[id]; c.fillRect(cx - r, cy - r * 0.55, r * 2, r * 1.1); c.restore(); } c.fillStyle = '#f3ecdc'; c.beginPath(); c.arc(cx, cy, r * 0.42, 0, 7); c.fill(); c.fillStyle = '#111'; c.font = `700 ${r * 0.52}px Arial`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(id, cx, cy + 2); }
        c.fillStyle = '#2b1a10'; c.font = `600 ${H * 0.075}px "STZhongsong","SimSun",serif`; c.textAlign = 'center'; c.fillText('一 杆 清 台', W / 2, H * 0.89);
      } else if (kind === 'chart') {
        c.fillStyle = '#0f3b2a'; c.fillRect(0, 0, W, H); c.strokeStyle = '#d9c79a'; c.lineWidth = 6; const x0 = W * 0.12, y0 = H * 0.2, w2 = W * 0.76, h2 = H * 0.5; c.strokeRect(x0, y0, w2, h2);
        c.fillStyle = '#d9c79a'; for (const px of [0, 0.5, 1]) for (const py of [0, 1]) { c.beginPath(); c.arc(x0 + px * w2, y0 + py * h2, 15, 0, 7); c.fill(); }
        c.lineWidth = 4; c.setLineDash([16, 12]); c.beginPath(); c.moveTo(x0 + w2 * 0.2, y0 + h2 * 0.75); c.lineTo(x0 + w2 * 0.55, y0); c.lineTo(x0 + w2 * 0.86, y0 + h2 * 0.8); c.stroke(); c.setLineDash([]);
        for (const [a, b, col] of [[0.2, 0.75, '#f7f2e6'], [0.86, 0.8, '#141414'], [0.7, 0.3, '#d92b2b']]) { c.fillStyle = col; c.beginPath(); c.arc(x0 + w2 * a, y0 + h2 * b, 20, 0, 7); c.fill(); }
        c.fillStyle = '#e8dcb8'; c.textAlign = 'center'; c.font = `600 ${H * 0.085}px "STZhongsong","SimSun",serif`; c.fillText('颗 星 公 式', W / 2, H * 0.87);
      } else {                                  // 抽象山水
        const gr = c.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#c9b48c'); gr.addColorStop(1, '#8a6a42'); c.fillStyle = gr; c.fillRect(0, 0, W, H);
        c.fillStyle = 'rgba(170,50,25,.85)'; c.beginPath(); c.arc(W * 0.7, H * 0.28, H * 0.1, 0, 7); c.fill();
        for (let k = 0; k < 6; k++) { c.fillStyle = `rgba(${22 + k * 3},${34 + k * 2},${38},${0.26 + k * 0.12})`; c.beginPath(); c.moveTo(0, H); let y = H * (0.42 + k * 0.09); for (let i = 0; i <= 60; i++) { y += (R() - 0.5) * H * 0.045; c.lineTo(W * i / 60, y - Math.sin(i * 0.12 + k * 1.7) * H * 0.07); } c.lineTo(W, H); c.fill(); }
      }
    });
    const p = new THREE.Group(); p.position.set(x, y, z); g.add(p);
    const o = { parent: p };
    this.add(Geo.frame(w, h, pfScale([[-4, 6], [2, 14], [10, 16], [18, 26], [32, 30], [44, 24], [52, 10], [52, 0]])), this.mTrim, 0, 0, 0, o);
    this.add(Geo.frame(w, h, pfScale([[-8, 7], [-3, 11], [3, 13]])), this.mBrass, 0, 0, 0.001, o);
    this.add(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, envMapIntensity: 0.5 }), 0, 0, 0.006, o);
    // 画框灯
    const tube = new THREE.CylinderGeometry(0.014, 0.014, w * 0.5, 14); tube.rotateZ(Math.PI / 2);
    this.add(tube, this.mBrass, 0, h / 2 + 0.13, 0.13, o);
    this.add(new THREE.BoxGeometry(w * 0.46, 0.004, 0.012), this.mGlow, 0, h / 2 + 0.116, 0.126, o);
    this.add(new THREE.CylinderGeometry(0.005, 0.005, 0.14, 8).rotateX(Math.PI / 2 - 0.35), this.mBrass, 0, h / 2 + 0.105, 0.065, o);
    // 灯在画面上的光晕
    this.add(new THREE.PlaneGeometry(w * 2.0, h * 2.0), this.halo(), 0, h * 0.42, 0.034, o);
  }

  halo() {
    if (!this._halo) {
      const t = this.lib.canvas(256, 256, (c, w, h) => { const g = c.createRadialGradient(w / 2, h * 0.5, 4, w / 2, h * 0.5, h * 0.49); g.addColorStop(0, 'rgba(255,190,110,.55)'); g.addColorStop(0.4, 'rgba(255,170,90,.16)'); g.addColorStop(1, 'rgba(255,160,80,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); });
      this._halo = new THREE.MeshBasicMaterial({ map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: 0x8a7a6a });
    }
    return this._halo;
  }

  /* ---------- 落地窗与夜景 ---------- */
  windows() {
    const { FY, W, D } = this, g = new THREE.Group(); g.position.set(W / 2, FY, 0); g.rotation.y = -Math.PI / 2; this.group.add(g);
    const o = { parent: g }, R = this.rnd;
    const city = this.lib.canvas(2048, 1024, (c, w, h) => {
      const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#060b1c'); gr.addColorStop(0.55, '#16234a'); gr.addColorStop(0.75, '#3b3352'); gr.addColorStop(1, '#5a3b34'); c.fillStyle = gr; c.fillRect(0, 0, w, h);
      for (let k = 0; k < 3; k++) {
        let x = -30;
        while (x < w) {
          const bw = 50 + R() * 120, bh = h * (0.22 + R() * 0.34 + (2 - k) * 0.08) * (R() < 0.12 ? 1.4 : 1), y = h - bh;
          c.fillStyle = ['#0f1730', '#0a1022', '#060a16'][k]; c.fillRect(x, y, bw, bh);
          for (let yy = y + 10; yy < h; yy += 13) for (let xx = x + 7; xx < x + bw - 8; xx += 11) if (R() < 0.34) { const q = R(); c.fillStyle = q < 0.62 ? `rgba(255,${190 + R() * 40},${110 + R() * 50},${0.35 + R() * 0.6})` : q < 0.86 ? `rgba(200,225,255,${0.3 + R() * 0.5})` : 'rgba(255,120,80,.6)'; c.fillRect(xx, yy, 5.5, 6.5); }
          if (R() < 0.3) { c.fillStyle = 'rgba(255,60,50,.95)'; c.beginPath(); c.arc(x + bw / 2, y - 5, 3.5, 0, 7); c.fill(); }
          x += bw + R() * 26;
        }
      }
      c.filter = 'blur(2px)'; c.globalAlpha = 0.6; c.drawImage(c.canvas, 0, 0); c.filter = 'none'; c.globalAlpha = 1;
      for (let i = 0; i < 90; i++) { const x = R() * w, y = h * (0.62 + R() * 0.36), r = 6 + R() * 20; c.fillStyle = `rgba(255,${150 + R() * 80},${70 + R() * 90},${0.06 + R() * 0.14})`; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
    });
    const cityM = new THREE.MeshBasicMaterial({ map: city, color: new THREE.Color(1.25, 1.2, 1.25) });
    this.add(new THREE.PlaneGeometry(13, 6.0), cityM, 0, 2.0, -1.9, o);
    // 墙垛与窗框
    const WH = 2.62, y0 = 0.32, cw = 2.0;
    const wm = this.mWall;
    this.add(new THREE.BoxGeometry(D, 3.3 - y0 - WH, 0.24), wm, 0, (3.3 + y0 + WH) / 2, -0.12, o);
    this.add(new THREE.BoxGeometry(D, y0, 0.24), this.mPanel, 0, y0 / 2, -0.12, o);
    this.add(Geo.box(D, 0.04, 0.34, 0.01), this.mTrim, 0, y0 + 0.02, -0.06, o);
    const cs = [-2.85, 0, 2.85], edges = [-D / 2, ...cs.flatMap(c => [c - cw / 2, c + cw / 2]), D / 2];
    for (let i = 0; i < edges.length; i += 2) this.add(new THREE.BoxGeometry(edges[i + 1] - edges[i], WH, 0.24), wm, (edges[i] + edges[i + 1]) / 2, y0 + WH / 2, -0.12, o);
    const fr = Geo.frame(cw, WH, pfScale([[-50, -60], [-50, 0], [-44, 8], [10, 8], [22, 14], [60, 14], [66, 0]]));
    const gm = new THREE.MeshBasicMaterial({ color: 0x10161f, transparent: true, opacity: 0.18, depthWrite: false });
    for (const c of cs) {
      this.add(fr, this.mTrim, c, y0 + WH / 2, 0, o);
      for (const x of [-cw / 6, cw / 6]) this.add(Geo.box(0.035, WH, 0.05, 0.006), this.mTrim, c + x, y0 + WH / 2, -0.03, o);
      for (const y of [0.62, 1.95]) this.add(Geo.box(cw, 0.032, 0.05, 0.006), this.mTrim, c, y0 + y, -0.03, o);
      this.add(new THREE.PlaneGeometry(cw, WH), gm, c, y0 + WH / 2, -0.04, o);
    }
    // 窗帘：褶皱曲面
    const cm = new THREE.MeshPhysicalMaterial({ color: 0x4a1a1c, roughness: 0.95, sheen: 0.8, sheenRoughness: 0.4, sheenColor: new THREE.Color(0x8a3a34), side: THREE.DoubleSide, envMapIntensity: 0.5, normalMap: tiled(this.lib.clothN, 4, 8) });
    const curtain = (w, seed) => {
      const nx = 110, ny = 24, geo = new THREE.PlaneGeometry(w, 2.98, nx, ny), p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), v = (y + 1.49) / 2.98; const tie = Math.exp(-Math.pow((v - 0.36) / 0.16, 2)) * 0.42; const f = x / w; p.setX(i, x * (1 - tie) + Math.sign(seed) * tie * w * 0.32); p.setZ(i, Math.sin(f * 48 + seed + v * 0.6) * 0.045 * (1 - tie * 0.8) + Math.sin(f * 21 + seed * 2) * 0.02); }
      geo.computeVertexNormals(); return geo;
    };
    const cA = curtain(0.62, 1.3), cB = curtain(0.62, -2.1), rodG = new THREE.CylinderGeometry(0.016, 0.016, D - 0.4, 16); rodG.rotateZ(Math.PI / 2);
    for (const x of [-4.05, -1.42, 1.42]) this.add(cB, cm, x + (x === -4.05 ? 0.02 : 0), 1.52, 0.13, o);
    for (const x of [4.05]) this.add(cA, cm, x, 1.52, 0.13, o);
    this.add(rodG, this.mBrass, 0, 3.03, 0.13, o);
    this.light(0x7f9fe8, 6, 8, W / 2 - 0.7, FY + 2.0, 0);
  }

  /* ---------- 沙发区 ---------- */
  sofa(w) {
    const g = new THREE.Group(), m = this.mLeather, o = { parent: g, cast: true };
    this.add(Geo.box(w - 0.1, 0.20, 0.80, 0.03, 4), m, 0, 0.24, 0, o);
    const n = Math.round((w - 0.5) / 0.68), cw = (w - 0.46) / n;
    for (let i = 0; i < n; i++) this.add(Geo.box(cw - 0.012, 0.16, 0.66, 0.055, 6), m, -(w - 0.46) / 2 + cw * (i + 0.5), 0.40, 0.06, o);
    // 拉扣靠背：细分面 + 扣点内陷
    const bw = w - 0.1, bh = 0.50, nx = 160, ny = 40, geo = new THREE.PlaneGeometry(bw, bh, nx, ny), p = geo.attributes.position;
    const sx = 0.155, sy = 0.15;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i); let z = 0.10 * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(y / (bh / 2)), 5)));
      const a = (x / sx + y / sy), b = (x / sx - y / sy);
      const crease = Math.min(Math.abs(a - 2 * Math.round(a / 2)), Math.abs(b - 2 * Math.round(b / 2)));
      z -= 0.030 * Math.exp(-crease * 6); p.setZ(i, z);
    }
    geo.computeVertexNormals();
    this.add(geo, m, 0, 0.66, -0.30, { parent: g });
    this.add(Geo.box(bw, bh, 0.12, 0.04, 4), m, 0, 0.66, -0.34, o);
    const btn = new THREE.SphereGeometry(0.0115, 12, 8), pts = [];
    for (let j = -2; j <= 2; j++) for (let i = -40; i <= 40; i++) { if ((i + j) & 1) continue; const x = i * sx, y = j * sy; if (Math.abs(x) < bw / 2 - 0.05 && Math.abs(y) < bh / 2 - 0.05) pts.push([x, y]); }
    const im = new THREE.InstancedMesh(btn, m, pts.length), M = new THREE.Matrix4();
    pts.forEach(([x, y], i) => im.setMatrixAt(i, M.makeTranslation(x, 0.66 + y, -0.222))); g.add(im);
    // 卷边扶手与靠背顶
    const roll = new THREE.CapsuleGeometry(0.095, 0.66, 8, 28); roll.rotateX(Math.PI / 2);
    for (const s of [-1, 1]) { this.add(roll, m, s * (w / 2 - 0.10), 0.62, 0.02, o); this.add(Geo.box(0.15, 0.48, 0.82, 0.03, 4), m, s * (w / 2 - 0.11), 0.38, 0.0, o);
      this.add(new THREE.CircleGeometry(0.05, 24), this.mBrass, s * (w / 2 - 0.10), 0.62, 0.446, { parent: g }); }
    const tr = new THREE.CapsuleGeometry(0.075, w - 0.3, 8, 28); tr.rotateZ(Math.PI / 2); this.add(tr, m, 0, 0.91, -0.33, o);
    const lg = Geo.turned([[0.14, 0.030], [0.10, 0.034], [0.03, 0.02], [0.0, 0.016]], 20);
    for (const x of [-1, 1]) for (const z of [-0.32, 0.32]) this.add(lg, this.mTrim, x * (w / 2 - 0.12), 0, z, { parent: g });
    return g;
  }

  lounge() {
    const { FY, D } = this;
    const s = this.sofa(2.5); s.position.set(0, FY, D / 2 - 0.52); s.rotation.y = Math.PI; this.group.add(s);
    for (const x of [-2.35, 2.35]) { const c = this.sofa(1.1); c.position.set(x, FY, D / 2 - 0.62); c.rotation.y = Math.PI + (x > 0 ? 0.32 : -0.32); this.group.add(c); }
    // 边几 + 台灯
    for (const x of [-1.62, 1.62]) {
      const t = new THREE.Group(); t.position.set(x, FY, D / 2 - 0.42); this.group.add(t);
      this.add(Geo.turned([[0.545, 0.0001], [0.545, 0.215], [0.538, 0.224], [0.526, 0.222], [0.52, 0.19], [0.518, 0.03]], 48), this.mMarble, 0, 0, 0, { parent: t, cast: true });
      this.add(Geo.turned([[0.52, 0.022], [0.30, 0.017], [0.06, 0.022], [0.03, 0.06], [0.014, 0.15], [0.0, 0.158]], 36), this.mBrass, 0, 0, 0, { parent: t, cast: true });
      this.tableLamp(t, 0, 0.545, 0, 1.25);
      this.light(0xffb066, 5.0, 6, x, FY + 1.05, D / 2 - 0.6);
    }
    const g = new THREE.Group(); g.position.set(0, FY, D / 2); g.rotation.y = Math.PI; this.group.add(g);
    this.picture(g, 0, 2.02, 0.03, 1.5, 0.95, 'ink'); this.picture(g, -2.3, 2.0, 0.03, 0.72, 0.92, 'balls'); this.picture(g, 2.3, 2.0, 0.03, 0.72, 0.92, 'balls');
  }

  /* ---------- 球杆架墙 ---------- */
  cueWall() {
    const { FY, W } = this, g = new THREE.Group(); g.position.set(-W / 2, FY, 0); g.rotation.y = Math.PI / 2; this.group.add(g);
    const o = { parent: g };
    const rack = new THREE.Group(); rack.position.set(0, 0, 0.03); g.add(rack); const ro = { parent: rack };
    this.add(Geo.box(1.7, 1.86, 0.035, 0.008), this.mPanelV, 0, 1.55, 0.012, ro);
    this.add(Geo.frame(1.7, 1.86, pfScale([[-30, 14], [-22, 26], [0, 32], [16, 26], [24, 0]])), this.mTrim, 0, 1.55, 0.02, ro);
    this.add(Geo.box(1.6, 0.05, 0.13, 0.01), this.mTrim, 0, 0.74, 0.08, ro);
    this.add(Geo.box(1.6, 0.06, 0.09, 0.01), this.mTrim, 0, 1.98, 0.06, ro);
    const cue = [
      [Geo.turned([[1.45, 0.0001], [1.449, 0.0050], [1.443, 0.0053]], 14), new THREE.MeshStandardMaterial({ color: 0x2f64a8, roughness: 1 })],
      [Geo.turned([[1.443, 0.0054], [0.70, 0.0098]], 16), new THREE.MeshPhysicalMaterial({ map: tiled(this.lib.ash, 0.8, 0.2), roughness: 0.4, clearcoat: 0.6 })],
      [Geo.turned([[0.70, 0.0103], [0.685, 0.0103]], 16), this.mBrass],
    ];
    const butts = [[0x2a1509], [0x101a3a], [0x3a0d0d], [0x0c2a1e], [0x15100c], [0x3a2412], [0x24140c], [0x0c0c12]];
    const bg = Geo.turned([[0.685, 0.0099], [0.02, 0.0143], [0.004, 0.0135], [0, 0.0001]], 18);
    for (let i = 0; i < 8; i++) { const c = new THREE.Group(); c.position.set(-0.66 + i * 0.1886, 0.768, 0.085); c.rotation.x = -0.02; rack.add(c); for (const [ge, m] of cue) this.add(ge, m, 0, 0, 0, { parent: c }); this.add(bg, new THREE.MeshPhysicalMaterial({ color: butts[i][0], roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 }), 0, 0, 0, { parent: c }); }
    // 边柜：球盒、三角架
    this.add(Geo.box(2.1, 0.56, 0.42, 0.012), this.mPanel, 0, 0.36, 0.25, o); this.add(Geo.box(2.2, 0.03, 0.48, 0.008), this.mMarble, 0, 0.655, 0.25, o);
    for (const x of [-0.52, 0.52]) { this.add(Geo.frame(0.86, 0.40, pfScale([[-14, 0], [-9, 8], [2, 11], [12, 0]])), this.mTrim, x, 0.36, 0.461, o); this.add(new THREE.SphereGeometry(0.013, 16, 12), this.mBrass, x * 0.32, 0.38, 0.475, o); }
    const tri = new THREE.Shape(); const r = 0.166; tri.moveTo(0, r); for (const k of [1, 2, 3]) { const a = Math.PI / 2 + k * Math.PI * 2 / 3; tri.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    const hole = new THREE.Path(); const r2 = 0.144; hole.moveTo(0, r2); for (const k of [2, 1, 3]) { const a = Math.PI / 2 + k * Math.PI * 2 / 3; hole.lineTo(Math.cos(a) * r2, Math.sin(a) * r2); } tri.holes.push(hole);
    const tg = new THREE.ExtrudeGeometry(tri, { depth: 0.035, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 3 }); tg.rotateX(-Math.PI / 2);
    this.add(tg, this.mTrim, 0.75, 0.675, 0.27, { ...o, ry: 0.4 });
    this.picture(g, -2.0, 2.0, 0.03, 0.78, 1.0, 'balls'); this.picture(g, 2.0, 2.0, 0.03, 1.2, 0.88, 'ink');
    this.light(0xffbf80, 7.0, 7, -W / 2 + 0.95, FY + 2.35, 0);
  }

  /* ---------- 盆栽 ---------- */
  plants() {
    const { FY, W, D } = this, R = this.rnd;
    const leafS = new THREE.Shape(); leafS.moveTo(0, 0); leafS.bezierCurveTo(0.055, 0.06, 0.06, 0.17, 0, 0.30); leafS.bezierCurveTo(-0.06, 0.17, -0.055, 0.06, 0, 0);
    const lg = new THREE.ShapeGeometry(leafS, 10); { const p = lg.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, Math.abs(x) * 0.5 - y * y * 0.9); } lg.computeVertexNormals(); }
    const lm = new THREE.MeshPhysicalMaterial({ color: 0x1c4a24, roughness: 0.42, clearcoat: 0.3, side: THREE.DoubleSide, envMapIntensity: 0.7 });
    const pot = Geo.turned([[0.40, 0.17], [0.40, 0.19], [0.385, 0.195], [0.36, 0.185], [0.05, 0.13], [0.0, 0.125]], 40), soil = new THREE.CircleGeometry(0.175, 24); soil.rotateX(-Math.PI / 2);
    const potM = new THREE.MeshPhysicalMaterial({ color: 0x1b1a19, roughness: 0.35, clearcoat: 0.4 });
    const M = new THREE.Matrix4(), E = new THREE.Euler(), Q = new THREE.Quaternion(), C = new THREE.Color();
    for (const [x, z, h] of [[-W / 2 + 0.55, -D / 2 + 0.55, 1.5], [-W / 2 + 0.55, D / 2 - 0.55, 1.35], [W / 2 - 0.62, D / 2 - 0.6, 1.45], [W / 2 - 0.62, -D / 2 + 0.6, 1.5]]) {
      const g = new THREE.Group(); g.position.set(x, FY, z); this.group.add(g);
      this.add(pot, potM, 0, 0, 0, { parent: g }); this.add(soil, new THREE.MeshStandardMaterial({ color: 0x120c08, roughness: 1 }), 0, 0.37, 0, { parent: g });
      const n = 84, im = new THREE.InstancedMesh(lg, lm, n); let k = 0;
      for (let s = 0; s < 6; s++) {
        const a = s / 6 * 6.28 + R(), lean = 0.10 + R() * 0.16, sh = h * (0.7 + R() * 0.35);
        const pts = []; for (let i = 0; i <= 6; i++) { const f = i / 6; pts.push(new THREE.Vector3(Math.cos(a) * (0.05 + lean * f * f * 1.6), 0.35 + sh * f * 0.86, Math.sin(a) * (0.05 + lean * f * f * 1.6))); }
        const cv = new THREE.CatmullRomCurve3(pts); this.add(new THREE.TubeGeometry(cv, 20, 0.008, 6), this.mTrim, 0, 0, 0, { parent: g });
        for (let i = 0; i < 14; i++) { const f = 0.32 + 0.68 * i / 13, p = cv.getPoint(f), th = i * 2.4 + s; E.set(0.75 + R() * 0.5 - f * 0.35, th, 0, 'YXZ'); const sc = 0.65 + R() * 0.5; im.setMatrixAt(k, M.compose(p, Q.setFromEuler(E), new THREE.Vector3(sc, sc, sc))); im.setColorAt(k++, C.setHSL(0.33 + R() * 0.05, 0.45, 0.35 + R() * 0.35)); }
      }
      g.add(im);
    }
  }
}
function pfScale(a) { return a.map(q => [q[0] / 1000, q[1] / 1000]); }
