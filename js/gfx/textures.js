/* ============================================================
 * gfx/textures.js — 程序材质贴图
 *   TexBaker：用 GPU 跑一段 GLSL，把木纹 / 台呢 / 皮革 / 地板等烘焙成可平铺贴图
 *   （反照率、法线、粗糙度都由同一个高度场推出来，彼此对得上）
 *   canvasTex：需要画文字或图形的贴图（球号、挂画、铭牌、酒标……）
 * ============================================================ */

const GLSL_NOISE = /* glsl */`
  float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
  vec2  h22(vec2 p){ float n = h21(p); return vec2(n, h21(p+n+17.17)); }
  // 周期噪声：per 为整数周期，保证贴图可平铺
  float vn(vec2 p, vec2 per){
    vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
    #define H(o) h21(mod(i+o, per)+.5)
    return mix(mix(H(vec2(0,0)),H(vec2(1,0)),f.x), mix(H(vec2(0,1)),H(vec2(1,1)),f.x), f.y);
  }
  float fbm(vec2 p, vec2 per){
    float a=.5, s=0.;
    for(int i=0;i<5;i++){ s += a*vn(p,per); p*=2.; per*=2.; a*=.5; p+=per*.37; p=mod(p,per); }
    return s;
  }
  // 周期 Voronoi：x=最近距离 y=次近-最近 z=单元随机数
  vec3 voro(vec2 p, vec2 per){
    vec2 i=floor(p), f=fract(p); float d1=9., d2=9., id=0.;
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
      vec2 g=vec2(x,y); vec2 c=mod(i+g,per); vec2 o=h22(c+.5);
      float d=length(g+o-f); if(d<d1){ d2=d1; d1=d; id=h21(c+3.1);} else if(d<d2) d2=d;
    }
    return vec3(d1,d2-d1,id);
  }
`;

class TexBaker {
  constructor(renderer) {
    this.r = renderer;
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  }

  /* body 里定义 vec4 tex(vec2 uv)，输出线性值 */
  bake(w, h, body, { half = true, repeat = null } = {}) {
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: half ? THREE.HalfFloatType : THREE.UnsignedByteType,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      generateMipmaps: true, depthBuffer: false, anisotropy: this.aniso,
    });
    const mat = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `precision highp float; varying vec2 vU;
        const vec2 PX = vec2(${(1 / w).toFixed(9)}, ${(1 / h).toFixed(9)});
        ${GLSL_NOISE}\n${body}\nvoid main(){ gl_FragColor = tex(vU); }`,
      depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.quad.material = mat;
    const old = this.r.getRenderTarget();
    this.r.setRenderTarget(rt);
    this.r.render(this.scene, this.cam);
    this.r.setRenderTarget(old);
    mat.dispose();
    const t = rt.texture;
    if (repeat) t.repeat.set(repeat[0], repeat[1]);
    return t;
  }

  /* body 里定义 float height(vec2 uv)，输出切线空间法线。k 为凹凸强度 */
  normal(w, h, body, k, opt = {}) {
    return this.bake(w, h, `${body}
      vec4 tex(vec2 u){
        float l=height(u-vec2(PX.x,0.)), r=height(u+vec2(PX.x,0.)), d=height(u-vec2(0.,PX.y)), t=height(u+vec2(0.,PX.y));
        return vec4(normalize(vec3((l-r)*${k.toFixed(3)}, (d-t)*${k.toFixed(3)}, 1.))*.5+.5, 1.);
      }`, { half: false, ...opt });
  }
}

/* 贴图库：一次性烘好，各处共用 */
function bakeLibrary(renderer) {
  tiled.renderer = renderer;
  const B = new TexBaker(renderer);
  const L = { baker: B };

  /* ---------- 台呢：细密短绒，经纬几乎不可见，近看有纤维 ---------- */
  const clothH = `
    float fiber(vec2 u, float a, vec2 per, float st){
      vec2 p = mat2(cos(a),-sin(a),sin(a),cos(a))*u; return vn(p*vec2(st,1.), per); }
    float height(vec2 u){
      vec2 P = vec2(256.);
      float n = vn(u*P, P)*.45 + vn(u*P*2., P*2.)*.35;
      n += vn(u*vec2(64.,384.), vec2(64.,384.))*.32 + vn(u*vec2(384.,64.)+7., vec2(384.,64.))*.32;
      return n;
    }`;
  L.clothN = B.normal(1024, 1024, clothH, 0.9);
  L.cloth = B.bake(1024, 1024, `${clothH}
    vec4 tex(vec2 u){
      float h = height(u);
      float big = fbm(u*8., vec2(8.));
      float lint = smoothstep(.83,.97, vn(u*vec2(220.,220.), vec2(220.)))*.07;
      float c = .80 + (h-.72)*.34 + (big-.5)*.07 + lint;
      return vec4(vec3(c), 1.);
    }`);

  /* ---------- 木纹：u 沿纹理方向。a/b/c 三个色阶 ---------- */
  const woodH = `
    float grain(vec2 u, out float pore, out float ring){
      vec2 w = u + vec2(0., (fbm(u*vec2(3.,2.), vec2(3.,2.))-.5)*.20 + (fbm(u*vec2(6.,5.), vec2(6.,5.))-.5)*.035);
      ring = .5+.5*sin((w.y*9. + (fbm(w*vec2(2.,4.), vec2(2.,4.))-.5)*4.2)*6.28318);
      ring = pow(ring, 1.6);
      float streak = fbm(vec2(w.x*6., w.y*110.), vec2(6.,110.));
      float fine = vn(vec2(u.x*24., w.y*420.), vec2(24.,420.));
      pore = smoothstep(.70,.86, vn(vec2(u.x*46., w.y*380.), vec2(46.,380.))) * (.35+.65*ring);
      return clamp(ring*.42 + streak*.58 + (fine-.5)*.22, 0., 1.);
    }`;
  const wood = (a, b, c, figure = 0.0, w = 2048, h = 1024) => B.bake(w, h, `${woodH}
    vec4 tex(vec2 u){
      float pore, ring; float g = grain(u, pore, ring);
      vec3 A=vec3(${a}), M=vec3(${b}), C=vec3(${c});
      vec3 col = g<.5 ? mix(A,M,smoothstep(0.,.5,g)) : mix(M,C,smoothstep(.5,1.,g));
      float fig = fbm(vec2(u.x*14., u.y*3.), vec2(14.,3.));      // 横向虎斑
      col *= 1. + (fig-.5)*${figure.toFixed(2)};
      col *= 1. - pore*.45;
      return vec4(col, .30 + pore*.35 + (1.-g)*.10);             // a = 粗糙度参考
    }`);
  L.walnut = wood('.045,.016,.006', '.150,.058,.022', '.285,.128,.052', 0.55);
  L.oakDark = wood('.030,.014,.007', '.072,.034,.016', '.130,.066,.032', 0.25, 1024, 1024);
  L.ebony = wood('.006,.004,.003', '.018,.010,.007', '.050,.026,.015', 0.2, 1024, 512);
  L.ash = wood('.42,.255,.115', '.60,.415,.215', '.69,.510,.300', 0.06, 1024, 512);
  L.woodN = B.normal(1024, 1024, `${woodH}
    float height(vec2 u){ float p,r; float g=grain(u,p,r); return g*.25 - p*.8; }`, 0.55);

  /* ---------- 皮革 ---------- */
  L.leatherN = B.normal(1024, 1024, `
    float height(vec2 u){
      vec3 v = voro(u*46. , vec2(46.)); vec3 v2 = voro(u*110.+3., vec2(110.));
      float crease = fbm(u*6., vec2(6.));
      return smoothstep(0.,.34,v.y)*.75 + smoothstep(0.,.4,v2.y)*.18 + crease*.9;
    }`, 1.6);

  /* ---------- 地板：人字拼 ---------- */
  const herring = `
    // 返回 plank id 随机数；luv = 板内坐标（x 沿长边 0..4, y 0..1）
    float plank(vec2 u, out vec2 luv){
      vec2 p = u*16.; const float n = 4.;
      vec2 c = floor(p), f = fract(p);
      float k = mod(c.x - c.y, 2.*n);
      vec2 id;
      if(k < n){ luv = vec2(k + f.x, f.y); id = vec2(c.x-k, c.y); }
      else { float j = 2.*n-1.-k; luv = vec2(j + f.y, f.x); id = vec2(c.x, c.y-j)+vec2(31.,0.); }
      return h21(mod(id, 48.)+.5);
    }
    float edge(vec2 l){ float d = min(min(l.x,4.-l.x), min(l.y,1.-l.y)); return smoothstep(.0,.035,d); }`;
  L.floor = B.bake(2048, 2048, `${herring}
    vec4 tex(vec2 u){
      vec2 l; float id = plank(u,l); float e = edge(l);
      vec2 q = vec2(l.x*.25+id*7.3, l.y+id*13.7);
      float warp = fbm(q*vec2(4.,2.), vec2(64.))*.5;
      float g = fbm(vec2(q.x*6., (q.y+warp)*22.), vec2(512.))*.6 + vn(vec2(q.x*18.,q.y*140.),vec2(2048.))*.25
              + (.5+.5*sin((q.y+warp)*18.))*.18;
      vec3 col = mix(vec3(.085,.036,.014), vec3(.33,.165,.070), clamp(g,0.,1.));
      col *= .72 + id*.62;
      col = mix(col, col*vec3(1.08,.94,.86), h21(vec2(id,2.)));
      return vec4(col*mix(.18,1.,e), .30 + (1.-e)*.5 + g*.12);
    }`);
  L.floorN = B.normal(2048, 2048, `${herring}
    float height(vec2 u){ vec2 l; float id=plank(u,l);
      return edge(l)*2.2 + (l.y-.5)*(id-.5)*.5 + (l.x-2.)*(h21(vec2(id,9.))-.5)*.16
             + vn(vec2(l.x*6.+id*90., l.y*50.), vec2(4096.))*.10; }`, 0.9);

  /* ---------- 墙面：细腻的艺术涂料 ---------- */
  L.plasterN = B.normal(1024, 1024, `
    float height(vec2 u){ return fbm(u*10.,vec2(10.))*2.2 + fbm(u*48.,vec2(48.))*.8 + vn(u*300.,vec2(300.))*.12; }`, 1.1);

  /* ---------- 地毯绒 ---------- */
  L.pileN = B.normal(512, 512, `
    float height(vec2 u){ vec3 v=voro(u*72.,vec2(72.)); return (1.-v.x)*1.3 + vn(u*256.,vec2(256.))*.5; }`, 1.5);

  /* ---------- 拉丝金属 ---------- */
  L.brushedN = B.normal(1024, 512, `
    float height(vec2 u){ return vn(u*vec2(6.,480.),vec2(6.,480.))*.5 + vn(u*vec2(14.,220.)+3.,vec2(14.,220.))*.5; }`, 0.22);

  /* ---------- 大理石 ---------- */
  L.marble = B.bake(1024, 1024, `
    vec4 tex(vec2 u){
      vec2 w = u + (vec2(fbm(u*4.,vec2(4.)), fbm(u*4.+9.,vec2(4.)))-.5)*.55;
      float v = abs(fbm(w*3.,vec2(3.))-.5)*2.; float v2 = abs(fbm(w*7.+2.,vec2(7.))-.5)*2.;
      float vein = pow(1.-v, 22.) + pow(1.-v2, 34.)*.5;
      vec3 c = mix(vec3(.012,.013,.015), vec3(.055,.055,.06), fbm(u*6.,vec2(6.)));
      c = mix(c, vec3(.62,.52,.38), clamp(vein,0.,1.)*.75);
      return vec4(c,1.);
    }`);

  L.canvas = (w, h, draw, opt = {}) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = opt.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.anisotropy = B.aniso;
    if (opt.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(opt.repeat[0], opt.repeat[1]); }
    return t;
  };
  return L;
}

/* 共享同一张贴图数据、但平铺次数不同的副本 */
function tiled(tex, rx, ry, rot = 0) {
  const t = tex.clone();
  // 渲染目标的贴图没有 CPU 端数据，clone 后要手动指向同一张显存贴图
  if (tex.isRenderTargetTexture) {
    const pr = tiled.renderer.properties, src = pr.get(tex), dst = pr.get(t);
    dst.__webglTexture = src.__webglTexture; dst.__webglInit = true; dst.__version = t.version;
    t.addEventListener = () => {};
  }
  t.repeat.set(rx, ry);
  t.rotation = rot;
  return t;
}

/* ---------- 球面贴图（等距柱状投影，2:1） ---------- */
function drawBallTexture(lib, id) {
  return lib.canvas(2048, 1024, (g, w, h) => {
    const IVORY = '#f3ecdc';
    if (id === 0) {
      g.fillStyle = '#f7f2e6'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#b5161c';
      const rr = h * 0.036;
      for (const u of [0, 0.25, 0.5, 0.75, 1]) { g.beginPath(); g.arc(u * w, h / 2, rr, 0, 7); g.fill(); }
      g.fillRect(0, 0, w, rr); g.fillRect(0, h - rr, w, rr);
      return;
    }
    const color = BALL_COLORS[id];
    if (isStripe(id)) {
      g.fillStyle = IVORY; g.fillRect(0, 0, w, h);
      g.fillStyle = color; g.fillRect(0, h * 0.255, w, h * 0.49);
    } else { g.fillStyle = color; g.fillRect(0, 0, w, h); }
    const nr = h * 0.128;
    for (const u of [0.25, 0.75]) {
      const cx = u * w, cy = h / 2;
      g.fillStyle = IVORY; g.beginPath(); g.arc(cx, cy, nr, 0, 7); g.fill();
      g.strokeStyle = 'rgba(20,16,12,.85)'; g.lineWidth = h * 0.006;
      g.beginPath(); g.arc(cx, cy, nr * 0.86, 0, 7); g.stroke();
      g.fillStyle = '#120f0d';
      g.font = `700 ${nr * (id >= 10 ? 1.02 : 1.28)}px "Helvetica Neue", Arial, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      const m = g.measureText(String(id));
      g.fillText(String(id), cx, cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
      if (id === 6 || id === 9) g.fillRect(cx - nr * 0.27, cy + nr * 0.56, nr * 0.54, nr * 0.085);
    }
  });
}
