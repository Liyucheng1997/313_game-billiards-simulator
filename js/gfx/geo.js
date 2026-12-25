/* ============================================================
 * gfx/geo.js — 建模小工具：截面放样、旋转体、装饰线框
 * ============================================================ */

const Geo = {
  /* 沿路径放样。path: [{x,z,nx,nz}]（n 指向外侧），profile: [[外扩 o, 高度 y], …]（米）
   * uv：u 沿路径长度，v 沿截面长度，单位都是米，贴图用 repeat 控制密度 */
  loft(path, profile, { closed = false, crease = 0.62, flip = false, limit = null } = {}) {
    const P = closed ? path.concat([path[0]]) : path;
    const n = P.length, m = profile.length;
    const pos = [], uv = [], idx = [];
    let len = 0;
    const plen = [0];
    for (let j = 1; j < m; j++) plen.push(plen[j - 1] + Math.hypot(profile[j][0] - profile[j - 1][0], profile[j][1] - profile[j - 1][1]));
    for (let i = 0; i < n; i++) {
      const p = P[i];
      if (i > 0) len += Math.hypot(p.x - P[i - 1].x, p.z - P[i - 1].z);
      for (let j = 0; j < m; j++) {
        const o = limit ? Math.min(profile[j][0], limit(i)) : profile[j][0];
        pos.push(p.x + p.nx * o, profile[j][1], p.z + p.nz * o);
        uv.push(len, plen[j]);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < m - 1; j++) {
      const a = i * m + j, b = a + 1, c = a + m, d = c + 1;
      if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return crease ? THREE.toCreasedNormals(g, crease) : (g.computeVertexNormals(), g);
  },

  /* 圆角矩形路径（xz 平面，逆时针，法线朝外） */
  roundRectPath(hx, hz, r, seg = 10) {
    const out = [];
    const cs = [[hx - r, hz - r, 0], [-hx + r, hz - r, 1], [-hx + r, -hz + r, 2], [hx - r, -hz + r, 3]];
    for (const [cx, cz, q] of cs) for (let i = 0; i <= seg; i++) {
      const a = (q + i / seg) * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
      out.push({ x: cx + c * r, z: cz + s * r, nx: c, nz: s });
    }
    return out;
  },

  /* 旋转体，轴沿 Y。rings: [[y, r], …]；flute(y01, θ) 可返回半径增量 */
  turned(rings, seg = 64, flute = null, crease = 0.6) {
    const pos = [], uv = [], idx = [], m = seg + 1;
    let len = 0;
    rings.forEach(([y, r], i) => {
      if (i) len += Math.hypot(y - rings[i - 1][0], r - rings[i - 1][1]);
      for (let k = 0; k <= seg; k++) {
        const th = k / seg * Math.PI * 2;
        const rr = r + (flute ? flute(y, th, r) : 0);
        pos.push(Math.cos(th) * rr, y, Math.sin(th) * rr);
        uv.push(len, k / seg * 0.5);
      }
    });
    for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < seg; k++) {
      const a = i * m + k, b = a + 1, c = a + m, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    // 给定的 rings 自上而下时三角朝外；自下而上时翻面
    if (rings[rings.length - 1][0] > rings[0][0]) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } }
    return crease ? THREE.toCreasedNormals(g, crease) : (g.computeVertexNormals(), g);
  },

  /* 沿 -X 方向伸展的旋转体（球杆）：pts [[离杆头距离, 半径], …]，u 沿杆 0-1，v 绕圈 0-1 */
  rod(pts, seg = 40) {
    const pos = [], uv = [], nor = [], idx = [], m = seg + 1;
    const L0 = pts[0][0], L = pts[pts.length - 1][0] - L0 || 1;
    for (let i = 0; i < pts.length; i++) {
      const [x, r] = pts[i];
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const sl = (b[1] - a[1]) / Math.max(1e-6, b[0] - a[0]), nl = Math.hypot(1, sl);
      for (let k = 0; k <= seg; k++) {
        const th = k / seg * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
        pos.push(-x, c * r, s * r); nor.push(sl / nl, c / nl, s / nl);
        uv.push((x - L0) / L, k / seg);
      }
    }
    for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < seg; k++) {
      const a = i * m + k, b = a + 1, c = a + m, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  },

  /* 竖直面上的装饰线框（XY 平面，朝 +Z）。profile: [[向外宽 o, 凸出 z], …] */
  frame(w, h, profile) {
    const pts = [[w / 2, h / 2], [-w / 2, h / 2], [-w / 2, -h / 2], [w / 2, -h / 2]];
    const parts = [];
    for (let s = 0; s < 4; s++) {
      const a = pts[s], b = pts[(s + 1) % 4], pos = [], uv = [], idx = [], m = profile.length;
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const sg = (p) => [Math.sign(p[0]), Math.sign(p[1])];
      [a, b].forEach((p, i) => { const q = sg(p); profile.forEach(([o, z], j) => {
        pos.push(p[0] + q[0] * o, p[1] + q[1] * o, z); uv.push(i * L, j * 0.01); }); });
      for (let j = 0; j < m - 1; j++) idx.push(j, m + j, j + 1, j + 1, m + j, m + j + 1);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      const ng = g.toNonIndexed(); ng.computeVertexNormals();
      // 统一朝外（+Z）
      const N = ng.attributes.normal, A = ng.attributes.position;
      let nz = 0; for (let i = 0; i < N.count; i++) nz += N.getZ(i);
      if (nz < 0) { for (let i = 0; i < A.count; i += 3) for (const at of [A, ng.attributes.uv]) for (let k = 0; k < at.itemSize; k++) {
        const t = at.array[(i + 1) * at.itemSize + k]; at.array[(i + 1) * at.itemSize + k] = at.array[(i + 2) * at.itemSize + k]; at.array[(i + 2) * at.itemSize + k] = t; }
        ng.computeVertexNormals(); }
      parts.push(ng);
    }
    return THREE.mergeGeometries(parts);
  },

  box(w, h, d, r = 0.004, seg = 3) { return new THREE.RoundedBoxGeometry(w, h, d, seg, r); },
};
