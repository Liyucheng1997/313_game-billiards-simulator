/* ============================================================
 * gfx/table3d.js — 球台 / 灯箱 / 球杆 / 巧粉 建模
 *   所有与球碰撞有关的轮廓（库边鼻线、袋角、落球孔）都直接取自 TABLE，
 *   所以画面上的库边就是物理里的库边。
 * ============================================================ */

const CLOTHS = {
  green:  { name: '经典绿', color: '#166e49', sheen: '#7fc7a0' },
  blue:   { name: '赛事蓝', color: '#0f5f9c', sheen: '#7fb8e6' },
  wine:   { name: '酒红',   color: '#7c1626', sheen: '#e08a94' },
  slate:  { name: '石墨灰', color: '#4a5560', sheen: '#aab6c2' },
};

const CUES = {
  classic: { name: '白蜡四花', veneer: ['0.55,0.03,0.03', '0.80,0.72,0.55'], butt: '1.,1.,1.' },
  jade:    { name: '翡翠镶边', veneer: ['0.01,0.30,0.20', '0.78,0.70,0.50'], butt: '.55,.75,.62' },
  azure:   { name: '午夜蓝',   veneer: ['0.02,0.10,0.45', '0.75,0.78,0.85'], butt: '.55,.62,.95' },
};

class TableModel {
  constructor(lib) {
    this.lib = lib;
    this.S = 0.001;
    this.hw = TABLE.W / 2000; this.hh = TABLE.H / 2000;
    this.group = new THREE.Group();
    const CD = TABLE.CUSHION_D / 1000, RW = TABLE.RAIL_W / 1000;
    this.outX = this.hw + CD + RW; this.outZ = this.hh + CD + RW;
    TableShade.U.uTbl.value.set(this.hw, this.hh, CD, RW);
    this.materials();
    this.pocketArcs();
    this.buildBed();
    this.buildCushions();
    this.buildRails();
    this.buildPockets();
    this.buildBody();
    this.buildLegs();
    this.buildReturn();
    this.buildChalk();
  }

  P(x, y, z = 0) { return new THREE.Vector3((x - TABLE.W / 2) * 0.001, z * 0.001, -(y - TABLE.H / 2) * 0.001); }

  add(geo, mat, { cast = true, recv = true, pos = null, parent = this.group } = {}) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast; m.receiveShadow = recv;
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    parent.add(m);
    return m;
  }

  materials() {
    const L = this.lib, Ph = (o) => new THREE.MeshPhysicalMaterial(o), Sh = TableShade.apply;
    const clothCfg = (rx, ry) => ({ map: tiled(L.cloth, rx, ry), normalMap: tiled(L.clothN, rx, ry),
      normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.94, specularIntensity: 0.25,
      sheen: 0.55, sheenRoughness: 0.55, envMapIntensity: 0.55 });
    const T = 1 / 0.20;
    this.cloth = Sh(Ph(clothCfg(T, T)), { shadow: true, bed: true });
    this.clothCush = Sh(Ph({ ...clothCfg(T, T), side: THREE.DoubleSide }), { shadow: true, bounce: true });
    this.wood = Sh(Ph({ map: tiled(L.walnut, 1.15, 3.1), normalMap: tiled(L.woodN, 1.15, 3.1), normalScale: new THREE.Vector2(0.10, 0.10),
      roughness: 0.46, clearcoat: 0.85, clearcoatRoughness: 0.13, envMapIntensity: 0.8 }), { shadow: true, reflect: true });
    this.woodBody = Ph({ map: tiled(L.walnut, 0.9, 2.6), normalMap: tiled(L.woodN, 0.9, 2.6), normalScale: new THREE.Vector2(0.12, 0.12),
      roughness: 0.48, clearcoat: 0.6, clearcoatRoughness: 0.22, envMapIntensity: 0.9 });
    this.brass = Sh(Ph({ color: 0xdcaa5c, metalness: 0.92, roughness: 0.40, normalMap: tiled(L.brushedN, 4, 4),
      normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.6 }), { shadow: true, reflect: true, metal: true });
    this.brassPlain = new THREE.MeshStandardMaterial({ color: 0xc9995a, metalness: 1, roughness: 0.28, envMapIntensity: 1.1 });
    this.leather = Sh(Ph({ color: 0x17120f, roughness: 0.52, normalMap: tiled(L.leatherN, 9, 9), normalScale: new THREE.Vector2(0.7, 0.7),
      envMapIntensity: 0.7, side: THREE.DoubleSide }), { shadow: true });
    this.dark = new THREE.MeshStandardMaterial({ color: 0x050404, roughness: 1, envMapIntensity: 0.05, side: THREE.DoubleSide });
    this.setCloth('green');
  }

  setCloth(key) {
    const c = CLOTHS[key] || CLOTHS.green;
    for (const m of [this.cloth, this.clothCush]) { m.color.set(c.color); m.sheenColor.set(c.sheen).multiplyScalar(0.32); }
    const u = TableShade.U.uClothCol.value; u.set(c.color).multiplyScalar(0.95);
  }

  /* 每个袋口木边开孔圆弧的朝向 th 与半张角 del（与库背直线的交点） */
  pocketArcs() {
    for (const p of TABLE.pockets) {
      const th = Math.atan2(p.oy, p.ox);
      let del;
      if (p.corner) {
        const e = TABLE.CUSHION_D - Math.abs(p.cutX - (p.ox > 0 ? TABLE.W : 0));
        del = Math.acos((e - Math.sqrt(p.cutR * p.cutR - e * e)) / (p.cutR * Math.SQRT2));
      } else {
        const m = Math.abs(p.cutY - (p.oy > 0 ? TABLE.H : 0)) - TABLE.CUSHION_D;
        del = Math.acos(-m / p.cutR);
      }
      p.arc = { th, del };
    }
  }

  /* ---------- 台面：石板 + 袋口处裹下去的台呢 ---------- */
  buildBed() {
    const T = TABLE, S = 0.001, LIP = 7;
    const ex = this.outX - 0.012, ez = this.outZ - 0.012;
    const sh = new THREE.Shape([[-ex, -ez], [ex, -ez], [ex, ez], [-ex, ez]].map(a => new THREE.Vector2(a[0], a[1])));
    for (const p of T.pockets) {
      const h = new THREE.Path();
      h.absarc((p.x - T.W / 2) * S, (p.y - T.H / 2) * S, (p.r + LIP) * S, 0, Math.PI * 2, true);
      sh.holes.push(h);
    }
    const g = new THREE.ShapeGeometry(sh, 64);
    g.rotateX(-Math.PI / 2);
    this.add(g, this.cloth, { cast: false });

    // 袋口圆角：台呢沿石板边缘弯下去
    for (const p of T.pockets) {
      const c = this.P(p.x, p.y), path = [], N = 64;
      for (let i = 0; i < N; i++) { const a = -i / N * Math.PI * 2; path.push({ x: c.x + Math.cos(a) * p.r * S, z: c.z + Math.sin(a) * p.r * S, nx: Math.cos(a), nz: Math.sin(a) }); }
      const prof = [];
      for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI / 2; prof.push([LIP * S * (1 - Math.sin(a)), -LIP * S * (1 - Math.cos(a))]); }
      prof.push([0, -0.024]);
      this.add(Geo.loft(path, prof, { closed: true, crease: 0, flip: true }), this.clothCush, { cast: false });
    }

    // 台面痕迹：开球线、置球点、巧粉印、常走的球路
    const wear = this.lib.canvas(2048, 1024, (g2, w, h) => {
      const X = (mm) => mm / T.W * w, Y = (mm) => h - mm / T.H * h;
      let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const blob = (x, y, r, a) => { const gr = g2.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(235,240,235,${a})`); gr.addColorStop(1, 'rgba(235,240,235,0)'); g2.fillStyle = gr; g2.fillRect(x - r, y - r, r * 2, r * 2); };
            for (let i = 0; i < 26; i++) { const x = X(T.HEAD_X) + (rnd() - 0.5) * 900, y = h / 2 + (rnd() - 0.5) * 800; blob(x, y, 1.2 + rnd() * 1.4, 0.08); }
      g2.lineCap = 'round';
      for (let i = 0; i < 16; i++) { g2.strokeStyle = `rgba(230,238,230,${0.003 + rnd() * 0.004})`; g2.lineWidth = 3 + rnd() * 5; const x = rnd() * w, y = rnd() * h, a = rnd() * 6.28, l = 150 + rnd() * 600; g2.beginPath(); g2.moveTo(x, y); g2.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g2.stroke(); }
      g2.fillStyle = 'rgba(245,245,238,.42)'; g2.fillRect(X(T.HEAD_X) - 1.3, 0, 2.6, h);
      for (const x of [T.HEAD_X, T.FOOT_X, T.W / 2]) { g2.fillStyle = 'rgba(12,14,12,.75)'; g2.beginPath(); g2.arc(X(x), Y(T.H / 2), 5.5, 0, 7); g2.fill(); g2.fillStyle = 'rgba(255,255,250,.55)'; g2.beginPath(); g2.arc(X(x), Y(T.H / 2), 3, 0, 7); g2.fill(); }
    });
    const wm = TableShade.apply(new THREE.MeshPhysicalMaterial({ map: wear, transparent: true, depthWrite: false, roughness: 1, envMapIntensity: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), { shadow: true });
    const pg = new THREE.PlaneGeometry(this.hw * 2, this.hh * 2); pg.rotateX(-Math.PI / 2);
    const wearMesh = this.add(pg, wm, { cast: false, pos: [0, 0.0002, 0] });
    wearMesh.renderOrder = 1;
  }

  /* ---------- 库边：带圆鼻的橡胶截面，外包台呢 ---------- */
  buildCushions() {
    const T = TABLE, S = 0.001, NH = T.NOSE_H;
    const D = T.CUSHION_D;
    const prof = [[D, 40.2], [D * 0.96, 41.0], [D * 0.55, 40.6], [14, 39.6], [6, 38.9], [2.4, 38.2], [0.7, 37.3], [0, NH], [0.35, 34.9], [1.8, 33.4], [5, 30.5], [13, 17], [19, 4], [20, -1]];
    for (const c of T.cushions) {
      const pos = [], uv = [], idx = [], m = prof.length;
      let len = 0;
      c.forEach((p, i) => {
        if (i) len += Math.hypot(p.x - c[i - 1].x, p.y - c[i - 1].y);
        const dx = p.bx - p.x, dy = p.by - p.y, dep = Math.hypot(dx, dy) || 1e-6;
        let v = 0;
        prof.forEach(([o, z], j) => {
          const f = Math.min(1, o / dep);
          const q = this.P(p.x + dx * f, p.y + dy * f, z);
          if (j) v += Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]) * S;
          pos.push(q.x, q.y, q.z); uv.push(len * S, v);
        });
      });
      for (let i = 0; i < c.length - 1; i++) for (let j = 0; j < m - 1; j++) {
        const a = i * m + j, b = a + 1, d = a + m, e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals();
      // 六条库边的点序有正有反，统一让顶面法线朝上，阴影偏移才正确
      const mid = (c.length >> 1) * m + 2;
      if (g.attributes.normal.getY(mid) < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; } g.setIndex(idx); g.computeVertexNormals(); }
      this.add(g, this.clothCush);
    }
  }

  /* ---------- 木边（六段）+ 铸铜袋口包角 ---------- */
  buildRails() {
    const T = TABLE, S = 0.001, D = T.CUSHION_D, RW = T.RAIL_W, CC = 84, SC = 88;
    // 木边截面：内侧小倒角、顶面微拱、外侧大圆角
    const prof = [[0.6, 20], [0.6, 38.6], [1.6, 40.2], [3.4, 40.9], [30, 41.5], [70, 41.5], [94, 40.8], [104, 38.4], [111, 33.6], [114.4, 27], [115, 19], [115, -4], [113, -9], [108, -12], [96, -12]]
      .map(a => [a[0] * S, a[1] * S]);
    const rail = (x0, y0, x1, y1, ox, oy) => {
      const N = 12, path = [];
      for (let i = 0; i <= N; i++) { const f = i / N, q = this.P(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f); path.push({ x: q.x, z: q.z, nx: ox, nz: -oy }); }
      this.add(Geo.loft(path, prof, { crease: 0.5 }), this.wood);
    };
    for (const [a, b] of [[CC - 2, T.W / 2 - SC + 2], [T.W / 2 + SC - 2, T.W - CC + 2]]) {
      rail(b, -D, a, -D, 0, -1);
      rail(a, T.H + D, b, T.H + D, 0, 1);
    }
    rail(-D, CC - 2, -D, T.H - CC + 2, -1, 0);
    rail(T.W + D, T.H - CC + 2, T.W + D, CC - 2, 1, 0);

    // 包角：俯视轮廓挤出 + 圆润倒角
    const OUT = D + RW + 1.6, BV = 4.2, TOP = 43, BOT = -14;
    const casting = (pts) => {
      const sh = new THREE.Shape(pts.map(q => new THREE.Vector2(q[0] * S, q[1] * S)));
      const g = new THREE.ExtrudeGeometry(sh, { depth: (TOP - BOT - BV * 2) * S, bevelEnabled: true, bevelThickness: BV * S, bevelSize: BV * S, bevelOffset: -BV * S, bevelSegments: 5, curveSegments: 24 });
      g.rotateX(-Math.PI / 2); g.translate(0, (BOT + BV) * S, 0);
      const cg = THREE.toCreasedNormals(g, 0.45);
      this.add(cg, this.brass);
    };
    for (const p of T.pockets) {
      const sx = p.ox < 0 ? -1 : 1, sy = p.oy < 0 ? -1 : 1, N = 34, pts = [];
      const arc = (cx, cy, r, a0, a1) => { for (let i = 0; i <= N; i++) { const a = a0 + (a1 - a0) * i / N; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } };
      const base = [];
      if (p.corner) {
        const R0 = 70, off = Math.abs(p.cutX - (sx > 0 ? T.W : 0));
        pts.push([-CC, D], [-CC, OUT]);
        arc(OUT - R0, OUT - R0, R0, Math.PI / 2, 0);
        pts.push([OUT, -CC], [D, -CC]);
        arc(off, off, p.cutR + 3, Math.PI / 4 - p.arc.del, Math.PI / 4 + p.arc.del);
        for (const q of pts) base.push([(sx > 0 ? T.W / 2 : -T.W / 2) + sx * q[0], (sy > 0 ? T.H / 2 : -T.H / 2) + sy * q[1]]);
      } else {
        const off = Math.abs(p.cutY - (sy > 0 ? T.H : 0));
        pts.push([-SC, D], [-SC, OUT], [SC, OUT], [SC, D]);
        arc(0, off, p.cutR + 3, Math.PI / 2 - p.arc.del, Math.PI / 2 + p.arc.del);
        for (const q of pts) base.push([q[0], (sy > 0 ? T.H / 2 : -T.H / 2) + sy * q[1]]);
      }
      casting(base);
      // 固定螺丝
      const scr = (u, v) => {
        const q = p.corner ? this.P((sx > 0 ? T.W : 0) + sx * u, (sy > 0 ? T.H : 0) + sy * v, TOP) : this.P(T.W / 2 + u, (sy > 0 ? T.H : 0) + sy * v, TOP);
        const s = this.add(Geo.turned([[0.0012, 0.0001], [0.0011, 0.003], [0.0004, 0.0052], [-0.001, 0.0056]], 24), this.brassPlain, { cast: false });
        s.position.copy(q);
        const slot = this.add(new THREE.BoxGeometry(0.0085, 0.0004, 0.0011), this.dark, { cast: false });
        slot.position.copy(q); slot.position.y += 0.0012; slot.rotation.y = 0.6 + u;
      };
      if (p.corner) { scr(-66, 108); scr(108, -66); } else { scr(-70, 108); scr(70, 108); }
    }

    // 颗星：菱形珍珠贝镶嵌，外圈细铜线
    const pearl = TableShade.apply(new THREE.MeshPhysicalMaterial({ color: 0xf1ece0, roughness: 0.22, iridescence: 0.7, iridescenceIOR: 1.5, envMapIntensity: 1 }), { shadow: true, reflect: true });
    const dia = (r) => { const s = new THREE.Shape([[0, -r * 1.75], [r, 0], [0, r * 1.75], [-r, 0]].map(a => new THREE.Vector2(a[0], a[1]))); const g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI / 2); return g; };
    const dA = dia(0.0052), dB = dia(0.0066), off = D + RW * 0.47;
    const sight = (x, y, rot) => {
      const q = this.P(x, y, 41.62);
      for (const [g, m, h] of [[dB, this.brassPlain, 0], [dA, pearl, 0.00012]]) { const k = this.add(g, m, { cast: false }); k.position.copy(q); k.position.y += h; k.rotation.y = rot; }
    };
    for (let i = 1; i < 8; i++) { if (i === 4) continue; sight(T.W * i / 8, -off, 0); sight(T.W * i / 8, T.H + off, 0); }
    for (let i = 1; i < 4; i++) { sight(-off, T.H * i / 4, Math.PI / 2); sight(T.W + off, T.H * i / 4, Math.PI / 2); }
  }

  /* ---------- 袋口：缝线皮革翻边 + 内壁 ---------- */
  buildPockets() {
    const S = 0.001, T = TABLE;
    const lip = [[0.6, -70], [-0.6, 4], [-1.8, 30], [-1.6, 40], [0.4, 44.2], [4, 46.4], [9, 46.6], [13.4, 45.2], [15, 43], [15, 41]].map(a => [a[0] * S, a[1] * S]);
    const thread = new THREE.MeshStandardMaterial({ color: 0xc9a66b, roughness: 0.8 });
    const stitches = [];
    for (const p of T.pockets) {
      const c = this.P(p.cutX, p.cutY), r = p.cutR * S, N = 44, path = [];
      const a0 = p.arc.th - p.arc.del, a1 = p.arc.th + p.arc.del;
      for (let i = 0; i <= N; i++) { const a = a0 + (a1 - a0) * i / N; path.push({ x: c.x + Math.cos(a) * r, z: c.z - Math.sin(a) * r, nx: Math.cos(a), nz: -Math.sin(a) }); }
      this.add(Geo.loft(path, lip, { crease: 0 }), this.leather, { cast: false });
      const wall = [];                          // 内壁两端多绕一点，挡住包角的侧面
      for (let i = 0; i <= N; i++) { const a = a0 - 0.2 + (a1 - a0 + 0.4) * i / N; wall.push({ x: c.x + Math.cos(a) * (r - 0.0008), z: c.z - Math.sin(a) * (r - 0.0008), nx: Math.cos(a), nz: -Math.sin(a) }); }
      this.add(Geo.loft(wall, [[0, -0.03], [0, 0.034]], { crease: 0 }), this.leather, { cast: false });
      const ns = Math.round((a1 - a0) * (r + 0.0105) / 0.0062);
      for (let i = 1; i < ns; i++) {
        const a = a0 + (a1 - a0) * i / ns, rr = r + 0.0108, m = new THREE.Matrix4();
        m.makeRotationY(a + Math.PI / 2 + 0.28); m.setPosition(c.x + Math.cos(a) * rr, 0.0466, c.z - Math.sin(a) * rr);
        stitches.push(m);
      }
      // 落球孔下段与袋底
      const f = this.P(p.x, p.y);
      this.add(new THREE.CylinderGeometry(p.r * S, p.r * 0.9 * S, 0.11, 40, 1, true), this.leather, { cast: false, pos: [f.x, -0.077, f.z] });
      const bt = new THREE.CircleGeometry(p.r * S, 32); bt.rotateX(-Math.PI / 2);
      this.add(bt, this.dark, { cast: false, pos: [f.x, -0.13, f.z] });
      // 后壁皮垫：从木边开孔滑向石板孔，盖住两圆之间的月牙
      const pos = [], idx = [], M = 5;
      for (let i = 0; i <= N; i++) {
        const a = a0 + (a1 - a0) * i / N, wx = p.cutX + Math.cos(a) * p.cutR, wy = p.cutY + Math.sin(a) * p.cutR;
        const dx = wx - p.x, dy = wy - p.y, d = Math.hypot(dx, dy), gap = Math.max(0, d - p.r);
        for (const [f, z] of [[0, 16], [0.35, 9], [0.8, 3.5], [1.06, -4], [1.1, -30]]) {
          const rr = d - Math.min(gap * f, gap + 2.5), q = this.P(p.x + dx / d * rr, p.y + dy / d * rr, z);
          pos.push(q.x, q.y, q.z);
        }
      }
      for (let i = 0; i < N; i++) for (let j = 0; j < M - 1; j++) { const k = i * M + j; idx.push(k, k + M, k + 1, k + 1, k + M, k + M + 1); }
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2).map((_, i) => i % 2 ? (i >> 1) % M * 0.012 : Math.floor((i >> 1) / M) * 0.004), 2));
      bg.setIndex(idx); bg.computeVertexNormals();
      this.add(bg, this.leather, { cast: false });
    }
    const im = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.00055, 0.0036, 3, 8).rotateX(Math.PI / 2), thread, stitches.length);
    stitches.forEach((m, i) => im.setMatrixAt(i, m));
    this.group.add(im);
  }

  /* ---------- 台身：多层线脚 + 镶板 + 铜线 + 铭牌 ---------- */
  buildBody() {
    const S = 0.001, path = Geo.roundRectPath(this.outX, this.outZ, 0.071, 12);
    const m = (a) => a.map(q => [q[0] * S, q[1] * S]);
    this.add(Geo.loft(path, m([[-40, -4], [-6, -8], [-6, -15], [-9, -19], [-15, -23], [-21, -30], [-23, -38], [-20, -44], [-18, -47], [-18, -62], [-21, -66], [-29, -69], [-31, -72], [-31, -186], [-28, -190], [-20, -193], [-15, -199], [-15, -207], [-20, -213], [-27, -215], [-27, -226], [-90, -226]]), { closed: true, crease: 0.55 }), this.woodBody);
    this.add(Geo.loft(path, m([[-18.6, -50], [-16.8, -51.2], [-16.2, -54.5], [-16.8, -57.8], [-18.6, -59]]), { closed: true }), this.brassPlain, { cast: false });
    const under = this.add(new THREE.BoxGeometry(this.outX * 2 - 0.08, 0.02, this.outZ * 2 - 0.08), this.dark, { pos: [0, -0.215, 0] });
    under.receiveShadow = false;
    // 镶板线框
    const fp = m([[-9, 0], [-8, 3.4], [-5, 4.6], [-2, 3.6], [0, 5.4], [3, 6], [6, 4.4], [8, 0]]);
    const panel = (w, x, z, ry) => {
      const g = this.add(Geo.frame(w, 0.066, fp), this.woodBody, { cast: false });
      g.position.set(x, -0.129, z); g.rotation.y = ry;
    };
    const zf = this.outZ - 0.031, xf = this.outX - 0.031;
    for (const s of [-1, 1]) {
      const ry = s > 0 ? 0 : Math.PI;
      for (const x of [-0.93, 0.93]) panel(0.56, x, s * zf, ry);
      if (s < 0) for (const x of [-0.31, 0.31]) panel(0.54, x, s * zf, ry);
      for (const z of [-0.39, 0.39]) panel(0.38, s * xf, z, s * Math.PI / 2);
    }
    // 铭牌
    const plate = this.lib.canvas(1024, 256, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#d9b375'); gr.addColorStop(0.5, '#b98d4c'); gr.addColorStop(1, '#d2a866'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#3a2410'; g.lineWidth = 5; g.strokeRect(20, 20, w - 40, h - 40);
      g.fillStyle = '#2a180a'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '600 104px "STZhongsong","SimSun",serif'; g.fillText('中 式 八 球', w / 2, h * 0.44);
      g.font = '500 32px Georgia, serif'; g.fillText('CHINESE  EIGHT-BALL', w / 2, h * 0.77);
    });
    const pm = new THREE.MeshStandardMaterial({ map: plate, metalness: 0.75, roughness: 0.34, envMapIntensity: 1.1 });
    for (const s of [-1, 1]) { const a = this.add(Geo.box(0.22, 0.056, 0.005, 0.002), pm, { cast: false, pos: [s * (xf + 0.002), -0.129, 0] }); a.rotation.y = s * Math.PI / 2; }
  }

  /* ---------- 台腿：车旋 + 竖槽，六条 ---------- */
  buildLegs() {
    const top = -0.225, F = -0.80;
    const rings = [];
    const add = (y, r) => rings.push([y, r]);
    add(-0.335, 0.070); add(-0.342, 0.079); add(-0.350, 0.083); add(-0.358, 0.079); add(-0.364, 0.068);
    for (let i = 0; i <= 10; i++) { const f = i / 10; add(-0.372 - f * 0.085, 0.066 + Math.sin(f * Math.PI) * 0.030); }
    add(-0.462, 0.062); add(-0.468, 0.071); add(-0.476, 0.073); add(-0.484, 0.069);
    const y0 = -0.492, y1 = -0.690;
    for (let i = 0; i <= 26; i++) { const f = i / 26; add(y0 + (y1 - y0) * f, 0.066 - f * 0.018); }
    add(-0.694, 0.050); add(-0.700, 0.058); add(-0.708, 0.060); add(-0.716, 0.056); add(-0.722, 0.047);
    add(-0.732, 0.050); add(-0.745, 0.058); add(-0.756, 0.060);
    const flute = (y, th) => { if (y > y0 + 0.001 || y < y1 - 0.001) return 0; const e = Math.min(1, Math.min(y0 - y, y - y1) / 0.014); return -0.0058 * Math.pow(Math.abs(Math.cos(th * 9)), 0.65) * Math.max(0, e); };
    const leg = Geo.turned(rings, 144, flute, 0.9);
    const foot = Geo.turned([[-0.754, 0.050], [-0.757, 0.0635], [-0.768, 0.066], [-0.786, 0.066], [-0.795, 0.071], [F, 0.071]], 48);
    const ring = Geo.turned([[-0.4605, 0.0605], [-0.461, 0.0665], [-0.465, 0.0675], [-0.4665, 0.0605]], 48);
    const block = Geo.box(0.186, 0.112, 0.186, 0.007, 4);
    const fr = Geo.frame(0.115, 0.045, [[-6, 0], [-4, 3], [0, 4], [4, 3], [6, 0]].map(q => [q[0] * 0.001, q[1] * 0.001]));
    const vert = this.woodBody.clone(); vert.map = tiled(this.lib.walnut, 0.9, 2.2); vert.normalMap = null;
    for (const x of [-(this.hw - 0.09), 0, this.hw - 0.09]) for (const z of [-(this.hh - 0.045), this.hh - 0.045]) {
      const g = new THREE.Group(); g.position.set(x, 0, z); this.group.add(g);
      this.add(leg, vert, { parent: g });
      this.add(foot, this.brassPlain, { parent: g });
      this.add(ring, this.brassPlain, { parent: g, cast: false });
      this.add(block, vert, { parent: g, pos: [0, -0.281, 0] });
      for (let k = 0; k < 4; k++) { const f = this.add(fr, vert, { parent: g, cast: false }); const a = k * Math.PI / 2; f.rotation.y = a; f.position.set(Math.sin(a) * 0.093, -0.281, Math.cos(a) * 0.093); }
    }
  }

  /* ---------- 落袋球架（长边外侧）：打进的球会滚出来排好 ---------- */
  buildReturn() {
    const z = this.outZ + 0.012, y = -0.168, W = 0.94;
    const g = new THREE.Group(); g.position.set(0, y, z); this.group.add(g);
    this.trayPos = { y: y + 0.0055 + TABLE.R * 0.001, z: z + 0.001, x0: W / 2 - 0.040 };
    this.add(Geo.box(W, 0.012, 0.088, 0.004), this.woodBody, { parent: g });
    this.add(Geo.box(W, 0.060, 0.012, 0.004), this.woodBody, { parent: g, pos: [0, 0.028, -0.040] });
    for (const s of [-1, 1]) this.add(Geo.box(0.014, 0.064, 0.088, 0.004), this.woodBody, { parent: g, pos: [s * (W / 2 - 0.006), 0.028, 0] });
    const felt = new THREE.MeshStandardMaterial({ color: 0x1a120e, roughness: 1 });
    this.add(new THREE.BoxGeometry(W - 0.03, 0.001, 0.066), felt, { parent: g, cast: false, pos: [0, 0.0062, 0.001] });
    const bar = new THREE.CylinderGeometry(0.0035, 0.0035, W - 0.01, 16); bar.rotateZ(Math.PI / 2);
    this.add(bar, this.brassPlain, { parent: g, pos: [0, 0.028, 0.041] });
    for (const x of [-0.31, 0, 0.31]) this.add(new THREE.CylinderGeometry(0.003, 0.003, 0.026, 12), this.brassPlain, { parent: g, pos: [x, 0.016, 0.041] });
  }

  buildChalk() {
    const L = this.lib;
    const blue = new THREE.MeshStandardMaterial({ color: 0x2a62b0, roughness: 1, envMapIntensity: 0.3, normalMap: tiled(L.pileN, 1, 1), normalScale: new THREE.Vector2(0.4, 0.4) });
    const label = L.canvas(256, 256, (g, w, h) => { g.fillStyle = '#17365f'; g.fillRect(0, 0, w, h); g.strokeStyle = '#d9b45a'; g.lineWidth = 8; g.strokeRect(14, 14, w - 28, h - 28); g.fillStyle = '#f3ecdc'; g.font = '700 74px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('8', w / 2, h / 2 - 24); g.font = '600 34px Georgia'; g.fillText('CHALK', w / 2, h / 2 + 52); });
    const paper = new THREE.MeshStandardMaterial({ map: label, roughness: 0.6 });
    const off = TABLE.CUSHION_D + TABLE.RAIL_W * 0.52;
    for (const [x, y, r] of [[TABLE.W * 0.31, TABLE.H + off, 0.5], [TABLE.W * 0.685, -off, -0.9]]) {
      const g = new THREE.Group(); g.position.copy(this.P(x, y, 41.4)); g.rotation.y = r; this.group.add(g);
      this.add(new THREE.BoxGeometry(0.0225, 0.019, 0.0225), paper, { parent: g, pos: [0, 0.0095, 0] });
      const cup = Geo.box(0.0222, 0.004, 0.0222, 0.0012); this.add(cup, blue, { parent: g, pos: [0, 0.0205, 0] });
      const dip = new THREE.CircleGeometry(0.0078, 24); dip.rotateX(-Math.PI / 2);
      this.add(dip, new THREE.MeshStandardMaterial({ color: 0x16396e, roughness: 1 }), { parent: g, cast: false, pos: [0, 0.02262, 0] });
    }
  }
}

/* ---------- 灯箱 ---------- */
function buildLampModel(lib, table, Y, ceilY) {
  const g = new THREE.Group();
  const HX = 1.17, HZ = 0.35;
  const metal = new THREE.MeshStandardMaterial({ color: 0x15130f, metalness: 0.85, roughness: 0.42, envMapIntensity: 0.9 });
  const path = Geo.roundRectPath(HX, HZ, 0.045, 8);
  const mm = (a) => a.map(q => [q[0] * 0.001, q[1] * 0.001 + Y]);
  const add = (geo, mat, p) => { const m = new THREE.Mesh(geo, mat); if (p) m.position.set(p[0], p[1], p[2]); g.add(m); return m; };
  add(Geo.loft(path, mm([[-34, 6], [-30, 0], [-4, 0], [0, 4], [2, 14], [2, 62], [-4, 74], [-26, 82], [-120, 96], [-349, 100]]), { closed: true, flip: true }), metal);
  add(Geo.loft(path, mm([[1.5, 22], [4.5, 24], [5, 28], [4.5, 32], [1.5, 34]]), { closed: true, flip: true }), table.brassPlain);
  const tex = lib.canvas(1536, 384, (c, w, h) => {
    c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 3; i++) {
      const x = i * w / 3, gr = c.createRadialGradient(x + w / 6, h / 2, 20, x + w / 6, h / 2, w / 4.2);
      gr.addColorStop(0, '#fffdf8'); gr.addColorStop(1, '#d8c7a8'); c.fillStyle = gr; c.fillRect(x + 8, 8, w / 3 - 16, h - 16);
      c.strokeStyle = '#4a3f30'; c.lineWidth = 12; c.strokeRect(x + 4, 4, w / 3 - 8, h - 8);
    }
  });
  const glowM = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(2.3, 2.15, 1.95) });
  const glow = new THREE.PlaneGeometry(HX * 2 - 0.06, HZ * 2 - 0.06); glow.rotateX(Math.PI / 2);
  g.userData.glow = add(glow, glowM, [0, Y + 0.004, 0]);
  const wire = new THREE.CylinderGeometry(0.0022, 0.0022, ceilY - Y - 0.09, 6);
  for (const x of [-0.92, 0.92]) for (const z of [-0.2, 0.2]) add(wire, table.brassPlain, [x, (ceilY + Y + 0.09) / 2, z]);
  for (const x of [-0.92, 0.92]) add(Geo.box(0.12, 0.03, 0.5, 0.008), metal, [x, ceilY - 0.016, 0]);
  return g;
}

/* ---------- 球杆：白蜡前节 + 四花后把 ---------- */
class CueModel {
  constructor(lib) {
    this.lib = lib;
    this.group = new THREE.Group();
    this.len = 1.45;
    const rAt = this.rAt = (x) => 0.0054 + 0.0091 * Math.pow(x / 1.45, 0.92);
    const Sh = (o) => TableShade.apply(new THREE.MeshPhysicalMaterial(o), { reflect: true });
    const add = (pts, mat) => { const m = new THREE.Mesh(Geo.rod(pts, 48), mat); this.group.add(m); return m; };
    const taper = (a, b, n = 10) => Array.from({ length: n + 1 }, (_, i) => { const x = a + (b - a) * i / n; return [x, rAt(x)]; });
    // 皮头：圆弧面，带巧粉
    const tip = []; for (let i = 0; i <= 8; i++) { const a = i / 8 * 1.15; tip.push([0.0042 * (1 - Math.cos(a)) / (1 - Math.cos(1.15)) * 0.62, 0.0051 * Math.sin(a) / Math.sin(1.15) + 0.00001]); }
    tip.push([0.0062, 0.0053]);
    add(tip, new THREE.MeshStandardMaterial({ color: 0x2f64a8, roughness: 1, envMapIntensity: 0.3 }));
    add([[0.0062, 0.0054], [0.007, 0.00548], [0.0175, 0.00555]], new THREE.MeshPhysicalMaterial({ color: 0xc89a55, metalness: 1, roughness: 0.25 }));   // 铜先角
    this.shaft = add(taper(0.0175, 0.76, 14), Sh({ map: tiled(lib.ash, 0.7, 0.07), roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.2, envMapIntensity: 0.7 }));
    const br = new THREE.MeshPhysicalMaterial({ color: 0xc89a55, metalness: 1, roughness: 0.22 });
    add([[0.758, rAt(0.758)], [0.7585, rAt(0.76) + 0.0004], [0.7765, rAt(0.776) + 0.0004], [0.777, rAt(0.777)]], br);
    this.buttMat = Sh({ roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.09, envMapIntensity: 0.8 });
    add(taper(0.777, 1.418, 12), this.buttMat);
    add([[1.4175, rAt(1.418)], [1.418, rAt(1.42) + 0.0003], [1.426, rAt(1.426) + 0.0003], [1.4265, rAt(1.426)]], br);
    add([[1.4265, rAt(1.426)], [1.446, 0.0144], [1.4495, 0.0128], [1.4505, 0.0001]], new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.75 }));
    this.cache = {};
    this.setSkin('classic');
  }

  static buttTexture(lib, skin) {
    return lib.baker.bake(2048, 512, `
      float wg(vec2 u, float s){ return fbm(vec2(u.x*8., u.y*s), vec2(8.,s))*.7 + vn(vec2(u.x*40.,u.y*s*4.),vec2(40.,s*4.))*.3; }
      vec4 tex(vec2 u){
        float g = wg(u, 32.);
        vec3 ash = mix(vec3(.40,.24,.10), vec3(.70,.52,.30), g);
        vec3 eb = mix(vec3(.006,.004,.003), vec3(.050,.026,.016), g*g)*vec3(${skin.butt});
        float tri = abs(fract(u.y*4.)-.5)*2.;
        float d = u.x - (.03 + tri*.44);
        vec3 c = d<0. ? ash : eb;
        float w = .0055;
        if(d>=0. && d<w) c = vec3(${skin.veneer[0]});
        else if(d>=w && d<2.*w) c = vec3(${skin.veneer[1]});
        else if(d>=2.*w && d<3.*w) c = vec3(${skin.veneer[0]})*.6;
        // 尾段镶嵌
        float r1 = step(abs(u.x-.70),.0022)+step(abs(u.x-.82),.0022)+step(abs(u.x-.985),.003);
        c = mix(c, vec3(.75,.50,.22), clamp(r1,0.,1.));
        vec2 q = vec2((u.x-.76)*13., (fract(u.y*6.)-.5)*1.7); float dm = abs(q.x)+abs(q.y);
        if(dm<.46) c = mix(vec3(.82,.79,.70), vec3(${skin.veneer[0]}), step(dm,.20));
        return vec4(c,1.);
      }`);
  }

  setSkin(key) {
    const s = CUES[key] || CUES.classic;
    this.cache[key] = this.cache[key] || CueModel.buttTexture(this.lib, s);
    this.buttMat.map = this.cache[key]; this.buttMat.needsUpdate = true;
  }
}
