/* ============================================================
 * render3d.js — 渲染总控（three.js）
 *   组装球房 / 球台 / 灯箱 / 球 / 球杆，管理灯光、环境贴图、后期、镜头和辅助线
 * 物理坐标 (x, y, z↑, 毫米) → three 坐标 (x-W/2, z, -(y-H/2)) × 0.001（米）
 * ============================================================ */

const QUALITY = {
  high: { dpr: 2, msaa: 4, dof: 26, bloom: true, shadow: 2048 },
  mid:  { dpr: 1.25, msaa: 4, dof: 14, bloom: true, shadow: 1024 },
  low:  { dpr: 1, msaa: 0, dof: 0, bloom: false, shadow: 1024 },
};

class Renderer3D {
  constructor(canvas, opt = {}) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.setClearColor(0x050404);

    this.S = 0.001;
    this.hw = TABLE.W / 2000; this.hh = TABLE.H / 2000;
    this.FLOOR_Y = -0.80;
    this.LAMP_Y = 1.28;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.05, 40);
    this.camPos = new THREE.Vector3(3.4, 1.5, 3.0);
    this.camTarget = new THREE.Vector3(0, 0, 0);
    this.camUp = new THREE.Vector3(0, 1, 0);
    this.fov = 42;
    this.view = { pitch: 0.25, dist: 1.15 };
    this.time = 0;
    this.shake = 0;
    this.firstFrame = true;
    this.raycaster = new THREE.Raycaster();
    this.pickPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TABLE.R * this.S);
    this.tray = [];                       // 已滚到球架上的球：{id, x, roll}

    const lib = this.lib = bakeLibrary(r);
    this.table = new TableModel(lib);
    this.room = new RoomModel(lib, this.table);
    this.lamp = buildLampModel(lib, this.table, this.LAMP_Y, this.room.ceilY);
    this.scene.add(this.table.group, this.room.group, this.lamp);
    TableShade.U.uLamp.value.set(1.12, 0.31, this.LAMP_Y, 9);
    this.buildLights();
    this.buildBalls();
    this.cueModel = new CueModel(lib);
    this.cueGroup = this.cueModel.group;
    this.cueGroup.visible = false;
    this.scene.add(this.cueGroup);
    this.buildGuides();
    this.opt = opt;
  }

  /* 着色器并行编译 → 烘焙环境 → 就绪 */
  async init() {
    // 先给一张占位环境贴图，保证所有材质只编译一次（带环境贴图的版本）
    const pm = new THREE.PMREMGenerator(this.renderer), dummy = new THREE.Scene();
    dummy.background = new THREE.Color(0x201a14);
    const rt = pm.fromScene(dummy, 0, 0.1, 10, { size: 256 }); pm.dispose();
    this.assignEnv(rt.texture, rt.texture);
    this.renderer.shadowMap.autoUpdate = false;
    this.setQuality(this.opt.quality || 'high');
    const all = [...Object.values(this.ballMeshes), this.cueGroup], tgt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    all.forEach(o => { o.visible = true; });
    this.renderer.setRenderTarget(tgt);
    try { await this.renderer.compileAsync(this.scene, this.camera); } catch (e) { console.warn(e); }
    this.renderer.setRenderTarget(null); tgt.dispose();
    all.forEach(o => { o.visible = false; });
    this.bakeEnvironment();
  }

  /* 台面附近的东西映台面上方的环境，其余映房间环境 */
  assignEnv(tableEnv, roomEnv) {
    this.scene.environment = roomEnv;
    const set = (root, env) => root.traverse(o => { if (o.material && o.material.isMeshStandardMaterial) o.material.envMap = o.material.userData.tableShade ? env : roomEnv; });
    set(this.scene, tableEnv);
    set(this.cueGroup, roomEnv);
  }

  P(x, y, z = 0, out = new THREE.Vector3()) {
    return out.set((x - TABLE.W / 2) * this.S, z * this.S, -(y - TABLE.H / 2) * this.S);
  }

  /* ================= 灯光与环境 ================= */

  buildLights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0xffe9cf, 0x2a1a10, 0.5);
    s.add(this.hemi);
    this.spots = [];
    for (const x of [-0.75, 0, 0.75]) {
      const sp = new THREE.SpotLight(0xfff0da, 6.0, 8, 1.12, 0.9, 1.75);
      sp.position.set(x, this.LAMP_Y - 0.02, 0);
      sp.target.position.set(x * 1.35, 0, 0);
      sp.castShadow = true;
      sp.shadow.camera.near = 0.5; sp.shadow.camera.far = 4.5;
      sp.shadow.bias = -0.0003; sp.shadow.normalBias = 0.002; sp.shadow.radius = 7;
      s.add(sp, sp.target);
      this.spots.push(sp);
    }
  }

  /* 把真实的球房拍成环境贴图：球面、铜件、漆面里映出来的就是这个房间。
   * 拍两处：台面上方（给球和台面）、房间中部且不含球台（给家具和墙面）。
   * 灯箱由着色器单独求交，拍台面那张时先藏起来避免重复。拍两遍 = 多一次间接反弹 */
  bakeEnvironment() {
    const pm = new THREE.PMREMGenerator(this.renderer);
    const hide = [...Object.values(this.ballMeshes), this.cueGroup, this.gZone, this.gGoal];
    const vis = hide.map(o => o.visible);
    hide.forEach(o => { o.visible = false; });
    this.renderer.shadowMap.needsUpdate = true;
    const lampVis = this.lamp.visible;
    for (let i = 0; i < 2; i++) {
      this.lamp.visible = false;
      const a = pm.fromScene(this.scene, 0, 0.05, 30, { size: 256, position: new THREE.Vector3(0, 0.22, 0) });
      this.lamp.visible = true; this.table.group.visible = false;
      const b = pm.fromScene(this.scene, 0, 0.05, 30, { size: 256, position: new THREE.Vector3(0, 0.55, 1.6) });
      this.table.group.visible = true;
      this.assignEnv(a.texture, b.texture);
    }
    this.lamp.visible = lampVis;
    this.renderer.shadowMap.needsUpdate = true;
    hide.forEach((o, i) => { o.visible = vis[i]; });
    pm.dispose();
  }

  setCloth(k) { this.table.setCloth(k); this.bakeEnvironment(); }
  setCue(k) { this.cueModel.setSkin(k); }

  /* ================= 画质与后期 ================= */

  setQuality(q) {
    this.quality = QUALITY[q] ? q : 'high';
    const Q = this.q = QUALITY[this.quality];
    for (const sp of this.spots) {
      sp.shadow.mapSize.set(Q.shadow, Q.shadow);
      if (sp.shadow.map) { sp.shadow.map.dispose(); sp.shadow.map = null; }
    }
    this.renderer.shadowMap.needsUpdate = true;
    if (this.composer) { this.composer.dispose(); this.composer = null; }
    this.buildPost();
    this.resize();
  }

  buildPost() {
    const Q = this.q;
    if (!Q.bloom && !Q.dof) return;
    const depth = new THREE.DepthTexture(4, 4); depth.type = THREE.UnsignedIntType;
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: Q.msaa, depthTexture: depth });
    const comp = this.composer = new THREE.EffectComposer(this.renderer, rt);
    comp.addPass(new THREE.RenderPass(this.scene, this.camera));
    if (Q.dof) {
      const p = this.dof = new THREE.ShaderPass({
        uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, near: { value: 0.05 }, far: { value: 40 }, f0: { value: 3 }, f1: { value: 7 }, maxR: { value: 0.006 }, aspect: { value: 1.6 } },
        vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: /* glsl */`
          varying vec2 vU; uniform sampler2D tDiffuse, tDepth; uniform float near, far, f0, f1, maxR, aspect;
          float dist(vec2 u){ float z=texture2D(tDepth,u).x*2.-1.; return 2.*near*far/(far+near-z*(far-near)); }
          float coc(vec2 u){ return smoothstep(f0,f1,dist(u)); }
          void main(){
            vec4 c0 = texture2D(tDiffuse,vU); float c = coc(vU);
            if(c<.02){ gl_FragColor=c0; return; }
            float n = fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2832;
            vec3 s = min(c0.rgb,vec3(9.)); float w = 1.;
            for(int i=0;i<${Q.dof};i++){
              float r = sqrt((float(i)+.5)/${Q.dof}.), a = float(i)*2.39996+n;
              vec2 u = vU + vec2(cos(a),sin(a)*aspect)*r*maxR*c;
              float k = smoothstep(.0,.35,coc(u));
              s += min(texture2D(tDiffuse,u).rgb,vec3(9.))*k; w += k;
            }
            gl_FragColor = vec4(s/w, 1.);
          }`,
      });
      const base = p.render.bind(p);
      p.render = (rr, wb, rb, ...a) => { p.uniforms.tDepth.value = rb.depthTexture; base(rr, wb, rb, ...a); };
      comp.addPass(p);
    } else this.dof = null;
    this.bloom = new THREE.UnrealBloomPass(new THREE.Vector2(4, 4), 0.16, 0.6, 2.2);
    comp.addPass(this.bloom);
    comp.addPass(new THREE.OutputPass());
    this.grade = new THREE.ShaderPass({
      uniforms: { tDiffuse: { value: null }, t: { value: 0 }, vig: { value: 0.34 } },
      vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */`
        varying vec2 vU; uniform sampler2D tDiffuse; uniform float t, vig;
        float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
        void main(){
          vec3 c = texture2D(tDiffuse,vU).rgb; vec2 q = vU-.5;
          c = mix(c, c*c*(3.-2.*c), .18);                               // 轻微反差
          c *= 1. - vig*smoothstep(.18,.95,dot(q,q)*2.1);
          c += (h(gl_FragCoord.xy+fract(t)*61.)-.5)*.012;
          gl_FragColor = vec4(c,1.);
        }`,
    });
    comp.addPass(this.grade);
  }

  resize() {
    const wrap = this.canvas.parentElement;
    const w = Math.max(2, wrap.clientWidth), h = Math.max(2, wrap.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this.q.dpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    if (this.composer) { this.composer.setPixelRatio(dpr); this.composer.setSize(w, h); }
    if (this.dof) this.dof.uniforms.aspect.value = w / h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  pick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2((clientX - rect.left) / rect.width * 2 - 1, -((clientY - rect.top) / rect.height * 2 - 1));
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.pickPlane, hit)) return null;
    return { x: hit.x / this.S + TABLE.W / 2, y: -hit.z / this.S + TABLE.H / 2 };
  }

  /* 声音定位：物理坐标 → 屏幕左右 [-1,1] 与到相机的距离（米） */
  hear(x, y) {
    const v = this.P(x, y, 0, this._v).clone();
    const d = v.distanceTo(this.camera.position);
    v.applyMatrix4(this.camera.matrixWorldInverse);
    return { pan: Math.max(-1, Math.min(1, v.x / Math.max(0.6, d) * 1.25)), dist: d };
  }

  /* ================= 球 ================= */

  buildBalls() {
    const geo = new THREE.SphereGeometry(TABLE.R * this.S, 72, 48);
    this.ballMeshes = {};
    for (let id = 0; id <= 15; id++) {
      const mat = TableShade.apply(new THREE.MeshPhysicalMaterial({
        map: drawBallTexture(this.lib, id), roughness: 0.055, metalness: 0, ior: 1.56, envMapIntensity: 1.0 }), { shadow: true, reflect: true, ball: true });
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true; m.visible = false;
      this.scene.add(m);
      this.ballMeshes[id] = m;
    }
  }

  syncBalls(world, dt) {
    const seen = new Set(), U = TableShade.U, T = this.table.trayPos, R = TABLE.R * this.S;
    for (const b of world.balls) {
      const m = this.ballMeshes[b.id];
      seen.add(b.id);
      const gone = b.potted && b.sink >= 1;
      if (gone && b.id !== 0) this.toTray(b.id); else this.fromTray(b.id);
      if (!gone) {
        m.visible = true;
        this.P(b.x, b.y, TABLE.R + b.z, m.position);
        m.quaternion.set(b.qx, b.qz, -b.qy, b.qw);
      } else if (b.id === 0) m.visible = false;
    }
    for (let id = 0; id <= 15; id++) if (!seen.has(id)) { this.ballMeshes[id].visible = false; this.fromTray(id); }
    // 球架：从左端滚进来，撞到前一颗停下
    this.tray.forEach((t, i) => {
      const goal = T.x0 - i * R * 2.004, m = this.ballMeshes[t.id];
      t.wait -= dt;
      if (t.wait > 0) { m.visible = false; return; }
      m.visible = true;
      if (t.x < goal) {
        const v = Math.min(0.62, 0.16 + (goal - t.x) * 1.5), dx = Math.min(goal - t.x, v * dt);
        t.x += dx; this._q.setFromAxisAngle(Renderer3D.Z_AXIS, -dx / R); m.quaternion.premultiply(this._q);
        if (t.x >= goal - 1e-6 && this.onTray) this.onTray(i);
      }
      m.position.set(t.x, T.y, T.z);
    });
    for (let id = 0; id <= 15; id++) {
      const m = this.ballMeshes[id], v = U.uBall.value[id];
      if (m.visible) { v.set(m.position.x, m.position.y, m.position.z, R); const q = m.quaternion; U.uBallQ.value[id].set(q.x, q.y, q.z, q.w); } else v.set(0, -9, 0, 0);
    }
  }
  toTray(id) { if (!this.tray.some(t => t.id === id)) this.tray.push({ id, x: -this.table.trayPos.x0, wait: this.trayInstant ? 0 : 0.55 }); }
  fromTray(id) { const i = this.tray.findIndex(t => t.id === id); if (i >= 0) this.tray.splice(i, 1); }

  /* ================= 球杆 ================= */

  updateCue(state) {
    const c = state.cue, g = this.cueGroup, U = TableShade.U;
    if (!c) { g.visible = false; U.uCueA.value.w = 0; return; }
    g.visible = true;
    const R = TABLE.R, S = this.S;
    const dx = Math.cos(c.angle), dy = Math.sin(c.angle);
    const a = c.a * Phys.MAX_TIP, b = c.b * Phys.MAX_TIP;
    const depth = Math.sqrt(Math.max(0.05, 1 - a * a - b * b));
    // 抬杆角：至少让杆尾越过身后的库边；扎杆 / 跳球时由玩家抬高
    let tBack = Infinity;
    if (dx > 0) tBack = Math.min(tBack, c.x / dx);
    if (dx < 0) tBack = Math.min(tBack, (c.x - TABLE.W) / dx);
    if (dy > 0) tBack = Math.min(tBack, c.y / dy);
    if (dy < 0) tBack = Math.min(tBack, (c.y - TABLE.H) / dy);
    let el = Math.max(0.05, c.elev || 0);
    const pz0 = R + R * b;
    if (tBack < 1500) el = Math.max(el, Math.atan2(TABLE.RAIL_TOP + 24 - pz0, Math.max(20, tBack + Math.max(0, c.pull) - 10)));
    // 身后贴着别的球时也要抬杆
    for (const o of state.world.balls) {
      if (o.potted || o.id === 0) continue;
      const ox = c.x - o.x, oy = c.y - o.y, al = ox * dx + oy * dy, pp = Math.abs(ox * dy - oy * dx);
      if (al > 0 && al < 1300 && pp < R + 8) el = Math.max(el, Math.atan2(2 * R + 10 - pz0, Math.max(18, al - R * 0.4)));
    }
    el = Math.min(el, 1.25);
    const ce = Math.cos(el), se = Math.sin(el);
    // 杆轴（three 坐标）与球面触点：击点偏移在垂直于杆轴的平面内
    const ux = ce * dx, uy = -se, uz = -ce * dy;
    const vx = se * dx, vy = ce, vz = -se * dy;                 // 杆的“上”方向
    const rx = dy, rz = dx;                                     // “右”方向 (dy, 0, dx)
    const O = this.P(c.x, c.y, R + (c.z || 0), g.position), q = R * S;
    const back = (c.pull + 0.6) * S;
    O.x += q * (a * rx + b * vx - depth * ux) - ux * back;
    O.y += q * (b * vy - depth * uy) - uy * back;
    O.z += q * (a * rz + b * vz - depth * uz) - uz * back;
    g.quaternion.setFromUnitVectors(Renderer3D.X_AXIS, this._v.set(ux, uy, uz));
    U.uCueA.value.set(O.x, O.y, O.z, 0.0055);
    U.uCueB.value.set(O.x - ux * 1.45, O.y - uy * 1.45, O.z - uz * 1.45, 0.0145);
  }

  /* ================= 辅助线 ================= */

  buildGuides() {
    const basic = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false });
    const lineMat = (color, opacity, fade) => new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false,
      uniforms: { c: { value: new THREE.Color(color) }, o: { value: opacity }, len: { value: 1 }, fade: { value: fade }, dash: { value: 0 } },
      vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec2 vU; uniform vec3 c; uniform float o, len, fade, dash;
        void main(){ float e=1.-abs(vU.y*2.-1.); float a=smoothstep(0.,.55,e)*o; a*=mix(1.,1.-vU.x,fade);
          if(dash>0.) a*=smoothstep(.42,.5,abs(fract(vU.x*len/dash)-.5)*2.);
          gl_FragColor=vec4(c,a); }`,
    });
    const mkLine = (mat) => {
      const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, mat); m.visible = false; m.renderOrder = 5; this.scene.add(m); return m;
    };
    const R = TABLE.R * this.S;
    this.gAim = mkLine(lineMat(0xffffff, 0.62, 0));
    this.gTarget = mkLine(lineMat(0xffc04a, 1.0, 0.75));
    this.gTangent = mkLine(lineMat(0xcfe8ff, 0.9, 0.85));
    const ring = (a, b, col, o) => { const g = new THREE.RingGeometry(R * a, R * b, 64); g.rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, basic(col, o)); m.visible = false; m.renderOrder = 6; this.scene.add(m); return m; };
    this.gRing = ring(0.90, 1.0, 0xffffff, 0.85);
    this.gPlaceRing = ring(1.2, 1.34, 0x78e682, 0.9);
    this.gTargetRing = ring(1.16, 1.24, 0xffc04a, 0.75);
    this.gPlace = new THREE.Mesh(new THREE.SphereGeometry(R, 32, 20), new THREE.MeshStandardMaterial({ color: 0xf4efe2, transparent: true, opacity: 0.6, roughness: 0.2 }));
    this.gPlace.visible = false;
    const zone = new THREE.PlaneGeometry(TABLE.HEAD_X * this.S, TABLE.H * this.S); zone.rotateX(-Math.PI / 2);
    this.gZone = new THREE.Mesh(zone, basic(0xffffff, 0.06));
    this.gZone.position.copy(this.P(TABLE.HEAD_X / 2, TABLE.H / 2, 0.6));
    this.gZone.visible = false;
    // 关卡停球区
    const goal = new THREE.CircleGeometry(1, 72); goal.rotateX(-Math.PI / 2);
    this.gGoal = new THREE.Mesh(goal, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, uniforms: { t: { value: 0 } },
      vertexShader: 'varying vec2 vU; void main(){ vU=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec2 vU; uniform float t; void main(){ float r=length(vU); float a=.10+.55*smoothstep(.93,.96,r)*(1.-smoothstep(.985,1.,r)); a+=.10*smoothstep(.05,.0,abs(fract(r*2.-t*.4)-.5)*.5)*(1.-r); gl_FragColor=vec4(1.,.76,.32,a*step(r,1.)); }' }));
    this.gGoal.visible = false; this.gGoal.renderOrder = 3;
    this.scene.add(this.gPlace, this.gZone, this.gGoal);
    // 走位预测：折线带
    const mkPath = (color, o) => {
      const N = 700, g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(N * 4), 2));
      const ix = []; for (let i = 0; i < N - 1; i++) { const a = i * 2; ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } g.setIndex(ix);
      const mat = lineMat(color, o, 0.35); mat.side = THREE.DoubleSide;
      const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.visible = false; m.renderOrder = 4; this.scene.add(m); m.userData.N = N; return m;
    };
    this.gPath = [mkPath(0xffffff, 0.55), mkPath(0xffc04a, 0.8)];
    this.gStop = ring(0.90, 1.0, 0xffffff, 0.5);
  }

  setLine(mesh, x0, y0, x1, y1, widthMM) {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1) { mesh.visible = false; return; }
    mesh.visible = true;
    this.P((x0 + x1) / 2, (y0 + y1) / 2, 0.8, mesh.position);
    mesh.scale.set(len * this.S, 1, widthMM * this.S);
    mesh.rotation.y = Math.atan2(y1 - y0, x1 - x0);
  }

  setPath(mesh, pts, width = 5) {
    if (!pts || pts.length < 4) { mesh.visible = false; return; }
    const n = Math.min(mesh.userData.N, pts.length / 2), pos = mesh.geometry.attributes.position, uv = mesh.geometry.attributes.uv;
    let len = 0;
    for (let i = 0; i < n; i++) {
      const j = Math.min(n - 1, i + 1), k = Math.max(0, i - 1);
      let tx = pts[j * 2] - pts[k * 2], ty = pts[j * 2 + 1] - pts[k * 2 + 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      const x = pts[i * 2], y = pts[i * 2 + 1], w = width / 2;
      const a = this.P(x - ty * w, y + tx * w, 0.75, this._v); pos.setXYZ(i * 2, a.x, a.y, a.z);
      const b = this.P(x + ty * w, y - tx * w, 0.75, this._v); pos.setXYZ(i * 2 + 1, b.x, b.y, b.z);
      if (i) len += Math.hypot(x - pts[i * 2 - 2], y - pts[i * 2 - 1]);
      uv.setXY(i * 2, i / n, 0); uv.setXY(i * 2 + 1, i / n, 1);
    }
    mesh.geometry.setDrawRange(0, (n - 1) * 6);
    pos.needsUpdate = uv.needsUpdate = true;
    mesh.material.uniforms.len.value = len; mesh.material.uniforms.dash.value = 34;
    mesh.visible = true;
  }

  updateGuides(state) {
    const gd = state.guide, R = TABLE.R;
    for (const m of [this.gAim, this.gTarget, this.gTangent, this.gRing]) m.visible = false;
    if (gd) {
      const cue = state.world.cue, tr = state.world.traceAim(cue, gd.angle);
      const dx = Math.cos(gd.angle), dy = Math.sin(gd.angle);
      this.setLine(this.gAim, cue.x + dx * R, cue.y + dy * R, tr.x, tr.y, 3.4);
      if (tr.type !== 'none') { this.gRing.visible = true; this.P(tr.x, tr.y, 0.9, this.gRing.position); }
      if (tr.type === 'ball') {
        const L = gd.full ? 460 : 190, tb = tr.targetBall, td = tr.targetDir;
        const dot = dx * td.x + dy * td.y;
        this.setLine(this.gTarget, tb.x + td.x * R, tb.y + td.y * R, tb.x + td.x * (R + L * (0.35 + 0.65 * dot)), tb.y + td.y * (R + L * (0.35 + 0.65 * dot)), 5);
        let tx = dx - td.x * dot, ty = dy - td.y * dot; const tl = Math.hypot(tx, ty);
        if (tl > 0.06 && !state.predict) { tx /= tl; ty /= tl; this.setLine(this.gTangent, tr.x, tr.y, tr.x + tx * L * 0.7 * tl, tr.y + ty * L * 0.7 * tl, 3.6); }
      }
    }
    const pr = state.predict;
    this.setPath(this.gPath[0], pr && pr.cue, 4); this.setPath(this.gPath[1], pr && pr.obj, 5);
    this.gStop.visible = !!(pr && pr.stop);
    if (this.gStop.visible) this.P(pr.stop.x, pr.stop.y, 0.8, this.gStop.position);
    const gh = state.ghost;
    this.gPlace.visible = this.gPlaceRing.visible = !!gh;
    if (gh) {
      this.P(gh.x, gh.y, R, this.gPlace.position); this.P(gh.x, gh.y, 0.9, this.gPlaceRing.position);
      this.gPlaceRing.material.color.set(gh.valid ? 0x78e682 : 0xe65a50);
    }
    this.gZone.visible = !!state.behindLine;
    const z = state.goal; this.gGoal.visible = !!z;
    if (z) { this.P(z.x, z.y, 0.6, this.gGoal.position); this.gGoal.scale.setScalar(z.r * this.S); this.gGoal.material.uniforms.t.value = this.time; }
    const tb = state.mark; this.gTargetRing.visible = !!tb;
    if (tb) { this.P(tb.x, tb.y, 0.7, this.gTargetRing.position); this.gTargetRing.scale.setScalar(1 + Math.sin(this.time * 4) * 0.05); }
  }

  /* ================= 镜头 =================
   *  aim    伏在杆后：越蓄力越低头、视野越收紧
   *  hold   出杆瞬间：保持姿势看球走
   *  shot   起身看全台
   *  side   长边观战机位（AI 回合）    top 正上方俯视
   *  orbit  菜单环绕                    free 直接给 pos/tgt（回放） */
  updateCamera(cam, dt) {
    const pos = this._pos, tgt = this._tgt, up = this._up.set(0, 1, 0);
    const k = Math.max(1, 1.7 / this.camera.aspect), mode = cam.mode;
    let fov = 42, rate = 5.5, f0 = 3.6, f1 = 7.5, blur = 0.0055;
    if (mode === 'aim' || mode === 'hold' || mode === 'shot') {
      const dx = Math.cos(cam.angle), dz = -Math.sin(cam.angle);
      const f = this.P(cam.x, cam.y, TABLE.R, this._f), c = cam.charge || 0;
      let dist = this.view.dist * (1 - 0.13 * c), pitch = this.view.pitch * (1 - 0.16 * c), ahead = 0.30 + this.view.dist * 0.18;
      if (mode === 'shot') { f.multiplyScalar(0.32); dist = 3.0 * k; pitch = 0.40; ahead = 0; rate = 1.9; }
      else fov = 40 - 5 * c;
      if (mode === 'hold') { rate = 4; ahead += 0.5; }
      let h = Math.min(dist * Math.sin(pitch), mode === 'shot' ? this.LAMP_Y - 0.10 : 2.35);
      const back = dist * Math.cos(pitch), el = mode === 'shot' ? 0 : Math.min(1, (cam.elev || 0) / 0.6);
      // 抬杆时杆身会挡住视线：人往旁边让一步，视线抬高
      if (el > 0) h = Math.max(h, 0.42 * el);
      const sd = 0.42 * el;
      pos.set(f.x - dx * back - dz * sd, Math.max(0.085, f.y + h), f.z - dz * back + dx * sd);
      tgt.set(f.x + dx * ahead, f.y - 0.01, f.z + dz * ahead);
      if (cam.snap) rate = 30;
      f0 = dist + 1.9; f1 = f0 + 4.5;
    } else if (mode === 'top') {
      fov = 36; const tanH = Math.tan(fov * Math.PI / 360);
      const h = Math.min(this.room.ceilY - 0.12, Math.max(2.10 / (2 * tanH), 3.30 / (2 * tanH * this.camera.aspect)));
      if (h >= this.room.ceilY - 0.121) fov = 2 * Math.atan(Math.max(2.10 / 2 / h, 3.30 / 2 / h / this.camera.aspect)) * 180 / Math.PI;
      pos.set(0, h, -0.0899); tgt.set(0, 0, -0.09); up.set(0, 0, -1); f0 = 30; f1 = 40;
    } else if (mode === 'side') {
      pos.set(Math.sin(this.time * 0.05) * 0.35, 1.08, 2.62 * k); tgt.set(0, 0, 0.06); rate = 2.6; f0 = 4.1; f1 = 8; blur = 0.004;
    } else if (mode === 'free') {
      pos.copy(cam.pos); tgt.copy(cam.tgt); fov = cam.fov || 34; rate = cam.rate || 30; f0 = cam.f0 || 2.4; f1 = f0 + 3;
    } else {
      const a = Math.sin(this.time * 0.045) * 0.75 + 1.02;
      pos.set(Math.cos(a) * 3.35 * k, 0.78 + Math.sin(this.time * 0.07) * 0.14, Math.sin(a) * 3.1 * k);
      tgt.set(cam.shift ? -0.55 : 0, -0.06, 0); fov = 36; rate = 2.2; f0 = 4.4; f1 = 8.5;
    }
    const rx = this.room.W / 2 - 0.35, rz = this.room.D / 2 - 0.35;
    pos.x = Math.max(-rx, Math.min(rx, pos.x)); pos.z = Math.max(-rz, Math.min(rz, pos.z));

    const e = this.firstFrame || cam.cut ? 1 : 1 - Math.exp(-dt * rate);
    this.firstFrame = false;
    this.camPos.lerp(pos, e); this.camTarget.lerp(tgt, e); this.camUp.lerp(up, e).normalize();
    this.fov += (fov - this.fov) * (cam.cut ? 1 : 1 - Math.exp(-dt * 6));
    const C = this.camera;
    C.position.copy(this.camPos); C.up.copy(this.camUp);
    // 出杆的力道传到镜头：极短的前冲和颤动
    if (this.shake > 0.0005) {
      this.shake *= Math.exp(-dt * 9);
      const s = this.shake, t = this.time * 47;
      C.position.y += Math.sin(t * 1.7) * s * 0.0045; C.position.x += Math.sin(t * 2.3 + 1) * s * 0.0035;
    }
    C.lookAt(this.camTarget);
    if (Math.abs(C.fov - this.fov) > 0.01) { C.fov = this.fov; C.updateProjectionMatrix(); }
    if (this.dof) { const u = this.dof.uniforms; u.f0.value = f0; u.f1.value = f1; u.maxR.value = blur; }
    this.lamp.visible = this.camPos.y < this.LAMP_Y - 0.02 || mode === 'orbit';
  }

  kick(p) { this.shake = Math.max(this.shake, p); }
  orbit(d) { this.view.pitch = Math.max(0.07, Math.min(1.35, this.view.pitch + d)); }
  zoom(f) { this.view.dist = Math.max(0.5, Math.min(2.6, this.view.dist * f)); }

  /* ================= 每帧 ================= */

  draw(state, dt) {
    this.time += dt;
    this.syncBalls(state.world, dt);
    this.updateCue(state);
    this.updateGuides(state);
    this.updateCamera(state.cam, dt);
    // 霓虹轻微闪烁
    const n = 1 + Math.sin(this.time * 31) * 0.015 + (Math.sin(this.time * 0.9) > 0.995 ? -0.35 : 0);
    this.room.neon.material.opacity = Math.min(1, 0.95 * n);
    if (this.composer) { this.grade.uniforms.t.value = this.time; this.composer.render(dt); }
    else this.renderer.render(this.scene, this.camera);
  }
}
Renderer3D.X_AXIS = new THREE.Vector3(1, 0, 0);
Renderer3D.Z_AXIS = new THREE.Vector3(0, 0, 1);
for (const k of ['_v', '_pos', '_tgt', '_up', '_f']) Renderer3D.prototype[k] = new THREE.Vector3();
Renderer3D.prototype._q = new THREE.Quaternion();
