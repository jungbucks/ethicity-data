/*
 * 달리기 흐름의 겉모습(규칙 = js/flow.js) — 길 가장자리로 흐르는 빛 · 길 밖으로 번지는 빛 · 주인공 뒤 빛 자국 · 단계가 오를 때 발밑에서 퍼지는 고리.
 * 카드가 서는 레인 가운데에는 아무것도 그리지 않는다(카드·벽·불꽃 가독성). 판정·속도는 바꾸지 않는다.
 * 움직임 줄이기 = 흐르지 않고 밝기만 바뀐다(고리·빛 자국 없음).
 * run3d.js가 create → update(매 프레임) → pulse(단계 오름). 정리는 장면 traverse(기하·재질) + S.disposables(텍스처)가 맡는다.
 */
(function (root) {
  'use strict';
  var LEN = 90, BACK = 10, TILE = 12; // m — 빛 띠 길이 · 주인공 뒤로 나오는 길이 · 무늬 한 칸
  var COLORS = [0x7ff9ff, 0x7ff9ff, 0x8dffc0, 0xffd24a]; // 0·1단계 하늘 → 2단계 연두 → 3단계 금색

  function canvas(w, h, draw) { var c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; }

  // opts: { roadW, edgeX(바깥 레인 줄 x), reduced, bright(밝은 무대 — 더하기 합성이 묻혀 보통 합성), own(texture) = 텍스처 치우기 등록 }
  function create(scene, opts) {
    var THREE = root.THREE, group = new THREE.Group(), amt = 0, shift = 0, rings = [], col = new THREE.Color(COLORS[0]), want = new THREE.Color();
    var blend = opts.bright ? THREE.NormalBlending : THREE.AdditiveBlending;
    group.name = 'run-flow'; scene.add(group);
    function mat(tex) {
      var m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, blending: blend, fog: false });
      return m;
    }
    function flat(w, l, m, x, y) {
      var p = new THREE.Mesh(new THREE.PlaneGeometry(w, l), m);
      p.rotation.x = -Math.PI / 2; p.position.set(x, y, 0); p.renderOrder = 1; group.add(p);
      return p;
    }
    // 가장자리로 흐르는 빛(길 바깥 여백 안쪽)
    var dash = new THREE.CanvasTexture(canvas(16, 128, function (g, w, h) {
      var gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, 'rgba(255,255,255,.6)'); gr.addColorStop(.55, 'rgba(255,255,255,.7)'); gr.addColorStop(.6, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,.6)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }));
    dash.wrapS = dash.wrapT = THREE.RepeatWrapping; dash.repeat.set(1, LEN / TILE); opts.own(dash);
    // 길 밖으로 번지는 빛(길 쪽이 밝고 바깥으로 사라짐)
    var haze = new THREE.CanvasTexture(canvas(64, 4, function (g, w, h) {
      var gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }));
    opts.own(haze);
    // 주인공 뒤 빛 자국(발 쪽이 밝고 뒤로 사라짐)
    var tail = new THREE.CanvasTexture(canvas(32, 64, function (g, w, h) {
      var gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'destination-in';
      var side = g.createLinearGradient(0, 0, w, 0); side.addColorStop(0, 'rgba(0,0,0,0)'); side.addColorStop(.5, 'rgba(0,0,0,1)'); side.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = side; g.fillRect(0, 0, w, h);
    }));
    opts.own(tail);
    var W = opts.roadW, dashM = mat(dash), hazeM = mat(haze), tailM = mat(tail), HAZE_W = 5;
    dashM.blending = THREE.NormalBlending; // 원래 가장자리 선(하늘색) 위를 덮어 단계 색으로 물들인다
    [-1, 1].forEach(function (s) { flat(0.34, LEN, dashM, s * opts.edgeX, 0.05); });
    var hl = flat(HAZE_W, LEN, hazeM, -W / 2 - HAZE_W / 2, -0.02), hr = flat(HAZE_W, LEN, hazeM, W / 2 + HAZE_W / 2, -0.02);
    hl.rotation.z = Math.PI; // 그림의 밝은 쪽(왼쪽)이 길을 보게
    hl.name = 'flow-haze'; hr.name = 'flow-haze';
    var trail = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1), tailM); trail.rotation.x = -Math.PI / 2; trail.renderOrder = 2; scene.add(trail);
    trail.visible = !opts.reduced;

    function pulse(level, x, z) {
      if (opts.reduced) return;
      var m = new THREE.MeshBasicMaterial({ color: COLORS[level], transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide, blending: blend, fog: false });
      var r = new THREE.Mesh(new THREE.RingGeometry(0.955, 1, 56), m);
      r.rotation.x = -Math.PI / 2; r.position.set(x, 0.07, -z); r.renderOrder = 2; scene.add(r);
      rings.push({ m: r, t: 0 });
    }
    // level = 지금 단계(0~3). 돌려주는 값 = 부드럽게 따라가는 0~1(카메라 화각·속도선이 쓴다)
    function update(dt, level, x, z, speed) {
      amt += (level / 3 - amt) * Math.min(1, dt * 3.5);
      if (level === 0 && amt < 0.002) amt = 0;
      col.lerp(want.setHex(COLORS[level]), Math.min(1, dt * 5));
      group.visible = amt > 0;
      group.position.z = -(z + LEN / 2 - BACK);
      if (!opts.reduced) { shift = (shift + speed * dt * 1.4 / TILE) % 1; dash.offset.y = (z / TILE) % 1 + shift; }
      dashM.color.copy(col); hazeM.color.copy(col); tailM.color.copy(col);
      dashM.opacity = Math.min(1, amt * 1.5); hazeM.opacity = amt * (opts.bright ? 0.6 : 0.42); tailM.opacity = amt * 0.75;
      var long = 0.01 + amt * 5; trail.scale.y = long; trail.position.set(x, 0.06, -z + long / 2);
      rings = rings.filter(function (r) {
        r.t += dt;
        var a = r.t / 0.55;
        if (a >= 1) { scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); return false; }
        var s = 0.6 + (1 - (1 - a) * (1 - a)) * W * 0.8; r.m.scale.set(s, s, 1); r.m.material.opacity = 0.7 * (1 - a); r.m.position.z = -z;
        return true;
      });
      return amt;
    }
    return { update: update, pulse: pulse, state: function () { return { amt: amt, edge: dashM.opacity, visible: group.visible, rings: rings.length, color: col.getHex() }; } };
  }

  root.DR = root.DR || {};
  root.DR.RunFlow = { create: create };
})(window);
