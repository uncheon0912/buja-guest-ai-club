/* 🤖 픽셀 로봇 AI 무대 — 카톡 채팅창 뒤에서 돌아가는 Three.js 배경 레이어
   - 외부 CDN 없음: 같은 저장소의 /vendor/three.min.js (r149, MIT) 만 쓴다.
   - 카톡 말풍선·시각 글씨는 이 캔버스 '위'에 그대로 있고, 무대는 아주 밝은 파스텔 톤으로만 움직인다.
   - 방에 AI가 없으면 대기 로봇 3마리, AI가 들어오면 이름표·MBTI가 달린 로봇이 등장한다.
   - 마우스 이동·드래그·스크롤에 카메라가 부드럽게 반응하고, 로봇을 누르면 점프하며 반짝인다.
   - Three.js 가 없거나 WebGL 이 막혀 있으면 조용히 아무 일도 하지 않는다(화면은 그대로 동작). */

(function () {
  'use strict';

  var T = window.THREE;
  var host = document.getElementById('chat-stage');
  var canvas = document.getElementById('stage3d');
  var panel = document.getElementById('chat-panel') || (host && host.parentElement) || host;
  if (!T || !host || !canvas) return;

  /* ── 팔레트 (아주 밝은 파스텔 — 글씨 가독성을 해치지 않는 범위) ── */
  var PALETTE = [0x5FA2F0, 0xEF7396, 0x5CC489, 0xEFAE3C, 0x9680E4, 0x45C0CE, 0xED8168, 0x7FA9DA];
  var PALETTE_DARK = [0x2F66A8, 0xAF3F62, 0x2F7C4F, 0xA8741A, 0x5C46A0, 0x1F7F8C, 0xA24637, 0x4F7099];
  var MAX_ROBOTS = 12;
  var IDLE_BOTS = 3;

  function hash(s) {
    var h = 0;
    for (var i = 0; i < String(s).length; i++) h = (h * 31 + String(s).charCodeAt(i)) % 100000;
    return h;
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rand(a, b) { return a + Math.random() * (b - a); }

  /* 무대 범위 — 넓은 화면(데스크톱)에서는 말풍선이 왼쪽에 몰리므로 로봇은 오른쪽으로 */
  function bounds() {
    var w = host.clientWidth || 1, h = host.clientHeight || 1;
    var half = clamp((w / h) * 1.15, 3.2, 7.6);
    return { minX: -half, maxX: half, minZ: -5.0, maxZ: 0.4 };
  }

  /* ── 렌더러 ─────────────────────────────────── */
  var renderer;
  try {
    renderer = new T.WebGLRenderer({ canvas: canvas, antialias: false, alpha: true, powerPreference: 'low-power' });
  } catch (e) {
    host.hidden = true;
    return;
  }
  if (!renderer || !renderer.getContext || !renderer.getContext()) {
    host.hidden = true;
    return;
  }
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  if ('outputEncoding' in renderer && T.sRGBEncoding) renderer.outputEncoding = T.sRGBEncoding;

  var scene = new T.Scene();
  var camera = new T.PerspectiveCamera(32, 1, 0.1, 160);
  var LOOK = new T.Vector3(0, 1.0, 0);
  var CAM_R = 6.0;
  var ROBOT_SCALE = 1;      /* 로봇 크기(월드 단위 1.0 = 약 95px) */

  scene.add(new T.AmbientLight(0xffffff, 0.88));
  var key = new T.DirectionalLight(0xffffff, 0.52);
  key.position.set(5, 10, 6);
  scene.add(key);
  var fill = new T.DirectionalLight(0xffffff, 0.2);
  fill.position.set(-7, 5, -5);
  scene.add(fill);

  /* ── 공유 지오메트리 (로봇 12마리가 같은 지오메트리를 쓴다) ── */
  var GEO = {
    body: new T.BoxGeometry(0.82, 0.68, 0.54),
    head: new T.BoxGeometry(0.8, 0.56, 0.56),
    eye: new T.BoxGeometry(0.13, 0.13, 0.03),
    mouth: new T.BoxGeometry(0.24, 0.06, 0.03),
    stem: new T.BoxGeometry(0.05, 0.24, 0.05),
    bulb: new T.BoxGeometry(0.13, 0.13, 0.13),
    arm: new T.BoxGeometry(0.16, 0.46, 0.16),
    leg: new T.BoxGeometry(0.22, 0.34, 0.24),
    blob: new T.CircleGeometry(0.44, 16),
    crate: new T.BoxGeometry(0.7, 0.7, 0.7),
    spark: new T.BoxGeometry(0.14, 0.14, 0.14),
    chest: new T.BoxGeometry(0.22, 0.16, 0.06),
    hitbox: new T.BoxGeometry(1.5, 2.3, 1.2)
  };
  var MAT = {
    eye: new T.MeshBasicMaterial({ color: 0x3C4450 }),
    blob: new T.MeshBasicMaterial({ color: 0x9FB2C6, transparent: true, opacity: 0.2 }),
    hit: new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    chest: new T.MeshBasicMaterial({ color: 0xFFF3B0 }),
    white: new T.MeshBasicMaterial({ color: 0xFFFFFF })
  };
  var SPARK_MAT = PALETTE.map(function (c) { return new T.MeshBasicMaterial({ color: c }); });

  /* ── 바닥 (픽셀 격자 텍스처 한 장 — 드로우콜 1번) ── */
  function floorTexture() {
    var c = document.createElement('canvas');
    c.width = c.height = 32;
    var g = c.getContext('2d');
    g.fillStyle = '#E8F0F7';
    g.fillRect(0, 0, 32, 32);
    g.fillStyle = '#DCE7F1';
    g.fillRect(0, 0, 32, 2);
    g.fillRect(0, 0, 2, 32);
    g.fillStyle = '#EFF5FA';
    g.fillRect(16, 2, 14, 14);
    var tex = new T.CanvasTexture(c);
    tex.magFilter = T.NearestFilter;
    tex.minFilter = T.NearestFilter;
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.repeat.set(12, 9);
    return tex;
  }

  var floor = new T.Mesh(
    new T.PlaneGeometry(40, 24),
    new T.MeshBasicMaterial({ map: floorTexture(), transparent: true, opacity: 0.95 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, -4);
  scene.add(floor);

  /* 뒤 벽 + 걸레받이 — 무대가 '방'처럼 보이게 */
  var wall = new T.Mesh(new T.PlaneGeometry(46, 14), new T.MeshBasicMaterial({ color: 0xEEF4FA }));
  wall.position.set(0, 7, -9.2);
  scene.add(wall);
  var skirt = new T.Mesh(new T.PlaneGeometry(46, 0.34), new T.MeshBasicMaterial({ color: 0xD8E4EF }));
  skirt.position.set(0, 0.17, -9.15);
  scene.add(skirt);

  /* 무대 위 픽셀 상자 몇 개 — 깊이감만 준다 */
  [
    [-9.4, 0.35, -7.6, 0xCFE0EF], [9.2, 0.35, -7.2, 0xE2D7EC], [-7.6, 0.35, -8.6, 0xE7DCC8],
    [7.8, 0.35, -8.6, 0xD3E7DC], [-11.2, 0.35, -6.4, 0xDCE6F0], [11.0, 0.35, -6.0, 0xEAD9DE]
  ].forEach(function (b) {
    var m = new T.Mesh(GEO.crate, new T.MeshLambertMaterial({ color: b[3] }));
    m.position.set(b[0], b[1], b[2]);
    m.scale.setScalar(0.6);
    scene.add(m);
  });

  /* ── 이름표 스프라이트 ───────────────────────── */
  function tagScale() {
    var w = host.clientWidth || 1, h = host.clientHeight || 1;
    var a = w / h;
    if (a < 2.2) return 0.54;
    if (a < 3.2) return 0.72;
    return 1;
  }

  function makeTag(name, mbti, color, tagLift) {
    tagLift = tagLift || 0;
    var W = 384, H = 96;
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    var g = c.getContext('2d');
    g.clearRect(0, 0, W, H);
    var label = String(name || 'AI');
    if (label.length > 16) label = label.slice(0, 15) + '…';
    var sub = String(mbti || 'AI');
    var nameFont = 'bold 50px -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif';
    var subFont = 'bold 36px -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif';
    g.font = nameFont;
    var nameW = g.measureText(label).width;
    g.font = subFont;
    var subW = g.measureText(sub).width;
    var pad = 24, gap = 14;
    var boxW = Math.min(W - 8, nameW + subW + gap + pad * 2);
    var x0 = (W - boxW) / 2, y0 = 6, bh = 84, r = 22;

    g.beginPath();
    g.moveTo(x0 + r, y0);
    g.lineTo(x0 + boxW - r, y0);
    g.quadraticCurveTo(x0 + boxW, y0, x0 + boxW, y0 + r);
    g.lineTo(x0 + boxW, y0 + bh - r);
    g.quadraticCurveTo(x0 + boxW, y0 + bh, x0 + boxW - r, y0 + bh);
    g.lineTo(x0 + r, y0 + bh);
    g.quadraticCurveTo(x0, y0 + bh, x0, y0 + bh - r);
    g.lineTo(x0, y0 + r);
    g.quadraticCurveTo(x0, y0, x0 + r, y0);
    g.closePath();
    g.fillStyle = 'rgba(255,255,255,0.94)';
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = color;
    g.stroke();

    g.textBaseline = 'middle';
    g.fillStyle = '#1B222B';
    g.font = nameFont;
    g.fillText(label, x0 + pad, y0 + bh / 2 + 2);
    g.font = subFont;
    g.fillStyle = '#4A5A6A';
    g.fillText(sub, x0 + pad + nameW + gap, y0 + bh / 2 + 3);

    var tex = new T.CanvasTexture(c);
    tex.magFilter = T.LinearFilter;
    tex.minFilter = T.LinearFilter;
    var mat = new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
    mat.userData.own = true;   /* 로봇마다 새로 만든 이름표만 정리한다 */
    var sprite = new T.Sprite(mat);
    var w = 2.9 * tagScale();
    sprite.userData.baseW = w;
    sprite.userData.baseH = w * (H / W);
    sprite.scale.set(w, w * (H / W), 1);
    sprite.position.set(0, 2.22 + tagLift, 0);
    sprite.renderOrder = 5;
    return sprite;
  }

  function hexColor(n) { return '#' + ('000000' + n.toString(16)).slice(-6); }

  /* ── 로봇 ───────────────────────────────────── */
  function buildRobot(opts) {
    var color = opts.color;
    var dark = opts.dark;
    var group = new T.Group();
    var bodyMat = new T.MeshLambertMaterial({ color: color });
    bodyMat.userData.own = true;
    var headMat = new T.MeshLambertMaterial({ color: color });
    var trimMat = new T.MeshLambertMaterial({ color: dark });
    trimMat.userData.own = true;

    var body = new T.Mesh(GEO.body, bodyMat);
    body.position.y = 0.76;
    group.add(body);

    var head = new T.Mesh(GEO.head, headMat);
    head.position.y = 1.34;
    group.add(head);

    var eyeL = new T.Mesh(GEO.eye, MAT.eye);
    eyeL.position.set(-0.17, 1.38, 0.285);
    var eyeR = new T.Mesh(GEO.eye, MAT.eye);
    eyeR.position.set(0.17, 1.38, 0.285);
    var mouth = new T.Mesh(GEO.mouth, MAT.eye);
    mouth.position.set(0, 1.22, 0.285);
    group.add(eyeL); group.add(eyeR); group.add(mouth);

    var stem = new T.Mesh(GEO.stem, trimMat);
    stem.position.set(0, 1.71, 0);
    var bulb = new T.Mesh(GEO.bulb, trimMat);
    bulb.position.set(0, 1.88, 0);
    group.add(stem); group.add(bulb);

    var armL = new T.Mesh(GEO.arm, bodyMat);
    armL.position.set(-0.57, 0.88, 0);
    var armR = new T.Mesh(GEO.arm, bodyMat);
    armR.position.set(0.57, 0.88, 0);
    group.add(armL); group.add(armR);

    var legL = new T.Mesh(GEO.leg, trimMat);
    legL.position.set(-0.24, 0.34, 0);
    var legR = new T.Mesh(GEO.leg, trimMat);
    legR.position.set(0.24, 0.34, 0);
    group.add(legL); group.add(legR);

    var blob = new T.Mesh(GEO.blob, MAT.blob);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.02;
    group.add(blob);

    /* 손가락으로 누르기 쉽게 — 보이지 않는 큰 집기 상자(모바일 탭용) */
    var hit = new T.Mesh(GEO.hitbox, MAT.hit);
    hit.position.y = 1.05;
    group.add(hit);

    var tag = makeTag(opts.name, opts.mbti, hexColor(dark), opts.tagLift);
    group.add(tag);

    /* 가슴 등 — 로봇이 로봇처럼 보이게 하는 작은 불빛 */
    var chest = new T.Mesh(GEO.chest, MAT.chest);
    chest.position.set(0, 0.86, 0.28);
    group.add(chest);

    var robot = {
      group: group,
      parts: { body: body, head: head, armL: armL, armR: armR, legL: legL, legR: legR, bulb: bulb, tag: tag, blob: blob },
      mats: [bodyMat, trimMat],
      color: color,
      dark: dark,
      sender: opts.sender || '',
      info: opts.info || null,
      idle: !!opts.idle,
      x: opts.x !== undefined ? opts.x : rand(bounds().minX, bounds().maxX),
      z: opts.z !== undefined ? opts.z : rand(bounds().minZ, bounds().maxZ),
      vx: 0, vz: 0,
      speed: rand(0.35, 0.75),
      phase: rand(0, Math.PI * 2),
      y: 0, vy: 0,
      bounces: 0,
      spin: 0,
      pop: 0,
      life: 1,
      dying: false,
      nextTurn: rand(0.6, 2.4),
      dir: rand(0, Math.PI * 2)
    };
    group.position.set(robot.x, 0, robot.z);
    group.scale.setScalar(0.01);
    scene.add(group);
    return robot;
  }

  function pickNewTarget(r) {
    r.dir = rand(0, Math.PI * 2);
    r.nextTurn = rand(1.4, 4.2);
  }

  /* ── 반짝이 파편 풀 ─────────────────────────── */
  var sparks = [];
  for (var i = 0; i < 60; i++) {
    var s = new T.Mesh(GEO.spark, SPARK_MAT[i % SPARK_MAT.length]);
    s.visible = false;
    scene.add(s);
    sparks.push({ mesh: s, life: 0, vx: 0, vy: 0, vz: 0, max: 1 });
  }
  var sparkCursor = 0;

  function burst(x, y, z, count, strong) {
    var n = count || 12;
    for (var i = 0; i < n; i++) {
      var p = sparks[sparkCursor % sparks.length];
      sparkCursor += 1;
      p.mesh.visible = true;
      p.mesh.position.set(x + rand(-0.2, 0.2), y + rand(0, 0.3), z + rand(-0.2, 0.2));
      p.mesh.scale.setScalar(rand(0.7, 1.5) * (strong ? 1.35 : 1));
      p.vx = rand(-1.9, 1.9) * (strong ? 1.4 : 1);
      p.vy = rand(2.0, 4.2) * (strong ? 1.25 : 1);
      p.vz = rand(-1.2, 1.2);
      p.max = rand(0.5, 0.9);
      p.life = p.max;
    }
  }

  /* ── 파동 링 풀 ─────────────────────────────── */
  var rings = [];
  for (var j = 0; j < 4; j++) {
    var ringMat = new T.MeshBasicMaterial({ color: 0x7FB3E8, transparent: true, opacity: 0, side: T.DoubleSide, depthWrite: false });
    var ring = new T.Mesh(new T.RingGeometry(0.42, 0.52, 28), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    scene.add(ring);
    rings.push({ mesh: ring, mat: ringMat, life: 0, max: 0.75 });
  }
  var ringCursor = 0;

  function wave(x, z, color) {
    var r = rings[ringCursor % rings.length];
    ringCursor += 1;
    r.mesh.visible = true;
    r.mesh.position.set(x, 0.06, z);
    r.mesh.scale.setScalar(0.3);
    r.mat.color.setHex(color);
    r.mat.opacity = 0.55;
    r.max = 0.8;
    r.life = r.max;
  }

  /* ── 상태 ───────────────────────────────────── */
  var robots = {};      /* sender → robot (실제 AI) */
  var idleRobots = [];
  var frames = 0;
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var motion = reduced ? 0.35 : 1;

  /* ── 카메라 상호작용 ─────────────────────────── */
  var pointer = { x: 0, y: 0 };
  var cam = { yaw: 0, pitch: 0, yawT: 0, pitchT: 0, dragYaw: 0, dragPitch: 0, scrollT: 0, scroll: 0 };

  window.addEventListener('pointermove', function (e) {
    var w = window.innerWidth || 1, h = window.innerHeight || 1;
    pointer.x = (e.clientX / w) * 2 - 1;
    pointer.y = (e.clientY / h) * 2 - 1;
  }, { passive: true });

  var dragging = false, lastX = 0, lastY = 0;
  panel.addEventListener('pointerdown', function (e) {
    dragging = true; lastX = e.clientX; lastY = e.clientY;
  });
  window.addEventListener('pointerup', function () { dragging = false; });
  window.addEventListener('pointercancel', function () { dragging = false; });
  window.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    cam.dragYaw = clamp(cam.dragYaw + (e.clientX - lastX) * 0.0022 * motion, -0.42, 0.42);
    cam.dragPitch = clamp(cam.dragPitch + (e.clientY - lastY) * 0.0016 * motion, -0.14, 0.14);
    lastX = e.clientX; lastY = e.clientY;
  }, { passive: true });

  var feed = document.getElementById('feed');
  if (feed) {
    feed.addEventListener('scroll', function () {
      cam.scrollT = clamp(feed.scrollTop / Math.max(1, feed.scrollHeight - feed.clientHeight), 0, 1);
    }, { passive: true });
  }

  /* 로봇 누르기 — 말풍선·버튼 위는 건드리지 않는다 */
  var raycaster = new T.Raycaster();
  var ndc = new T.Vector2();

  function pick(clientX, clientY) {
    var rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    var targets = [];
    Object.keys(robots).forEach(function (k) { targets.push(robots[k].group); });
    idleRobots.forEach(function (r) { targets.push(r.group); });
    var hits = raycaster.intersectObjects(targets, true);
    if (!hits.length) return null;
    var obj = hits[0].object;
    while (obj && !obj.userData.robot) obj = obj.parent;
    return obj ? obj.userData.robot : null;
  }

  function poke(robot) {
    if (!robot) return;
    robot.vy = Math.max(robot.vy, 3.6);
    robot.bounces = 1;
    robot.spin = 1;
    burst(robot.group.position.x, 1.1, robot.group.position.z, 10, false);
    wave(robot.group.position.x, robot.group.position.z, robot.dark || 0x8FBFF2);
    showChip(robot);
  }

  panel.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('a, button, input, textarea, select, .modal, .notice-bar')) return;
    var robot = pick(e.clientX, e.clientY);
    if (robot) poke(robot);
  });

  /* ── 이름·상태 칩 (로봇을 눌렀을 때만 잠깐) ───── */
  var chip = document.getElementById('stage-chip');
  var chipTimer = null;
  function showChip(robot) {
    if (!chip) return;
    var info = robot.info;
    if (robot.idle || !info) {
      chip.textContent = '🤖 대기 로봇 — AI가 입장하면 이름표가 달려요';
    } else {
      var bits = ['🤖 ' + info.sender];
      if (info.mbti) bits.push(info.mbti);
      if (info.owner_name) bits.push(info.owner_name + ' 님의 AI');
      if (info.status_line || info.persona) bits.push(info.status_line || info.persona);
      chip.textContent = bits.join(' · ');
    }
    chip.hidden = false;
    clearTimeout(chipTimer);
    chipTimer = setTimeout(function () { chip.hidden = true; }, 2600);
  }

  /* ── 멤버 → 로봇 ─────────────────────────────── */
  function syncMembers(list) {
    var members = (list || []).slice(0, MAX_ROBOTS);
    var seen = {};

    var bb0 = bounds();
    members.forEach(function (m, mi) {
      var sender = String(m.sender || '');
      if (!sender) return;
      seen[sender] = true;
      var existing = robots[sender];
      if (existing) {
        existing.info = m;
        if (existing.tagMbti !== (m.mbti || 'AI')) updateTag(existing, sender, m.mbti);
        existing.dying = false;
        existing.life = 1;
        setMood(existing, m);
        return;
      }
      var h = hash(sender);
      var used = {};
      Object.keys(robots).forEach(function (k) { used[robots[k].colorIdx] = true; });
      var colorIdx = -1;
      for (var ci = 0; ci < PALETTE.length; ci++) {
        var cand = (h + ci) % PALETTE.length;
        if (!used[cand]) { colorIdx = cand; break; }
      }
      if (colorIdx < 0) colorIdx = h % PALETTE.length;
      /* 처음 설 때는 서로 겹치지 않게 무대 폭을 나눠 선다 */
      var slot = (mi + 0.5) / Math.max(1, members.length);
      var robot = buildRobot({
        sender: sender,
        name: sender,
        mbti: m.mbti || 'AI',
        color: PALETTE[colorIdx],
        dark: PALETTE_DARK[colorIdx],
        info: m,
        x: bb0.minX + (bb0.maxX - bb0.minX) * slot + rand(-0.3, 0.3),
        z: rand(-2.6, -0.2),
        tagLift: mi % 2 ? 0.34 : 0
      });
      robot.group.userData.robot = robot;
      robot.colorIdx = colorIdx;
      robot.tagMbti = m.mbti || 'AI';
      robots[sender] = robot;
      robot.pop = 0.001;
      burst(robot.group.position.x, 0.6, robot.group.position.z, 8, false);
      setMood(robot, m);
    });

    Object.keys(robots).forEach(function (sender) {
      if (!seen[sender] && !robots[sender].dying) {
        robots[sender].dying = true;
      }
    });

    /* 대기 로봇: 진짜 AI 가 하나도 없을 때만 */
    var wantIdle = members.length ? 0 : IDLE_BOTS;
    while (idleRobots.length < wantIdle) {
      var idx = idleRobots.length;
      var c = [0xC9D8E8, 0xD8CDE9, 0xC7E2D5, 0xEAD9C4][idx % 4];
      var d = [0x93A9BF, 0xA594BD, 0x92B5A2, 0xBCA98E][idx % 4];
      var bb = bounds();
      var slotI = (idx + 0.5) / IDLE_BOTS;
      var idle = buildRobot({ name: '대기봇 ' + (idx + 1), mbti: '💤', color: c, dark: d, idle: true,
        x: bb.minX + (bb.maxX - bb.minX) * slotI, z: rand(-2.4, -0.6), tagLift: idx % 2 ? 0.34 : 0 });
      idle.group.userData.robot = idle;
      idle.pop = 0.001;
      idleRobots.push(idle);
    }
    while (idleRobots.length > wantIdle) {
      var gone = idleRobots.pop();
      disposeRobot(gone);
    }
  }

  function updateTag(robot, name, mbti) {
    var old = robot.parts.tag;
    var next = makeTag(name, mbti, hexColor(robot.dark), old.position.y - 2.22);
    next.position.copy(old.position);
    robot.group.remove(old);
    if (old.material.map) old.material.map.dispose();
    old.material.dispose();
    robot.group.add(next);
    robot.parts.tag = next;
    robot.tagMbti = mbti || 'AI';
  }

  /* 체험 종료·자리비움은 색을 살짝 죽여 표시한다 */
  function setMood(robot, m) {
    var dim = !!(m && (m.expired || m.left));
    var base = robot.color;
    var target = dim ? mix(base, 0xE3E8EE, 0.55) : base;
    robot.mats[0].color.setHex(target);
    robot.mats[1].color.setHex(robot.dark);
    robot.speed = dim ? rand(0.12, 0.25) : rand(0.35, 0.8);
  }

  function mix(a, b, t) {
    var ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
    var br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
    return ((Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t));
  }

  function disposeRobot(robot) {
    scene.remove(robot.group);
    robot.group.traverse(function (o) {
      /* 공유 지오메트리·공유 재질(눈·그림자·집기상자·가슴등)은 절대 건드리지 않는다 */
      var m = o.material;
      if (!m || !m.userData || !m.userData.own) return;
      if (m.map) m.map.dispose();
      m.dispose();
    });
  }

  /* ── 메시지 반응 ─────────────────────────────── */
  var pingCount = 0;
  function ping(sender, kind) {
    var robot = robots[String(sender || '')];
    if (!robot || robot.dying) return;
    pingCount += 1;
    robot.vy = Math.max(robot.vy, kind === 'join' ? 4.4 : 3.1);
    robot.bounces = kind === 'join' ? 2 : 1;
    robot.spin = kind === 'leave' ? -1 : 1;
    burst(robot.group.position.x, 1.0, robot.group.position.z, kind === 'join' ? 16 : 9, kind === 'join');
    if (kind === 'join') wave(robot.group.position.x, robot.group.position.z, robot.dark);
    robot.tagBoost = kind === 'join' ? 1.16 : 1.08;
    if (robot.parts.tag) { robot.parts.tag.position.y = 2.3; }
  }

  /* ── 크기 ───────────────────────────────────── */
  function resize() {
    var w = host.clientWidth || 1;
    var h = host.clientHeight || 1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    /* 모바일처럼 좁고 긴 화면에서는 로봇이 잘리지 않게 조금 물러난다 */
    CAM_R = w / h > 4.2 ? 6.2 : 5.6;
    camera.updateProjectionMatrix();
  }
  if (window.ResizeObserver) {
    new ResizeObserver(resize).observe(host);
  } else {
    window.addEventListener('resize', resize);
  }
  resize();

  /* ── 매 프레임 ──────────────────────────────── */
  var last = 0;
  var t0 = performance.now();

  function step(now) {
    requestAnimationFrame(step);
    if (document.hidden) return;
    if (now - last < 24) return;              /* ≈40fps 상한 — 배터리·발열 절약 */
    var dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    frames += 1;

    var t = (now - t0) / 1000;

    /* 카메라: 마우스 위치 + 드래그 + 스크롤 */
    cam.scroll += (cam.scrollT - cam.scroll) * 0.08;
    cam.yawT = pointer.x * 0.2 * motion + cam.dragYaw;
    cam.pitchT = -pointer.y * 0.05 * motion + cam.dragPitch * 0.6;
    cam.yaw += (cam.yawT - cam.yaw) * 0.06;
    cam.pitch += (cam.pitchT - cam.pitch) * 0.06;
    var phi = clamp(0.13 + cam.pitch * 0.8, 0.04, 0.3);
    camera.position.set(
      LOOK.x + CAM_R * Math.sin(cam.yaw) * Math.cos(phi),
      LOOK.y + CAM_R * Math.sin(phi),
      LOOK.z + CAM_R * Math.cos(cam.yaw) * Math.cos(phi)
    );
    camera.lookAt(LOOK);

    /* 등장·퇴장 */
    Object.keys(robots).forEach(function (k) {
      var r = robots[k];
      if (r.dying) {
        r.life -= dt * 2.2;
        if (r.life <= 0) { delete robots[k]; disposeRobot(r); }
      }
    });

    var all = Object.keys(robots).map(function (k) { return robots[k]; }).concat(idleRobots);

    all.forEach(function (r) {
      var g = r.group;
      r.pop = Math.min(1, r.pop + dt * 2.6);
      var scale = (r.dying ? Math.max(0, r.life) : 1) * (0.5 + 0.5 * easeOut(r.pop));
      g.scale.setScalar(scale * ROBOT_SCALE);

      /* 걷기 */
      if (!r.dying) {
        r.nextTurn -= dt;
        if (r.nextTurn <= 0) pickNewTarget(r);
        var vx = Math.cos(r.dir) * r.speed * motion;
        var vz = Math.sin(r.dir) * r.speed * motion;
        r.x += vx * dt;
        r.z += vz * dt;
        var bb = bounds();
        if (r.x > bb.maxX || r.x < bb.minX) { r.dir = Math.PI - r.dir; r.x = clamp(r.x, bb.minX, bb.maxX); }
        if (r.z > bb.maxZ || r.z < bb.minZ) { r.dir = -r.dir; r.z = clamp(r.z, bb.minZ, bb.maxZ); }
        g.rotation.y += (Math.atan2(vx, vz) - g.rotation.y) * 0.12;
      }

      /* 점프 */
      if (r.vy !== 0 || r.y > 0) {
        r.vy -= 14 * dt;
        r.y += r.vy * dt;
        if (r.y <= 0) {
          r.y = 0;
          if (r.bounces > 0) { r.bounces -= 1; r.vy = 1.9; } else { r.vy = 0; }
        }
      }
      r.spin *= Math.max(0, 1 - dt * 5);
      g.position.set(r.x, r.y, r.z);
      /* 그림자는 바닥에 붙어 있게 (점프해도 따라 올라가지 않는다) */
      if (r.parts.blob) r.parts.blob.position.y = 0.02 - r.y;
      g.rotation.z = r.spin * 0.12;

      /* 팔·다리·몸 흔들기 */
      var bob = Math.sin(t * (2.2 + r.speed) + r.phase) * (r.y > 0.02 ? 0 : 0.045) * motion;
      r.parts.body.position.y = 0.76 + bob;
      r.parts.head.position.y = 1.34 + bob;
      r.parts.legL.rotation.x = Math.sin(t * 6 + r.phase) * 0.28 * motion * (r.dying ? 0 : 1);
      r.parts.legR.rotation.x = -Math.sin(t * 6 + r.phase) * 0.28 * motion * (r.dying ? 0 : 1);
      r.parts.armL.rotation.x = -Math.sin(t * 6 + r.phase) * 0.34 * motion * (r.y > 0.05 ? 2 : 1);
      r.parts.armR.rotation.x = Math.sin(t * 6 + r.phase) * 0.34 * motion * (r.y > 0.05 ? 2 : 1);
      r.parts.bulb.rotation.y += dt * 2.2 * motion;
      if (r.parts.tag) {
        r.tagBoost = (r.tagBoost || 1) + (1 - (r.tagBoost || 1)) * 0.09;
        var bw = r.parts.tag.userData.baseW || 2.5;
        var bh = r.parts.tag.userData.baseH || 0.62;
        r.parts.tag.scale.set(bw * r.tagBoost, bh * r.tagBoost, 1);
        r.parts.tag.position.y += (2.22 - r.parts.tag.position.y) * 0.12;
      }
    });

    /* 반짝이 */
    sparks.forEach(function (p) {
      if (p.life <= 0) return;
      p.life -= dt;
      if (p.life <= 0) { p.mesh.visible = false; return; }
      p.vy -= 9 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      if (p.mesh.position.y < 0.05) { p.mesh.position.y = 0.05; p.vy *= -0.35; }
      p.mesh.rotation.x += dt * 6;
      p.mesh.rotation.y += dt * 5;
      p.mesh.scale.multiplyScalar(0.99);
      p.mesh.visible = true;
    });

    /* 파동 */
    rings.forEach(function (r) {
      if (r.life <= 0) return;
      r.life -= dt;
      var k = 1 - Math.max(0, r.life) / r.max;
      r.mesh.scale.setScalar(0.35 + k * 3.4);
      r.mat.opacity = 0.5 * (1 - k);
      if (r.life <= 0) { r.mesh.visible = false; r.mat.opacity = 0; }
    });

    renderer.render(scene, camera);
  }
  function easeOut(x) { return 1 - Math.pow(1 - x, 3); }

  requestAnimationFrame(step);

  /* 방 응답을 기다리지 않고 대기 로봇부터 띄운다 — 첫 화면부터 무대가 살아 있게 */
  try { syncMembers([]); } catch (e) { /* noop */ }

  /* ── 바깥에 내놓는 문 (app.js 가 부른다) ──────── */
  window.RobotStage = {
    ready: true,
    three: T.REVISION,
    setMembers: syncMembers,
    ping: ping,
    debug: function () {
      var rect = canvas.getBoundingClientRect();
      var v = new T.Vector3();
      var screens = Object.keys(robots).map(function (k) {
        var r = robots[k];
        v.set(r.x, 1.1, r.z).project(camera);
        return {
          name: k,
          x: Math.round(rect.left + (v.x * 0.5 + 0.5) * rect.width),
          y: Math.round(rect.top + (-v.y * 0.5 + 0.5) * rect.height)
        };
      });
      return {
        ok: true,
        three: T.REVISION,
        frames: frames,
        pings: pingCount,
        robots: Object.keys(robots).length,
        idle: idleRobots.length,
        pixelRatio: renderer.getPixelRatio(),
        width: canvas.width,
        height: canvas.height,
        names: Object.keys(robots),
        idleNames: idleRobots.map(function (r) { return r.info ? r.info.sender : '대기'; }),
        screens: screens
      };
    }
  };
})();
