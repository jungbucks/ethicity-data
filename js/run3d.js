/*
 * 3D 달리기(spec §4) — 레인 수는 임무 데이터(DR.Stream.laneCount: 기본 3, 4 임무만 4) — 러너 뒤에서 따라가는 카메라, 자동 전진.
 * 판정(잡기·벽)은 코스 z 좌표로 계산하고, 화면은 그 상태를 그린다. three.js 세계에서 앞쪽은 -z.
 * 테스트·조정용: step(dt)·peek()·setPaused()·finishNow()·course()·isTaken().
 * 끝맺음: 결승선을 지나면(또는 HP 0) 입력을 잠그고 감속 → 어두워짐 → onEnd → 다음 화면 밝아짐(config.finish). finishNow는 연출 없이 바로 끝난다.
 *   결승선 통과('arrive')만 감속하는 동안 주인공 머리 위에서 축하 별이 세 번 터진다(config.finish.stars, 2026-11-26 — 전의 솟는 "도착" 표지판은 뺌).
 */
(function (root) {
  'use strict';

  var VIEW_AHEAD = 150, VIEW_BEHIND = 12, ROAD_LEN = 220, LINE_GAP = 4, WALL_H = 1.05;
  var WALL_HINT_SEC = 2, RARE_HINT_LEAD = 1.5; // s — 첫 벽 안내·드문 카드 안내를 띄우는 시점(벽에 닿기 전)
  var S = null; // 현재 달리기 상태(한 번에 하나)
  var fadeTimer = null;

  function cfg() { return root.DR.config; }
  function lanes() { return S ? root.DR.Stream.laneCount(S.mission) : 3; }
  function laneX(l) { return (l - (lanes() - 1) / 2) * cfg().laneWidth; }
  function roadW() { return cfg().laneWidth * lanes() + 1.2; }
  // 불꽃 그림은 스크립트를 읽을 때 미리 받아 둔다(달리기 시작 전에 디코딩이 끝나게)
  var FIRE_IMG = null;
  if (root.DR.fireArt && root.Image) { FIRE_IMG = new root.Image(); FIRE_IMG.src = root.DR.fireArt.src; }
  function reducedMotion() { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }

  /* ---------- 텍스처 ---------- */
  function canvasTex(w, h, draw) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c);
    S.disposables.push(t);
    return t;
  }

  // label: "지지직" glyph 효과용으로 이름표 글자만 바꿔 그린다(없으면 원래 이름표)
  function cardTexture(mission, item, label) {
    var C = root.DR.Cards, id = C.artId(item);
    var n = parseInt(item.uid.slice(1), 10), variant = n % 3;
    var A = root.DR.CardArt;
    var word = mission.labelStyle === 'word' && !item.ambiguousId;
    var k = id + '|' + variant + '|' + A.photoId(mission, id, n) + (mission.labelStyle === 'word' ? '|' + A.wordsReady() + '|' + C.currentLabel(mission, item) : '') + (label ? '|glyph|' + label : '');
    if (S.cardTex[k]) return S.cardTex[k];
    var icons = C.iconsOf(mission, item);
    var t = canvasTex(400, 540, function (g, w, h) {
      g.fillStyle = '#f4f1ff'; roundRect(g, 0, 0, w, h, 18); g.fill();
      g.drawImage(A.card(mission, id, variant, 384, n), 16, 16, 368, 368);
      if (word) {
        // 4 임무 낱말판: 이름표 낱말을 크게(달리면서 손글씨와 맞춰 볼 수 있게). 보기 밖 낱말은 아래 한 줄로 알린다
        var lab = C.currentLabel(mission, item), inList = (mission.labels || []).some(function (l) { return l.id === lab; });
        g.fillStyle = C.labelColors[lab] || '#8ab5ce'; roundRect(g, 16, 396, 368, inList ? 128 : 100, 14); g.fill();
        g.fillStyle = '#10093a'; g.font = 'bold 66px "Malgun Gothic", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(label || C.labelShort(mission, lab), w / 2, inList ? 462 : 448, 340);
        if (!inList) { g.fillStyle = '#162535'; g.font = 'bold 26px "Malgun Gothic", sans-serif'; g.fillText('보기에 없는 낱말', w / 2, 520); }
        return;
      }
      var size = 60, gap = 8, x0 = (w - (icons.length * size + (icons.length - 1) * gap)) / 2;
      icons.forEach(function (n, i) { g.drawImage(A.icon(n, 64), x0 + i * (size + gap), 400, size, size); });
      g.fillStyle = '#162535'; g.font = 'bold 22px "Malgun Gothic", sans-serif'; g.textAlign = 'center';
      g.fillText(item.ambiguousId ? '판단 필요' : label || C.cardLabel(mission, item), w / 2, 508, w - 24);
    });
    S.cardTex[k] = t;
    return t;
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  /* ---------- "지지직"(js/glitch.js — 연출만) ---------- */
  // 효과 그림 두 장(번갈아)을 처음 켜질 때 한 번 만든다. 원래 그림(base)은 카드 텍스처 그대로
  function glitchFrames(item) {
    if (S.glitchTex[item.uid]) return S.glitchTex[item.uid];
    var G = root.DR.Glitch, base = cardTexture(S.mission, item).image, frames;
    if (item.glitch === 'glyph') {
      var label = S.mission.labelStyle === 'word' ? root.DR.Cards.labelShort(S.mission, root.DR.Cards.currentLabel(S.mission, item)) : root.DR.Cards.cardLabel(S.mission, item);
      frames = [0, 1].map(function (f) { return cardTexture(S.mission, item, G.scramble(label, f, item.uid)); });
    } else {
      frames = [0, 1].map(function (f) {
        var t = new THREE.CanvasTexture(item.glitch === 'rgb' ? G.rgbCanvas(base, f) : G.stripeCanvas(base, f, item.uid));
        S.disposables.push(t);
        return t;
      });
    }
    S.glitchTex[item.uid] = frames;
    return frames;
  }

  // 멀 때만 효과(period마다 잠깐), clearDist 안으로 한 번 들어오면 계속 선명. 움직임 줄이기 = 효과 없이 테두리만 흐리게
  function updateGlitch(it, m, d, speed, rm) {
    var c = cfg(), G = root.DR.Glitch, gl = m.userData.glitch;
    var far = !S.glitchClear.has(it.uid) && d > G.clearDist(speed, c);
    if (!far) S.glitchClear.add(it.uid);
    var frame = far && !rm ? G.burst(S.t, it.uid, c) : -1;
    var tex = frame < 0 ? gl.base : glitchFrames(it)[frame];
    if (m.userData.face.material.map !== tex) m.userData.face.material.map = tex;
    m.userData.face.position.x = frame >= 0 && it.glitch === 'stripe' ? (frame ? 0.12 : -0.12) : 0; // 좌우 밀림
    m.userData.frame.material.opacity = far && rm ? 0.45 : 0.9;
    S.glitchNow[it.uid] = { frame: frame, soft: far && rm, far: far };
  }

  /* ---------- 장면 만들기 ---------- */
  function buildScene() {
    var scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x2a1a6e, 50, VIEW_AHEAD);
    scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x2a1a6e, 1.1));
    var sun = new THREE.DirectionalLight(0xffffff, 0.6); sun.position.set(3, 8, 4); scene.add(sun);

    var W = roadW();
    // 땅: 어두운 판 + 넓은 격자
    var groundTex = canvasTex(64, 64, function (g, w, h) {
      g.fillStyle = '#140d36'; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(180,107,255,.35)'; g.fillRect(0, 0, w, 2); g.fillRect(0, 0, 2, h);
    });
    groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping; groundTex.repeat.set(30, ROAD_LEN / 8);
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(240, ROAD_LEN), new THREE.MeshBasicMaterial({ map: groundTex }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02;
    scene.add(ground);
    // 도로: 남보라 + 분홍 가로줄(LINE_GAP마다)
    var roadTex = canvasTex(32, 32, function (g, w, h) {
      g.fillStyle = '#1f1652'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#637c91'; g.fillRect(0, 0, w, 2);
    });
    roadTex.wrapS = roadTex.wrapT = THREE.RepeatWrapping; roadTex.repeat.set(1, ROAD_LEN / LINE_GAP);
    var road = new THREE.Mesh(new THREE.PlaneGeometry(W, ROAD_LEN), new THREE.MeshBasicMaterial({ map: roadTex }));
    road.rotation.x = -Math.PI / 2;
    scene.add(road);
    // 레인 구분선(시안)
    var lines = new THREE.Group();
    var half = lanes() / 2, fs = [];
    for (var lf = -half; lf <= half + 1e-9; lf++) fs.push(lf); // 경계 = 레인 수 + 1개(바깥 2개는 굵게)
    fs.forEach(function (f) {
      var m = new THREE.Mesh(new THREE.PlaneGeometry(Math.abs(f) === half ? 0.16 : 0.08, ROAD_LEN), new THREE.MeshBasicMaterial({ color: 0x7ff9ff }));
      m.rotation.x = -Math.PI / 2; m.position.set(f * cfg().laneWidth, 0.01, 0);
      lines.add(m);
    });
    scene.add(lines);

    // 옆 빌딩(재사용 — 뒤로 지나가면 앞으로 옮긴다)
    var buildings = [], span = 26 * 12;
    var edgeCols = [0x7ff9ff, 0x81a6ce, 0xb4a1df];
    for (var side = -1; side <= 1; side += 2) {
      for (var i = 0; i < 26; i++) {
        var h = 4 + Math.random() * 16, w = 3 + Math.random() * 4;
        var geo = new THREE.BoxGeometry(w, h, 8);
        var box = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x1c1446 }));
        var edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: edgeCols[i % 3] }));
        box.add(edges);
        box.position.set(side * (W / 2 + 4 + Math.random() * 7 + w / 2), h / 2, -i * 12);
        scene.add(box); buildings.push(box);
      }
    }

    // 러너 — 고른 주인공(공통 팩 온유·다온, js/hero-model.js)의 3D 모델. 모델 데이터가 없으면 아래 도형 러너
    var runner = new THREE.Group();
    var hero = DR.HeroModel && DR.HeroModel.build(S.heroId);
    if (hero) {
      runner.add(hero.group);
      scene.add(runner);
      // 팔은 몸통에 붙어 있어 흔들지 않는다(빈 축) — animate가 같은 이름으로 다룬다
      var still = function () { return new THREE.Group(); };
      return finishScene({ la: still(), ra: still(), ll: hero.legs[0], rl: hero.legs[1] });
    }
    var suit = new THREE.MeshLambertMaterial({ color: 0xffd24a }), skin = new THREE.MeshLambertMaterial({ color: 0xffe3b0 }), dark = new THREE.MeshLambertMaterial({ color: 0x3b2f7a });
    var body = new THREE.Mesh(new THREE.CapsuleGeometry(0.33, 0.6, 4, 10), suit); body.position.y = 1.15; runner.add(body);
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 16, 12), skin); head.position.y = 1.85; runner.add(head);
    var visor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.1), new THREE.MeshBasicMaterial({ color: 0x7ff9ff })); visor.position.set(0, 1.88, -0.24); runner.add(visor);
    var bag = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.5, 0.22), dark); bag.position.set(0, 1.2, 0.36); runner.add(bag);
    function limb(x, y, len, mat) {
      var pivot = new THREE.Group(); pivot.position.set(x, y, 0);
      var m = new THREE.Mesh(new THREE.BoxGeometry(0.15, len, 0.15), mat); m.position.y = -len / 2; pivot.add(m);
      runner.add(pivot); return pivot;
    }
    scene.add(runner);
    return finishScene({ la: limb(-0.42, 1.45, 0.55, suit), ra: limb(0.42, 1.45, 0.55, suit), ll: limb(-0.17, 0.75, 0.72, dark), rl: limb(0.17, 0.75, 0.72, dark) });

    // 나머지 장면(속도선·벽 텍스처)은 어느 러너든 같다
    function finishScene(limbs) {
    // 속도선
    var N = 40, pos = new Float32Array(N * 6);
    var speedGeo = new THREE.BufferGeometry(); speedGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    var speedLines = new THREE.LineSegments(speedGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
    speedLines.frustumCulled = false;
    var seeds = [];
    for (var s = 0; s < N; s++) seeds.push({ x: (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 7), y: 0.5 + Math.random() * 5, d: Math.random() * 60 });
    scene.add(speedLines);

    // 벽 텍스처(지직거리는 분홍)
    var wallTex = canvasTex(64, 24, function (g, w, h) {
      for (var y = 0; y < h; y += 2) for (var x = 0; x < w; x += 2) { g.fillStyle = Math.random() < 0.3 ? '#ffffff' : (Math.random() < 0.5 ? '#ff5fb0' : '#c2307f'); g.fillRect(x, y, 2, 2); }
    });
    wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
    wallTex.magFilter = THREE.NearestFilter;

    return { scene: scene, ground: ground, groundTex: groundTex, road: road, lines: lines, buildings: buildings, span: span, runner: runner, limbs: limbs, hero: !!hero,
      speedLines: speedLines, speedPos: pos, speedSeeds: seeds, wallTex: wallTex };
    }
  }

  /* ---------- 물체(카드·벽) ---------- */
  function makeItemMesh(item) {
    var g = new THREE.Group();
    if (item.kind === 'card') {
      var frame = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 3.1), new THREE.MeshBasicMaterial({ color: 0x3b2f7a, transparent: true, opacity: 0.9 }));
      var faceTex = cardTexture(S.mission, item);
      var face = new THREE.Mesh(new THREE.PlaneGeometry(2.12, 2.86), new THREE.MeshBasicMaterial({ map: faceTex, transparent: true }));
      face.position.z = 0.01;
      g.add(frame); g.add(face);
      g.userData = { frame: frame, face: face };
      if (item.glitch) g.userData.glitch = { base: faceTex };
      g.position.set(laneX(item.lane), 1.45, -item.z);
    } else if (item.kind === 'fire') {
      var flameTex = canvasTex(128, 192, function (g) {
        g.fillStyle = '#ff6832'; g.beginPath(); g.moveTo(64, 4); g.bezierCurveTo(100, 50, 60, 62, 105, 91); g.bezierCurveTo(150, 150, 95, 190, 64, 188); g.bezierCurveTo(4, 190, 0, 133, 30, 83); g.quadraticCurveTo(22, 135, 52, 107); g.quadraticCurveTo(82, 70, 64, 4); g.fill();
        g.fillStyle = '#ffe595'; g.beginPath(); g.moveTo(70, 85); g.bezierCurveTo(98, 145, 88, 180, 60, 181); g.bezierCurveTo(28, 178, 34, 140, 70, 85); g.fill();
      });
      // 그림 = 데이터 글리치 불(assets/fx/fire-glitch.js, 2026-11-26). 그림이 없거나 아직 못 읽었으면 위의 Canvas 불꽃
      var glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: fireTexture() || flameTex, transparent: true, depthTest: false }));
      glow.scale.set(1.8, 2.7, 1); g.add(glow);
      var stripes = canvasTex(128, 128, function (g) {
        g.fillStyle = '#b51d32'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#ffb4a6'; g.lineWidth = 18;
        for (var x = -128; x < 256; x += 48) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 128, 128); g.stroke(); }
      });
      stripes.wrapS = stripes.wrapT = THREE.RepeatWrapping; stripes.repeat.set(1, 5);
      var mark = new THREE.Mesh(new THREE.PlaneGeometry(cfg().laneWidth * 0.92, 28), new THREE.MeshBasicMaterial({ map: stripes, transparent: true, opacity: 0, depthWrite: false }));
      mark.rotation.x = -Math.PI / 2;
      mark.position.set(laneX(item.lane), 0.03, -item.z);
      S.view.scene.add(mark);
      g.userData = { glow: glow, mark: mark };
      g.position.set(laneX(item.lane), 1.1, -item.z);
    } else {
      // 서 있는 반투명 노이즈 벽(주인공 허리 높이) + 윗면 띠 — 멀리서도, 뒤 카드와도 구분되게
      var wall = new THREE.Mesh(new THREE.BoxGeometry(cfg().laneWidth * 0.94, WALL_H, 0.3), new THREE.MeshBasicMaterial({ map: S.view.wallTex, transparent: true, opacity: S.view.wallOpacity || 0.72, depthWrite: false }));
      var cap = new THREE.Mesh(new THREE.BoxGeometry(cfg().laneWidth * 0.94, 0.09, 0.34), new THREE.MeshBasicMaterial({ color: 0xffa2d3 }));
      cap.position.y = WALL_H / 2;
      g.add(wall); g.add(cap);
      g.position.set(laneX(item.lane), WALL_H / 2, -item.z);
    }
    S.view.scene.add(g);
    return g;
  }

  // 불꽃 그림 텍스처(달리기 한 판에 하나를 모든 불꽃이 같이 쓴다). data URL 그림이라 file://에서도 오염 없이 올라간다
  function fireTexture() {
    if (S.view.fireTex !== undefined) return S.view.fireTex;
    var ok = FIRE_IMG && FIRE_IMG.complete && FIRE_IMG.naturalWidth > 0;
    if (!ok) return null;   // 다음 불꽃에서 다시 본다
    var t = new THREE.Texture(FIRE_IMG);
    t.magFilter = THREE.NearestFilter; t.needsUpdate = true;   // 픽셀 조각이 뭉개지지 않게
    S.disposables.push(t);
    return (S.view.fireTex = t);
  }

  // 결승 게이트(코스 끝 z, 마지막 config.finish.gate초 구간부터 보인다)
  function makeGate() {
    var W = roadW(), H = 5.2, g = new THREE.Group();
    var post = new THREE.MeshBasicMaterial({ color: 0x7ff9ff, transparent: true }); // 투명 = 결승선을 지난 뒤 흐려지게(표지판 쪽으로 눈이 가게)
    [-1, 1].forEach(function (side) {
      var p = new THREE.Mesh(new THREE.BoxGeometry(0.3, H, 0.3), post);
      p.position.set(side * W / 2, H / 2, 0); g.add(p);
    });
    var tex = canvasTex(512, 96, function (c, w, h) {
      for (var x = 0; x < w; x += 24) for (var y = 0; y < h; y += 24) { c.fillStyle = ((x + y) / 24) % 2 ? '#ffffff' : '#1f1652'; c.fillRect(x, y, 24, 24); }
      c.fillStyle = '#1f1652'; c.fillRect(150, 10, 212, 76);
      c.fillStyle = '#ffd24a'; c.font = 'bold 60px "Malgun Gothic", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('도착', w / 2, h / 2 + 2);
    });
    var banner = new THREE.Mesh(new THREE.PlaneGeometry(W, W * 96 / 512), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
    banner.position.set(0, H, 0); g.add(banner);
    g.userData.mats = [post, banner.material];
    g.position.set(0, 0, -S.course.length);
    g.visible = false;
    S.view.scene.add(g);
    return g;
  }

  // 결승 축하 별(2026-11-26 사용자 결정 — 전의 솟는 "도착" 표지판은 게이트 "도착"과 겹쳐 뺐다): 결승선('arrive')을 지나 감속하는 동안
  // 주인공 머리 위에서 별이 세 번 터진다(config.finish.stars). HP 0엔 없음. 움직임 줄이기 = 터지지 않고 머리 위에 별 셋이 가만히.
  // 별 = 흰 별 그림 한 장을 색만 바꿔 쓰는 스프라이트(출발 때 그려 둠). 재질은 장면에 있어 stop()이 함께 치운다.
  function makeStarTex() {
    var tex = canvasTex(128, 128, function (c, w, h) {
      c.translate(w / 2, h / 2 + 4);
      c.beginPath();
      for (var i = 0; i < 10; i++) { var r = i % 2 ? 24 : 56, an = -Math.PI / 2 + i * Math.PI / 5; c[i ? 'lineTo' : 'moveTo'](Math.cos(an) * r, Math.sin(an) * r); }
      c.closePath();
      c.lineJoin = 'round'; c.lineWidth = 10; c.strokeStyle = '#ffffff'; c.stroke();
      c.fillStyle = '#ffffff'; c.fill();
    });
    if (S.renderer.initTexture) S.renderer.initTexture(tex);
    return tex;
  }
  var STAR_COLS = [0xffd24a, 0xffffff, 0x7ff9ff, 0xffd24a, 0xff9fd0];
  function addStar(x, y, vx, vy, size, col) {
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: S.view.starTex, color: col, transparent: true, depthTest: false, fog: false }));
    sp.name = 'finish-star'; sp.renderOrder = 5;
    S.view.scene.add(sp);
    var st = { sp: sp, x: x, y: y, vx: vx, vy: vy, size: size, t: 0 };
    S.stars.list.push(st);
    return st;
  }
  function placeStar(st, k, alpha) {
    var r = S.view.runner.position;
    st.sp.position.set(r.x + st.x, st.y, r.z);
    st.sp.scale.set(st.size * k, st.size * k, 1);
    st.sp.material.opacity = alpha;
  }
  function beginStars(reduced) {
    var c = cfg().finish.stars;
    S.stars = { t: 0, pops: 0, reduced: reduced, list: [] };
    if (reduced) [-0.7, 0, 0.7].forEach(function (x, i) { placeStar(addStar(x, c.height + (i === 1 ? 0.35 : 0), 0, 0, 0.6, STAR_COLS[i]), 1, 1); });
  }
  function updateStars(dt) {
    var st = S.stars, c = cfg().finish.stars;
    if (!st || st.reduced) return;
    st.t += dt;
    while (st.pops < c.at.length && st.t >= c.at[st.pops]) {   // 팡 · 팡 · 팡 — 왼쪽·오른쪽·가운데 위
      var cx = [-0.6, 0.6, 0][st.pops % 3], cy = c.height + [0, 0.15, 0.5][st.pops % 3];
      for (var i = 0; i < c.count; i++) {
        var an = Math.PI * 2 * i / c.count + st.pops * 0.6, v = 1.5 + (i % 2) * 0.9;
        addStar(cx, cy, Math.cos(an) * v, Math.sin(an) * v + 0.6, i % 2 ? 0.42 : 0.62, STAR_COLS[(i + st.pops) % STAR_COLS.length]);
      }
      st.pops++;
      root.DR.Sfx.play('perfect');
    }
    st.list = st.list.filter(function (o) {
      o.t += dt;
      var a = o.t / c.life;
      if (a >= 1) { S.view.scene.remove(o.sp); o.sp.material.dispose(); return false; }
      o.x += o.vx * dt; o.y += o.vy * dt; o.vx *= 1 - 2.2 * dt; o.vy = o.vy * (1 - 2.2 * dt) - 1.2 * dt;
      var pop = o.t < 0.12 ? o.t / 0.12 * 1.25 : 1 + 0.25 * Math.max(0, 1 - (o.t - 0.12) / 0.1);   // 톡 튀어나와 살짝 커졌다 제 크기
      placeStar(o, pop, a < 0.55 ? 1 : Math.max(0, 1 - (a - 0.55) / 0.45));
      return true;
    });
  }

  function removeMesh(uid) {
    var m = S.meshes[uid];
    if (!m) return;
    if (m.userData.mark) { S.view.scene.remove(m.userData.mark); m.userData.mark.geometry.dispose(); m.userData.mark.material.dispose(); }
    S.view.scene.remove(m);
    m.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    delete S.meshes[uid];
  }

  /* ---------- 상태 ---------- */
  function currentSpeed() {
    var c = cfg(), progress = Math.min(1, S.z / S.course.length);
    if (S.finishing) { var f = S.finishing; return f.speed0 * Math.pow(1 - Math.min(1, f.slow > 0 ? f.t / f.slow : 1), 1.6); } // 끝맺음: 부드럽게 멈춘다
    var rush = 1 + (c.bagFullRush.speed - 1) * S.rushAmt;
    return c.baseSpeed * (1 + c.speedRamp * progress) * (S.t < S.slowedUntil ? c.wallSlow.factor : 1) * rush;
  }

  // 이 카드 앞(같은 레인, 러너와 카드 사이)에 아직 지나지 않은 벽이 있나 — 있으면 카드는 3D로만 그린다(벽이 앞에 보이게)
  function behindWall(it) {
    return S.course.items.some(function (w) { return w.kind === 'wall' && w.lane === it.lane && w.z > S.z && w.z < it.z; });
  }

  function bagCount() { return S.startBag + S.grabbed.length; }

  function updateHud() {
    // 값이 바뀔 때만 DOM에 쓴다(매 프레임 같은 값을 다시 쓰면 배치 계산이 다시 돈다 — 2026-11-10)
    var el = document.querySelector('#hud-bag b'), bagText = bagCount() + '/' + S.bagMax;
    if (el && el.textContent !== bagText) {
      el.textContent = bagText;
      var meter = el.parentNode.querySelector('.bag-meter');
      if (meter) {
        meter.style.setProperty('--slots', S.bagMax);
        meter.style.setProperty('--filled', (100 * bagCount() / S.bagMax) + '%');
      }
    }
    var box = document.getElementById('hud-bag');
    if (box) { box.classList.toggle('full', bagCount() >= S.bagMax); if (S.t > (S.emptyUntil || 0)) box.classList.remove('empty-grab'); }
    var hpBox = document.getElementById('hud-hp');
    if (hpBox) {
      if (hpBox.children.length !== cfg().hp) {
        hpBox.innerHTML = '';
        for (var h = 0; h < cfg().hp; h++) { var sp = document.createElement('span'); sp.className = 'heart'; hpBox.appendChild(sp); }
      }
      Array.prototype.forEach.call(hpBox.children, function (el, k) { el.classList.toggle('on', k < S.hp); });
      var hpLabel = 'HP ' + S.hp + '/' + cfg().hp;
      if (hpBox.getAttribute('aria-label') !== hpLabel) hpBox.setAttribute('aria-label', hpLabel);
    }
    var p = document.querySelector('#hud-progress i');
    if (p) p.style.width = Math.min(100, (S.z / S.course.length) * 100) + '%';
  }

  function bump() {
    var box = document.getElementById('hud-bag');
    if (!box) return;
    box.classList.remove('bump'); void box.offsetWidth; box.classList.add('bump');
  }

  function take(item, perfect) {
    S.emptyUntil = 0; document.getElementById('hud-bag').classList.remove('empty-grab');
    S.feedback.take(item, S.t);
    S.taken.add(item.uid);
    var g = { uid: item.uid };
    if (item.key) g.key = item.key;
    else if (item.fakeId) g.fakeId = item.fakeId;
    else g.ambiguousId = item.ambiguousId;
    if (item.privateId) g.privateId = item.privateId; // 목적 밖 개인정보 카드(DR.Privacy) — 검수에서 가리거나 뺀다
    S.grabbed.push(g);
    S.catches++;
    if (perfect) { S.perfects++; burst(item); root.DR.Sfx.play('perfect', S.flow); flowUp(); }
    else { root.DR.Sfx.play('grab'); earlyHint(); }
    var m = S.meshes[item.uid];
    if (m) removeMesh(item.uid);
    bump(); updateHud();
    if (bagCount() >= S.bagMax && !S.rush) { S.rush = true; showHint('가방이 꽉 찼어! 결승선까지 달려', 2.5); }
  }

  /* ---------- 흐름(규칙 js/flow.js · 겉모습 js/run-flow.js) ---------- */
  function flowLevel() { return root.DR.Flow.level(S.flow, cfg().flow.steps); }
  function setFlow(n) {
    S.flow = n; S.flowBest = Math.max(S.flowBest, n);
    if (root.DR.Bgm && root.DR.Bgm.lift) root.DR.Bgm.lift(flowLevel());
  }
  function flowUp() {
    var before = flowLevel();
    setFlow(root.DR.Flow.up(S.flow));
    var now = flowLevel();
    if (now > before) { S.view.flow.pulse(now, S.x, S.z); root.DR.Sfx.play('flowUp', now); }
    S.feedback.flow(S.flow, now > before ? now : 0, S.t);
  }
  // 딱 맞게 잡는 법: 처음 일찍 잡았을 때 한 번(첫 시험·1 임무 첫 달리기). 다른 안내가 떠 있으면 다음 기회에
  function earlyHint() {
    if (S.earlyHintShown || S.hintAt || !S.mission.flowHint || S.course.supplement) return;
    S.earlyHintShown = true;
    showHint(reducedMotion() ? '조금 빨랐어. 테두리가 금색일 때 잡으면 딱!' : '조금 빨랐어. 바깥 테두리가 카드에 닿을 때 잡으면 딱!', 3);
  }

  function burst(item) {
    var n = 24, pos = new Float32Array(n * 3), vel = [];
    for (var i = 0; i < n; i++) { vel.push(new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 5, -Math.random() * 4)); } // 앞쪽으로만 — 카메라 쪽으로 튀면 큰 네모로 보인다
    var geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    var pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffd24a, size: 0.14, transparent: true }));
    pts.position.set(laneX(item.lane), 1.6, -item.z);
    S.view.scene.add(pts);
    S.bursts.push({ pts: pts, vel: vel, t: 0 });
  }

  // 불꽃(방해 세력): 감속·흔들림·HP-1, 잠깐 무적. HP 0이면 연결이 끊긴다.
  function hitFire(f) {
    S.hitFires.add(f.uid);
    if (S.t < S.invulnUntil) return;
    S.hp--;
    setFlow(root.DR.Flow.fire());
    S.feedback.damage(S.t);
    S.slowedUntil = S.t + cfg().wallSlow.seconds;
    S.shakeUntil = S.t + 0.45;
    S.invulnUntil = S.t + cfg().fire.invuln;
    root.DR.Sfx.play('burn');
    updateHud();
    if (S.hp <= 0) { S.knockedOut = true; beginFinish('knockout'); }
  }

  function hitWall(w) {
    S.hitWalls.add(w.uid);
    S.hits++;
    setFlow(root.DR.Flow.wall(S.flow, cfg().flow.steps));
    S.slowedUntil = S.t + cfg().wallSlow.seconds;
    S.shakeUntil = S.t + 0.3;
    root.DR.Sfx.play('hit');
    // 페널티: 이번 달리기에 담은 카드만 잃는다(보충 때 들고 들어온 가방은 이미 검수한 것). 잠깐은 또 잃지 않는다
    if (S.t < S.dropSafeUntil) return;
    var p = cfg().wallPenalty, lost = root.DR.Catch.dropCards(S.grabbed, p);
    if (!lost.length) return;
    S.dropSafeUntil = S.t + p.invuln;
    S.lost = S.lost.concat(lost);
    S.feedback.drop(lost, S.t);
    root.DR.Sfx.play('drop');
    S.rush = false;
    updateHud();
  }

  /* ---------- 진행 ---------- */
  function step(dt) {
    if (!S || !S.running) return;
    dt = Math.min(dt, cfg().maxDt);
    if (!(dt > 0)) return;
    S.t += dt;
    if (S.finishing) { finishStep(dt); return; }
    S.rushAmt = Math.max(0, Math.min(1, S.rushAmt + (S.rush ? dt : -dt) * 3)); // 가방 찬 뒤 가속·복귀는 1/3초에 걸쳐
    var speed = currentSpeed();
    var prevZ = S.z;
    S.z += speed * dt;
    var items = S.course.items;
    for (var i = 0; i < items.length; i++) {
      var w = items[i];
      if (S.finishing) break;
      if (w.kind === 'wall' && w.lane === S.lane && w.z > prevZ && w.z <= S.z && !S.hitWalls.has(w.uid)) hitWall(w);
      else if (w.kind === 'fire' && w.lane === S.lane && w.z > prevZ && w.z <= S.z && !S.hitFires.has(w.uid)) hitFire(w);
    }
    if (S.finishing) { animate(dt, speed); return; }
    // 경고: 다음 불꽃이 경고 거리 안에 들어오면(레인 무관) 띠·경고음, 첫 불꽃엔 안내 한 줄
    var warnDist = Math.max(speed, cfg().baseSpeed) * cfg().fire.warn, warn = null;
    for (var j = 0; j < items.length; j++) {
      var f = items[j], fd = f.z - S.z;
      if (f.kind === 'fire' && fd > 0 && fd <= warnDist) { warn = f.uid; break; }
    }
    if (warn && warn !== S.warning) {
      root.DR.Sfx.play('warn');
      if (!S.fireHintShown) { S.fireHintShown = true; showHint('불꽃! 레인을 바꿔 피하기', 2); }
    }
    S.warning = warn;
    glitchHint(items, speed);
    rareHint(items, speed);
    // 첫 벽이 나오기 직전 한 번(튜토리얼 mission.wallHint)
    if (S.mission.wallHint && !S.wallHintShown && items.some(function (it) { return it.kind === 'wall' && it.z > S.z && it.z - S.z < speed * WALL_HINT_SEC; })) {
      S.wallHintShown = true; showHint(S.mission.wallHint, 2.5);
    }
    // 첫 가짜 카드가 판정 구간 가까이 오면 한 번만 안내(맞다/틀리다는 알리지 않는다, spec §3.4)
    if (!S.fakeHintShown && S.mission.fakeHint !== false) { // 첫 시험은 달리는 동안 알리지 않는다(검수에서 스스로 찾게)
      var fakeDist = Math.max(speed, cfg().baseSpeed) * cfg().catchLead * 2;
      for (var q = 0; q < items.length; q++) {
        var fc = items[q], qd = fc.z - S.z;
        if (fc.kind === 'card' && fc.fakeId && qd > 0 && qd <= fakeDist) { S.fakeHintShown = true; showHint(S.mission.fakeHint || '그림이랑 이름표가 맞는지 봐!', 2.5); break; }
      }
    }
    // 구역 진입 대사(4 임무 선배 한 줄, story.runLines): 첫 달리기에서 그 구역에 들어설 때 한 번. 다른 안내가 떠 있으면 끝난 뒤에
    var runLines = (S.mission.story && S.mission.story.runLines) || [];
    if (runLines.length && S.course.zones && !S.course.supplement) {
      var inZone = S.course.zones.filter(function (zn) { return S.z >= zn.start; }).pop();
      if (inZone && S.lineZone !== inZone.id) {
        S.lineZone = inZone.id;
        var rl = runLines.filter(function (l) { return l.zone === inZone.id; })[0];
        if (rl) S.pendingLine = rl;
      }
      if (S.pendingLine && !S.hintAt) {
        var pl = S.pendingLine, who = root.DR.Cast[pl.who];
        S.pendingLine = null;
        S.linesShown = (S.linesShown || []).concat([pl.zone]);
        showHint((who ? who.name + ': ' : '') + pl.text, 3);
      }
    }
    var r = S.grabber.update({ now: S.t, items: items, runnerZ: S.z, speed: speed, lane: S.lane, bagCount: bagCount(), bagMax: S.bagMax, taken: S.taken });
    if (r && r.item) take(r.item, r.perfect);
    else if (r && r.full) root.DR.Sfx.play('full');
    if (S.hintAt && S.t > S.hintUntil) hideHint();
    animate(dt, speed);
    updateHud();
    if (S.z >= S.course.length) beginFinish('arrive');
  }

  // "지지직" 첫 등장 때 한 번(불꽃 첫 안내처럼): 흔들리는 카드가 선명해지기 2.5초 전쯤 보일 때. 다른 안내가 떠 있으면 끝난 뒤에, 움직임 줄이기면 안 띄움
  function glitchHint(items, speed) {
    if (S.glitchHintShown || S.hintAt || reducedMotion()) return;
    var clear = root.DR.Glitch.clearDist(speed, cfg());
    for (var i = 0; i < items.length; i++) {
      var it = items[i], d = it.z - S.z;
      if (d > clear + speed * 2.5) return; // 코스는 z 순서
      if (it.glitch && d > clear && !S.taken.has(it.uid) && !S.glitchClear.has(it.uid)) { S.glitchHintShown = true; showHint('데이터 세계가 흔들려. 가까이 가면 또렷해져!', 2.5); return; }
    }
  }

  // 드문 카드 안내는 구간마다 한 번: 벽을 피할 수 있는 구간 / 카드 1장을 내주고 잡을지 고르는 구간. 그 벽이 보이기 시작할 때 띄운다
  function rareHint(items, speed) {
    var Stream = root.DR.Stream, c = cfg();
    for (var i = 0; i < items.length; i++) {
      var it = items[i], d = it.z - S.z;
      if (d <= 0 || it.kind !== 'card' || it.fakeId || !(it.ambiguousId || (S.mission.cardTypes[it.key] || {}).rare)) continue;
      var sec = Stream.rareGapSec(c, it.z / S.course.length);
      if (d > speed * (sec + RARE_HINT_LEAD)) return; // 코스는 z 순서라 이 뒤는 더 멀다
      var stage = Stream.canDodge(c, sec) ? 'early' : 'late';
      if (S.rareHints[stage]) return;
      S.rareHints[stage] = true;
      showHint(stage === 'early' ? '귀한 데이터! 노이즈를 피해 돌아 들어가' : '노이즈를 지나면 카드 1장을 잃어. 그래도 잡을까?', 3);
      return;
    }
  }

  /* ---------- 끝맺음(결승선 통과·HP 0) ---------- */
  function fadeEl() { return document.getElementById('run-fade'); }
  function hudVisible(on) { var h = document.getElementById('hud'); if (h) h.classList.toggle('hud-off', !on); }

  function beginFinish(kind) {
    if (!S || !S.running || S.finishing) return;
    var c = cfg().finish, rm = reducedMotion(), speed0 = currentSpeed();
    S.finishing = { kind: kind, t: 0, speed0: speed0, slow: rm ? 0 : (kind === 'knockout' ? c.flash : c.slow), fade: rm ? c.reducedFade : c.fade, dark: false };
    hideHint();
    if (kind === 'arrive' && S.view.starTex) beginStars(rm);   // 주인공 머리 위 축하 별(HP 0엔 없음)
  }

  function finishStep(dt) {
    var f = S.finishing;
    f.t += dt;
    var speed = currentSpeed();
    S.z += speed * dt;
    animate(dt, speed);
    updateStars(dt);
    updateHud();
    var el = fadeEl();
    if (!f.dark && f.t >= f.slow) {
      f.dark = true;
      hudVisible(false);
      S.feedback.hide();
      if (el) {
        el.hidden = false; el.style.transition = 'none'; el.style.opacity = '0'; el.classList.toggle('fail', f.kind === 'knockout');
        el.firstChild.textContent = reducedMotion() ? '' : f.kind === 'knockout' ? '연결 끊김' : '도착 · 가방 ' + bagCount() + '/' + S.bagMax;
      }
    }
    if (f.dark && el) el.style.opacity = String(Math.min(1, (f.t - f.slow) / f.fade));
    if (f.t >= f.slow + f.fade) end();
  }

  // Space·클릭으로 연출 건너뛰기 — 잡기를 연타하던 손에 바로 넘어가지 않게 잠깐 뒤부터
  function skipFinish() {
    if (S && S.finishing && S.finishing.t >= cfg().finish.skipAfter) end();
  }

  // 어두운 막을 걷어 다음 화면이 밝아진다(onEnd가 화면을 바꾼 뒤에도 막은 남아 있다)
  function clearFade(sec) {
    var el = fadeEl();
    if (!el) return;
    clearTimeout(fadeTimer);
    if (el.hidden) return;
    if (!sec) { el.hidden = true; return; }
    el.style.transition = 'opacity ' + sec + 's linear'; el.style.opacity = '0';
    fadeTimer = setTimeout(function () { el.hidden = true; }, sec * 1000 + 30);
  }

  function animate(dt, speed) {
    var v = S.view, c = cfg(), rm = reducedMotion();
    // 레인 보간(0.12초) + 기울기
    var tx = laneX(S.lane);
    var k = Math.min(1, dt / c.laneMoveSec * 2.2);
    S.x += (tx - S.x) * k;
    v.runner.position.set(S.x, 0, -S.z);
    v.runner.rotation.z = -(tx - S.x) * 0.18;
    S.stride += dt * speed * 0.75; // 속도가 변해도 걸음이 튀지 않게 쌓아 간다(끝맺음 감속)
    var sw = Math.sin(S.stride);
    v.limbs.la.rotation.x = sw * 0.9; v.limbs.ra.rotation.x = -sw * 0.9;
    v.limbs.ll.rotation.x = -sw * 0.8; v.limbs.rl.rotation.x = sw * 0.8;
    S.legSwing = v.limbs.ll.rotation.x;
    v.runner.position.y = Math.abs(sw) * 0.08;
    v.runner.visible = !(S.t < S.invulnUntil && Math.floor(S.t * 12) % 2);
    // 카메라(관성 추종 + 충돌 흔들림)
    var portrait = S.aspect < 1, cam = camRig(portrait);
    S.camX += (S.x * cam.follow - S.camX) * Math.min(1, dt * 6);
    var shake = (!rm && S.t < S.shakeUntil) ? 0.18 : 0;
    S.camera.position.set(S.camX + (Math.random() - 0.5) * shake, cam.y + (Math.random() - 0.5) * shake, -S.z + cam.back);
    S.camera.lookAt(S.camX * 0.5, 1.1, -S.z - 16);
    if (S.scenery) {
      var zone = S.course.zones.filter(function (zone) { return S.z >= zone.start; }).pop();
      S.scenery.update(zone.id, S.z, S.t, rm);
    }
    if (v.world) {
      v.world.update(S.z, S.t);
      // 지평선(다리가 안개로 사라지는 곳) 화면 높이 → 도시 그림 밑변
      var hp = new THREE.Vector3(S.camX, 0, -S.z - VIEW_AHEAD).project(S.camera);
      v.world.setHorizon((1 - hp.y) / 2 * (S.container.clientHeight || 1));
    }
    // 땅·도로는 줄 간격에 맞춰 따라온다(줄이 세계에 고정돼 보이게)
    var snap = Math.floor(S.z / LINE_GAP) * LINE_GAP;
    var mid = -(snap + ROAD_LEN / 2 - VIEW_BEHIND);
    v.road.position.z = mid; v.lines.position.z = mid;
    v.ground.position.z = -(Math.floor(S.z / 8) * 8 + ROAD_LEN / 2 - VIEW_BEHIND);
    v.buildings.forEach(function (b) { if (b.position.z > -S.z + 15) b.position.z -= v.span; });
    // 속도선
    // 흐름: 길 빛·빛 자국 + 화각(속도감 — 실제 속도는 그대로). 끝맺음 동안은 단계를 그대로 둔다
    S.flowAmt = v.flow.update(dt, flowLevel(), S.x, S.z, speed);
    var fov = S.baseFov + (rm ? 0 : S.flowAmt * (portrait ? c.flow.fovPortrait : c.flow.fov));
    if (Math.abs(S.camera.fov - fov) > 0.02) { S.camera.fov = fov; S.camera.updateProjectionMatrix(); }
    v.speedLines.visible = !rm;
    if (!rm) {
      var p = v.speedPos;
      v.speedSeeds.forEach(function (sd, i) {
        sd.d -= speed * dt * 1.6;
        if (sd.d < -6) sd.d = 50 + Math.random() * 20;
        var z = -S.z - sd.d, len = 1.2 + speed * 0.12;
        p.set([S.camX + sd.x, sd.y, z, S.camX + sd.x, sd.y, z - len], i * 6);
      });
      v.speedLines.geometry.attributes.position.needsUpdate = true;
      v.speedLines.material.opacity = Math.min(0.95, 0.15 + 0.4 * Math.min(1, S.z / S.course.length) + 0.4 * S.flowAmt);
    }
    v.wallTex.offset.set(Math.random(), Math.random());
    // 물체 생성·정리·하이라이트
    var full = bagCount() >= S.bagMax;
    var items = S.course.items;
    for (var i = 0; i < items.length; i++) {
      var it = items[i], d = it.z - S.z;
      if (d > VIEW_AHEAD) break;
      var m = S.meshes[it.uid];
      if (d < -VIEW_BEHIND) { if (m && !isFlying(it.uid)) removeMesh(it.uid); continue; }
      if (!m && !S.taken.has(it.uid)) m = S.meshes[it.uid] = makeItemMesh(it);
      if (!m || S.taken.has(it.uid)) continue;
      // 러너를 지나친 것은 카메라 앞을 가리지 않게 숨긴다(카드는 늦게 잡기 여유가 끝날 때까지 보인다)
      m.visible = d > (it.kind === 'card' ? -c.baseSpeed * c.catchLate : -0.8);
      if (it.kind === 'fire') {
        var lead = Math.max(0, d) / Math.max(speed, 1);
        m.position.z = -(it.z + c.fire.speed * lead);
        var flicker = rm ? 1 : 1 + 0.08 * Math.sin(S.t * 12);
        m.userData.glow.scale.set(1.8 * flicker, 2.7 * flicker, 1);
        // 지직: 0.5초마다 0.1초만 옆으로 살짝 밀린다(밝기는 그대로 — 깜빡임 아님). 움직임 줄이기면 없음
        var tick = Math.floor(S.t * 10);
        m.userData.glow.position.x = !rm && tick % 5 === 0 ? ((tick * 7 + i) % 3 - 1) * 0.12 : 0;
        var warnOn = d > 0 && d <= Math.max(speed, c.baseSpeed) * c.fire.warn;
        m.userData.mark.position.z = -S.z - 12;
        m.userData.mark.material.opacity = warnOn ? (rm ? 0.8 : 0.65 + 0.2 * Math.sin(S.t * 12)) : 0;
        m.userData.mark.visible = m.visible;
        continue;
      }
      if (it.kind !== 'card') continue;
      var active = root.DR.Catch.phase(it, S.z, speed, c) === 'active';
      var mine = active && it.lane === S.lane;
      m.visible = m.visible && (d > 34 || behindWall(it)); // 34m 안은 화면 카드(run-feedback)가 맡되, 벽 뒤 카드는 벽을 지날 때까지 3D로
      m.userData.frame.material.color.set(root.DR.Cards.runColor(S.mission, it));
      if (m.userData.glitch) updateGlitch(it, m, d, speed, rm);
      m.userData.face.material.color.setHex(full && active ? 0x888899 : 0xffffff);
      var sc = mine && !full ? 1.12 + 0.04 * Math.sin(S.t * 18) : 1;
      m.scale.set(sc, sc, sc);
      m.position.y = 1.45 + Math.sin(S.t * 3 + i) * 0.06;
    }
    S.camera.updateMatrixWorld();
    // 결승선을 지나면(축하 별이 뜨는 동안) 지나온 게이트는 gateFade초에 흐려져 사라진다(움직임 줄이기 = 바로) —
    // 4레인 세로 화면은 카메라(높이 5.6·뒤 9.6m)가 멈출 즈음 게이트 현수막 속에 들어가 화면이 남색으로 덮였다(2026-11-12)
    var gateOn = S.stars ? (S.stars.reduced ? 0 : Math.max(0, 1 - S.finishing.t / c.finish.gateFade)) : 1;
    if (v.gate.userData.mats[0].opacity !== gateOn) v.gate.userData.mats.forEach(function (mt) { mt.opacity = gateOn; });
    v.gate.visible = gateOn > 0 && S.course.length - S.z <= c.baseSpeed * (1 + c.speedRamp) * c.finish.gate;
    S.feedback.update({ course: S.course, taken: S.taken, grabbed: S.grabbed, behindWall: behindWall, glitchOf: glitchOf, z: S.z, speed: speed, lane: S.lane, full: full, camera: S.camera, t: S.t });
    // 잡은 카드가 가방 쪽(화면 왼쪽 위)으로 날아간다
    S.flying = S.flying.filter(function (f) {
      f.t += dt;
      var a = Math.min(1, f.t / 0.3);
      var target = new THREE.Vector3(S.camera.position.x - 2.2, S.camera.position.y + 1.6, S.camera.position.z - 4);
      f.mesh.position.lerpVectors(f.from, target, a * a);
      var s = 1 - a * 0.75; f.mesh.scale.set(s, s, s);
      if (a >= 1) { removeMesh(f.uid); return false; }
      return true;
    });
    S.bursts = S.bursts.filter(function (b) {
      b.t += dt;
      var arr = b.pts.geometry.attributes.position.array;
      b.vel.forEach(function (vv, j) { arr[j * 3] = vv.x * b.t; arr[j * 3 + 1] = vv.y * b.t - 4 * b.t * b.t; arr[j * 3 + 2] = vv.z * b.t; });
      b.pts.geometry.attributes.position.needsUpdate = true;
      b.pts.material.opacity = Math.max(0, 1 - b.t / 0.5);
      if (b.t > 0.5) { S.view.scene.remove(b.pts); b.pts.geometry.dispose(); b.pts.material.dispose(); return false; }
      return true;
    });
  }

  // 카메라 높이·거리·좌우 따라가기: 3레인은 예전 그대로, 4레인은 조금 높이·뒤로 + 덜 따라가 네 레인이 다 보이게(좁은 세로 화면 포함)
  function camRig(portrait) {
    if (lanes() <= 3) return { y: portrait ? 4.6 : 3.7, back: portrait ? 7.6 : 6.4, follow: 0.75 };
    return { y: portrait ? 5.6 : 4.1, back: portrait ? 9.6 : 7.0, follow: portrait ? 0.4 : 0.6 };
  }

  // 화면 카드(run-feedback)도 3D와 같은 상태를 쓴다. 3D 메시 상태가 없는 카드는 여기서 같은 규칙으로
  function glitchOf(it, d, speed) {
    if (!it.glitch) return null;
    if (S.glitchNow[it.uid]) return S.glitchNow[it.uid];
    var c = cfg(), G = root.DR.Glitch, far = !S.glitchClear.has(it.uid) && d > G.clearDist(speed, c), rm = reducedMotion();
    if (!far) S.glitchClear.add(it.uid);
    return { frame: far && !rm ? G.burst(S.t, it.uid, c) : -1, soft: far && rm, far: far };
  }

  function isFlying(uid) { return S.flying.some(function (f) { return f.uid === uid; }); }

  function render() { if (S && S.renderer) S.renderer.render(S.view.scene, S.camera); }

  function syncFrame() {
    if (!S) return;
    S.last = null;
    if (S.raf != null) root.cancelAnimationFrame(S.raf);
    S.raf = S.running && !S.paused && !S.hidden ? root.requestAnimationFrame(frame) : null;
  }

  function frame(ts) {
    if (!S || !S.running || S.paused || S.hidden) return;
    var run = S;
    run.raf = null;
    var dt = run.last == null ? 0 : (ts - run.last) / 1000;
    run.last = ts;
    step(dt);
    // step이 결승에서 화면을 바꾸거나 일시정지를 열 수 있다.
    if (S !== run || !run.running || run.hidden || run.paused) return;
    render();
    if (run.raf == null) run.raf = root.requestAnimationFrame(frame);
  }

  function resize() {
    if (!S) return;
    var w = S.container.clientWidth || 1, h = S.container.clientHeight || 1;
    S.renderer.setSize(w, h);
    S.aspect = w / h;
    S.camera.aspect = S.aspect;
    S.baseFov = S.aspect < 1 ? 74 : 56;
    S.camera.fov = S.baseFov + (reducedMotion() ? 0 : S.flowAmt * (S.aspect < 1 ? cfg().flow.fovPortrait : cfg().flow.fov));
    S.camera.updateProjectionMatrix();
    render();
  }

  function showHint(text, seconds) {
    var el = document.getElementById('run-hint');
    if (!el) return;
    var coarse = root.matchMedia && root.matchMedia('(pointer: coarse)').matches;
    el.textContent = text || (coarse ? '좌우로 밀어 레인 이동 · 화면을 톡 눌러 잡기' : '←/→ 레인 이동 · Space 잡기');
    el.hidden = false;
    S.hintAt = true;
    S.hintUntil = S.t + (seconds || 3);
  }
  function hideHint() {
    var el = document.getElementById('run-hint');
    if (el) el.hidden = true;
    if (S) S.hintAt = false;
  }

  function syncMute() {
    var b = document.getElementById('btn-mute');
    if (!b) return;
    b.setAttribute('aria-pressed', root.DR.Sfx.muted ? 'true' : 'false');
    b.setAttribute('aria-label', root.DR.Sfx.muted ? '효과음 켜기' : '효과음 끄기');
  }

  function end() {
    if (!S || !S.running) return;
    S.running = false;
    hideHint();
    var res = { grabbed: S.grabbed.slice(), lost: S.lost.slice(), hits: S.hits, perfects: S.perfects, catches: S.catches, flowBest: S.flowBest, knockedOut: !!S.knockedOut };
    var faded = !!S.finishing && !reducedMotion();
    if (S.onEnd) S.onEnd(res);
    clearFade(faded ? cfg().finish.fadeIn : 0);
  }

  // 연출 없이 바로 끝낸다(디버그·테스트 — 켜져 있던 막도 바로 걷는다)
  function finishNow() {
    if (!S || !S.running) return;
    S.finishing = null;
    end();
  }

  /* ---------- 공개 API ---------- */
  // 돌려주는 값: 달리기를 시작했으면 true. 3D 렌더러를 못 만들면(WebGL이 꺼진·막힌 컴퓨터) false — 아무것도 붙이지 않고 달리기 상태도 없다.
  //   그때 안내·되돌아가기는 부른 쪽(app.js runCourse → DR.UI.no3d)이 한다(리뷰 2026-11-18 #6 — 전엔 오류가 던져져 캔버스 없는 달리기 화면에서 멈췄다)
  function start(container, opts) {
    if (S) stop();
    var low = /[?&]low=1/.test(root.location.search), renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: !low, alpha: true });
    } catch (e) {
      if (root.console) root.console.error('[DR.Run] 3D 렌더러를 만들 수 없음(WebGL):', e && e.message ? e.message : e);
      return false;
    }
    S = {
      container: container, mission: opts.mission, course: opts.course, onEnd: opts.onEnd,
      startBag: (opts.bag || []).length, bagMax: opts.bagMax,
      t: 0, z: 0, lane: root.DR.Input.startLane(root.DR.Stream.laneCount(opts.mission)), x: 0, camX: 0, slowedUntil: 0, shakeUntil: 0,
      taken: new Set(), hitWalls: new Set(), hitFires: new Set(), grabbed: [], hits: 0, perfects: 0, catches: 0, flow: 0, flowBest: 0, flowAmt: 0, baseFov: 56, earlyHintShown: false,
      lost: [], dropSafeUntil: 0, rush: false, rushAmt: 0, finishing: null, stride: 0, rareHints: {}, wallHintShown: false,
      hp: cfg().hp, invulnUntil: 0, warning: null, fireHintShown: false, fakeHintShown: false, knockedOut: false, hintUntil: 3,
      meshes: {}, flying: [], bursts: [], cardTex: {}, disposables: [], glitchTex: {}, glitchNow: {}, glitchClear: new Set(), glitchHintShown: false,
      running: true, paused: false, hidden: false, last: null, aspect: 1, hintAt: false, stars: null
    };
    S.grabber = root.DR.Catch.grabber(cfg());
    S.renderer = renderer;
    S.renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, low ? 1 : (cfg().maxPixelRatio || 1.25)));
    container.appendChild(S.renderer.domElement);
    S.camera = new THREE.PerspectiveCamera(56, 1, 0.1, 400);
    S.heroId = DR.Save ? DR.Save.hero() : 'onyu';
    S.renderer.localClippingEnabled = true; // "도착" 표지판만 길 높이 아래를 잘라 낸다(재질에 clippingPlanes가 있는 것만 — 다른 물체는 그대로)
    S.view = buildScene();
    S.view.gate = makeGate();
    S.view.starTex = makeStarTex();
    S.view.flow = root.DR.RunFlow.create(S.view.scene, { roadW: roadW(), edgeX: cfg().laneWidth * lanes() / 2, reduced: reducedMotion(), bright: S.mission.worldTime === 'day' || S.mission.world === 'sorting' || S.mission.world === 'grading',
      own: function (t) { S.disposables.push(t); } });
    // 빛의 다리(연습·1·3 임무, world 'bridge'): 바닥·격자·상자 빌딩 대신 다리 + 캔버스 뒤 하늘·도시 층(js/run-world.js)
    // 실내 무대(2 임무 'sorting'·4 임무 'grading', 2차): 같은 층 + 실내 벽 그림(창밖 낮 도시) + 벨트 바닥
    if (S.mission.world && root.DR.RunWorld) {
      S.view.world = root.DR.RunWorld.create(S.view, container, { world: S.mission.world, time: S.mission.worldTime || 'night', low: low, reduced: reducedMotion(), missionId: S.mission.id, laneWidth: cfg().laneWidth, lanes: lanes(), roadLen: ROAD_LEN });
      S.view.world.look(null);
    }
    if (S.course.zones) S.scenery = root.DR.RunScenery.create(S.view, S.mission, { course: S.course, lanes: lanes(), roadW: roadW(), low: low, reduced: reducedMotion() });
    S.x = laneX(S.lane); S.camX = S.x * camRig(false).follow; // 출발 자리(3레인 = 가운데 0, 4레인은 가운데 왼쪽 레인)
    S.feedback = root.DR.RunFeedback.create(container, S.mission, S.course, { need: opts.need || null, reserve: opts.reserve || 0 }); // 보충 누적 목표·동기 자리(2026-11-09)
    // 조작을 막는 건 일시정지 메뉴·도움말 같은 열린 다이얼로그다. S.paused(setPaused)는 시계만 멈춘다 —
    // 테스트가 시계를 멈춘 채 step()으로 한 칸씩 굴리며 키를 누르기 때문(메뉴는 언제나 다이얼로그로 뜬다).
    function inputBlocked() { return !S || !S.running || !!S.finishing || !!document.querySelector('dialog[open]'); }
    S.unbind = root.DR.Input.bind(container, {
      lane: function (dir) {
        if (inputBlocked()) return;
        var nl = root.DR.Input.nextLane(S.lane, dir, lanes());
        if (nl !== S.lane) { S.lane = nl; root.DR.Sfx.play('lane'); hideHint(); }
      },
      grab: function () { skipFinish(); if (!inputBlocked()) { root.DR.Sfx.unlock(); S.grabber.press(S.t);
        var available = S.course.items.some(function (it) { return it.kind === 'card' && it.lane === S.lane && !S.taken.has(it.uid) && root.DR.Catch.phase(it, S.z, currentSpeed(), cfg()) === 'active'; });
        if (!available) { S.emptyUntil = S.t + 0.22; var bag = document.getElementById('hud-bag'); bag.classList.remove('empty-grab'); void bag.offsetWidth; bag.classList.add('empty-grab'); } } }
    }, cfg());
    S.onClick = function () { skipFinish(); };
    container.addEventListener('click', S.onClick);
    hudVisible(true); clearFade(0);
    S.onVis = function () { S.hidden = document.hidden; syncFrame(); };
    document.addEventListener('visibilitychange', S.onVis);
    S.ro = new ResizeObserver(resize);
    S.ro.observe(container);
    var mute = document.getElementById('btn-mute');
    S.onMute = function () { root.DR.Sfx.setMuted(!root.DR.Sfx.muted); syncMute(); };
    if (mute) mute.addEventListener('click', S.onMute);
    syncMute();
    resize();
    showHint();
    updateHud();
    animate(0.001, cfg().baseSpeed);
    S.hidden = document.hidden;
    syncFrame();
    return true;
  }

  function stop() {
    if (!S) return;
    root.cancelAnimationFrame(S.raf);
    if (S.unbind) S.unbind();
    S.container.removeEventListener('click', S.onClick);
    hudVisible(true);
    document.removeEventListener('visibilitychange', S.onVis);
    if (S.ro) S.ro.disconnect();
    var mute = document.getElementById('btn-mute');
    if (mute) mute.removeEventListener('click', S.onMute);
    if (S.view.world) S.view.world.dispose();
    S.view.scene.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    S.disposables.forEach(function (t) { t.dispose(); });
    S.feedback.destroy();
    S.renderer.dispose();
    if (S.renderer.domElement.parentNode) S.renderer.domElement.parentNode.removeChild(S.renderer.domElement);
    hideHint();
    S = null;
  }

  var Run = {
    start: start,
    stop: stop,
    step: step,
    finishNow: finishNow,
    setPaused: function (p) { if (S) { S.paused = !!p; syncFrame(); } },
    course: function () { return S ? S.course : null; },
    isTaken: function (uid) { return !!(S && S.taken.has(uid)); },
    // 테스트용: 3D 물체의 화면 위치(px, 달리기 화면 기준) — 스크린샷을 그 카드 둘레로 자를 때
    screenOf: function (uid) {
      var m = S && S.meshes[uid];
      if (!m) return null;
      var p = m.getWorldPosition(new THREE.Vector3()).project(S.camera);
      return { x: (p.x + 1) / 2 * S.container.clientWidth, y: (1 - p.y) / 2 * S.container.clientHeight, visible: m.visible };
    },
    // 테스트용: 러너 앞 d m 지점, 레인마다 가운데(높이 y)의 화면 위치(px) — 레인이 화면 안에 다 들어오는지
    laneScreen: function (d, y) {
      if (!S) return [];
      S.camera.updateMatrixWorld();
      return Array.from({ length: lanes() }, function (_, l) {
        var p = new THREE.Vector3(laneX(l), y == null ? 1.45 : y, -S.z - d).project(S.camera);
        return { x: (p.x + 1) / 2 * S.container.clientWidth, y: (1 - p.y) / 2 * S.container.clientHeight };
      });
    },
    // 테스트용: 3D 카드마다 지지직 상태(swapped = 원래 그림이 아닌 그림을 보이는 중, frame = 효과 그림 번호 또는 -1, soft = 움직임 줄이기 흐린 테두리)
    glitchState: function () {
      if (!S) return [];
      return Object.keys(S.meshes).filter(function (uid) { return S.meshes[uid].userData.face; }).map(function (uid) {
        var m = S.meshes[uid], gl = m.userData.glitch, now = S.glitchNow[uid];
        return { uid: uid, swapped: gl ? m.userData.face.material.map !== gl.base : false, frame: now ? now.frame : -1, soft: !!(now && now.soft) || m.userData.frame.material.opacity < 0.9 };
      });
    },
    // 테스트용: 흐름(n = 지금 흐름, level = 단계 0~3, best = 이 판 최고, perfects·catches, view = 길 빛 상태, fov)
    flow: function () { return S ? { n: S.flow, level: flowLevel(), best: S.flowBest, perfects: S.perfects, catches: S.catches, view: S.view.flow.state(), fov: S.camera.fov } : null; },
    // 테스트용: 불꽃 그림(image = 그림 텍스처를 씀, fires = 지금 장면의 불꽃 수, textures = 서로 다른 불꽃 텍스처 수)
    fireArt: function () {
      if (!S || !S.view) return null;
      var maps = [];
      Object.keys(S.meshes).forEach(function (uid) { var g = S.meshes[uid].userData.glow; if (g && maps.indexOf(g.material.map) < 0) maps.push(g.material.map); });
      return { image: !!S.view.fireTex && maps.indexOf(S.view.fireTex) >= 0, fires: Object.keys(S.meshes).filter(function (uid) { return S.meshes[uid].userData.glow; }).length, textures: maps.length };
    },
    // 테스트용: 결승 축하 별(shown = 이번 끝맺음에 띄움, pops = 터진 횟수, count = 지금 떠 있는 별 수, scene = 장면 안 별 스프라이트 수, list = 별마다 주인공 기준 x·높이·불투명도)
    stars: function () {
      if (!S || !S.view) return null;
      var n = 0;
      S.view.scene.traverse(function (o) { if (o.name === 'finish-star') n++; });
      var r = S.view.runner.position;
      return { shown: !!S.stars, pops: S.stars ? S.stars.pops : 0, reduced: !!(S.stars && S.stars.reduced), count: S.stars ? S.stars.list.length : 0, scene: n, gate: S.view.gate.userData.mats[0].opacity,
        list: S.stars ? S.stars.list.map(function (o) { return { dx: o.sp.position.x - r.x, y: o.sp.position.y, dz: o.sp.position.z - r.z, opacity: o.sp.material.opacity, size: o.sp.scale.x }; }) : [] };
    },
    // 테스트용: 코스의 카드를 잡은 것으로 처리
    debugSetHp: function (n) { if (S) { S.hp = n; updateHud(); } },
    debugTake: function (uid) {
      if (!S || S.taken.has(uid)) return false;
      var it = S.course.items.filter(function (i) { return i.uid === uid; })[0];
      if (!it || it.kind !== 'card') return false;
      take(it, false);
      return true;
    },
    peek: function () {
      if (!S) return { running: false };
      return { t: S.t, runnerZ: S.z, speed: currentSpeed(), lane: S.lane, lanes: lanes(), laneX: Array.from({ length: lanes() }, function (_, l) { return laneX(l); }), bagCount: bagCount(), bagMax: S.bagMax, lost: S.lost.length, rush: S.rush, finishing: S.finishing ? S.finishing.kind : null, gate: !!(S.view && S.view.gate.visible), running: S.running, hero: S.view && S.view.hero ? S.heroId : null, legSwing: S.legSwing, slowedUntil: S.slowedUntil, paused: S.paused, hp: S.hp, invulnUntil: S.invulnUntil, warning: S.warning, fakeHintShown: S.fakeHintShown, linesShown: S.linesShown || [], pixelRatio: S.renderer ? S.renderer.getPixelRatio() : null, scenery: S.scenery && S.scenery.state ? S.scenery.state() : null, world: S.view && S.view.world ? S.view.world.state() : null,
        wallOpacities: S.course.items.filter(function (i) { return i.kind === 'wall' && S.meshes[i.uid]; }).map(function (i) { return S.meshes[i.uid].children[0].material.opacity; }) };
    }
  };

  root.DR = root.DR || {};
  root.DR.Run = Run;
})(window);
