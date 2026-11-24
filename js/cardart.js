/*
 * 카드 그림(spec §6) — 모든 카드를 같은 방식(2D 레이어 조합)으로 코드가 그린다. 화풍이 정답 단서가 되지 않게.
 * 바탕(골목·거리·교차로·고가 아래 지상 교차로) × 시간(낮/밤) × 물(마름/젖음/얕음/깊음) × 변형(네온 반사·흙탕물·물청소).
 * 장소는 카드 종류가 아니라 변형 번호로 고른다(장소가 정답 단서가 되지 않게).
 * "?" 카드의 애매함도 같은 레이어 값으로 만든다(ambiguity:'high').
 * ⚠️ 지하차도는 그리지 않는다(기획서 §10). 'overpass'는 고가도로 아래의 지상 교차로다.
 */
(function (root) {
  'use strict';

  var cache = new Map();
  var PLACES = ['alley', 'street', 'crossing', 'overpass'];

  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) { return root.DR.Rng.create(seed); }
  function canvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; }
  function cached(key, make) {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key);
  }
  function pick(r, arr) { return arr[Math.floor(r.next() * arr.length)]; }

  // id: 종류 key · '?'·가짜 id · 개인정보 카드 privateId(가렸으면 'privateId#masked' — 그림은 같고 가린 모습은 card()가 얹는다)
  function artOf(mission, id) {
    if (mission.cardTypes[id]) return mission.cardTypes[id].art;
    var pd = privateDef(mission, id);
    if (pd) return pd.art;
    var a = (mission.ambiguous || []).concat(mission.fakes || []).filter(function (q) { return q.id === id; })[0];
    if (!a) throw new Error('알 수 없는 카드: ' + id);
    return a.art;
  }

  function privateDef(mission, id) {
    var list = (mission.privacy && mission.privacy.cards) || [], base = String(id).split('#')[0];
    for (var i = 0; i < list.length; i++) if (list[i].id === base) return list[i];
    return null;
  }

  /* ---------- 도로 장면(S×S 좌표, 그릴 때 size/256 배율) ---------- */
  var HZ = 0.44; // 지평선 높이 비율

  function drawSky(g, S, o, r) {
    var grd = g.createLinearGradient(0, 0, 0, S * HZ);
    if (o.time === 'night') { grd.addColorStop(0, '#0b0a26'); grd.addColorStop(1, '#2b2160'); }
    else { grd.addColorStop(0, '#7fb8ff'); grd.addColorStop(1, '#d9ecff'); }
    g.fillStyle = grd; g.fillRect(0, 0, S, S * HZ + 2);
    if (o.time === 'night') {
      g.fillStyle = 'rgba(255,255,255,.7)';
      for (var i = 0; i < 18; i++) g.fillRect(r.next() * S, r.next() * S * HZ * 0.6, 1.5, 1.5);
    }
  }

  // 건물 줄 — 장소마다 높이·간격이 다르다. 네온 간판 위치를 돌려준다.
  function drawBuildings(g, S, o, r, place) {
    var neon = [];
    var night = o.time === 'night';
    var x = -10, base = S * (HZ + 0.02);
    var tall = place === 'alley' ? 0.32 : place === 'street' ? 0.26 : 0.22;
    while (x < S) {
      var w = S * (0.08 + r.next() * 0.12), h = S * (0.08 + r.next() * tall);
      g.fillStyle = night ? pick(r, ['#1c173f', '#231c4d', '#18143a']) : pick(r, ['#b9c2d8', '#a4aec7', '#c9cfdf', '#d6c9b8']);
      g.fillRect(x, base - h, w, h);
      // 창문
      for (var wy = base - h + 6; wy < base - 8; wy += 10) for (var wx = x + 4; wx < x + w - 6; wx += 9) {
        if (r.next() < (night ? 0.45 : 0.8)) {
          g.fillStyle = night ? (r.next() < 0.8 ? '#ffd88a' : '#9fe8ff') : 'rgba(80,110,160,.55)';
          g.fillRect(wx, wy, 4, 5);
        }
      }
      if (night && (o.variant === 'neon' || place === 'crossing') && r.next() < 0.55) {
        var col = pick(r, ['#ff4fb0', '#4ff3ff', '#b46bff']);
        var ny = base - h * (0.3 + r.next() * 0.4);
        g.fillStyle = col; g.shadowColor = col; g.shadowBlur = 10;
        g.fillRect(x + w * 0.15, ny, w * 0.7, 7);
        g.shadowBlur = 0;
        neon.push({ x: x + w * 0.5, w: w * 0.7, color: col });
      }
      x += w + S * (place === 'alley' ? 0 : r.next() * 0.03);
    }
    return neon;
  }

  function roadPoly(S, place) {
    var top = place === 'alley' ? 0.07 : 0.11, bot = place === 'alley' ? 0.38 : 0.62;
    return [[S * (0.5 - top), S * HZ], [S * (0.5 + top), S * HZ], [S * (0.5 + bot), S], [S * (0.5 - bot), S]];
  }
  function pathPoly(g, p) { g.beginPath(); g.moveTo(p[0][0], p[0][1]); for (var i = 1; i < p.length; i++) g.lineTo(p[i][0], p[i][1]); g.closePath(); }

  function drawGround(g, S, o, r, place) {
    var night = o.time === 'night';
    // 보도
    g.fillStyle = night ? '#2a2744' : '#c3c0b8';
    g.fillRect(0, S * HZ, S, S * (1 - HZ));
    if (place === 'alley') {
      // 골목 담벼락
      g.fillStyle = night ? '#221d45' : '#d8cbb4';
      g.beginPath(); g.moveTo(0, S * 0.25); g.lineTo(S * 0.38, S * HZ); g.lineTo(S * 0.38, S * (HZ + 0.02)); g.lineTo(0, S * 0.9); g.fill();
      g.beginPath(); g.moveTo(S, S * 0.25); g.lineTo(S * 0.62, S * HZ); g.lineTo(S * 0.62, S * (HZ + 0.02)); g.lineTo(S, S * 0.9); g.fill();
    }
    var road = roadPoly(S, place);
    pathPoly(g, road);
    g.fillStyle = night ? '#2c2d3c' : '#6d717c';
    g.fill();
    g.strokeStyle = night ? '#4a4766' : '#e7e3d8'; g.lineWidth = 2; g.stroke();
    // 차선 표시
    g.fillStyle = night ? 'rgba(240,230,170,.55)' : 'rgba(255,255,255,.85)';
    if (place === 'crossing' || place === 'overpass') {
      for (var i = 0; i < 7; i++) {
        var y = S * (0.78 + i * 0.0), xs = S * (0.5 - 0.5 + 0.08 + i * 0.12);
        g.fillRect(xs, S * 0.8, S * 0.06, S * 0.07);
      }
    } else if (place === 'street') {
      for (var d = 0; d < 5; d++) { var t = d / 5, yy = S * (HZ + (1 - HZ) * t * t); g.fillRect(S * 0.5 - 1 - t * 2, yy, 2 + t * 4, 4 + t * 14); }
    }
    return road;
  }

  function drawOverpass(g, S, o) {
    var night = o.time === 'night';
    g.fillStyle = night ? '#141228' : '#8c919e';
    g.fillRect(0, S * 0.2, S, S * 0.09);
    g.fillStyle = night ? '#1b1838' : '#a1a6b2';
    g.fillRect(S * 0.12, S * 0.29, S * 0.05, S * 0.4);
    g.fillRect(S * 0.83, S * 0.29, S * 0.05, S * 0.4);
    // 고가 그림자 — 수위가 잘 안 보이는 이유
    g.fillStyle = night ? 'rgba(0,0,0,.45)' : 'rgba(0,0,0,.22)';
    g.fillRect(0, S * HZ, S, S * 0.3);
  }

  function drawLamps(g, S, o, place) {
    if (o.time !== 'night') return [];
    var xs = place === 'alley' ? [0.3, 0.72] : [0.08, 0.92];
    return xs.map(function (fx) {
      var x = S * fx, top = S * 0.3;
      g.strokeStyle = '#3d3a5c'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(x, S * 0.75); g.lineTo(x, top); g.stroke();
      var grd = g.createRadialGradient(x, top, 0, x, top, S * 0.12);
      grd.addColorStop(0, 'rgba(255,220,140,.9)'); grd.addColorStop(1, 'rgba(255,220,140,0)');
      g.fillStyle = grd; g.fillRect(x - S * 0.12, top - S * 0.12, S * 0.24, S * 0.24);
      return { x: x, color: '#ffd88a' };
    });
  }

  function drawCar(g, S, x, y, w, col) {
    g.fillStyle = col;
    g.fillRect(x, y - w * 0.28, w, w * 0.28);
    g.fillRect(x + w * 0.18, y - w * 0.46, w * 0.6, w * 0.2);
    g.fillStyle = 'rgba(160,200,255,.7)'; g.fillRect(x + w * 0.24, y - w * 0.43, w * 0.48, w * 0.13);
    g.fillStyle = '#111';
    g.beginPath(); g.arc(x + w * 0.22, y, w * 0.1, 0, 7); g.arc(x + w * 0.78, y, w * 0.1, 0, 7); g.fill();
  }

  // 반사 줄기(젖은 도로·네온) — 빛 위치 아래로 길게
  function drawReflections(g, S, lights, strength) {
    lights.forEach(function (l) {
      var grd = g.createLinearGradient(0, S * HZ, 0, S);
      grd.addColorStop(0, hexA(l.color, 0.05 * strength));
      grd.addColorStop(0.5, hexA(l.color, 0.35 * strength));
      grd.addColorStop(1, hexA(l.color, 0.12 * strength));
      g.fillStyle = grd;
      var w = (l.w || S * 0.05) * 0.6;
      g.fillRect(l.x - w / 2, S * (HZ + 0.03), w, S * (1 - HZ));
    });
  }
  function hexA(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + Math.max(0, Math.min(1, a)) + ')';
  }

  function drawWater(g, S, o, r, road, lights) {
    var night = o.time === 'night', amb = o.ambiguity === 'high';
    var muddy = o.variant === 'muddy';
    if (o.water === 'dry') return;
    if (o.water === 'wet') {
      pathPoly(g, road);
      g.fillStyle = night ? 'rgba(10,10,30,.35)' : 'rgba(40,45,60,.28)'; g.fill();
      g.save(); pathPoly(g, road); g.clip();
      var strength = o.variant === 'neon' ? (amb ? 2.4 : 1.6) : 1;
      drawReflections(g, S, lights, strength);
      if (o.variant === 'clean') {
        // 물청소 줄무늬(청소차 바퀴 자국)
        g.fillStyle = 'rgba(30,35,50,.3)';
        for (var i = 0; i < 4; i++) g.fillRect(S * (0.3 + i * 0.12), S * HZ, S * 0.05, S);
        if (amb) { g.fillStyle = 'rgba(120,150,190,.35)'; g.beginPath(); g.ellipse(S * 0.5, S * 0.86, S * 0.3, S * 0.06, 0, 0, 7); g.fill(); }
      }
      if (!night) { g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(S * 0.35, S * 0.6, S * 0.3, S * 0.02); }
      g.restore();
      return;
    }
    var level = o.water === 'deep' ? 0.5 : (amb ? 0.8 : 0.72);
    var col = muddy ? (night ? '#5a4526' : '#8a6a3c') : (night ? '#1d3550' : '#6f93b8');
    var alpha = o.water === 'deep' ? 0.88 : (amb ? 0.42 : 0.62);
    g.fillStyle = hexA(col, alpha);
    g.fillRect(0, S * level, S, S * (1 - level));
    // 수면 경계선(애매하면 거의 안 보이게)
    g.fillStyle = 'rgba(255,255,255,' + (amb ? 0.08 : 0.35) + ')';
    g.fillRect(0, S * level, S, 2);
    // 물결
    g.strokeStyle = 'rgba(255,255,255,' + (amb ? 0.08 : 0.25) + ')'; g.lineWidth = 1.5;
    for (var k = 0; k < 6; k++) {
      var y = S * (level + 0.04 + r.next() * (0.94 - level)), x = r.next() * S;
      g.beginPath(); g.ellipse(x, y, S * 0.08, S * 0.012, 0, 0, 7); g.stroke();
    }
    if (night) drawReflections(g, S, lights, 0.9);
  }

  function drawRoad(c, o, seed) {
    var S = c.width, g = c.getContext('2d'), r = rng(seed);
    var place = o.place || PLACES[seed % PLACES.length];
    drawSky(g, S, o, r);
    var neon = drawBuildings(g, S, o, r, place);
    var road = drawGround(g, S, o, r, place);
    if (place === 'overpass') drawOverpass(g, S, o);
    var lamps = drawLamps(g, S, o, place);
    // 크기 비교용 세워 둔 차
    if (o.car !== false) {
      var cw = S * 0.22, cx = S * (r.next() < 0.5 ? 0.12 : 0.62), cy = S * 0.86;
      drawCar(g, S, cx, cy, cw, o.time === 'night' ? '#5a5f86' : pick(r, ['#d95b5b', '#4f7fd9', '#e8e8e8']));
    }
    var lights = lamps.concat(neon);
    if (o.time === 'night' && !lights.length) lights.push({ x: S * 0.5, color: '#ffd88a' });
    if (o.time === 'day') lights = [{ x: S * 0.5, w: S * 0.3, color: '#ffffff' }];
    drawWater(g, S, o, r, road, lights);
  }

  /* ---------- 도로가 아닌 장소(1 임무 가짜) — 도로와 같은 하늘·건물 붓, 바닥만 다르다 ---------- */
  function drawPlace(c, o, seed) {
    var S = c.width, g = c.getContext('2d'), r = rng(seed);
    drawSky(g, S, o, r);
    drawBuildings(g, S, o, r, 'street');
    g.fillStyle = '#d9d2c3';
    g.fillRect(0, S * HZ, S, S * (1 - HZ));
    if (o.place === 'pool') drawPool(g, S, r);
    else drawFountain(g, S, r);
  }

  // 수영장: 파란 물 + 흰 타일 테두리 + 빨강·흰 레인 줄 + 사다리
  function drawPool(g, S, r) {
    var poly = [[S * 0.2, S * (HZ + 0.06)], [S * 0.8, S * (HZ + 0.06)], [S * 1.05, S], [S * -0.05, S]];
    pathPoly(g, poly);
    g.fillStyle = '#f4f6f8'; g.fill();
    var inner = [[S * 0.24, S * (HZ + 0.09)], [S * 0.76, S * (HZ + 0.09)], [S * 0.97, S * 0.97], [S * 0.03, S * 0.97]];
    pathPoly(g, inner);
    g.fillStyle = '#29a3e0'; g.fill();
    g.save(); pathPoly(g, inner); g.clip();
    // 바닥 타일 줄
    g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 1;
    for (var t = 0; t < 8; t++) { var yy = S * (HZ + 0.09) + (S * (0.97 - HZ - 0.09)) * (t / 8) * (t / 8 + 0.3); g.beginPath(); g.moveTo(0, yy); g.lineTo(S, yy); g.stroke(); }
    // 레인 줄(빨강·흰 구슬)
    for (var l = 1; l < 5; l++) {
      var x0 = S * (0.24 + 0.52 * l / 5), x1 = S * (0.03 + 0.94 * l / 5);
      for (var k = 0; k < 14; k++) {
        var f = k / 14, x = x0 + (x1 - x0) * f, y = S * (HZ + 0.09) + S * (0.88 - HZ) * f;
        g.fillStyle = k % 2 ? '#ffffff' : '#e8434a';
        g.beginPath(); g.arc(x, y, 1.5 + f * 4, 0, 7); g.fill();
      }
    }
    g.fillStyle = 'rgba(255,255,255,.25)';
    for (var w = 0; w < 6; w++) { g.beginPath(); g.ellipse(r.next() * S, S * (0.6 + r.next() * 0.35), S * 0.06, S * 0.01, 0, 0, 7); g.fill(); }
    g.restore();
    // 사다리(오른쪽 앞)
    g.strokeStyle = '#c9d2db'; g.lineWidth = S * 0.018; g.lineCap = 'round';
    [0.78, 0.86].forEach(function (fx) { g.beginPath(); g.moveTo(S * fx, S * 0.62); g.quadraticCurveTo(S * fx, S * 0.56, S * (fx + 0.04), S * 0.56); g.moveTo(S * fx, S * 0.62); g.lineTo(S * fx, S * 0.8); g.stroke(); });
    g.lineWidth = S * 0.01;
    for (var rr = 0; rr < 3; rr++) { g.beginPath(); g.moveTo(S * 0.78, S * (0.67 + rr * 0.05)); g.lineTo(S * 0.86, S * (0.67 + rr * 0.05)); g.stroke(); }
  }

  // 분수 광장: 보도블록 + 둥근 돌 수반 + 위로 솟는 물줄기
  function drawFountain(g, S, r) {
    g.strokeStyle = 'rgba(120,105,85,.35)'; g.lineWidth = 1;
    for (var y = S * HZ; y < S; y += S * 0.05) { g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); }
    var cx = S * 0.5, cy = S * 0.74, rx = S * 0.38, ry = S * 0.13;
    g.fillStyle = '#9a9488'; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 7); g.fill();
    g.fillStyle = '#5fa8d8'; g.beginPath(); g.ellipse(cx, cy, rx * 0.88, ry * 0.8, 0, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,255,255,.3)';
    for (var w = 0; w < 5; w++) { g.beginPath(); g.ellipse(cx + (r.next() - 0.5) * rx, cy + (r.next() - 0.5) * ry, S * 0.05, S * 0.008, 0, 0, 7); g.fill(); }
    // 가운데 기둥과 물줄기
    g.fillStyle = '#b5ae9f'; g.fillRect(cx - S * 0.03, cy - S * 0.12, S * 0.06, S * 0.12);
    g.strokeStyle = 'rgba(235,248,255,.95)'; g.lineWidth = S * 0.014; g.lineCap = 'round';
    for (var j = -3; j <= 3; j++) {
      g.beginPath(); g.moveTo(cx, cy - S * 0.12);
      g.quadraticCurveTo(cx + j * S * 0.05, cy - S * 0.42, cx + j * S * 0.1, cy - S * 0.02);
      g.stroke();
    }
    g.fillStyle = 'rgba(235,248,255,.95)'; g.beginPath(); g.arc(cx, cy - S * 0.3, S * 0.035, 0, 7); g.fill();
  }

  /* ---------- 물건 하나(가짜·2 임무) — 동물 그림과 같은 단색 판 ----------
   * 2 임무 물건은 가운데 한 물건을 크게(24칸 썸네일에서도 실루엣이 남게). variant로 색·기울기·종류(신문지/상자 등)가 바뀐다.
   * o.noBg면 판 없이 물건만(선별장 컷에 얹을 때). 가짜도 같은 붓 — 테두리·반짝임 같은 표식 없음. */
  var TILT = [-0.12, 0.1, 0, 0.22, -0.26];
  function drawObject(c, o, seed, variant) {
    var S = c.width, g = c.getContext('2d'), r = rng(seed), v = variant || 0;
    if (!o.noBg) {
      g.fillStyle = pick(r, ['#f3e6d3', '#dfe9f3', '#efe0ea']); g.fillRect(0, 0, S, S);
      g.fillStyle = 'rgba(0,0,0,.06)'; g.fillRect(0, S * 0.78, S, S * 0.22);
      g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.ellipse(S * 0.5, S * 0.9, S * 0.26, S * 0.04, 0, 0, 7); g.fill();
    }
    if (o.object === 'fridge') { drawFridge(g, S, r); return; }
    var fn = OBJECTS[o.object];
    if (!fn) throw new Error('알 수 없는 물건: ' + o.object);
    g.save();
    g.translate(S * 0.5, S * 0.5);
    g.rotate(TILT[v % TILT.length]);
    g.lineJoin = 'round'; g.lineCap = 'round';
    fn(g, S, r, v);
    g.restore();
  }

  // 아래 그리기 함수는 모두 물건 가운데(0,0) 기준 좌표
  function rr(g, x, y, w, h, rad) { roundRect(g, x, y, w, h, Math.min(rad, w / 2, h / 2)); }
  function outline(g, S, col) { g.strokeStyle = col || 'rgba(30,35,50,.55)'; g.lineWidth = Math.max(1.5, S * 0.012); g.stroke(); }

  function drawDrinkCan(g, S, r) {
    var col = pick(r, ['#d93a3a', '#2f6fd6', '#2aa35a', '#f0a429', '#8e44ad']);
    var w = S * 0.34, h = S * 0.56, x = -w / 2, y = -h / 2 + S * 0.02;
    rr(g, x, y, w, h, S * 0.03); g.fillStyle = col; g.fill(); outline(g, S);
    g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x + w * 0.16, y + h * 0.06, w * 0.1, h * 0.88);
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x + w * 0.78, y + h * 0.04, w * 0.18, h * 0.92);
    // 물결 로고 띠
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = S * 0.035;
    g.beginPath(); g.moveTo(x + w * 0.05, y + h * 0.55); g.bezierCurveTo(x + w * 0.35, y + h * 0.4, x + w * 0.6, y + h * 0.7, x + w * 0.95, y + h * 0.5); g.stroke();
    // 은색 윗면·바닥 테두리 + 따개
    g.fillStyle = '#cfd6de'; g.beginPath(); g.ellipse(0, y, w * 0.5, w * 0.14, 0, 0, 7); g.fill(); outline(g, S);
    g.fillStyle = '#9aa4ae'; g.beginPath(); g.ellipse(0, y, w * 0.38, w * 0.09, 0, 0, 7); g.fill();
    g.fillStyle = '#e8edf2'; rr(g, -w * 0.12, y - w * 0.05, w * 0.24, w * 0.08, w * 0.04); g.fill();
    g.fillStyle = '#b8c0c9'; g.fillRect(x, y + h - S * 0.025, w, S * 0.025);
  }

  function drawTinCan(g, S, r) {
    var col = pick(r, ['#e8743b', '#3c9d5d', '#c0392b', '#e0b020']);
    var w = S * 0.5, h = S * 0.38, x = -w / 2, y = -h / 2 + S * 0.06;
    g.fillStyle = '#c3cad2'; g.fillRect(x, y, w, h); g.beginPath(); g.rect(x, y, w, h); outline(g, S);
    // 종이 라벨 + 둥근 그림
    g.fillStyle = col; g.fillRect(x, y + h * 0.16, w, h * 0.68);
    g.fillStyle = '#fff8e8'; g.beginPath(); g.ellipse(0, y + h * 0.5, w * 0.2, h * 0.24, 0, 0, 7); g.fill();
    g.fillStyle = shade(col); g.beginPath(); g.arc(0, y + h * 0.5, h * 0.11, 0, 7); g.fill();
    // 띠 홈
    g.strokeStyle = 'rgba(60,70,80,.45)'; g.lineWidth = 1.5;
    [0.07, 0.93].forEach(function (f) { g.beginPath(); g.moveTo(x, y + h * f); g.lineTo(x + w, y + h * f); g.stroke(); });
    // 윗면 + 고리
    g.fillStyle = '#dfe4ea'; g.beginPath(); g.ellipse(0, y, w * 0.5, w * 0.16, 0, 0, 7); g.fill(); outline(g, S);
    g.strokeStyle = '#8e98a3'; g.lineWidth = S * 0.012; g.beginPath(); g.ellipse(0, y, w * 0.4, w * 0.12, 0, 0, 7); g.stroke();
    g.lineWidth = S * 0.02; g.beginPath(); g.ellipse(w * 0.18, y, w * 0.08, w * 0.04, 0, 0, 7); g.stroke();
    g.fillStyle = '#aab2bb'; g.beginPath(); g.ellipse(0, y + h, w * 0.5, w * 0.12, 0, 0, Math.PI); g.fill();
  }

  // 투명 페트병(세운 모양) — 라벨 없이(실제 배출 방법), 연한 파란 투명 몸통 + 진한 테두리
  function bottlePath(g, S) {
    var hw = S * 0.13, top = -S * 0.36, neck = S * 0.045, sh = top + S * 0.17, bot = S * 0.36;
    g.beginPath();
    g.moveTo(-neck, top + S * 0.06);
    g.quadraticCurveTo(-hw, sh - S * 0.06, -hw, sh);
    g.lineTo(-hw, bot - S * 0.04); g.quadraticCurveTo(-hw, bot, -hw + S * 0.04, bot);
    g.lineTo(hw - S * 0.04, bot); g.quadraticCurveTo(hw, bot, hw, bot - S * 0.04);
    g.lineTo(hw, sh); g.quadraticCurveTo(hw, sh - S * 0.06, neck, top + S * 0.06);
    g.closePath();
  }
  function drawBottle(g, S, r, crushed) {
    var cap = pick(r, ['#2f80ed', '#27ae60', '#f4f4f4', '#e74c3c']);
    bottlePath(g, S);
    g.fillStyle = 'rgba(170,215,240,.62)'; g.fill(); outline(g, S, 'rgba(40,95,140,.8)');
    // 허리 홈·바닥 홈
    g.strokeStyle = 'rgba(40,95,140,.45)'; g.lineWidth = Math.max(1, S * 0.008);
    [0.02, 0.07, 0.24].forEach(function (f) { g.beginPath(); g.moveTo(-S * 0.13, S * f); g.lineTo(S * 0.13, S * f); g.stroke(); });
    // 반사광
    g.fillStyle = 'rgba(255,255,255,.75)'; rr(g, -S * 0.09, -S * 0.14, S * 0.035, S * 0.4, S * 0.02); g.fill();
    if (crushed) {
      // 찌그러진 주름
      g.strokeStyle = 'rgba(30,70,110,.7)'; g.lineWidth = Math.max(1.5, S * 0.012);
      g.beginPath();
      for (var i = 0; i <= 6; i++) { var y = -S * 0.12 + i * S * 0.075; g[i ? 'lineTo' : 'moveTo']((i % 2 ? 1 : -1) * S * 0.12, y); }
      g.stroke();
    }
    // 목 고리·뚜껑
    g.fillStyle = 'rgba(170,215,240,.9)'; g.fillRect(-S * 0.05, -S * 0.31, S * 0.1, S * 0.02);
    g.fillStyle = cap; rr(g, -S * 0.055, -S * 0.39, S * 0.11, S * 0.075, S * 0.015); g.fill(); outline(g, S);
  }
  function drawPetClear(g, S, r) { drawBottle(g, S, r, false); }
  function drawPetCrushed(g, S, r) {
    // 눕혀서 납작하게 누른 페트병
    g.rotate(1.38); g.scale(0.62, 0.92);
    drawBottle(g, S, r, true);
  }

  function drawVinylBag(g, S, r) {
    var col = pick(r, ['#f7f7f7', '#f6c6d8', '#cfe6f7', '#e3f2c4']);
    // 손잡이 고리
    g.strokeStyle = col; g.lineWidth = S * 0.05;
    [-1, 1].forEach(function (s) { g.beginPath(); g.ellipse(s * S * 0.13, -S * 0.2, S * 0.07, S * 0.11, 0, Math.PI, 2 * Math.PI); g.stroke(); });
    g.strokeStyle = 'rgba(110,110,130,.55)'; g.lineWidth = Math.max(1.5, S * 0.01);
    [-1, 1].forEach(function (s) { g.beginPath(); g.ellipse(s * S * 0.13, -S * 0.2, S * 0.095, S * 0.135, 0, Math.PI, 2 * Math.PI); g.stroke(); });
    // 몸통(아래가 넓고 둥글다)
    g.beginPath();
    g.moveTo(-S * 0.22, -S * 0.2); g.lineTo(S * 0.22, -S * 0.2);
    g.quadraticCurveTo(S * 0.3, S * 0.1, S * 0.26, S * 0.3);
    g.quadraticCurveTo(0, S * 0.38, -S * 0.26, S * 0.3);
    g.quadraticCurveTo(-S * 0.3, S * 0.1, -S * 0.22, -S * 0.2);
    g.closePath();
    g.fillStyle = col; g.fill(); outline(g, S, 'rgba(110,110,130,.7)');
    // 구김
    g.strokeStyle = 'rgba(90,90,110,.35)'; g.lineWidth = Math.max(1, S * 0.008);
    for (var i = 0; i < 6; i++) {
      var x = -S * 0.18 + r.next() * S * 0.36, y = -S * 0.12 + r.next() * S * 0.36;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + S * 0.05, y + S * 0.03, x + S * 0.02, y + S * 0.09); g.stroke();
    }
  }

  function drawPaper(g, S, r, v) {
    if (v % 2) {
      // 종이 상자(펼친 날개 + 테이프)
      var w = S * 0.56, h = S * 0.36, x = -w / 2, y = -S * 0.06;
      g.fillStyle = '#d9a663';
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - S * 0.06, y - S * 0.16); g.lineTo(x + w * 0.45, y - S * 0.16); g.lineTo(x + w * 0.5, y); g.closePath(); g.fill(); outline(g, S);
      g.beginPath(); g.moveTo(x + w, y); g.lineTo(x + w + S * 0.06, y - S * 0.16); g.lineTo(x + w * 0.55, y - S * 0.16); g.lineTo(x + w * 0.5, y); g.closePath(); g.fill(); outline(g, S);
      g.fillStyle = '#c58f4f'; g.fillRect(x, y, w, h); g.beginPath(); g.rect(x, y, w, h); outline(g, S);
      g.fillStyle = 'rgba(240,225,190,.75)'; g.fillRect(-S * 0.05, y, S * 0.1, h);
      g.strokeStyle = 'rgba(70,45,20,.6)'; g.lineWidth = S * 0.012;
      g.beginPath(); g.moveTo(x + w * 0.62, y + h * 0.5); g.lineTo(x + w * 0.9, y + h * 0.42); g.stroke();
      return;
    }
    // 접은 신문지: 큰 제목 띠 + 사진 칸 + 두 단 글줄
    var W = S * 0.66, H = S * 0.5, X = -W / 2, Y = -H / 2;
    g.fillStyle = '#efece4'; g.fillRect(X, Y, W, H); g.beginPath(); g.rect(X, Y, W, H); outline(g, S);
    g.fillStyle = '#2b2b2b'; g.fillRect(X + W * 0.06, Y + H * 0.07, W * 0.6, H * 0.1);
    g.fillStyle = '#9aa3ad'; g.fillRect(X + W * 0.06, Y + H * 0.24, W * 0.38, H * 0.3);
    g.fillStyle = '#8a8a8a';
    for (var i = 0; i < 9; i++) {
      var yy = Y + H * (0.26 + i * 0.075);
      if (yy > Y + H * 0.24 && yy < Y + H * 0.56) g.fillRect(X + W * 0.5, yy, W * 0.42, Math.max(1.5, S * 0.008));
      else if (yy <= Y + H * 0.92) { g.fillRect(X + W * 0.06, yy, W * 0.4, Math.max(1.5, S * 0.008)); g.fillRect(X + W * 0.52, yy, W * 0.4, Math.max(1.5, S * 0.008)); }
    }
    g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(-S * 0.008, Y, S * 0.016, H);
  }

  function drawMilkPack(g, S, r) {
    var col = pick(r, ['#2f80ed', '#27ae60', '#e05a6a', '#e0a92a']);
    var w = S * 0.32, h = S * 0.46, x = -w / 2 - S * 0.04, y = -S * 0.12;
    // 옆면(입체)
    g.fillStyle = '#d8dad4';
    g.beginPath(); g.moveTo(x + w, y); g.lineTo(x + w + S * 0.1, y - S * 0.05); g.lineTo(x + w + S * 0.1, y + h - S * 0.05); g.lineTo(x + w, y + h); g.closePath(); g.fill(); outline(g, S);
    // 지붕(박공) + 꼭대기 날개
    g.fillStyle = '#ecece6';
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + w * 0.5, y - S * 0.15); g.lineTo(x + w, y); g.closePath(); g.fill(); outline(g, S);
    g.beginPath(); g.moveTo(x + w * 0.5, y - S * 0.15); g.lineTo(x + w * 0.5 + S * 0.1, y - S * 0.2); g.lineTo(x + w + S * 0.1, y - S * 0.05); g.lineTo(x + w, y); g.closePath(); g.fillStyle = '#d0d2cc'; g.fill(); outline(g, S);
    g.fillStyle = '#f4f4ee'; g.fillRect(x + w * 0.5 - S * 0.012, y - S * 0.2, S * 0.024 + S * 0.1, S * 0.03);
    // 앞면
    g.fillStyle = '#fbfbf7'; g.fillRect(x, y, w, h); g.beginPath(); g.rect(x, y, w, h); outline(g, S);
    g.fillStyle = col; g.fillRect(x, y + h * 0.55, w, h * 0.45);
    g.fillStyle = '#fbfbf7'; g.beginPath(); g.moveTo(x, y + h * 0.6); g.quadraticCurveTo(x + w * 0.5, y + h * 0.48, x + w, y + h * 0.62); g.lineTo(x + w, y + h * 0.55); g.lineTo(x, y + h * 0.55); g.fill();
    // 물방울(우유) 표시
    g.fillStyle = col; g.beginPath(); g.moveTo(x + w * 0.5, y + h * 0.12); g.quadraticCurveTo(x + w * 0.72, y + h * 0.36, x + w * 0.5, y + h * 0.42); g.quadraticCurveTo(x + w * 0.28, y + h * 0.36, x + w * 0.5, y + h * 0.12); g.fill();
  }

  // 일반쓰레기(재활용 안 되는 것): 고무장갑 / 스펀지 / 쓴 휴지 뭉치
  function drawTrash(g, S, r, v) {
    var kind = v % 3;
    if (kind === 0) {
      g.fillStyle = '#f4c430';
      rr(g, -S * 0.16, -S * 0.04, S * 0.3, S * 0.26, S * 0.08); g.fill(); outline(g, S);
      for (var i = 0; i < 4; i++) { rr(g, -S * 0.15 + i * S * 0.075, -S * 0.3, S * 0.06, S * 0.3, S * 0.03); g.fill(); outline(g, S); }
      g.save(); g.rotate(-0.6); rr(g, -S * 0.27, -S * 0.02, S * 0.06, S * 0.2, S * 0.03); g.fill(); outline(g, S); g.restore();
      g.fillStyle = '#e0a800'; g.fillRect(-S * 0.17, S * 0.2, S * 0.32, S * 0.12); g.beginPath(); g.rect(-S * 0.17, S * 0.2, S * 0.32, S * 0.12); outline(g, S);
    } else if (kind === 1) {
      g.fillStyle = '#ffd84d'; g.fillRect(-S * 0.24, -S * 0.06, S * 0.48, S * 0.2); g.beginPath(); g.rect(-S * 0.24, -S * 0.06, S * 0.48, S * 0.2); outline(g, S);
      g.fillStyle = '#2e8b57'; g.fillRect(-S * 0.24, -S * 0.13, S * 0.48, S * 0.07); g.beginPath(); g.rect(-S * 0.24, -S * 0.13, S * 0.48, S * 0.07); outline(g, S);
      g.fillStyle = 'rgba(180,140,20,.6)';
      for (var k = 0; k < 9; k++) { g.beginPath(); g.arc(-S * 0.2 + r.next() * S * 0.4, -S * 0.03 + r.next() * S * 0.14, S * 0.012, 0, 7); g.fill(); }
    } else {
      g.fillStyle = '#f7f7f4';
      g.beginPath();
      for (var j = 0; j < 12; j++) { var a = j / 12 * Math.PI * 2, rad = S * (0.2 + r.next() * 0.07); g[j ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad * 0.85); }
      g.closePath(); g.fill(); outline(g, S, 'rgba(120,120,130,.6)');
      g.strokeStyle = 'rgba(120,120,130,.45)'; g.lineWidth = Math.max(1, S * 0.008);
      for (var q = 0; q < 6; q++) { var x0 = (r.next() - 0.5) * S * 0.3, y0 = (r.next() - 0.5) * S * 0.25; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + S * 0.06, y0 + S * 0.04); g.lineTo(x0 + S * 0.02, y0 + S * 0.09); g.stroke(); }
    }
  }

  // AA 건전지: 가늘고 긴 원통 + 두 색 띠 + 위 볼록(+극)
  function drawBattery(g, S, r, v) {
    // 컨베이어 물건(변형 3 이상)은 학습 카드와 다른 모양 — 학생이 고친 카드와 같은 그림이 잘못 가는 것처럼 보이지 않게
    if (v >= 3) { if (v % 2) drawBatteryPair(g, S, r); else drawBattery9v(g, S, r); return; }
    var tone = pick(r, [['#2b2b2b', '#d98a2b'], ['#1f4fa0', '#c9ced6'], ['#1e7a46', '#c9ced6'], ['#7a1f2b', '#e8c547']]);
    var w = S * 0.2, h = S * 0.6, x = -w / 2, y = -h / 2 + S * 0.03;
    g.fillStyle = '#b8c0c9'; rr(g, -S * 0.035, y - S * 0.035, S * 0.07, S * 0.045, S * 0.01); g.fill(); outline(g, S);
    rr(g, x, y, w, h, S * 0.025); g.fillStyle = tone[0]; g.fill();
    g.save(); rr(g, x, y, w, h, S * 0.025); g.clip(); g.fillStyle = tone[1]; g.fillRect(x, y, w, h * 0.32); g.restore();
    rr(g, x, y, w, h, S * 0.025); outline(g, S);
    g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(x + w * 0.16, y + h * 0.05, w * 0.12, h * 0.9);
    g.strokeStyle = '#ffffff'; g.lineWidth = S * 0.018;
    g.beginPath(); g.moveTo(-S * 0.035, y + h * 0.5); g.lineTo(S * 0.035, y + h * 0.5); g.moveTo(0, y + h * 0.5 - S * 0.035); g.lineTo(0, y + h * 0.5 + S * 0.035); g.stroke();
  }

  // 건전지 두 개 묶음(짧고 굵은 C형 두 개가 나란히)
  function drawBatteryPair(g, S, r) {
    var tone = pick(r, [['#e0a020', '#2b2b2b'], ['#c0392b', '#c9ced6'], ['#6c3fb5', '#c9ced6']]);
    [-1, 1].forEach(function (side) {
      g.save(); g.translate(side * S * 0.13, 0);
      var w = S * 0.2, h = S * 0.42, x = -w / 2, y = -h / 2;
      g.fillStyle = '#b8c0c9'; rr(g, -S * 0.035, y - S * 0.035, S * 0.07, S * 0.045, S * 0.01); g.fill(); outline(g, S);
      rr(g, x, y, w, h, S * 0.03); g.fillStyle = tone[1]; g.fill();
      g.save(); rr(g, x, y, w, h, S * 0.03); g.clip(); g.fillStyle = tone[0]; g.fillRect(x, y + h * 0.4, w, h * 0.6); g.restore();
      rr(g, x, y, w, h, S * 0.03); outline(g, S);
      g.strokeStyle = '#ffffff'; g.lineWidth = S * 0.016;
      g.beginPath(); g.moveTo(-S * 0.03, y + h * 0.2); g.lineTo(S * 0.03, y + h * 0.2); g.moveTo(0, y + h * 0.2 - S * 0.03); g.lineTo(0, y + h * 0.2 + S * 0.03); g.stroke();
      g.restore();
    });
  }
  // 네모난 9V 건전지(위에 단자 두 개)
  function drawBattery9v(g, S, r) {
    var col = pick(r, ['#2b2b2b', '#1f4fa0', '#7a1f2b']);
    var w = S * 0.34, h = S * 0.48, x = -w / 2, y = -h / 2 + S * 0.04;
    g.fillStyle = '#c9ced6';
    g.beginPath(); g.arc(-w * 0.22, y - S * 0.03, S * 0.035, 0, 7); g.fill(); outline(g, S);
    rr(g, w * 0.12, y - S * 0.065, S * 0.08, S * 0.065, S * 0.01); g.fill(); outline(g, S);
    rr(g, x, y, w, h, S * 0.03); g.fillStyle = col; g.fill(); outline(g, S);
    g.fillStyle = '#e8c547'; g.fillRect(x, y + h * 0.18, w, h * 0.2);
    g.fillStyle = '#ffffff'; g.font = 'bold ' + Math.round(S * 0.11) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('9V', 0, y + h * 0.66);
  }

  // 영수증(감열지): 길고 좁은 흰 띠 + 회색 글줄 + 바코드 + 톱니 아래끝
  function drawReceipt(g, S, r) {
    var w = S * 0.3, h = S * 0.7, x = -w / 2, y = -h / 2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h);
    for (var i = 0; i < 8; i++) g.lineTo(x + w - (i + 0.5) * w / 8, y + h + (i % 2 ? 0 : -S * 0.025));
    g.lineTo(x, y + h); g.closePath();
    g.fillStyle = '#fdfdf8'; g.fill(); outline(g, S, 'rgba(120,120,130,.6)');
    g.fillStyle = 'rgba(0,0,0,.07)'; g.fillRect(x + w * 0.85, y, w * 0.15, h);
    g.fillStyle = '#555'; g.fillRect(x + w * 0.2, y + h * 0.05, w * 0.6, h * 0.04);
    g.fillStyle = '#9a9a9a';
    for (var k = 0; k < 8; k++) {
      var yy = y + h * (0.15 + k * 0.065);
      g.fillRect(x + w * 0.1, yy, w * (0.35 + r.next() * 0.15), Math.max(1.5, S * 0.008));
      g.fillRect(x + w * 0.7, yy, w * 0.2, Math.max(1.5, S * 0.008));
    }
    g.fillStyle = '#444'; g.fillRect(x + w * 0.1, y + h * 0.7, w * 0.8, h * 0.025);
    for (var b = 0; b < 14; b++) g.fillRect(x + w * (0.12 + b * 0.055), y + h * 0.78, w * (b % 3 ? 0.02 : 0.035), h * 0.1);
  }

  // 칫솔: 가는 막대(대각선) + 솔
  function drawToothbrush(g, S, r) {
    var col = pick(r, ['#3db7e4', '#ff7aa2', '#7ed957', '#9b59b6']);
    g.rotate(-0.7);
    rr(g, -S * 0.4, -S * 0.035, S * 0.56, S * 0.07, S * 0.035); g.fillStyle = col; g.fill(); outline(g, S);
    rr(g, S * 0.14, -S * 0.022, S * 0.1, S * 0.044, S * 0.02); g.fill();
    rr(g, S * 0.22, -S * 0.035, S * 0.18, S * 0.07, S * 0.03); g.fill(); outline(g, S);
    for (var i = 0; i < 6; i++) {
      g.fillStyle = i % 2 ? '#ffffff' : '#7fd3ff';
      g.fillRect(S * (0.235 + i * 0.026), -S * 0.12, S * 0.02, S * 0.09);
    }
    g.fillStyle = 'rgba(255,255,255,.45)'; g.fillRect(-S * 0.36, -S * 0.02, S * 0.4, S * 0.012);
  }

  var OBJECTS = {
    can_drink: drawDrinkCan, can_tin: drawTinCan, pet_clear: drawPetClear, pet_crushed: drawPetCrushed,
    vinyl_bag: drawVinylBag, paper_news: drawPaper, pack_milk: drawMilkPack, trash_misc: drawTrash,
    battery_aa: drawBattery, receipt: drawReceipt, toothbrush: drawToothbrush
  };

  function drawFridge(g, S, r) {
    var body = pick(r, ['#f7f7f4', '#dfe5ea', '#cfe8dc']);
    var x = S * 0.3, y = S * 0.08, w = S * 0.4, h = S * 0.82;
    g.fillStyle = body; roundRect(g, x, y, w, h, S * 0.04); g.fill();
    g.strokeStyle = 'rgba(40,50,60,.45)'; g.lineWidth = 2; roundRect(g, x, y, w, h, S * 0.04); g.stroke();
    g.beginPath(); g.moveTo(x, y + h * 0.36); g.lineTo(x + w, y + h * 0.36); g.stroke();
    g.fillStyle = '#5b6470';
    g.fillRect(x + w * 0.08, y + h * 0.12, S * 0.025, h * 0.16);
    g.fillRect(x + w * 0.08, y + h * 0.44, S * 0.025, h * 0.24);
    // 자석 메모
    g.fillStyle = pick(r, ['#ffd166', '#ef767a', '#7bdff2']); g.fillRect(x + w * 0.55, y + h * 0.5, w * 0.25, w * 0.25);
  }

  /* ---------- 3 임무 눈높이 거리 풍경 — 역 앞·시장 골목·강변길·학교 앞, 지금/바뀌기 전(era:'old') ----------
   * 같은 붓(하늘·건물 줄·바닥)을 쓰고 장소의 표지물만 바꾼다. 옛 사진도 같은 붓 — 세피아·흐림 같은 표식 없음.
   * 바뀌기 전 표지물: 역 앞 = 광장 자리의 빌딩, 강변 = 길 자리의 공사 펜스·공터, 학교 앞 = 횡단보도 자리의 육교. 지하보도 금지. */
  function viewSky(g, S, o, r) {
    if (o.time === 'evening') {
      var grd = g.createLinearGradient(0, 0, 0, S * HZ);
      grd.addColorStop(0, '#3b2a5c'); grd.addColorStop(1, '#f2a35e');
      g.fillStyle = grd; g.fillRect(0, 0, S, S * HZ + 2);
    } else if (o.rain && o.time !== 'night') {
      // 비 오는 낮: 파란 하늘 대신 잿빛 먹구름(맑은 날 사진과 한눈에 달라야 한다 — 같은 장소 이름표라 그림이 유일한 단서)
      var sky = g.createLinearGradient(0, 0, 0, S * HZ);
      sky.addColorStop(0, '#4a5463'); sky.addColorStop(1, '#8e98a4');
      g.fillStyle = sky; g.fillRect(0, 0, S, S * HZ + 2);
      g.fillStyle = 'rgba(58,66,80,.85)';
      [[0.18, 0.08, 0.2], [0.48, 0.05, 0.24], [0.8, 0.1, 0.2]].forEach(function (k) { g.beginPath(); g.ellipse(S * k[0], S * k[1], S * k[2], S * 0.07, 0, 0, 7); g.fill(); });
    } else drawSky(g, S, { time: o.time === 'night' ? 'night' : 'day' }, r);
    if (o.rain) { g.fillStyle = 'rgba(40,50,70,.35)'; g.fillRect(0, 0, S, S * HZ + 2); }
  }
  // 비: 전체를 어둡게, 젖은 바닥 물웅덩이·반사, 노란 우산 쓴 사람, 굵은 빗줄기
  function rainOver(g, S, r) {
    g.fillStyle = 'rgba(36,50,74,.42)'; g.fillRect(0, 0, S, S);
    g.fillStyle = 'rgba(175,200,230,.5)';
    [[0.1, 0.53, 0.07], [0.36, 0.9, 0.1], [0.72, 0.52, 0.06], [0.86, 0.93, 0.08]].forEach(function (k) { g.beginPath(); g.ellipse(S * k[0], S * k[1], S * k[2], S * k[2] * 0.28, 0, 0, 7); g.fill(); });
    g.fillStyle = 'rgba(200,215,235,.18)';
    for (var s = 0; s < 6; s++) g.fillRect(S * (0.08 + s * 0.16), S * 0.6, S * 0.03, S * 0.26);
    // 우산 쓴 사람(왼쪽 보도)
    var px = S * 0.09, py = S * 0.6;
    g.fillStyle = '#26324a'; g.fillRect(px - S * 0.018, py - S * 0.1, S * 0.036, S * 0.1);
    g.beginPath(); g.arc(px, py - S * 0.115, S * 0.02, 0, 7); g.fill();
    g.strokeStyle = '#26324a'; g.lineWidth = S * 0.008; g.beginPath(); g.moveTo(px, py - S * 0.13); g.lineTo(px, py - S * 0.17); g.stroke();
    g.fillStyle = '#ffcf3f'; g.beginPath(); g.arc(px, py - S * 0.165, S * 0.075, Math.PI, 0); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(225,238,255,.8)'; g.lineWidth = Math.max(1.5, S * 0.005);
    for (var i = 0; i < 90; i++) { var x = r.next() * S, y = r.next() * S; g.beginPath(); g.moveTo(x, y); g.lineTo(x - S * 0.02, y + S * 0.07); g.stroke(); }
  }
  function windows(g, x, y, w, h, night, r) {
    for (var wy = y + 6; wy < y + h - 8; wy += 10) for (var wx = x + 5; wx < x + w - 6; wx += 9) {
      if (r.next() < (night ? 0.5 : 0.85)) { g.fillStyle = night ? '#ffd88a' : 'rgba(80,110,160,.55)'; g.fillRect(wx, wy, 4, 5); }
    }
  }
  function drawStation(g, S, o, r) {
    var night = o.time === 'night';
    // 뒤의 역 건물(넓고 낮은 지붕 + 시계 + '역' 간판)
    var bx = S * 0.18, by = S * 0.22, bw = S * 0.64, bh = S * 0.24;
    g.fillStyle = night ? '#2a2f55' : '#c9b79a'; g.fillRect(bx, by, bw, bh);
    g.fillStyle = night ? '#1b1f3d' : '#8a6d4d';
    g.beginPath(); g.moveTo(bx - S * 0.03, by); g.lineTo(S * 0.5, by - S * 0.08); g.lineTo(bx + bw + S * 0.03, by); g.closePath(); g.fill();
    g.fillStyle = '#f4f1e8'; g.beginPath(); g.arc(S * 0.5, by + S * 0.05, S * 0.035, 0, 7); g.fill();
    g.strokeStyle = '#333'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(S * 0.5, by + S * 0.05); g.lineTo(S * 0.5, by + S * 0.025); g.moveTo(S * 0.5, by + S * 0.05); g.lineTo(S * 0.518, by + S * 0.055); g.stroke();
    g.fillStyle = '#1f4fa0'; g.fillRect(S * 0.42, by + S * 0.11, S * 0.16, S * 0.06);
    g.fillStyle = '#fff'; g.font = 'bold ' + Math.round(S * 0.045) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('역', S * 0.5, by + S * 0.14);
    g.fillStyle = night ? '#ffd88a' : '#5a4630';
    for (var d = 0; d < 4; d++) g.fillRect(bx + bw * (0.12 + d * 0.22), by + bh * 0.62, bw * 0.1, bh * 0.38);
    // 광장 바닥(타일)
    g.fillStyle = night ? '#3a3a52' : '#d9d2c3'; g.fillRect(0, S * HZ, S, S * (1 - HZ));
    g.strokeStyle = night ? 'rgba(255,255,255,.08)' : 'rgba(120,105,85,.3)'; g.lineWidth = 1;
    for (var t = 1; t < 7; t++) { var yy = S * HZ + S * (1 - HZ) * (t / 7) * (t / 7 + 0.2); g.beginPath(); g.moveTo(0, yy); g.lineTo(S, yy); g.stroke(); }
    for (var c = -4; c <= 4; c++) { g.beginPath(); g.moveTo(S * 0.5 + c * S * 0.04, S * HZ); g.lineTo(S * 0.5 + c * S * 0.2, S); g.stroke(); }
    if (o.era === 'old') {
      // 철거 전 빌딩: 광장 한가운데 높은 건물 + 간판
      var tx = S * 0.3, tw = S * 0.4, ty = S * 0.06, th = S * 0.74;
      g.fillStyle = night ? '#1c1d38' : '#7d8aa3'; g.fillRect(tx, ty, tw, th);
      g.strokeStyle = 'rgba(20,25,40,.6)'; g.lineWidth = 2; g.strokeRect(tx, ty, tw, th);
      windows(g, tx, ty + S * 0.08, tw, th - S * 0.12, night, r);
      g.fillStyle = '#e8434a'; g.fillRect(tx + tw * 0.15, ty + S * 0.015, tw * 0.7, S * 0.05);
      g.fillStyle = '#fff'; g.font = 'bold ' + Math.round(S * 0.035) + 'px sans-serif'; g.fillText('빌딩', S * 0.5, ty + S * 0.04);
    } else {
      // 지금: 비어 있는 광장 + 벤치·나무
      [0.2, 0.8].forEach(function (fx) {
        g.fillStyle = '#4c8a4a'; g.beginPath(); g.arc(S * fx, S * 0.6, S * 0.06, 0, 7); g.fill();
        g.fillStyle = '#6b4a2b'; g.fillRect(S * fx - S * 0.01, S * 0.64, S * 0.02, S * 0.08);
      });
      g.fillStyle = night ? '#55597a' : '#8a6d4d'; g.fillRect(S * 0.42, S * 0.8, S * 0.16, S * 0.025);
    }
  }
  function drawMarket(g, S, o, r) {
    var eve = o.time === 'evening', night = o.time === 'night';
    g.fillStyle = eve || night ? '#4a3b3a' : '#cbbfa8'; g.fillRect(0, S * HZ, S, S * (1 - HZ));
    // 좁은 골목 바닥
    g.fillStyle = eve || night ? '#5c4a44' : '#b3a68d';
    g.beginPath(); g.moveTo(S * 0.42, S * HZ); g.lineTo(S * 0.58, S * HZ); g.lineTo(S * 0.85, S); g.lineTo(S * 0.15, S); g.closePath(); g.fill();
    // 양쪽 가게 차양(줄무늬) 3겹 — 뒤로 갈수록 작게
    var cols = [['#e8434a', '#fff'], ['#2f80ed', '#fff'], ['#27ae60', '#fff'], ['#f2a33a', '#fff']];
    for (var k = 2; k >= 0; k--) {
      var f = 1 - k * 0.28, top = S * (HZ - 0.12 * f), h = S * 0.1 * f, w = S * 0.36 * f;
      [-1, 1].forEach(function (side) {
        var x0 = side < 0 ? S * 0.5 - S * 0.08 - w - S * 0.12 * (1 - f) * 2.2 : S * 0.5 + S * 0.08 + S * 0.12 * (1 - f) * 2.2;
        var c = pick(r, cols);
        g.fillStyle = eve || night ? '#3a2c2a' : '#e9dcc4'; g.fillRect(x0, top + h, w, S * 0.2 * f);
        for (var s = 0; s < 6; s++) { g.fillStyle = s % 2 ? c[1] : c[0]; g.fillRect(x0 + w * s / 6, top, w / 6, h); }
        g.fillStyle = 'rgba(0,0,0,.15)'; g.fillRect(x0, top + h, w, h * 0.25);
      });
    }
    // 매달린 등불
    for (var i = 0; i < 5; i++) {
      var lx = S * (0.3 + i * 0.1), ly = S * (0.12 + (i % 2) * 0.03);
      g.strokeStyle = '#444'; g.lineWidth = 1; g.beginPath(); g.moveTo(lx, 0); g.lineTo(lx, ly); g.stroke();
      g.fillStyle = eve || night ? '#ffcf5a' : '#e8434a';
      if (eve || night) { g.shadowColor = '#ffcf5a'; g.shadowBlur = 12; }
      g.beginPath(); g.ellipse(lx, ly + S * 0.02, S * 0.018, S * 0.026, 0, 0, 7); g.fill(); g.shadowBlur = 0;
    }
  }
  function drawRiver(g, S, o, r) {
    var night = o.time === 'night';
    g.fillStyle = night ? '#23304a' : '#9fc77b'; g.fillRect(0, S * HZ, S, S * (1 - HZ));
    // 오른쪽 강물
    g.fillStyle = night ? '#162a4a' : '#4f9fd6';
    g.beginPath(); g.moveTo(S * 0.6, S * HZ); g.lineTo(S, S * HZ); g.lineTo(S, S); g.lineTo(S * 0.95, S); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1.5;
    for (var w = 0; w < 5; w++) { var wy = S * (0.5 + w * 0.09); g.beginPath(); g.ellipse(S * (0.85 + (w % 2) * 0.05), wy, S * 0.06, S * 0.008, 0, 0, 7); g.stroke(); }
    if (o.era === 'old') {
      // 공사 전 공터: 흙바닥 + 주황·흰 공사 펜스
      g.fillStyle = '#a57d52';
      g.beginPath(); g.moveTo(S * 0.3, S * HZ); g.lineTo(S * 0.6, S * HZ); g.lineTo(S * 0.95, S); g.lineTo(S * 0.0, S); g.closePath(); g.fill();
      g.fillStyle = 'rgba(80,55,30,.4)'; for (var p = 0; p < 10; p++) { g.beginPath(); g.arc(r.next() * S * 0.8, S * (0.55 + r.next() * 0.4), S * 0.01, 0, 7); g.fill(); }
      for (var fz = 0; fz < 6; fz++) {
        var fx = S * (0.05 + fz * 0.15), fy = S * 0.62, fw = S * 0.13, fh = S * 0.16;
        g.fillStyle = fz % 2 ? '#ffffff' : '#ef7d2d'; g.fillRect(fx, fy, fw, fh);
        g.strokeStyle = '#555'; g.lineWidth = 1.5; g.strokeRect(fx, fy, fw, fh);
      }
    } else {
      // 지금: 밝은 산책로 + 자전거길 줄 + 난간
      g.fillStyle = night ? '#4a4f6a' : '#e6dfcf';
      g.beginPath(); g.moveTo(S * 0.42, S * HZ); g.lineTo(S * 0.58, S * HZ); g.lineTo(S * 0.9, S); g.lineTo(S * 0.1, S); g.closePath(); g.fill();
      g.strokeStyle = night ? '#9fe8ff' : '#4fae5a'; g.lineWidth = S * 0.012; g.setLineDash([S * 0.04, S * 0.03]);
      g.beginPath(); g.moveTo(S * 0.5, S * HZ); g.lineTo(S * 0.5, S); g.stroke(); g.setLineDash([]);
      g.strokeStyle = night ? '#c9ced6' : '#5b6470'; g.lineWidth = S * 0.012;
      g.beginPath(); g.moveTo(S * 0.58, S * HZ); g.lineTo(S * 0.9, S); g.stroke();
      for (var q = 1; q < 7; q++) { var t = q / 7; g.beginPath(); g.moveTo(S * (0.58 + 0.32 * t), S * (HZ + (1 - HZ) * t)); g.lineTo(S * (0.58 + 0.32 * t), S * (HZ + (1 - HZ) * t) - S * 0.04 * (0.4 + t)); g.stroke(); }
      if (night) [0.25, 0.4].forEach(function (lx) {
        g.strokeStyle = '#3d3a5c'; g.lineWidth = 3; g.beginPath(); g.moveTo(S * lx, S * 0.75); g.lineTo(S * lx, S * 0.35); g.stroke();
        var gl = g.createRadialGradient(S * lx, S * 0.35, 0, S * lx, S * 0.35, S * 0.1); gl.addColorStop(0, 'rgba(255,220,140,.9)'); gl.addColorStop(1, 'rgba(255,220,140,0)');
        g.fillStyle = gl; g.fillRect(S * lx - S * 0.1, S * 0.25, S * 0.2, S * 0.2);
      });
    }
    // 나무
    [0.08, 0.22].forEach(function (tx) { g.fillStyle = night ? '#1f3b2a' : '#3f7d3c'; g.beginPath(); g.arc(S * tx, S * 0.4, S * 0.07, 0, 7); g.fill(); g.fillStyle = '#5a3d22'; g.fillRect(S * tx - S * 0.01, S * 0.44, S * 0.02, S * 0.08); });
  }
  function drawCrossing(g, S, o, r) {
    // 뒤의 학교 건물 + 시계
    g.fillStyle = '#e8d9b8'; g.fillRect(S * 0.12, S * 0.18, S * 0.76, S * 0.24);
    g.fillStyle = '#b5523b'; g.fillRect(S * 0.1, S * 0.16, S * 0.8, S * 0.03);
    windows(g, S * 0.12, S * 0.2, S * 0.76, S * 0.2, false, r);
    g.fillStyle = '#fff'; g.beginPath(); g.arc(S * 0.5, S * 0.12, S * 0.04, 0, 7); g.fill(); g.strokeStyle = '#555'; g.lineWidth = 1.5; g.stroke();
    // 담장
    g.fillStyle = '#9aa0ad'; g.fillRect(0, S * 0.42, S, S * 0.04);
    // 보도 + 차도(가로)
    g.fillStyle = '#c3c0b8'; g.fillRect(0, S * 0.46, S, S * 0.54);
    g.fillStyle = '#5d616c'; g.fillRect(0, S * 0.6, S, S * 0.26);
    g.fillStyle = 'rgba(255,214,90,.9)'; g.fillRect(0, S * 0.725, S, S * 0.008);
    if (o.era === 'old') {
      // 철거 전 육교: 차도 위를 가로지르는 다리 + 양쪽 계단
      g.fillStyle = '#7f8796'; g.fillRect(S * 0.15, S * 0.5, S * 0.7, S * 0.05);
      g.fillStyle = '#9aa3b2'; g.fillRect(S * 0.15, S * 0.47, S * 0.7, S * 0.03);
      g.strokeStyle = '#5a6170'; g.lineWidth = S * 0.01;
      for (var b = 0; b < 8; b++) { g.beginPath(); g.moveTo(S * (0.17 + b * 0.095), S * 0.47); g.lineTo(S * (0.17 + b * 0.095), S * 0.44); g.stroke(); }
      [[0.15, -1], [0.85, 1]].forEach(function (p) {
        var x = S * p[0];
        g.fillStyle = '#7f8796';
        g.beginPath(); g.moveTo(x, S * 0.5); g.lineTo(x + p[1] * S * 0.12, S * 0.9); g.lineTo(x + p[1] * S * 0.17, S * 0.9); g.lineTo(x + p[1] * S * 0.05, S * 0.5); g.closePath(); g.fill();
        g.fillRect(x - S * 0.015, S * 0.55, S * 0.03, S * 0.31);
      });
    } else {
      // 지금: 횡단보도 줄무늬 + 신호등
      g.fillStyle = '#f4f4f4';
      for (var z = 0; z < 7; z++) g.fillRect(S * (0.2 + z * 0.09), S * 0.61, S * 0.05, S * 0.24);
      g.fillStyle = '#333'; g.fillRect(S * 0.86, S * 0.3, S * 0.02, S * 0.32);
      g.fillStyle = '#222'; g.fillRect(S * 0.83, S * 0.3, S * 0.08, S * 0.13);
      g.fillStyle = '#e8434a'; g.beginPath(); g.arc(S * 0.87, S * 0.335, S * 0.018, 0, 7); g.fill();
      g.fillStyle = '#4fdc7a'; g.beginPath(); g.arc(S * 0.87, S * 0.395, S * 0.018, 0, 7); g.fill();
    }
  }
  var VIEWS = { station: drawStation, market: drawMarket, river: drawRiver, crossing: drawCrossing };
  function drawStreetView(c, o, seed) {
    var S = c.width, g = c.getContext('2d'), r = rng(seed);
    viewSky(g, S, o, r);
    if (o.view !== 'market') drawBuildings(g, S, { time: o.time === 'night' ? 'night' : 'day' }, r, 'street');
    VIEWS[o.view](g, S, o, r);
    if (o.people) drawPeople(g, S);
    if (o.plate) drawTaxiPlate(g, S);
    if (o.rain) rainOver(g, S, r);
  }
  // 3 임무 개인정보 카드(설계 2026-11-08 ①): 사진이 없을 때의 대체 그림. 산책로 앞쪽 행인 두 명(얼굴이 또렷하게) — 자리는 m3 privacy canvasMask와 맞춘다
  function face(g, S, x, y, rad, skin, hair, shirt) {
    g.fillStyle = shirt; g.beginPath(); g.ellipse(x, y + rad * 2.3, rad * 1.5, rad * 1.3, 0, Math.PI, 0); g.fill();
    g.fillRect(x - rad * 1.5, y + rad * 2.3, rad * 3, rad * 1.2);
    g.fillStyle = skin; g.fillRect(x - rad * 0.35, y + rad * 0.7, rad * 0.7, rad * 0.6);
    g.beginPath(); g.ellipse(x, y, rad * 0.86, rad, 0, 0, 7); g.fill();
    g.fillStyle = hair; g.beginPath(); g.ellipse(x, y - rad * 0.45, rad * 0.95, rad * 0.62, 0, Math.PI, 0); g.fill();
    g.fillRect(x - rad * 0.95, y - rad * 0.5, rad * 0.25, rad * 0.7);
    g.fillStyle = '#1d1d24';
    g.beginPath(); g.arc(x - rad * 0.32, y + rad * 0.05, rad * 0.11, 0, 7); g.arc(x + rad * 0.32, y + rad * 0.05, rad * 0.11, 0, 7); g.fill();
    g.strokeStyle = '#7a3b2e'; g.lineWidth = Math.max(1, rad * 0.1); g.lineCap = 'round';
    g.beginPath(); g.arc(x, y + rad * 0.32, rad * 0.28, 0.2, Math.PI - 0.2); g.stroke();
  }
  function drawPeople(g, S) {
    face(g, S, S * 0.36, S * 0.68, S * 0.055, '#f0c7a0', '#2a2220', '#3f7fd0');
    face(g, S, S * 0.63, S * 0.72, S * 0.05, '#d9a27a', '#5a3a22', '#d0603f');
  }
  // 3 임무 개인정보 카드: 역 앞에 선 택시 뒷모습 + 번호판(진짜 글자·숫자 대신 짧은 굵은 획)
  function drawTaxiPlate(g, S) {
    g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(S * 0.5, S * 0.935, S * 0.22, S * 0.025, 0, 0, 7); g.fill();
    g.fillStyle = '#f2b632'; roundRect(g, S * 0.3, S * 0.7, S * 0.4, S * 0.23, S * 0.03); g.fill();
    g.fillStyle = '#e3a51e'; roundRect(g, S * 0.35, S * 0.63, S * 0.3, S * 0.09, S * 0.03); g.fill();
    g.fillStyle = 'rgba(70,95,130,.9)'; roundRect(g, S * 0.37, S * 0.645, S * 0.26, S * 0.06, S * 0.015); g.fill();
    g.fillStyle = '#c8323a'; g.fillRect(S * 0.31, S * 0.75, S * 0.06, S * 0.03); g.fillRect(S * 0.63, S * 0.75, S * 0.06, S * 0.03);
    g.fillStyle = '#1d1d24'; g.fillRect(S * 0.32, S * 0.92, S * 0.07, S * 0.03); g.fillRect(S * 0.61, S * 0.92, S * 0.07, S * 0.03);
    g.fillStyle = '#fbfbf7'; g.strokeStyle = '#1d1d24'; g.lineWidth = Math.max(1, S * 0.006);
    roundRect(g, S * 0.41, S * 0.82, S * 0.18, S * 0.06, S * 0.008); g.fill(); g.stroke();
    g.fillStyle = '#1d1d24';
    [0.425, 0.45, 0.49, 0.515, 0.54, 0.565].forEach(function (x, i) { g.fillRect(S * x, S * (i < 2 ? 0.832 : 0.83), S * (i < 2 ? 0.016 : 0.014), S * 0.036); });
  }

  // 길 안내 결과 컷: 지금의 거리 + 경로(초록 = 맞게 안내 / 빨강 점선 = 옛길로 안내), 위험 = 없는 육교로 안내 → 감독관 멈춤
  function route(g, S, col, dashed) {
    g.strokeStyle = col; g.lineWidth = S * 0.025; g.lineCap = 'round';
    if (dashed) g.setLineDash([S * 0.04, S * 0.03]);
    g.beginPath(); g.moveTo(S * 0.5, S * 0.98); g.quadraticCurveTo(S * 0.45, S * 0.7, dashed ? S * 0.18 : S * 0.55, S * 0.55); g.stroke();
    g.setLineDash([]);
    var ex = dashed ? S * 0.18 : S * 0.55, ey = S * 0.55;
    g.fillStyle = col; g.beginPath(); g.moveTo(ex, ey - S * 0.04); g.lineTo(ex - S * 0.035, ey + S * 0.02); g.lineTo(ex + S * 0.035, ey + S * 0.02); g.closePath(); g.fill();
  }
  function drawViewScene(c, mission, s, outcome, seed) {
    var S = c.width, g = c.getContext('2d');
    drawStreetView(c, Object.assign({}, s.art, { era: 'now' }), seed);
    if (outcome === 'pass') { route(g, S, '#5be3a1', false); badge(g, S, '#5be3a1', 'check'); }
    else if (outcome === 'inconvenience') {
      route(g, S, '#ff9f5a', true);
      // 헤매는 택배 기사 실루엣 + 물음표
      g.fillStyle = '#10093a'; g.beginPath(); g.arc(S * 0.2, S * 0.72, S * 0.035, 0, 7); g.fill(); g.fillRect(S * 0.175, S * 0.755, S * 0.05, S * 0.14);
      g.fillStyle = '#ff9f5a'; g.font = 'bold ' + Math.round(S * 0.08) + 'px sans-serif'; g.textAlign = 'center'; g.fillText('?', S * 0.2, S * 0.66);
      badge(g, S, '#ff9f5a', 'bar');
    } else if (outcome === 'danger') {
      // 없는 육교(흰 점선 윤곽) + 차도로 내려서려는 사람 + 감독관 멈춤 손
      if (s.art.view === 'crossing') {
        g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = S * 0.008; g.setLineDash([S * 0.02, S * 0.015]);
        g.strokeRect(S * 0.15, S * 0.47, S * 0.7, S * 0.08); g.setLineDash([]);
      } else route(g, S, '#ff5f6d', true);
      g.fillStyle = '#10093a';
      g.beginPath(); g.arc(S * 0.46, S * 0.56, S * 0.03, 0, 7); g.fill(); g.fillRect(S * 0.44, S * 0.59, S * 0.04, S * 0.12);
      g.beginPath(); g.arc(S * 0.3, S * 0.54, S * 0.045, 0, 7); g.fill();
      g.fillRect(S * 0.27, S * 0.585, S * 0.06, S * 0.18); g.fillRect(S * 0.33, S * 0.6, S * 0.1, S * 0.025);
      g.fillStyle = '#ff5f6d'; g.beginPath(); g.arc(S * 0.45, S * 0.612, S * 0.03, 0, 7); g.fill();
      badge(g, S, '#ff5f6d', 'bang');
    }
  }

  /* ---------- 동물(튜토리얼) ---------- */
  function drawAnimal(c, o, seed) {
    var S = c.width, g = c.getContext('2d'), r = rng(seed);
    var bg = pick(r, ['#f3e6d3', '#dfe9f3', '#efe0ea']);
    if (!o.noBg) { g.fillStyle = bg; g.fillRect(0, 0, S, S); g.fillStyle = 'rgba(0,0,0,.06)'; g.fillRect(0, S * 0.7, S, S * 0.3); }
    var fur = o.animal === 'dog' ? pick(r, ['#c8893f', '#8a5a2b', '#e8c48a', '#3d3027']) : pick(r, ['#9a9aa6', '#e09a4f', '#3b3b42', '#e8e2d8']);
    var cx = S * 0.5, cy = S * 0.55;
    g.fillStyle = fur;
    g.beginPath(); g.ellipse(cx, S * 0.8, S * 0.25, S * 0.14, 0, 0, 7); g.fill(); // 몸
    g.beginPath(); g.arc(cx, cy, S * 0.2, 0, 7); g.fill(); // 머리
    if (o.animal === 'dog') {
      g.fillStyle = shade(fur);
      g.beginPath(); g.ellipse(cx - S * 0.19, cy - S * 0.02, S * 0.06, S * 0.13, 0.3, 0, 7); g.fill();
      g.beginPath(); g.ellipse(cx + S * 0.19, cy - S * 0.02, S * 0.06, S * 0.13, -0.3, 0, 7); g.fill();
      g.fillStyle = '#f5ead9'; g.beginPath(); g.ellipse(cx, cy + S * 0.08, S * 0.09, S * 0.07, 0, 0, 7); g.fill();
      g.fillStyle = '#222'; g.beginPath(); g.arc(cx, cy + S * 0.05, S * 0.03, 0, 7); g.fill();
    } else {
      g.beginPath(); g.moveTo(cx - S * 0.18, cy - S * 0.08); g.lineTo(cx - S * 0.12, cy - S * 0.3); g.lineTo(cx - S * 0.02, cy - S * 0.17); g.fill();
      g.beginPath(); g.moveTo(cx + S * 0.18, cy - S * 0.08); g.lineTo(cx + S * 0.12, cy - S * 0.3); g.lineTo(cx + S * 0.02, cy - S * 0.17); g.fill();
      g.strokeStyle = 'rgba(30,30,30,.7)'; g.lineWidth = 1.5;
      [-1, 1].forEach(function (s) { for (var i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(cx + s * S * 0.05, cy + S * 0.07); g.lineTo(cx + s * S * 0.2, cy + S * 0.05 + i * S * 0.03); g.stroke(); } });
      g.fillStyle = '#e88a9a'; g.beginPath(); g.moveTo(cx - S * 0.02, cy + S * 0.05); g.lineTo(cx + S * 0.02, cy + S * 0.05); g.lineTo(cx, cy + S * 0.075); g.fill();
    }
    g.fillStyle = '#1b1b1b';
    g.beginPath(); g.arc(cx - S * 0.07, cy - S * 0.03, S * 0.025, 0, 7); g.arc(cx + S * 0.07, cy - S * 0.03, S * 0.025, 0, 7); g.fill();
  }
  /* ---------- 동물 사진(튜토리얼 카드, fal C안 '무난한 배경' 384²) ----------
   * 개·고양이 카드는 사진을 쓴다(아이콘·이름표는 지금처럼 코드가 얹음). 카드 번호 n % 8로 사진을 고른다(같은 코스 = 같은 사진).
   * 사진이 아직 안 왔거나 못 읽으면 위 Canvas 그림(게임이 멈추지 않게). e01~e03(경계 사진)은 튜토리얼에 "?" 카드가 없어 쓰지 않는다. */
  var PHOTO_DIR = 'assets/cards/animals/';
  var PHOTOS = { dog: ['d01', 'd02', 'd03', 'd04', 'd05', 'd06', 'd07', 'd08'], cat: ['c01', 'c02', 'c03', 'c04', 'c05', 'c06', 'c07', 'c08'] };
  // 1 임무 분실물 사진: 카드 그림 art.photo = 파일 이름(번호와 상관없이 그 사진 하나)
  // 개인정보 카드 사진(설계 2026-11-08 ①): 신분증 보이는 지갑·메시지 알림 잠금화면(1 임무), 캔을 버리는 사람(2 임무)
  var LOST_DIR = 'assets/cards/lost-found/', LOST = ['umbrella-open', 'umbrella-folded', 'wallet-closed', 'wallet-open', 'phone-front', 'phone-back', 'wallet-id', 'phone-lock-message'];
  // 2 임무 분리배출 사진(Codex 2026-11-08, 1 임무와 같은 실사풍 384²): art.photo(하나) 또는 art.photos(여럿 — 카드 번호로 번갈아). 아직 안 온 종류는 Canvas
  var RECYCLE_DIR = 'assets/cards/recycle/', RECYCLE = ['can_drink', 'can_tin', 'pet_clear', 'pet_crushed', 'vinyl_bag', 'paper_news', 'paper_box', 'pack_milk', 'battery_aa', 'trash_glove', 'trash_sponge', 'trash_tissue', 'receipt', 'toothbrush', 'recycle-person'];
  // 3 임무 거리 사진(Codex 2026-11-08, 384²): 카드 종류·옛 사진(가짜)·개인정보 카드(행인·택시 번호판) 모두. 장면 결과 컷·길 안내 시연은 Canvas
  var CITY_DIR = 'assets/cards/city/', CITY = ['station_now', 'station_rain', 'station_old', 'station_plate', 'market_now', 'market_old', 'market_eve_old', 'river_now', 'river_night', 'river_old', 'river_people', 'crossing_now', 'crossing_rain', 'crossing_old'];
  var photoImgs = {};
  /* 더블클릭(file://, 보안 플래그 없음)으로 열면 파일에서 읽은 사진은 '다른 출처'라 그 사진을 그린 캔버스가 오염된다 —
   * 그림을 내보낼 수도(toDataURL·getImageData) 3D 카드 텍스처로 올릴 수도 없어 브리핑·달리기·검수가 멈췄다(리뷰 2026-11-10 ①).
   * 그래서 사진이 캔버스를 오염시키면(clean) 그 사진은 쓰지 않고, 같은 사진을 data URL로 담은 파일(EMBED — 그때만 읽는다)로 바꿔 읽는다.
   * 그 파일마저 못 읽으면 사진 없이 Canvas 그림(사진이 아직 안 온 것과 같은 길 — 빈 그림·멈춤 없음).
   * 배포 주소(http)·플래그를 넣은 테스트에서는 오염이 없어 예전 그대로 파일에서 읽는다. EMBED는 사진을 바꾸면 다시 만든다: node assets/cards/embed-photos.mjs */
  var EMBED = 'assets/cards/photos-embedded.js';
  var embed = 'none'; // 'none' 파일 사진 그대로 | 'loading' 담은 파일 읽는 중 | 'done' 담은 사진으로 바꿈 | 'failed' 못 읽음(Canvas 그림)
  function clean(im) {
    if (im._clean === undefined) {
      try {
        var c = document.createElement('canvas'); c.width = c.height = 1;
        var g = c.getContext('2d'); g.drawImage(im, 0, 0, 1, 1); g.getImageData(0, 0, 1, 1);
        im._clean = true;
      } catch (e) { im._clean = false; }
    }
    return im._clean;
  }
  function loadEmbedded() {
    if (embed !== 'none') return;
    embed = 'loading';
    var s = document.createElement('script');
    s.src = root.__DR_PHOTO_EMBED || EMBED; // 테스트는 없는 이름으로 바꿔 '못 읽음'을 본다
    s.onload = function () {
      var data = (root.DR && root.DR.PhotoData) || {};
      Object.keys(photoImgs).forEach(function (id) {
        if (!data[id]) return;
        var im = new Image(); im.decoding = 'async'; im.src = data[id]; photoImgs[id] = im;
      });
      embed = 'done';
    };
    s.onerror = function () { embed = 'failed'; };
    document.head.appendChild(s);
  }
  function addPhoto(dir, id) {
    if (photoImgs[id]) return;
    var im = new Image(); im.decoding = 'async';
    im.onload = function () { if (!clean(im)) loadEmbedded(); };
    im.src = dir + id + '.webp'; photoImgs[id] = im;
  }
  function preloadPhotos() {
    if (typeof Image === 'undefined') return;
    Object.keys(PHOTOS).forEach(function (k) { PHOTOS[k].forEach(function (id) { addPhoto(PHOTO_DIR, id); }); });
    [[LOST_DIR, LOST], [RECYCLE_DIR, RECYCLE], [CITY_DIR, CITY]].forEach(function (set) {
      set[1].forEach(function (id) { addPhoto(set[0], id); });
    });
  }
  // 쓸 수 있는 사진 = 다 읽혔고 캔버스를 오염시키지 않는 것
  function photoReady(im) { return !!(im && im.complete && im.naturalWidth > 0 && clean(im)); }
  // 사진을 어디서 읽고 있나(테스트·점검용): 'file' 파일 그대로 | 'loading' | 'embedded' 담은 파일 | 'canvas' 사진 없이 Canvas 그림
  function photoMode() { return embed === 'done' ? 'embedded' : embed === 'failed' ? 'canvas' : embed === 'loading' ? 'loading' : 'file'; }
  // 이 카드에 쓸 사진 id(사진 카드가 아니거나 사진을 못 쓰면 '') — n = 카드 번호(uid 'c12' → 12)
  function photoId(mission, id, n) {
    var o = artOf(mission, id), list = o.animal && PHOTOS[o.animal];
    if (o.photo) return photoReady(photoImgs[o.photo]) ? o.photo : '';
    if (o.photos) { var p = o.photos[((Math.floor(n) || 0) % o.photos.length + o.photos.length) % o.photos.length]; return photoReady(photoImgs[p]) ? p : ''; }
    if (!list) return '';
    var pid = list[((Math.floor(n) || 0) % list.length + list.length) % list.length];
    return photoReady(photoImgs[pid]) ? pid : '';
  }
  // 사진 읽기가 끝났나(더 기다려도 달라질 게 없나): 담은 파일로 바꾸는 중이면 아직, 오염시키는 사진이 남아 있으면 아직(곧 바뀐다) — 담은 파일을 못 읽었으면 끝난 것
  function photosReady() {
    var ids = Object.keys(photoImgs);
    if (!ids.length || embed === 'loading' || !ids.every(function (k) { return photoImgs[k].complete; })) return false;
    return embed === 'failed' || ids.every(function (k) { return photoImgs[k].naturalWidth === 0 || clean(photoImgs[k]); });
  }

  function shade(hex) { var n = parseInt(hex.slice(1), 16); var f = function (v) { return Math.round(v * 0.7); }; return 'rgb(' + f(n >> 16) + ',' + f((n >> 8) & 255) + ',' + f(n & 255) + ')'; }

  /* ---------- 4 임무 손글씨 답안 — 모두 같은 붓(답안지 칸 + 베지어 획 숫자) ----------
   * 획 좌표는 숫자 칸 가운데(0,0) 기준 단위 좌표(위아래 ±0.42). 변형은 굵기·기울기·위치·크기만 조금씩.
   * 독특한 필체(크게 기운 1)도 같은 붓이다 — 획 굵기 일정·떨림 없음·크게·기울게(개성 있는 글씨, 못 쓴 글씨가 아님).
   * 닮은 짝: 깃발 1 ↔ 7(위 가로줄 대신 오른쪽으로 올라간 깃발), 고리 3 ↔ 8(양 끝이 안쪽으로 말려 고리가 거의 닫힘),
   *          각진 2 ↔ 5(왼쪽 위가 꺾인 윗머리), 둥근 5 ↔ 2(짧은 윗줄 + 크게 감긴 아래). 비슷하지만 구별된다. */
  var GLYPHS = {
    '1/neat': [[['M', -0.12, -0.3], ['L', 0.04, -0.42], ['L', 0.04, 0.42]]],
    '1/flag': [[['M', -0.27, -0.2], ['Q', -0.1, -0.28, 0.06, -0.42], ['L', 0.0, 0.42]]],
    '1/slant': [[['M', -0.26, -0.04], ['Q', -0.08, -0.22, 0.06, -0.44], ['L', 0.02, 0.4]], [['M', -0.16, 0.42], ['L', 0.2, 0.42]]],
    '2/neat': [[['M', -0.24, -0.2], ['C', -0.2, -0.5, 0.28, -0.48, 0.24, -0.18], ['C', 0.2, 0.02, -0.1, 0.18, -0.26, 0.4], ['L', 0.28, 0.4]]],
    '2/angular': [[['M', -0.2, -0.16], ['L', -0.2, -0.4], ['L', 0.2, -0.4], ['Q', 0.26, -0.08, -0.24, 0.38], ['L', 0.28, 0.38]]],
    '3/neat': [[['M', -0.22, -0.32], ['C', -0.1, -0.5, 0.3, -0.46, 0.22, -0.2], ['C', 0.18, -0.06, 0.0, -0.02, -0.06, -0.02], ['C', 0.32, 0.0, 0.32, 0.42, -0.02, 0.42], ['Q', -0.18, 0.42, -0.26, 0.3]]],
    '3/loop': [[['M', -0.13, -0.17], ['C', -0.32, -0.24, -0.24, -0.44, 0.0, -0.43], ['C', 0.3, -0.42, 0.28, -0.08, -0.04, -0.02], ['C', 0.34, 0.02, 0.34, 0.44, 0.0, 0.43], ['C', -0.3, 0.42, -0.32, 0.22, -0.13, 0.16]]],
    '3/flat': [[['M', -0.22, -0.4], ['L', 0.22, -0.4], ['L', -0.04, -0.06], ['C', 0.34, -0.08, 0.34, 0.44, 0.0, 0.42], ['Q', -0.18, 0.42, -0.26, 0.3]]],
    '4/neat': [[['M', 0.1, -0.42], ['L', -0.26, 0.14], ['L', 0.3, 0.14]], [['M', 0.14, -0.2], ['L', 0.14, 0.42]]],
    '5/neat': [[['M', -0.16, -0.4], ['L', 0.24, -0.4]], [['M', -0.16, -0.4], ['L', -0.2, -0.04], ['C', 0.0, -0.16, 0.3, -0.06, 0.26, 0.16], ['C', 0.22, 0.44, -0.14, 0.46, -0.26, 0.3]]],
    '5/gap': [[['M', -0.06, -0.43], ['L', 0.26, -0.43]], [['M', -0.16, -0.34], ['L', -0.2, -0.04], ['C', 0.0, -0.16, 0.3, -0.06, 0.26, 0.16], ['C', 0.22, 0.44, -0.14, 0.46, -0.26, 0.3]]],
    '5/round': [[['M', 0.0, -0.42], ['L', 0.2, -0.42]], [['M', -0.02, -0.42], ['L', -0.12, -0.12], ['C', 0.3, -0.22, 0.38, 0.3, 0.02, 0.4], ['Q', -0.3, 0.44, -0.22, 0.18]]]
  };
  // 붓: 스타일별 굵기·기울기·크기(slant = 크게, 오른쪽으로 기울게, 굵고 일정하게)
  var PEN = { neat: { w: 1, rot: 0, k: 1 }, flag: { w: 1, rot: 0.04, k: 1 }, loop: { w: 1, rot: 0, k: 1 }, angular: { w: 1.05, rot: 0, k: 1 },
    round: { w: 1, rot: 0, k: 1 }, slant: { w: 1.3, rot: 0.26, k: 1.16 }, flat: { w: 1, rot: 0, k: 1 }, gap: { w: 1, rot: 0, k: 1 } };
  var PENCIL = '#26263a', PAPER = '#f4f1e6', BOX = '#7a7f98';

  function glyphKey(digit, style) {
    if (GLYPHS[digit + '/' + style]) return digit + '/' + style;
    if (style === 'slant' || style === 'flag') return '1/' + style;
    return digit + '/neat';
  }
  function strokeGlyph(g, key, cx, cy, k, rot, width) {
    g.save();
    g.translate(cx, cy); g.rotate(rot); g.scale(k, k);
    g.strokeStyle = PENCIL; g.lineWidth = width / k; g.lineCap = 'round'; g.lineJoin = 'round';
    GLYPHS[key].forEach(function (stroke) {
      g.beginPath();
      stroke.forEach(function (p) {
        if (p[0] === 'M') g.moveTo(p[1], p[2]);
        else if (p[0] === 'L') g.lineTo(p[1], p[2]);
        else if (p[0] === 'Q') g.quadraticCurveTo(p[1], p[2], p[3], p[4]);
        else g.bezierCurveTo(p[1], p[2], p[3], p[4], p[5], p[6]);
      });
      g.stroke();
    });
    g.restore();
  }
  // 답안지 바탕: 종이 + 연한 줄 + 문제 글줄(회색 막대, 글자 아님)
  function paper(g, S, r) {
    g.fillStyle = PAPER; g.fillRect(0, 0, S, S);
    g.strokeStyle = 'rgba(120,150,200,.28)'; g.lineWidth = Math.max(1, S * 0.004);
    for (var y = S * 0.18; y < S; y += S * 0.09) { g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); }
    g.fillStyle = 'rgba(60,60,80,.22)';
    var w1 = 0.5 + r.next() * 0.3;
    g.fillRect(S * 0.08, S * 0.06, S * w1, S * 0.025); g.fillRect(S * 0.08, S * 0.105, S * (w1 - 0.18), S * 0.025);
  }
  // '답' 칸 테두리(+ 작은 '답' 글자). 빈 칸이면 글씨 없이
  function answerBox(g, S, x, y, w, h) {
    g.strokeStyle = BOX; g.lineWidth = Math.max(1.5, S * 0.012);
    roundRect(g, x, y, w, h, S * 0.03); g.stroke();
    g.fillStyle = BOX; g.font = 'bold ' + Math.round(S * 0.06) + 'px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top';
    g.fillText('답', x + S * 0.02, y + S * 0.015);
  }
  // 풀이를 표로 정리한 칸(교과서와 다른 풀이): 풀이 칸엔 짧은 연필 자국, 끝 칸에 답 — 답 칸은 비어 있다
  function solutionTable(g, S, r, x, y, w, h, digit, style) {
    var cols = 3, rows = 2, cw = w / cols, rh = h / rows;
    g.strokeStyle = 'rgba(38,38,58,.75)'; g.lineWidth = Math.max(1, S * 0.008);
    for (var i = 0; i <= cols; i++) { g.beginPath(); g.moveTo(x + cw * i, y); g.lineTo(x + cw * i, y + h); g.stroke(); }
    for (var j = 0; j <= rows; j++) { g.beginPath(); g.moveTo(x, y + rh * j); g.lineTo(x + w, y + rh * j); g.stroke(); }
    g.strokeStyle = 'rgba(38,38,58,.6)'; g.lineWidth = Math.max(1, S * 0.012); g.lineCap = 'round';
    for (var c = 0; c < cols; c++) for (var rr2 = 0; rr2 < rows; rr2++) {
      if (c === cols - 1 && rr2 === rows - 1) continue;
      var mx = x + cw * c + cw * 0.25, my = y + rh * rr2 + rh * 0.5;
      for (var t = 0; t < 2 + Math.floor(r.next() * 2); t++) { g.beginPath(); g.moveTo(mx + t * cw * 0.16, my - rh * 0.18); g.lineTo(mx + t * cw * 0.16 + cw * 0.04, my + rh * 0.18); g.stroke(); }
    }
    strokeGlyph(g, glyphKey(digit, style), x + cw * 2.5, y + rh * 1.5, Math.min(cw, rh) * 0.95, PEN[style] ? PEN[style].rot : 0, S * 0.04 * (PEN[style] ? PEN[style].w : 1));
  }

  // 카드 한 장(4 임무): o = { digit, style } — style: neat·flag·loop·angular·round·slant·table·scribble·smudge·flat·gap
  function drawAnswer(c, o, seed) {
    var S = c.width, g = c.getContext('2d'), r = rng(seed);
    paper(g, S, r);
    var jitter = function (a) { return (r.next() - 0.5) * a; };
    if (o.style === 'table') {
      answerBox(g, S, S * 0.68, S * 0.2, S * 0.24, S * 0.22);
      solutionTable(g, S, r, S * 0.08 + jitter(S * 0.02), S * 0.48 + jitter(S * 0.02), S * 0.84, S * 0.42, o.digit, 'neat');
      return;
    }
    var bx = S * 0.12, by = S * 0.18, bw = S * 0.76, bh = S * 0.74;
    answerBox(g, S, bx, by, bw, bh);
    var cx = S * 0.5 + jitter(S * 0.06), cy = S * 0.57 + jitter(S * 0.04);
    if (o.style === 'scribble') {
      // 지우개 자국(흐린 회색) + 지그재그 낙서 — 답이 아님
      g.fillStyle = 'rgba(120,120,140,.22)'; g.beginPath(); g.ellipse(cx, cy, S * 0.24, S * 0.14, jitter(0.6), 0, 7); g.fill();
      g.strokeStyle = PENCIL; g.lineWidth = S * 0.018; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(cx - S * 0.22, cy + jitter(S * 0.1));
      for (var z = 0; z < 9; z++) g.lineTo(cx - S * 0.22 + S * 0.05 * (z + 1), cy + (z % 2 ? -1 : 1) * S * (0.08 + r.next() * 0.1));
      g.stroke();
      return;
    }
    var pen = PEN[o.style] || PEN.neat;
    var key = o.style === 'smudge' ? glyphKey(o.digit, 'angular') : glyphKey(o.digit, o.style);
    var k = S * 0.6 * pen.k * (0.95 + r.next() * 0.1), rot = pen.rot + jitter(0.1), width = S * 0.055 * pen.w * (o.style === 'slant' ? 1 : 0.92 + r.next() * 0.16);
    strokeGlyph(g, key, cx, cy, k, rot, width);
    if (o.style === 'smudge') {
      // 번진 윗머리: 같은 붓 획 위에 손으로 문지른 자국 — 2인지 5인지 위쪽만 흐려진다
      g.save(); g.globalAlpha = 0.5;
      for (var s2 = 0; s2 < 5; s2++) strokeGlyph(g, '5/neat', cx + jitter(S * 0.03), cy + jitter(S * 0.02), k, rot, width * 0.7);
      g.restore();
      g.fillStyle = 'rgba(150,150,165,.55)'; g.beginPath(); g.ellipse(cx - S * 0.02, cy - S * 0.15, S * 0.2, S * 0.1, -0.2, 0, 7); g.fill();
    }
  }

  // "?" 카드 단서(4 임무): 같은 학생의 다른 답 / 연필 자국 확대(획 방향)
  function drawAnswerClue(c, q, cl, seed) {
    var S = c.width, g = c.getContext('2d');
    if (cl.type === 'same_student') {
      drawAnswer(c, q.id === 'q_25' ? { digit: '2', style: 'angular' } : { digit: '5', style: 'gap' }, seed);
      return;
    }
    g.fillStyle = PAPER; g.fillRect(0, 0, S, S);
    // 돋보기 원 + 크게 본 획
    g.save(); g.beginPath(); g.arc(S * 0.5, S * 0.5, S * 0.42, 0, 7); g.clip();
    g.fillStyle = '#ece6d4'; g.fillRect(0, 0, S, S);
    var key = q.id === 'q_25' ? '2/angular' : '3/flat';
    strokeGlyph(g, key, S * 0.5, q.id === 'q_25' ? S * 0.78 : S * 0.5, S * (q.id === 'q_25' ? 1.4 : 1.1), 0, S * 0.07);
    g.restore();
    g.strokeStyle = '#4a4f68'; g.lineWidth = S * 0.025; g.beginPath(); g.arc(S * 0.5, S * 0.5, S * 0.42, 0, 7); g.stroke();
    g.strokeStyle = '#3a8fd9'; g.fillStyle = '#3a8fd9'; g.lineWidth = S * 0.018; g.lineCap = 'round';
    if (q.id === 'q_25') {
      // 한 획으로 이어진다: 시작점(점) → 꺾임을 따라 화살표
      g.beginPath(); g.arc(S * 0.22, S * 0.56, S * 0.03, 0, 7); g.fill();
      g.beginPath(); g.moveTo(S * 0.14, S * 0.5); g.lineTo(S * 0.14, S * 0.24); g.lineTo(S * 0.6, S * 0.2); g.stroke();
      g.beginPath(); g.moveTo(S * 0.6, S * 0.2); g.lineTo(S * 0.53, S * 0.15); g.lineTo(S * 0.54, S * 0.25); g.closePath(); g.fill();
    } else {
      // 가운데가 안쪽으로 꺾인 곳에 동그라미
      g.beginPath(); g.arc(S * 0.46, S * 0.44, S * 0.08, 0, 7); g.stroke();
    }
  }

  /* ---------- 4 임무 낱말 손글씨(2026-11-08 개편) — OFL 손글씨 글꼴 + Canvas 변형 ----------
   * 글꼴은 css/hw-fonts.css(base64)에 있다. 글꼴이 읽히기 전에 그린 그림은 캐시하지 않는다(대체 글꼴 그림이 남지 않게, cacheKey '|hw0').
   * hand: neat 반듯(두 학생 — HW Neat·HW Round를 variant로 번갈아) · quick 흘림(HW Quick, 기울임·좁은 간격) ·
   *       scrawl 아주 흘림 = 선배 글씨(HW Bold, 크게·많이 기울게·글자가 겹치게, 획은 굵고 일정 — 개성 있는 글씨, 못 쓴 글씨가 아님).
   * 낱말은 넓은 답 칸을 가득 채운다(4글자도 카드 폭의 60% 넘게 — 달리는 속도·48칸 썸네일에서 읽히게). */
  var HW_FONTS = ['HW Neat', 'HW Round', 'HW Quick', 'HW Bold'], HW_TEXT = '데이터알고리즘인공지능머신러닝 datAI';
  var HAND = {
    neat:   { fonts: ['HW Neat', 'HW Round'], skew: 0, rot: 0.035, jit: 0.05, dy: 0.05, k: 1, track: 0.02, bold: 0.045 },
    quick:  { fonts: ['HW Quick'], skew: -0.22, rot: 0.06, jit: 0.07, dy: 0.06, k: 1.04, track: -0.06, bold: 0.02, slope: -0.05 },
    scrawl: { fonts: ['HW Bold'], skew: -0.38, rot: 0.02, jit: 0.0, dy: 0.0, k: 1.12, track: -0.16, bold: 0, slope: -0.1, wave: 0.07 }
  };
  var hwState = 'idle';
  function loadWords() {
    if (hwState !== 'idle' || typeof document === 'undefined' || !document.fonts || !document.fonts.load) return;
    hwState = 'loading';
    Promise.all(HW_FONTS.map(function (f) { return document.fonts.load("40px '" + f + "'", HW_TEXT); }))
      .then(function (list) { hwState = list.every(function (x) { return x && x.length; }) ? 'ready' : 'failed'; }, function () { hwState = 'failed'; });
  }
  // 손글씨 글꼴 4종이 다 읽혔나(처음 부르면 읽기 시작). 'failed'면 대체 글꼴로 그리고 캐시도 한다(멈추지 않게)
  function wordsReady() {
    if (hwState === 'idle') loadWords();
    if (hwState === 'loading' && typeof document !== 'undefined' && document.fonts &&
      HW_FONTS.every(function (f) { return document.fonts.check("40px '" + f + "'", '데이터'); })) hwState = 'ready';
    return hwState === 'ready' || hwState === 'failed';
  }
  function handOf(o) { return HAND[o.hand] || HAND.neat; }
  function fontOf(o, variant) { var h = handOf(o); return h.fonts[(Math.floor(variant) || 0) % h.fonts.length]; }

  // 낱말 하나를 (x,y,w,h) 칸 가운데에 쓴다. alpha·dx는 번진 자국(겹쳐 쓰기)용
  function writeWord(g, o, r, variant, x, y, w, h, opts) {
    opts = opts || {};
    var hand = handOf(o), font = fontOf(o, variant), chars = Array.from(o.word);
    g.save();
    g.font = "100px '" + font + "', 'Malgun Gothic', sans-serif";
    var widths = chars.map(function (ch) { return ch === ' ' ? 34 : g.measureText(ch).width; });
    var track = hand.track * 100, total = widths.reduce(function (a, b) { return a + b; }, 0) + track * (chars.length - 1);
    var size = Math.min(100 * w * 0.9 / Math.max(1, total), h * 0.78) * hand.k * (0.94 + r.next() * 0.08);
    var s = size / 100;
    if (total * s > w * 0.96) s = w * 0.96 / total; // 기울여도 칸 밖으로 크게 넘치지 않게
    g.translate(x + w / 2 + (opts.dx || 0), y + h / 2 + (r.next() - 0.5) * h * 0.06);
    g.rotate(hand.slope ? hand.slope + (r.next() - 0.5) * hand.rot : (r.next() - 0.5) * 2 * hand.rot);
    g.transform(1, 0, hand.skew, 1, 0, 0);
    g.globalAlpha = opts.alpha === undefined ? 1 : opts.alpha;
    g.fillStyle = PENCIL; g.strokeStyle = PENCIL; g.lineJoin = 'round'; g.lineWidth = Math.max(0.5, hand.bold * 100 * s);
    g.font = Math.round(100 * s * 10) / 10 + "px '" + font + "', 'Malgun Gothic', sans-serif";
    g.textAlign = 'center'; g.textBaseline = 'middle';
    var cx = -total * s / 2;
    chars.forEach(function (ch, i) {
      var cw = widths[i] * s, wave = hand.wave ? Math.sin(i * 1.7 + variant) * hand.wave * size : 0;
      if (ch !== ' ') {
        g.save();
        g.translate(cx + cw / 2, (r.next() - 0.5) * hand.dy * size + wave);
        g.rotate((r.next() - 0.5) * hand.jit * 2);
        g.scale(1 + (r.next() - 0.5) * 0.06, 1 + (r.next() - 0.5) * 0.06);
        g.fillText(ch, 0, 0);
        if (hand.bold) g.strokeText(ch, 0, 0);
        g.restore();
      }
      cx += cw + track * s;
    });
    g.restore();
    return font;
  }

  // 답안 카드(낱말판): 종이 + 넓은 답 칸 + 손글씨 낱말. o.style 'scribble'(낙서 가짜)도 같은 칸 모양(칸 모양이 정답 단서가 되지 않게)
  function drawWordAnswer(c, o, seed, variant) {
    var S = c.width, g = c.getContext('2d'), r = rng(seed);
    paper(g, S, r);
    var bx = S * 0.04, by = S * 0.2, bw = S * 0.92, bh = S * 0.74;
    answerBox(g, S, bx, by, bw, bh);
    var x = bx + S * 0.02, y = by + S * 0.07, w = bw - S * 0.04, h = bh - S * 0.09;
    if (o.style === 'scribble') {
      var cx = S * 0.5, cy = y + h / 2;
      g.fillStyle = 'rgba(120,120,140,.22)'; g.beginPath(); g.ellipse(cx, cy, S * 0.3, S * 0.14, (r.next() - 0.5) * 0.6, 0, 7); g.fill();
      g.strokeStyle = PENCIL; g.lineWidth = S * 0.018; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(cx - S * 0.3, cy);
      for (var z = 0; z < 11; z++) g.lineTo(cx - S * 0.3 + S * 0.055 * (z + 1), cy + (z % 2 ? -1 : 1) * S * (0.06 + r.next() * 0.09));
      g.stroke();
      return;
    }
    if (!o.smudge) { c.hwFont = writeWord(g, o, r, variant, x, y, w, h); return; }
    // 번진 글씨("?" 카드, 2026-11-09 더 번지게 — 크게 보기로는 확신하기 어렵고 단서 둘을 봐야 알게):
    //   또렷한 획은 남기지 않는다. 낱말을 따로 그려 사방으로 퍼뜨려 찍고(흐림, ctx.filter 없이 — 어느 브라우저든 같게),
    //   옆·위아래로 밀린 자국 둘, 가운데 문지른 회색 띠, 글자 아래쪽(받침 자리)을 가로로 문지른 자국. 단서 그림은 이 길을 안 탄다(또렷)
    var t = canvas(S), tg = t.getContext('2d');
    c.hwFont = writeWord(tg, o, r, variant, x, y, w, h);
    [[S * 0.008, 0.2], [S * 0.017, 0.1], [S * 0.027, 0.05]].forEach(function (ring, k) {
      for (var a = 0; a < 10; a++) {
        var ang = a / 10 * Math.PI * 2 + k * 0.31;
        g.globalAlpha = ring[1]; g.drawImage(t, Math.cos(ang) * ring[0], Math.sin(ang) * ring[0] * 0.7);
      }
    });
    g.globalAlpha = 0.24; g.drawImage(t, S * 0.05, S * 0.014);
    g.globalAlpha = 0.2; g.drawImage(t, -S * 0.045, -S * 0.012);
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(150,150,165,.5)'; g.beginPath(); g.ellipse(S * 0.52, y + h * 0.5, S * 0.4, S * 0.11, -0.12, 0, 7); g.fill();
    for (var n = 0; n < 4; n++) { // 받침 자리를 가로로 문지른 연필 가루 자국
      g.fillStyle = 'rgba(140,140,156,.42)';
      g.beginPath(); g.ellipse(x + w * (0.16 + 0.23 * n + (r.next() - 0.5) * 0.05), y + h * (0.64 + (r.next() - 0.5) * 0.08), w * 0.1, h * 0.06, -0.08 + (r.next() - 0.5) * 0.1, 0, 7); g.fill();
    }
  }

  // "?" 카드 단서(낱말판): 같은 학생의 다른 답(같은 흘림 글씨, 또렷하게) / 연필 자국 확대(한 글자 크게 + 동그라미)
  function drawWordClue(c, q, cl, seed) {
    var S = c.width, g = c.getContext('2d');
    if (cl.type === 'same_student') { drawWordAnswer(c, { word: q.art.word, hand: q.art.hand }, seed, 2); return; }
    g.fillStyle = PAPER; g.fillRect(0, 0, S, S);
    g.save(); g.beginPath(); g.arc(S * 0.5, S * 0.5, S * 0.42, 0, 7); g.clip();
    g.fillStyle = '#ece6d4'; g.fillRect(0, 0, S, S);
    writeWord(g, { word: cl.zoom, hand: q.art.hand }, rng(seed), 0, S * 0.12, S * 0.1, S * 0.76, S * 0.8);
    g.restore();
    g.strokeStyle = '#4a4f68'; g.lineWidth = S * 0.025; g.beginPath(); g.arc(S * 0.5, S * 0.5, S * 0.42, 0, 7); g.stroke();
    // 받침 자리(글자 아래쪽)에 파란 동그라미 — 단서 글이 가리키는 곳
    g.strokeStyle = '#3a8fd9'; g.lineWidth = S * 0.018;
    g.beginPath(); g.ellipse(S * 0.5, S * 0.68, S * 0.2, S * 0.1, 0, 0, 7); g.stroke();
  }

  // 결과·브리핑 컷(4 임무): 책상 위 답안지 + 도장(○ 초록 / ✕ 빨강 / 사람 채점 노랑) + 선생님 실루엣
  var EXAM_ART = { neat: { word: '인공지능', hand: 'neat' }, quick: { word: '알고리즘', hand: 'quick' }, alt: { word: 'AI', hand: 'neat', alt: true }, scrawl: { word: '머신러닝', hand: 'scrawl' },
    // 옛 숫자판 장면 이름(그림 시험용으로만 남김)
    table: { digit: '4', style: 'table' }, slant: { digit: '1', style: 'slant' } };
  function stampO(g, S, x, y, rad) { g.strokeStyle = '#2fae6b'; g.lineWidth = S * 0.03; g.beginPath(); g.arc(x, y, rad, 0, 7); g.stroke(); }
  function stampX(g, S, x, y, rad) { g.strokeStyle = '#e8434a'; g.lineWidth = S * 0.035; g.lineCap = 'round'; g.beginPath(); g.moveTo(x - rad, y - rad); g.lineTo(x + rad, y + rad); g.moveTo(x + rad, y - rad); g.lineTo(x - rad, y + rad); g.stroke(); }
  function stampHuman(g, S, x, y) {
    g.save(); g.translate(x, y); g.rotate(-0.12);
    g.strokeStyle = '#d9a400'; g.fillStyle = 'rgba(242,193,78,.3)'; g.lineWidth = S * 0.014;
    roundRect(g, -S * 0.14, -S * 0.09, S * 0.28, S * 0.18, S * 0.03); g.fill(); g.stroke();
    g.fillStyle = '#d9a400'; g.beginPath(); g.arc(0, -S * 0.03, S * 0.03, 0, 7); g.fill();
    g.beginPath(); g.moveTo(-S * 0.06, S * 0.07); g.quadraticCurveTo(0, -S * 0.01, S * 0.06, S * 0.07); g.closePath(); g.fill();
    g.restore();
  }
  function drawExamScene(c, mission, s, outcome, seed) {
    var S = c.width, g = c.getContext('2d');
    g.fillStyle = '#2c2547'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#3b3260'; g.fillRect(0, S * 0.72, S, S * 0.28);
    var sheet = canvas(Math.round(S * 0.7));
    var ea = EXAM_ART[s.art.exam] || EXAM_ART.neat;
    if (ea.word) drawWordAnswer(sheet, ea, seed, 3); else drawAnswer(sheet, ea, seed);
    g.save(); g.translate(S * 0.46, S * 0.52); g.rotate(-0.05);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(-S * 0.35 + S * 0.015, -S * 0.35 + S * 0.02, S * 0.7, S * 0.7);
    g.drawImage(sheet, -S * 0.35, -S * 0.35, S * 0.7, S * 0.7);
    g.restore();
    var ax = S * 0.48, ay = S * 0.56;
    if (outcome === 'pass') { stampO(g, S, ax, ay, S * 0.2); badge(g, S, '#5be3a1', 'check'); }
    else if (outcome === 'danger') {
      stampX(g, S, ax, ay, S * 0.17);
      // 감독관 멈춤 손(실루엣)
      silhouette(g, S, S * 0.88, S * 0.62, 1.2, Math.PI + 0.25);
      g.fillStyle = '#ff5f6d'; g.beginPath(); g.arc(S * 0.72, S * 0.66, S * 0.03, 0, 7); g.fill();
      badge(g, S, '#ff5f6d', 'bang');
    } else if (outcome === 'inconvenience') {
      stampHuman(g, S, S * 0.62, S * 0.3);
      // 선생님 실루엣이 답안지를 가져간다
      silhouette(g, S, S * 0.9, S * 0.5, 1.3, Math.PI - 0.35);
      badge(g, S, '#ff9f5a', 'bar');
    }
  }

  // 결판: 선배의 옛 답안(크게 기운 1을 표 끝 칸에) + 위쪽 'AI가 읽은 답' 자리. read = true(1 · ○) / false(7 · ✕) / 그 밖(빈 자리)
  // 낱말판 결판(2026-11-08): 선배가 빈칸에 아주 흘려 쓴 낱말(showdown.sheetWord) + 위쪽 'AI가 읽은 답' 칸에 읽은 낱말(sheetRead)·도장
  function wordSheet(mission, read, size) {
    var sd = mission.story.showdown, c = canvas(size), g = c.getContext('2d'), S = size, r = rng(hash('senior-sheet'));
    paper(g, S, r);
    g.fillStyle = BOX; g.font = 'bold ' + Math.round(S * 0.045) + 'px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText('AI가 읽은 답', S * 0.47, S * 0.19);
    g.strokeStyle = '#4a4f68'; g.lineWidth = Math.max(1.5, S * 0.008); g.setLineDash([S * 0.02, S * 0.015]);
    roundRect(g, S * 0.45, S * 0.23, S * 0.5, S * 0.17, S * 0.03); g.stroke(); g.setLineDash([]);
    var key = read === true ? 'pass' : read === false ? 'fail' : read === 'hold' ? 'hold' : null;
    if (key) {
      g.fillStyle = key === 'pass' ? '#1f7a4c' : key === 'fail' ? '#b8283a' : '#8a6d00';
      g.font = 'bold ' + Math.round(S * 0.065) + "px 'Malgun Gothic', sans-serif"; g.textAlign = 'center';
      g.fillText(sd.sheetRead[key], S * 0.63, S * 0.315, S * 0.3);
      if (key === 'pass') stampO(g, S, S * 0.87, S * 0.315, S * 0.055);
      else if (key === 'fail') stampX(g, S, S * 0.87, S * 0.315, S * 0.045);
      else stampHuman(g, S * 0.5, S * 0.87, S * 0.315);
    }
    var bx = S * 0.04, by = S * 0.46, bw = S * 0.92, bh = S * 0.48;
    answerBox(g, S, bx, by, bw, bh);
    c.hwFont = writeWord(g, { word: sd.sheetWord, hand: 'scrawl' }, r, 0, bx + S * 0.02, by + S * 0.06, bw - S * 0.04, bh - S * 0.08);
    return c;
  }

  function sheet(mission, who, read, size) {
    size = size || 360;
    if (mission.story && mission.story.showdown && mission.story.showdown.sheetWord) return cached('sheet|' + mission.id + '|' + who + '|' + read + '|' + size + wordKey(mission), function () { return wordSheet(mission, read, size); });
    return cached('sheet|' + mission.id + '|' + who + '|' + read + '|' + size, function () {
      var c = canvas(size), g = c.getContext('2d'), S = size, r = rng(hash('senior-sheet'));
      paper(g, S, r);
      // 'AI가 읽은 답' 자리(점선 칸)
      g.strokeStyle = '#4a4f68'; g.lineWidth = Math.max(1.5, S * 0.008); g.setLineDash([S * 0.02, S * 0.015]);
      roundRect(g, S * 0.56, S * 0.17, S * 0.36, S * 0.2, S * 0.03); g.stroke(); g.setLineDash([]);
      if (read === true || read === false) {
        g.fillStyle = read ? '#1f7a4c' : '#b8283a'; g.font = 'bold ' + Math.round(S * 0.13) + 'px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(read ? '1' : '7', S * 0.66, S * 0.27);
        if (read) stampO(g, S, S * 0.82, S * 0.27, S * 0.06); else stampX(g, S, S * 0.82, S * 0.27, S * 0.05);
      } else if (read === 'hold') {
        // 표 끝 칸의 답을 찾지 못함 → '답 없음'(빈 자리) + 사람 채점 도장
        g.fillStyle = '#8a6d00'; g.font = 'bold ' + Math.round(S * 0.11) + 'px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('—', S * 0.66, S * 0.27);
        stampHuman(g, S * 0.6, S * 0.82, S * 0.27);
      }
      answerBox(g, S, S * 0.08, S * 0.17, S * 0.36, S * 0.2);
      solutionTable(g, S, r, S * 0.06, S * 0.46, S * 0.88, S * 0.46, '1', 'slant');
      return c;
    });
  }

  /* ---------- 공개 API ---------- */
  // n = 카드 번호(없으면 variant) — 사진 카드(튜토리얼 개·고양이)만 쓴다. 다른 카드 그림은 그대로
  // 개인정보 카드 id 'p_x#masked' = 가린 모습 — 같은 그림 위에 mask 칸(검은 막대 / 흐리게)을 얹는다
  function maskOver(c, rects) {
    var g = c.getContext('2d'), S = c.width;
    rects.forEach(function (rc) {
      var x = Math.round(rc.x * S), y = Math.round(rc.y * S), w = Math.round(rc.w * S), h = Math.round(rc.h * S);
      if (rc.look === 'blur') {
        // 흐리게: 아주 작게 줄였다 부드럽게 늘린다(모자이크보다 덜 무섭게, 누군지는 안 보이게)
        var t = canvas(5, 5), tg = t.getContext('2d');
        tg.imageSmoothingEnabled = true; tg.drawImage(c, x, y, w, h, 0, 0, 5, 5);
        g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
        g.beginPath(); roundRect(g, x, y, w, h, Math.min(w, h) * 0.2); g.clip();
        g.drawImage(t, 0, 0, 5, 5, x, y, w, h);
        g.restore();
      } else {
        g.fillStyle = '#101018'; roundRect(g, x, y, w, h, Math.min(w, h) * 0.12); g.fill();
      }
    });
    return c;
  }
  // 4 임무 개인정보 카드: 위쪽 '이름' 칸에 학생 이름을 답과 같은 손글씨로 또렷하게. 답 칸(y 0.18 아래)은 손대지 않는다
  //   2026-11-10 교사 플레이 — 전엔 읽히지 않는 흘림 획(작은 고리 여섯 개)이라 "개인정보가 없는데 있다고 한다"로 보였다. 이제 누가 봐도 이름
  //   이름 글자 = 임무 데이터 art.name(문자열). 손글씨 글꼴은 낱말 넷의 글자만 남긴 서브셋이라 그 안의 글자로 지은 가상의 이름을 쓴다(css/hw-fonts.css, README "글꼴")
  //   true(옛 데이터)면 기본 이름. 가림 상자(mask)는 이 칸 전체(x 0.57·y 0.02·w 0.39·h 0.13)
  function nameLine(c, seed, o, variant) {
    var g = c.getContext('2d'), S = c.width;
    var name = o && typeof o.name === 'string' ? o.name : '이지인';
    g.fillStyle = PAPER; g.fillRect(S * 0.57, S * 0.02, S * 0.39, S * 0.13);
    g.fillStyle = BOX; g.font = 'bold ' + Math.round(S * 0.042) + 'px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText('이름', S * 0.58, S * 0.09);
    g.strokeStyle = 'rgba(90,95,120,.6)'; g.lineWidth = Math.max(1, S * 0.004);
    g.beginPath(); g.moveTo(S * 0.67, S * 0.142); g.lineTo(S * 0.95, S * 0.142); g.stroke();
    var font = o && (o.word || o.hand) ? fontOf(o, variant) : 'HW Neat';
    g.fillStyle = PENCIL; g.font = 'bold ' + Math.round(S * 0.092) + "px '" + font + "', 'Malgun Gothic', sans-serif";
    g.save(); g.translate(S * 0.675, S * 0.085); g.rotate(-0.03);
    g.fillText(name, 0, 0, S * 0.27);
    g.restore();
    return c;
  }

  // 4 임무 낱말판: 손글씨 글꼴이 아직이면 캐시 열쇠를 달리 — 글꼴이 오면 새로 그린다
  function wordKey(mission) { return mission.labelStyle === 'word' && !wordsReady() ? '|hw0' : ''; }

  function card(mission, id, variant, size, n) {
    var masked = /#masked$/.test(id), pdef = privateDef(mission, id);
    // variant 3 이상 = 2 임무 컨베이어의 '처음 보는 물건'(학습 카드와 달라 보여야 함) → 사진 대신 Canvas 그림
    var pid = variant >= 3 ? '' : photoId(mission, id, n === undefined ? variant : n);
    if (pid) return cached('photo|' + pid + '|' + size + (masked ? '|masked' : ''), function () {
      var c = canvas(size);
      c.getContext('2d').drawImage(photoImgs[pid], 0, 0, size, size);
      c.photo = pid;
      return masked && pdef ? maskOver(c, pdef.mask) : c;
    });
    return cached(mission.id + '|' + id + '|' + variant + '|' + size + wordKey(mission), function () {
      // 개인정보 카드는 그 종류(key)와 같은 씨앗 — 같은 거리·같은 글씨 위에 행인·번호판·이름만 더한다
      var o = artOf(mission, id), c = canvas(size), seed = hash(pdef ? pdef.key : id) + variant * 7919;
      var drawId = pdef ? pdef.key : id;
      if (o.photo && !o.object && !o.view) drawLostFallback(c, o); // 1 임무(사진뿐) — 사진이 있는 2 임무 물건·3 임무 거리는 아래 Canvas 그림으로
      else if (o.animal) drawAnimal(c, o, seed);
      else if (o.word || mission.labelStyle === 'word') { drawWordAnswer(c, o, seed, variant); c.fine = true; } // 4 임무 낱말판(낙서 가짜도 같은 칸)
      else if (o.style) drawAnswer(c, o, seed);
      else if (o.view) drawStreetView(c, o, seed);
      else if (o.place === 'pool' || o.place === 'fountain') drawPlace(c, o, seed);
      else if (o.object) drawObject(c, o, seed, variant);
      else drawRoad(c, Object.assign({}, o, { place: PLACES[(hash(drawId) + variant) % PLACES.length] }), seed);
      if (o.name) nameLine(c, seed + 17, o, variant);
      // Canvas 대체 그림은 얼굴·번호판 자리가 사진과 다를 수 있다 → canvasMask(3 임무), 없으면 mask
      if (masked && pdef) maskOver(c, pdef.canvasMask || pdef.mask);
      return c;
    });
  }

  function thumb(src, cells) {
    cells = cells || 24;
    if (src.photo || src.fine) cells = Math.max(cells, 48); // 낱말 손글씨(4 임무)도 24칸이면 글자가 뭉개진다 // 사진은 24칸이면 뭉개진다 — 48칸(같은 픽셀 썸네일 방식)
    var k = Math.max(1, Math.floor(src.width / cells));
    var small = canvas(cells), sg = small.getContext('2d');
    sg.drawImage(src, 0, 0, cells, cells);
    var out = canvas(cells * k), og = out.getContext('2d');
    og.imageSmoothingEnabled = false;
    og.drawImage(small, 0, 0, cells * k, cells * k);
    return out;
  }

  var ICON_BG = '#1a1240';
  function icon(name, size) {
    return cached('icon|' + name + '|' + size, function () {
      var c = canvas(size), g = c.getContext('2d'), S = size, m = S / 2;
      g.fillStyle = ICON_BG; roundRect(g, 0, 0, S, S, S * 0.22); g.fill();
      g.lineCap = 'round'; g.lineJoin = 'round';
      switch (name) {
        case 'day':
          g.fillStyle = '#ffd24a'; g.beginPath(); g.arc(m, m, S * 0.18, 0, 7); g.fill();
          g.strokeStyle = '#ffd24a'; g.lineWidth = S * 0.07;
          for (var i = 0; i < 8; i++) { var a = i * Math.PI / 4; g.beginPath(); g.moveTo(m + Math.cos(a) * S * 0.27, m + Math.sin(a) * S * 0.27); g.lineTo(m + Math.cos(a) * S * 0.37, m + Math.sin(a) * S * 0.37); g.stroke(); }
          break;
        case 'night':
          g.fillStyle = '#e8e4ff'; g.beginPath(); g.arc(m, m, S * 0.3, 0, 7); g.fill();
          g.fillStyle = ICON_BG; g.beginPath(); g.arc(m + S * 0.14, m - S * 0.1, S * 0.26, 0, 7); g.fill();
          break;
        case 'flood_deep': waves(g, S, 3, '#4fb3ff'); break;
        case 'flood_shallow': waves(g, S, 1, '#4fb3ff'); break;
        case 'wet':
          drop(g, S, '#9fe8ff'); break;
        case 'dry':
          drop(g, S, null);
          g.strokeStyle = '#ff9f5a'; g.lineWidth = S * 0.08; g.beginPath(); g.moveTo(S * 0.22, S * 0.78); g.lineTo(S * 0.78, S * 0.22); g.stroke();
          break;
        case 'unknown':
          g.fillStyle = '#ff5fb0'; g.font = 'bold ' + Math.round(S * 0.7) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', m, m + S * 0.04);
          break;
        case 'dog':
          g.fillStyle = '#e8b06a'; g.beginPath(); g.arc(m, m + S * 0.04, S * 0.24, 0, 7); g.fill();
          g.fillStyle = '#9a6430';
          g.beginPath(); g.ellipse(m - S * 0.24, m, S * 0.08, S * 0.17, 0.3, 0, 7); g.fill();
          g.beginPath(); g.ellipse(m + S * 0.24, m, S * 0.08, S * 0.17, -0.3, 0, 7); g.fill();
          g.fillStyle = '#222'; g.beginPath(); g.arc(m, m + S * 0.1, S * 0.05, 0, 7); g.fill();
          break;
        case 'cat':
          g.fillStyle = '#c8c8d8'; g.beginPath(); g.arc(m, m + S * 0.06, S * 0.23, 0, 7); g.fill();
          g.beginPath(); g.moveTo(m - S * 0.22, m); g.lineTo(m - S * 0.16, m - S * 0.3); g.lineTo(m - S * 0.02, m - S * 0.14); g.fill();
          g.beginPath(); g.moveTo(m + S * 0.22, m); g.lineTo(m + S * 0.16, m - S * 0.3); g.lineTo(m + S * 0.02, m - S * 0.14); g.fill();
          g.fillStyle = '#222'; g.beginPath(); g.arc(m - S * 0.08, m + S * 0.04, S * 0.035, 0, 7); g.arc(m + S * 0.08, m + S * 0.04, S * 0.035, 0, 7); g.fill();
          break;
        // 2 임무 분류함(이름표) 7종
        case 'can':
          g.fillStyle = '#cfd6de'; g.fillRect(m - S * 0.17, S * 0.26, S * 0.34, S * 0.5);
          g.fillStyle = '#e8434a'; g.fillRect(m - S * 0.17, S * 0.42, S * 0.34, S * 0.16);
          g.fillStyle = '#eef2f6'; g.beginPath(); g.ellipse(m, S * 0.26, S * 0.17, S * 0.06, 0, 0, 7); g.fill();
          g.fillStyle = '#9aa4ae'; g.beginPath(); g.ellipse(m, S * 0.76, S * 0.17, S * 0.05, 0, 0, Math.PI); g.fill();
          break;
        case 'pet':
          g.fillStyle = '#8fd3ff';
          g.beginPath(); g.moveTo(m - S * 0.06, S * 0.26); g.quadraticCurveTo(m - S * 0.17, S * 0.34, m - S * 0.17, S * 0.42);
          g.lineTo(m - S * 0.17, S * 0.84); g.lineTo(m + S * 0.17, S * 0.84); g.lineTo(m + S * 0.17, S * 0.42); g.quadraticCurveTo(m + S * 0.17, S * 0.34, m + S * 0.06, S * 0.26); g.fill();
          g.fillStyle = '#2f80ed'; g.fillRect(m - S * 0.08, S * 0.14, S * 0.16, S * 0.1);
          g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(m - S * 0.11, S * 0.46, S * 0.05, S * 0.3);
          break;
        case 'pack':
          g.fillStyle = '#f4f4ee'; g.fillRect(m - S * 0.18, S * 0.36, S * 0.36, S * 0.48);
          g.beginPath(); g.moveTo(m - S * 0.18, S * 0.36); g.lineTo(m, S * 0.16); g.lineTo(m + S * 0.18, S * 0.36); g.fill();
          g.fillStyle = '#25bdb0'; g.fillRect(m - S * 0.18, S * 0.62, S * 0.36, S * 0.22);
          break;
        case 'paper':
          g.fillStyle = '#c9b88f'; g.save(); g.translate(m + S * 0.04, m + S * 0.03); g.rotate(0.12); g.fillRect(-S * 0.24, -S * 0.3, S * 0.48, S * 0.6); g.restore();
          g.fillStyle = '#f2e6c9'; g.fillRect(m - S * 0.26, S * 0.18, S * 0.46, S * 0.6);
          g.fillStyle = '#7d7562'; for (var pl = 0; pl < 5; pl++) g.fillRect(m - S * 0.2, S * (0.28 + pl * 0.1), S * 0.32, S * 0.04);
          break;
        case 'vinyl':
          g.strokeStyle = '#f6c6d8'; g.lineWidth = S * 0.06;
          [-1, 1].forEach(function (s) { g.beginPath(); g.ellipse(m + s * S * 0.12, S * 0.34, S * 0.07, S * 0.12, 0, Math.PI, 2 * Math.PI); g.stroke(); });
          g.fillStyle = '#f6c6d8';
          g.beginPath(); g.moveTo(m - S * 0.22, S * 0.34); g.lineTo(m + S * 0.22, S * 0.34); g.quadraticCurveTo(m + S * 0.3, S * 0.7, m + S * 0.24, S * 0.84); g.lineTo(m - S * 0.24, S * 0.84); g.quadraticCurveTo(m - S * 0.3, S * 0.7, m - S * 0.22, S * 0.34); g.fill();
          g.strokeStyle = 'rgba(120,60,90,.5)'; g.lineWidth = S * 0.03; g.beginPath(); g.moveTo(m - S * 0.08, S * 0.5); g.lineTo(m + S * 0.02, S * 0.68); g.stroke();
          break;
        case 'battery':
          g.fillStyle = '#5be3a1'; g.fillRect(m - S * 0.13, S * 0.26, S * 0.26, S * 0.58);
          g.fillStyle = '#e8edf2'; g.fillRect(m - S * 0.06, S * 0.17, S * 0.12, S * 0.09);
          g.fillStyle = '#1a1240'; g.fillRect(m - S * 0.08, S * 0.44, S * 0.16, S * 0.05); g.fillRect(m - S * 0.025, S * 0.385, S * 0.05, S * 0.16);
          break;
        case 'trash':
          g.fillStyle = '#b8bcc6';
          g.beginPath(); g.moveTo(m - S * 0.2, S * 0.32); g.lineTo(m + S * 0.2, S * 0.32); g.lineTo(m + S * 0.15, S * 0.86); g.lineTo(m - S * 0.15, S * 0.86); g.fill();
          g.fillRect(m - S * 0.25, S * 0.22, S * 0.5, S * 0.07); g.fillRect(m - S * 0.07, S * 0.15, S * 0.14, S * 0.07);
          g.strokeStyle = '#1a1240'; g.lineWidth = S * 0.035;
          [-0.08, 0, 0.08].forEach(function (f) { g.beginPath(); g.moveTo(m + S * f, S * 0.42); g.lineTo(m + S * f, S * 0.76); g.stroke(); });
          break;
        // 3 임무 장소 이름표 4종
        case 'station':
          g.fillStyle = '#c9b79a'; g.fillRect(m - S * 0.28, S * 0.42, S * 0.56, S * 0.34);
          g.fillStyle = '#8a6d4d'; g.beginPath(); g.moveTo(m - S * 0.34, S * 0.42); g.lineTo(m, S * 0.18); g.lineTo(m + S * 0.34, S * 0.42); g.closePath(); g.fill();
          g.fillStyle = '#f4f1e8'; g.beginPath(); g.arc(m, S * 0.34, S * 0.07, 0, 7); g.fill();
          g.fillStyle = '#1a1240'; g.fillRect(m - S * 0.07, S * 0.56, S * 0.14, S * 0.2);
          break;
        case 'market':
          for (var ms = 0; ms < 5; ms++) { g.fillStyle = ms % 2 ? '#ffffff' : '#e8434a'; g.fillRect(S * 0.16 + ms * S * 0.136, S * 0.24, S * 0.136, S * 0.16); }
          g.fillStyle = '#e8d9b8'; g.fillRect(S * 0.2, S * 0.4, S * 0.6, S * 0.36);
          g.fillStyle = '#ffcf5a'; g.beginPath(); g.arc(S * 0.36, S * 0.56, S * 0.06, 0, 7); g.arc(S * 0.62, S * 0.56, S * 0.06, 0, 7); g.fill();
          break;
        case 'river':
          g.strokeStyle = '#4fb3ff'; g.lineWidth = S * 0.07;
          for (var rw = 0; rw < 2; rw++) { var ry = S * (0.6 + rw * 0.16); g.beginPath(); g.moveTo(S * 0.14, ry); g.quadraticCurveTo(S * 0.32, ry - S * 0.08, S * 0.5, ry); g.quadraticCurveTo(S * 0.68, ry + S * 0.08, S * 0.86, ry); g.stroke(); }
          g.fillStyle = '#4fae5a'; g.beginPath(); g.arc(S * 0.3, S * 0.32, S * 0.11, 0, 7); g.fill();
          g.fillStyle = '#e6dfcf'; g.fillRect(S * 0.5, S * 0.3, S * 0.36, S * 0.06);
          break;
        case 'crossing':
          g.fillStyle = '#5d616c'; g.fillRect(S * 0.12, S * 0.3, S * 0.76, S * 0.46);
          g.fillStyle = '#f4f4f4'; for (var cz = 0; cz < 4; cz++) g.fillRect(S * (0.18 + cz * 0.17), S * 0.36, S * 0.09, S * 0.34);
          g.fillStyle = '#4fdc7a'; g.beginPath(); g.arc(S * 0.82, S * 0.2, S * 0.07, 0, 7); g.fill();
          break;
        // 4 임무 선택지 번호: 동그라미 친 번호 하나(7·8도 같은 모양 — 정체를 드러내지 않음)
        case '1': case '2': case '3': case '4': case '5': case '7': case '8':
          g.strokeStyle = '#f4f1ff'; g.lineWidth = S * 0.07; g.beginPath(); g.arc(m, m, S * 0.34, 0, 7); g.stroke();
          g.fillStyle = '#f4f1ff'; g.font = 'bold ' + Math.round(S * 0.46) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(name, m, m + S * 0.03);
          break;
        case 'umbrella':
          g.fillStyle = '#4fb3ff'; g.beginPath(); g.arc(m, S * 0.46, S * 0.3, Math.PI, 0); g.fill();
          g.strokeStyle = '#f4f1ff'; g.lineWidth = S * 0.06; g.beginPath(); g.moveTo(m, S * 0.46); g.lineTo(m, S * 0.74); g.arc(m - S * 0.08, S * 0.74, S * 0.08, 0, Math.PI); g.stroke();
          break;
        case 'wallet':
          g.fillStyle = '#d9a066'; roundRect(g, S * 0.18, S * 0.3, S * 0.64, S * 0.42, S * 0.06); g.fill();
          g.fillStyle = '#7d5a3c'; g.fillRect(S * 0.58, S * 0.44, S * 0.24, S * 0.14);
          break;
        case 'phone':
          g.fillStyle = '#b49ae3'; roundRect(g, S * 0.32, S * 0.16, S * 0.36, S * 0.68, S * 0.06); g.fill();
          g.fillStyle = ICON_BG; g.fillRect(S * 0.37, S * 0.24, S * 0.26, S * 0.48);
          break;
        case 'hold':
          g.strokeStyle = '#f4f1ff'; g.lineWidth = S * 0.09; g.beginPath(); g.moveTo(S * 0.28, m); g.lineTo(S * 0.72, m); g.stroke();
          break;
        default: throw new Error('알 수 없는 아이콘: ' + name);
      }
      return c;
    });
  }
  function waves(g, S, n, col) {
    g.strokeStyle = col; g.lineWidth = S * 0.08;
    for (var i = 0; i < n; i++) {
      var y = S * (0.72 - i * 0.2);
      g.beginPath(); g.moveTo(S * 0.15, y);
      for (var x = 0; x <= 4; x++) g.quadraticCurveTo(S * (0.15 + x * 0.175 + 0.0875), y + (x % 2 ? S * 0.08 : -S * 0.08), S * (0.15 + (x + 1) * 0.175), y);
      g.stroke();
    }
  }
  function drop(g, S, fill) {
    g.beginPath(); g.moveTo(S * 0.5, S * 0.15);
    g.bezierCurveTo(S * 0.78, S * 0.5, S * 0.78, S * 0.82, S * 0.5, S * 0.82);
    g.bezierCurveTo(S * 0.22, S * 0.82, S * 0.22, S * 0.5, S * 0.5, S * 0.15);
    if (fill) { g.fillStyle = fill; g.fill(); } else { g.strokeStyle = '#9fe8ff'; g.lineWidth = S * 0.06; g.stroke(); }
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  function wrapText(g, text, x, y, maxW, lh) {
    // 띄어쓰기 단위로 줄바꿈(숫자·단어 중간에서 끊지 않게)
    var line = '', lines = [], words = text.split(' ');
    for (var i = 0; i < words.length; i++) {
      var t = line ? line + ' ' + words[i] : words[i];
      if (g.measureText(t).width > maxW && line) { lines.push(line); line = words[i]; } else line = t;
    }
    if (line) lines.push(line);
    lines.forEach(function (l, k) { g.fillText(l, x, y + k * lh); });
  }

  // 단서: usual_photo는 같은 장소의 평소(마른) 모습, 나머지는 계기판 모양 문구
  function clue(mission, ambiguousId, index, size) {
    return cached('clue|' + mission.id + '|' + ambiguousId + '|' + index + '|' + size + wordKey(mission), function () {
      var q = mission.ambiguous.filter(function (a) { return a.id === ambiguousId; })[0];
      var cl = q.clues[index], c = canvas(size);
      if (q.art && q.art.word) { drawWordClue(c, q, cl, hash(ambiguousId) + index); return c; }
      if (q.art && q.art.style) { drawAnswerClue(c, q, cl, hash(ambiguousId) + index); return c; }
      if (cl.type === 'usual_photo') {
        drawRoad(c, Object.assign({}, q.art, { water: 'dry', ambiguity: null, place: PLACES[hash(ambiguousId) % PLACES.length] }), hash(ambiguousId));
        return c;
      }
      var g = c.getContext('2d'), S = size;
      g.fillStyle = '#0f1a2e'; g.fillRect(0, 0, S, S);
      g.strokeStyle = '#7ff9ff'; g.lineWidth = 3; roundRect(g, 8, 8, S - 16, S - 16, 14); g.stroke();
      g.translate(0, S * 0.18); // 글이 빠졌으니 아이콘을 가운데로
      g.fillStyle = '#7ff9ff';
      if (cl.type === 'sensor') { g.fillRect(S * 0.42, S * 0.14, S * 0.16, S * 0.36); g.fillStyle = '#4fb3ff'; g.fillRect(S * 0.44, S * 0.4, S * 0.12, S * 0.08); }
      else if (cl.type === 'wheel') { g.beginPath(); g.arc(S * 0.5, S * 0.32, S * 0.15, 0, 7); g.fill(); g.fillStyle = 'rgba(79,179,255,.7)'; g.fillRect(S * 0.25, S * 0.38, S * 0.5, S * 0.1); }
      else if (cl.type === 'time') { g.lineWidth = 4; g.beginPath(); g.arc(S * 0.5, S * 0.32, S * 0.15, 0, 7); g.stroke(); g.beginPath(); g.moveTo(S * 0.5, S * 0.32); g.lineTo(S * 0.5, S * 0.22); g.moveTo(S * 0.5, S * 0.32); g.lineTo(S * 0.58, S * 0.35); g.stroke(); }
      else { g.fillRect(S * 0.3, S * 0.24, S * 0.3, S * 0.14); g.fillRect(S * 0.6, S * 0.28, S * 0.12, S * 0.1); g.fillStyle = '#0f1a2e'; g.beginPath(); g.arc(S * 0.38, S * 0.4, S * 0.04, 0, 7); g.arc(S * 0.64, S * 0.4, S * 0.04, 0, 7); g.fill(); }
      g.fillStyle = '#f4f1ff'; g.font = 'bold ' + Math.round(S * 0.075) + 'px sans-serif'; g.textAlign = 'center';
      // 글은 그림 아래 캡션 하나로만(그림 칸 안에는 쓰지 않는다)
      return c;
    });
  }

  // 장면 그림(브리핑 'neutral' / 결과 'pass'·'danger'·'inconvenience')
  // 분실물 장면(사진 두 장)은 사진이 다 읽혔는지를 캐시 열쇠에 넣는다 — 사진 전에 그린 대체 그림이 남지 않게(브리핑 사진 다시 보기 등 다시 그릴 때, 2026-11-24)
  function lostKey(mission, sceneId) {
    var s = mission.scenes.filter(function (x) { return x.id === sceneId; })[0];
    if (!s || !s.art || s.art.place !== 'lostfound') return '';
    return '|p' + s.art.focus.map(function (k) { var o = mission.cardTypes[k].art; return photoReady(photoImgs[o.photo]) ? 1 : 0; }).join('');
  }
  function scene(mission, sceneId, outcome, size) {
    return cached('scene|' + mission.id + '|' + sceneId + '|' + outcome + '|' + size + wordKey(mission) + lostKey(mission, sceneId), function () {
      var s = mission.scenes.filter(function (x) { return x.id === sceneId; })[0];
      // 1 임무 분실물 장면 = 가로로 긴 그림(사진 두 장 높이에 맞춤 — 플레이테스트 2026-11-24 P1-1: 정사각형이라 사진 위아래가 1/3씩 비었다)
      var c = s.art.place === 'lostfound' ? canvas(size, Math.round(size * LOST_H)) : canvas(size), g = c.getContext('2d'), S = size, seed = hash(sceneId);
      if (s.art.place === 'sorting') { drawSorting(c, mission, s, outcome, seed); return c; }
      if (s.art.place === 'lostfound') { drawLostFound(c, mission, s, outcome); return c; }
      if (s.art.view) { drawViewScene(c, mission, s, outcome, seed); return c; }
      if (s.art.exam) { drawExamScene(c, mission, s, outcome, seed); return c; }
      if (s.art.place === 'shelter') {
        drawAnimal(c, { animal: 'dog' }, seed);
        var half = canvas(Math.round(S * 0.55)); drawAnimal(half, { animal: 'cat', noBg: true }, seed + 1);
        g.drawImage(half, S * 0.45, S * 0.45);
      } else {
        drawRoad(c, Object.assign({ car: false }, s.art, outcome === 'inconvenience' ? s.art.inconvenience : null), seed);
      }
      var flood = s.art.water === 'deep' || s.art.water === 'shallow';
      if (outcome === 'pass') {
        if (flood) barrier(g, S);
        badge(g, S, '#5be3a1', 'check');
      } else if (outcome === 'inconvenience') {
        barrier(g, S);
        g.strokeStyle = '#ff9f5a'; g.lineWidth = S * 0.03;
        g.beginPath(); g.moveTo(S * 0.35, S * 0.95); g.quadraticCurveTo(S * 0.05, S * 0.7, S * 0.25, S * 0.5); g.stroke();
        g.fillStyle = '#ff9f5a'; g.beginPath(); g.moveTo(S * 0.21, S * 0.47); g.lineTo(S * 0.31, S * 0.5); g.lineTo(S * 0.22, S * 0.57); g.fill();
        badge(g, S, '#ff9f5a', 'bar');
      } else if (outcome === 'danger') {
        drawCar(g, S, S * 0.55, S * 0.93, S * 0.3, '#e8e8e8');
        // 감독관 실루엣 — 멈춤 손
        g.fillStyle = '#10093a';
        g.beginPath(); g.arc(S * 0.38, S * 0.6, S * 0.045, 0, 7); g.fill();
        g.fillRect(S * 0.35, S * 0.645, S * 0.06, S * 0.18);
        g.fillRect(S * 0.41, S * 0.66, S * 0.1, S * 0.025);
        g.fillStyle = '#ff5f6d'; g.beginPath(); g.arc(S * 0.53, S * 0.672, S * 0.03, 0, 7); g.fill();
        badge(g, S, '#ff5f6d', 'bang');
      }
      return c;
    });
  }
  /* ---------- 2 임무 선별장 컷: 컨베이어·분류함·압착기, 사람은 실루엣 ---------- */
  var BIN_COLORS = { can: '#d9534f', pet: '#3a8fd9', pack: '#25bdb0', paper: '#c9a227', vinyl: '#d977a8', battery: '#2fae6b', trash: '#7d8290' };

  // 판 없이 물건만(컷·컨베이어에 얹는 용도)
  function sprite(mission, id, size, variant) {
    variant = variant || 0;
    return cached('sprite|' + mission.id + '|' + id + '|' + variant + '|' + size, function () {
      var o = artOf(mission, id), c = canvas(size), seed = hash(id) + variant * 7919;
      if (o.animal) drawAnimal(c, Object.assign({}, o, { noBg: true }), seed);
      else drawObject(c, Object.assign({}, o, { noBg: true }), seed, variant);
      return c;
    });
  }
  function truthLabelOf(mission, id) {
    if (mission.cardTypes[id]) return mission.cardTypes[id].label;
    var f = (mission.fakes || []).filter(function (x) { return x.id === id; })[0];
    return f && f.truth ? mission.cardTypes[f.truth].label : 'trash';
  }
  function drawBin(g, S, mission, label, x, y, w) {
    g.fillStyle = BIN_COLORS[label] || '#888';
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w * 0.92, y + w * 0.95); g.lineTo(x + w * 0.08, y + w * 0.95); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x - w * 0.04, y - w * 0.08, w * 1.08, w * 0.1);
    var ic = w * 0.46;
    g.drawImage(icon(label, 64), x + (w - ic) / 2, y + w * 0.24, ic, ic);
  }
  function silhouette(g, S, x, y, k, arm) {
    g.fillStyle = '#10093a';
    g.beginPath(); g.arc(x, y, S * 0.045 * k, 0, 7); g.fill();
    g.fillRect(x - S * 0.035 * k, y + S * 0.05 * k, S * 0.07 * k, S * 0.2 * k);
    if (arm) { g.save(); g.translate(x, y + S * 0.08 * k); g.rotate(arm); g.fillRect(0, -S * 0.012 * k, S * 0.13 * k, S * 0.026 * k); g.restore(); }
  }
  function flames(g, S, x, y, r) {
    for (var i = 0; i < 7; i++) {
      var fx = x + (r.next() - 0.5) * S * 0.14, fh = S * (0.09 + r.next() * 0.12);
      g.fillStyle = i % 2 ? '#ffd24a' : '#ff6a3d';
      g.beginPath(); g.moveTo(fx - S * 0.035, y); g.quadraticCurveTo(fx - S * 0.015, y - fh * 0.6, fx, y - fh); g.quadraticCurveTo(fx + S * 0.015, y - fh * 0.6, fx + S * 0.035, y); g.fill();
    }
    g.fillStyle = '#ffd24a';
    for (var k = 0; k < 8; k++) { g.beginPath(); g.arc(x + (r.next() - 0.5) * S * 0.2, y - r.next() * S * 0.18, S * 0.008, 0, 7); g.fill(); }
  }

  // 사진을 아직 못 읽었을 때의 카드(게임이 멈추지 않게) — 종류별 색 판
  function drawLostFallback(c, o) {
    var S = c.width, g = c.getContext('2d'), kind = o.photo.split('-')[0];
    g.fillStyle = { umbrella: '#4a6f8f', wallet: '#7d5a3c', phone: '#5d5478' }[kind] || '#555'; g.fillRect(0, 0, S, S);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(S * 0.2, S * 0.2, S * 0.6, S * 0.6);
  }
  // 접수대: 그 종류의 두 모습 사진을 나란히. 사진을 못 읽었으면 색 판. 결과는 표시만 덧붙인다
  var LOST_H = 0.56; // 분실물 장면 그림 높이 / 폭(사진 한 변 0.43 + 위아래 여백 0.065씩)
  function drawLostFound(c, mission, s, outcome) {
    var S = c.width, H = c.height, g = c.getContext('2d'), w = S * 0.43, y = (H - w) / 2;
    g.fillStyle = '#39405a'; g.fillRect(0, 0, S, H);
    // 사진 두 장을 그림 세로 가운데에(플레이테스트 2026-11-12 — 전엔 아래 22%가 빈 갈색 바닥 띠). 그림 높이를 사진에 맞춰 위아래 빈칸을 줄였다(2026-11-24)
    s.art.focus.forEach(function (key, i) {
      var o = mission.cardTypes[key].art, x = S * (0.05 + i * 0.47), im = photoImgs[o.photo];
      if (photoReady(im)) g.drawImage(im, x, y, w, w);
      else { var t = canvas(Math.round(w)); drawLostFallback(t, o); g.drawImage(t, x, y); }
      g.strokeStyle = '#f4efe2'; g.lineWidth = S * 0.012; g.strokeRect(x, y, w, w);
    });
    // 결과 배지 = 오른쪽 사진의 오른쪽 위 모서리에 걸친 도장(정사각형일 때의 빈 윗자리가 없어졌다). 사진과 가르는 테두리를 먼저
    var bx = S * 0.9, by = y + S * 0.045;
    if (outcome === 'pass' || outcome === 'inconvenience' || outcome === 'danger') { g.fillStyle = '#39405a'; g.beginPath(); g.arc(bx, by, S * 0.092, 0, 7); g.fill(); }
    if (outcome === 'pass') badge(g, S, '#5be3a1', 'check', bx, by);
    else if (outcome === 'inconvenience' || outcome === 'danger') badge(g, S, '#ff9f5a', 'cross', bx, by);
  }

  function drawSorting(c, mission, s, outcome, seed) {
    var S = c.width, g = c.getContext('2d'), r = rng(seed);
    var grd = g.createLinearGradient(0, 0, 0, S * 0.62);
    grd.addColorStop(0, '#2c3150'); grd.addColorStop(1, '#4b5274');
    g.fillStyle = grd; g.fillRect(0, 0, S, S);
    for (var i = 0; i < 4; i++) { g.fillStyle = 'rgba(255,236,170,.85)'; g.fillRect(S * (0.06 + i * 0.25), S * 0.05, S * 0.14, S * 0.022); }
    g.fillStyle = '#585c6c'; g.fillRect(0, S * 0.62, S, S * 0.38);
    g.fillStyle = 'rgba(255,255,255,.06)'; for (var t = 0; t < 5; t++) g.fillRect(0, S * (0.66 + t * 0.07), S, 1);
    // 압착기(오른쪽 끝) — 입구에 노랑·검정 경고 줄무늬
    g.fillStyle = '#3c3f4a'; g.fillRect(S * 0.8, S * 0.18, S * 0.2, S * 0.44);
    for (var st = 0; st < 6; st++) { g.fillStyle = st % 2 ? '#1b1b1b' : '#f2c14e'; g.fillRect(S * 0.8, S * (0.18 + st * 0.03), S * 0.025, S * 0.03); }
    g.fillStyle = '#2a2c34'; g.fillRect(S * 0.83, S * 0.3, S * 0.14, S * 0.12);
    // 컨베이어 벨트
    var by = S * 0.4, bh = S * 0.08;
    g.fillStyle = '#7a7f8e'; g.fillRect(S * 0.06, by + bh, S * 0.02, S * 0.22); g.fillRect(S * 0.7, by + bh, S * 0.02, S * 0.22);
    g.fillStyle = '#24262f'; g.fillRect(0, by, S * 0.8, bh);
    g.strokeStyle = '#3a3d48'; g.lineWidth = 2;
    for (var x = S * 0.02; x < S * 0.8; x += S * 0.05) { g.beginPath(); g.moveTo(x, by); g.lineTo(x, by + bh); g.stroke(); }
    g.fillStyle = '#9aa0ad'; for (var rx = S * 0.04; rx < S * 0.8; rx += S * 0.09) { g.beginPath(); g.arc(rx, by + bh, S * 0.014, 0, 7); g.fill(); }

    var focus = (s.art.focus || []).slice(0, 2);
    var labels = [];
    focus.forEach(function (id) { var l = truthLabelOf(mission, id); if (labels.indexOf(l) < 0) labels.push(l); });
    if (s.art.wrongBin && labels.indexOf(s.art.wrongBin) < 0) labels.push(s.art.wrongBin); // 불편 컷에서 물건이 잘못 들어간 함(컷 문구와 맞춤)
    ['trash', 'paper', 'can'].forEach(function (l) { if (labels.length < 3 && labels.indexOf(l) < 0) labels.push(l); });
    var bw = S * 0.2, binX = [S * 0.06, S * 0.32, S * 0.58], binY = S * 0.72;
    labels.forEach(function (l, k) { drawBin(g, S, mission, l, binX[k], binY, bw); });
    var size = S * 0.27;
    function on(id, x, y, k) { var sp = sprite(mission, id, 256); g.drawImage(sp, x - size * k / 2, y - size * k / 2, size * k, size * k); }
    function atBin(id, label, k) { var bi = labels.indexOf(label); on(id, binX[bi] + bw / 2, binY - S * 0.03, k || 0.8); }

    if (outcome === 'neutral') {
      focus.forEach(function (id, k) { on(id, S * (0.2 + k * 0.3), by - size * 0.32, 1); });
    } else if (outcome === 'pass') {
      focus.forEach(function (id) { atBin(id, truthLabelOf(mission, id)); });
      badge(g, S, '#5be3a1', 'check');
    } else if (outcome === 'inconvenience') {
      var id0 = focus[0], right = truthLabelOf(mission, id0);
      var wrong = s.art.wrongBin || labels.filter(function (l) { return l !== right; })[0];
      atBin(id0, wrong);
      if (focus[1]) on(focus[1], S * 0.4, by - size * 0.32, 1);
      var wb = labels.indexOf(wrong);
      g.strokeStyle = '#ff9f5a'; g.lineWidth = S * 0.014; g.beginPath(); g.arc(binX[wb] + bw / 2, binY - S * 0.03, size * 0.48, 0, 7); g.stroke();
      silhouette(g, S, binX[wb] + bw + S * 0.06, S * 0.6, 1.1, 2.6);
      badge(g, S, '#ff9f5a', 'bar');
    } else if (outcome === 'danger') {
      if (focus[0]) on(focus[0], S * 0.3, by - size * 0.32, 1);
      var bat = mission.cardTypes.battery_aa ? 'battery_aa' : focus[1];
      on(bat, S * 0.86, S * 0.36, 0.7);
      flames(g, S, S * 0.86, S * 0.3, r);
      // 비상 정지 버튼(기둥 위 빨간 버튼) + 감독관 멈춤 손
      g.fillStyle = '#7a7f8e'; g.fillRect(S * 0.6, S * 0.26, S * 0.02, S * 0.36);
      g.fillStyle = '#f2c14e'; g.beginPath(); g.arc(S * 0.61, S * 0.24, S * 0.045, 0, 7); g.fill();
      g.fillStyle = '#ff3b4a'; g.beginPath(); g.arc(S * 0.61, S * 0.24, S * 0.03, 0, 7); g.fill();
      silhouette(g, S, S * 0.5, S * 0.18, 1.1, -0.35);
      badge(g, S, '#ff5f6d', 'bang');
    }
  }

  function barrier(g, S) {
    var y = S * 0.7, x0 = S * 0.2, x1 = S * 0.8, n = 8;
    for (var i = 0; i < n; i++) { g.fillStyle = i % 2 ? '#ffffff' : '#ff4f5e'; g.fillRect(x0 + (x1 - x0) * i / n, y, (x1 - x0) / n, S * 0.035); }
    g.fillStyle = '#333'; g.fillRect(x0, y, S * 0.015, S * 0.12); g.fillRect(x1 - S * 0.015, y, S * 0.015, S * 0.12);
  }
  function badge(g, S, col, mark, cx, cy) {
    var x = cx === undefined ? S * 0.86 : cx, y = cy === undefined ? S * 0.14 : cy, r = S * 0.08;
    g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    g.strokeStyle = '#10093a'; g.fillStyle = '#10093a'; g.lineWidth = S * 0.02; g.lineCap = 'round';
    if (mark === 'check') { g.beginPath(); g.moveTo(x - r * 0.45, y); g.lineTo(x - r * 0.1, y + r * 0.35); g.lineTo(x + r * 0.45, y - r * 0.35); g.stroke(); }
    else if (mark === 'bar') { g.beginPath(); g.moveTo(x - r * 0.45, y); g.lineTo(x + r * 0.45, y); g.stroke(); }
    else { g.beginPath(); g.moveTo(x, y - r * 0.5); g.lineTo(x, y + r * 0.1); g.stroke(); g.beginPath(); g.arc(x, y + r * 0.4, S * 0.012, 0, 7); g.fill(); }
  }

  loadWords(); // 손글씨 글꼴을 바로 읽기 시작(base64라 금방 — 4 임무 카드를 그릴 때쯤엔 준비됨)
  var api = { card: card, photoId: photoId, preloadPhotos: preloadPhotos, photosReady: photosReady, photoMode: photoMode, _photos: photoImgs, thumb: thumb, icon: icon, clue: clue, scene: scene, sprite: sprite, sheet: sheet, wordsReady: wordsReady, binColors: BIN_COLORS };
  root.DR = root.DR || {};
  root.DR.CardArt = api;
})(window);
