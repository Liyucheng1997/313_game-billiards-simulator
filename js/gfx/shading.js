/* ============================================================
 * gfx/shading.js — 球台专用着色
 *   给 three 的标准材质注入三件事（都在世界坐标里解析求解，无噪点）：
 *   1. 灯箱面光源的软阴影：球（球体）和球杆（胶囊）挡住灯箱多少
 *   2. 接触遮蔽 AO：球和台面、球和球之间的暗角
 *   3. 反射：从表面射出一条反射光线，真的去和「其他球 / 台呢 / 木边 / 灯箱」求交，
 *      其余方向才取房间环境贴图 —— 球面上能看到灯箱、台呢和旁边的球
 * ============================================================ */

const TableShade = (() => {
  const N = 16;
  const v4 = () => Array.from({ length: N }, () => new THREE.Vector4(0, -9, 0, 0));
  const U = {
    uBall: { value: v4() },          // xyz 球心（世界坐标 m），w 半径（0 = 不存在）
    uBallQ: { value: v4() },         // 姿态四元数（世界 → 判断花色带）
    uBallC: { value: v4() },         // rgb 颜色，w：0 全色 1 花色 2 白球
    uLamp: { value: new THREE.Vector4(1.12, 0.30, 1.25, 1) },   // 半长 半宽 高度 亮度
    uN: { value: 16 }, uLN: { value: 5 },
    uFloorCol: { value: new THREE.Color(0.030, 0.017, 0.010) },
    uLampCol: { value: new THREE.Color(1, 0.955, 0.88) },
    uCueA: { value: new THREE.Vector4(0, -9, 0, 0) },           // 杆头 xyz + 半径
    uCueB: { value: new THREE.Vector4(1, -9, 0, 0) },           // 杆尾 xyz + 半径（A.w=0 表示无杆）
    uClothCol: { value: new THREE.Color(0.02, 0.2, 0.1) },
    uWoodCol: { value: new THREE.Color(0.10, 0.042, 0.018) },
    uTbl: { value: new THREE.Vector4(1.27, 0.635, 0.05, 0.115) },  // 半长 半宽 库深 木边宽
  };

  const PARS = /* glsl */`
    uniform vec4 uBall[16]; uniform vec4 uBallQ[16]; uniform vec4 uBallC[16];
    uniform int uN, uLN;                    // 动态循环上界：避免编译器展开，首次编译快很多
    uniform vec4 uLamp; uniform vec3 uLampCol; uniform vec4 uCueA, uCueB;
    uniform vec3 uClothCol, uWoodCol, uFloorCol; uniform vec4 uTbl;
    varying vec3 vWPos;

    // 角半径 ar 的遮挡物遮住角半径 al 的光源的比例；s = 两者中心的夹角
    float coverage(float ar, float al, float s){
      float full = min(1., (ar*ar)/(al*al));
      return full * (1. - smoothstep(abs(ar-al), ar+al, s));
    }

    // 灯箱可见度（0-1）：灯箱切成 5 段，逐段算被球 / 球杆挡了多少
    float lampVisibility(vec3 P, vec3 Nw){
      float vis = 0., tot = 0.;
      for(int k=0;k<uLN;k++){
        vec3 Lp = vec3((float(k)-2.)*.4*uLamp.x, uLamp.z, 0.);
        vec3 L = Lp-P; float D = length(L); L /= D;
        float w = max(0., dot(Nw,L)*.9+.1)/(D*D)*max(0.,L.y);
        float al = .27/D, v = 1.;
        for(int i=0;i<uN;i++){
          vec4 b = uBall[i]; if(b.w<=0.) continue;
          vec3 oc = b.xyz-P; float t = dot(oc,L);
          if(t<=0.001 || dot(oc,oc) < b.w*b.w*1.03) continue;
          float d2 = max(0., dot(oc,oc)-t*t);
          if(d2 > .0225) continue;
          v *= 1. - coverage(b.w/t, al, sqrt(d2)/t);
        }
        if(uCueA.w>0.){
          // 光线与杆轴的最近点
          vec3 u = uCueB.xyz-uCueA.xyz, w0 = P-uCueA.xyz;
          float a=dot(u,u), b=dot(u,L), d=dot(u,w0), e=dot(L,w0);
          float s = clamp((d-b*e)/max(a-b*b,1e-6), 0., 1.);
          vec3 q = uCueA.xyz+u*s-P; float t = dot(q,L);
          if(t>.0005){
            float r = mix(uCueA.w,uCueB.w,s);
            float dd = sqrt(max(0.,dot(q,q)-t*t));
            float ar = r/t, sp = dd/t;
            v *= 1. - min(1.,ar/al*.95)*(1.-smoothstep(abs(ar-al)*.6, ar+al, sp));
          }
        }
        vis += v*w; tot += w;
      }
      return tot>0. ? vis/tot : 1.;
    }

    float ballAO(vec3 P, vec3 Nw){
      float o = 1.;
      for(int i=0;i<uN;i++){
        vec4 b = uBall[i]; if(b.w<=0.) continue;
        vec3 d = b.xyz-P; float l2 = dot(d,d);
        if(l2 < b.w*b.w*1.03 || l2 > .02) continue;
        float l = sqrt(l2);
        o *= 1. - clamp(dot(Nw,d/l)*.75+.25,0.,1.)*(b.w*b.w/l2)*.92;
      }
      return o;
    }

    vec3 qrotInv(vec4 q, vec3 v){ vec3 u=-q.xyz; return v+2.*cross(u,cross(u,v)+q.w*v); }

    float lampPattern(vec3 h, float blur){
      vec2 q = abs(h.xz)/uLamp.xy; float e = .02+blur;
      float m = smoothstep(1.+e,1.-e,q.x)*smoothstep(1.+e*uLamp.x/uLamp.y,1.-e*uLamp.x/uLamp.y,q.y);
      // 灯箱里的分格
      float c = abs(fract((h.x/uLamp.x*.5+.5)*3.)-.5)*2.;
      m *= mix(1., smoothstep(1.,.955,c), step(q.x,.98)*clamp(1.-blur*6.,0.,1.));
      return m*(1.-.25*min(1.,q.y*q.y))/(1.+blur*2.4+blur*blur*2.);     // 越糊越暗，能量守恒
    }

    vec3 clothAt(vec3 h){
      float fall = 1./(1.+.28*dot(h.xz*vec2(.62,1.),h.xz*vec2(.62,1.)));
      float ao = 1.;
      for(int i=0;i<uN;i++){ vec4 b=uBall[i]; if(b.w<=0.) continue;
        vec2 d=h.xz-b.xz; float l=dot(d,d)/(b.w*b.w); ao *= 1.-.8*exp(-l*.85); }
      return uClothCol*fall*ao*1.05;
    }

    // 反射光线求交。rough 用来糊边
    vec3 traceTable(vec3 ro, vec3 rd, float rough, vec3 envCol, int selfSkip){
      float best = 1e5; int hit = -1;
      for(int i=0;i<uN;i++){
        vec4 b=uBall[i]; if(b.w<=0.) continue;
        vec3 oc=ro-b.xyz; float c=dot(oc,oc)-b.w*b.w;
        if(selfSkip==1 && c < b.w*b.w*.06) continue;        // 自己
        float bb=dot(oc,rd), dsc=bb*bb-c;
        if(dsc>0.){ float t=-bb-sqrt(dsc); if(t>.0004 && t<best){best=t;hit=i;} }
      }
      if(hit>=0){
        vec4 b=uBall[hit]; vec3 p=ro+rd*best; vec3 n=(p-b.xyz)/b.w;
        vec3 l=qrotInv(uBallQ[hit],n);
        vec4 c=uBallC[hit]; vec3 col=c.rgb;
        if(c.w>.5 && c.w<1.5) col=mix(col,vec3(.86,.80,.68),smoothstep(.68,.72,abs(l.y)));
        if(c.w<1.5) col=mix(vec3(.86,.80,.68),col,smoothstep(.36,.40,length(vec2(l.x,l.y)))) ;
        float dif=max(0.,n.y*.8+.2)*.95+.05;
        vec3 o = col*dif + uClothCol*col*max(0.,-n.y)*.6;
        vec3 r2=reflect(rd,n);
        if(r2.y>0.){ vec3 h=p+r2*((uLamp.z-p.y)/r2.y); o += uLampCol*uLamp.w*lampPattern(h,.05)*.05; }
        return o;
      }
      if(ro.y<-.03 && rd.y>0.){                             // 球架上的球：头顶是台边，看不到灯箱
        vec3 h=ro+rd*((-.02-ro.y)/rd.y); vec2 e=uTbl.xy+uTbl.z+uTbl.w-.004;
        if(abs(h.x)<e.x && abs(h.z)<e.y) return uWoodCol*.12;
      }
      if(rd.y>0.0001){
        float t=(uLamp.z-ro.y)/rd.y;
        if(t>0.){ vec3 h=ro+rd*t; float m=lampPattern(h, rough*1.8*min(t,3.));
          return mix(envCol, uLampCol*uLamp.w, m); }
        return envCol;
      }
      if(rd.y<-0.0001){
        vec2 o=uTbl.xy;                                     // 库边立面
        float tx = rd.x>0. ? (o.x-ro.x)/rd.x : (-o.x-ro.x)/rd.x;
        float tz = rd.z>0. ? (o.y-ro.z)/rd.z : (-o.y-ro.z)/rd.z;
        float tf = ro.y<.045 && ro.y>-.001 ? (0.-ro.y)/rd.y : (0.-ro.y)/rd.y;
        vec3 h = ro+rd*tf;
        if(abs(h.x)<o.x && abs(h.z)<o.y) return clothAt(h);
        vec2 r=o+uTbl.zw.x; float tr=(.04-ro.y)/rd.y; vec3 k=ro+rd*max(tr,0.);
        if(abs(k.x)<r.x && abs(k.z)<r.y) return uClothCol*.55;
        vec2 e=o+uTbl.z+uTbl.w;
        if(abs(k.x)<e.x && abs(k.z)<e.y) return uWoodCol*.8;
        return mix(uFloorCol, envCol, smoothstep(-.25,-.02,rd.y));   // 台外朝下：地板
      }
      return envCol;
    }
  `;

  /* opt.shadow：接收解析软阴影 + AO；opt.reflect：用求交反射代替环境贴图；opt.ball：是球（忽略自身） */
  function apply(mat, opt = {}) {
    mat.userData.tableShade = opt;
    mat.onBeforeCompile = (sh) => {
      for (const k in U) sh.uniforms[k] = U[k];
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\n vec4 wp_ = vec4(transformed,1.);\n #ifdef USE_INSTANCING\n wp_ = instanceMatrix*wp_;\n #endif\n vWPos = (modelMatrix*wp_).xyz;');
      let f = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS);
      if (opt.reflect) {
        // 该语句在 chunk 里首次出现的位置就是 getIBLRadiance（镜面反射）
        f = f.replace('#include <envmap_physical_pars_fragment>', THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
          'return envMapColor.rgb * envMapIntensity;',
          `return traceTable(vWPos, reflectVec, roughness, envMapColor.rgb*envMapIntensity, ${opt.ball ? 1 : 0});`));
        if (!f.includes('traceTable(vWPos')) console.warn('TableShade: 反射注入失败');
      }
      const code = [];
      if (opt.shadow) code.push(/* glsl */`
        vec3 Nw_ = normalize((vec4(normal,0.)*viewMatrix).xyz);
        float lv_ = lampVisibility(vWPos, Nw_), ao_ = ballAO(vWPos, Nw_);
        reflectedLight.directDiffuse *= lv_; reflectedLight.directSpecular *= lv_;
        reflectedLight.indirectDiffuse *= ao_;
        ${opt.bed ? `// 库边鼻线悬在台面上方，沿边一圈被遮住一部分光
        float dr_ = min(uTbl.x-abs(vWPos.x), uTbl.y-abs(vWPos.z));
        float rail_ = mix(.42, 1., smoothstep(-.004, .040, dr_));
        reflectedLight.directDiffuse *= rail_; reflectedLight.indirectDiffuse *= rail_*rail_;` : ''}
        #ifdef USE_SHEEN
          sheenSpecularDirect *= lv_; sheenSpecularIndirect *= ao_;
        #endif`);
      if (opt.bounce) code.push(/* glsl */`
        // 台面的绿光弹到库边立面
        reflectedLight.indirectDiffuse += uClothCol*diffuseColor.rgb*(1.-smoothstep(-.9,.75,Nw_.y))*ao_*1.35;`);
      if (opt.reflect && !opt.metal) code.push(/* glsl */`
        reflectedLight.directSpecular *= 0.;                 // 灯的高光由灯箱反射给出
        #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect *= 0.;
        #endif`);
      if (opt.ball) code.push(/* glsl */`
        // 台呢把绿光弹到球的下半部
        float dn_ = max(0.,-Nw_.y)*exp(-max(0.,vWPos.y)*9.);
        reflectedLight.indirectDiffuse += uClothCol*diffuseColor.rgb*dn_*.55;`);
      f = f.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + code.join('\n'));
      if (opt.reflect) opt.tail = 'outgoingLight = min(outgoingLight, vec3(' + (opt.metal ? '1.15' : '3.2') + '));';   // 压住尖锐高光，避免边缘闪烁
      if (opt.tail) f = f.replace('#include <opaque_fragment>', opt.tail + '\n#include <opaque_fragment>');
      sh.fragmentShader = f;
    };
    mat.customProgramCacheKey = () => 'tbl' + JSON.stringify(opt);
    return mat;
  }

  const sm = new THREE.Color();
  function setBallColor(id) {
    sm.set(BALL_COLORS[id]);                       // 已转为线性
    U.uBallC.value[id].set(sm.r, sm.g, sm.b, id === 0 ? 2 : isStripe(id) ? 1 : 0);
  }
  for (let i = 0; i < N; i++) setBallColor(i);

  return { U, apply };
})();
