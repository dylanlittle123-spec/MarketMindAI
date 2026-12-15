// MarketMind AI - 3D stock city, scroll story and tilt effects. Uses window.MMApp from app.js.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const app = window.MMApp;
  const story = $("markets"), stage = $("stage"), canvas = $("scene"), ring = $("ring");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const ease = (t) => t * t * (3 - 2 * t);
  const mix = (a, b, t) => a + (b - a) * t;

  /* ---------- panels tip up into place as you scroll (tool pages) ---------- */
  const panels = [...document.querySelectorAll(".section .card, .step")];
  panels.forEach((p) => p.classList.add("tilt"));
  function tilt() {
    panels.forEach((p) => {
      if (!p.offsetParent) return;
      const top = p.parentElement.getBoundingClientRect().top + p.offsetTop - p.parentElement.offsetTop;
      const k = reduced ? 1 : clamp((innerHeight - top) / (innerHeight * 0.35));
      p.style.setProperty("--rx", ((1 - k) * 18).toFixed(2) + "deg");
      p.style.setProperty("--ty", ((1 - k) * 30).toFixed(1) + "px");
    });
  }
  addEventListener("scroll", tilt, { passive: true });
  addEventListener("hashchange", () => setTimeout(tilt, 0));
  tilt();

  let renderer;
  try { if (!reduced && window.THREE) renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch (e) {}
  if (!renderer) { story.classList.add("flat"); return; }

  /* ---------- scene ---------- */
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x2a35b0, 2.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.7);
  sun.position.set(12, 28, 10); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28, far: 80 });
  scene.add(sun);
  const city = new THREE.Group(); scene.add(city);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: 0.28 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; city.add(floor);

  const box = new THREE.BoxGeometry(1.7, 1, 1.7); box.translate(0, 0.5, 0);
  const COLORS = { idle: "#ffffff", gold: "#ffbf1f", up: "#1fbf83", down: "#ff5a3c" };
  function label(ticker, bg) {
    const c = document.createElement("canvas"); c.width = c.height = 256;
    const g = c.getContext("2d");
    g.fillStyle = bg; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = "#0b0f45"; g.lineWidth = 14; g.strokeRect(7, 7, 242, 242);
    g.fillStyle = "#0b0f45"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `900 ${ticker.length > 4 ? 78 : 100}px "Big Shoulders Display", Impact, sans-serif`;
    g.fillText(ticker, 128, 136);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }

  const companies = app.stocks.slice();
  const sectors = [...new Set(companies.map((s) => s.sector))];
  sectors.sort((a, b) => companies.filter((s) => s.sector === b).length - companies.filter((s) => s.sector === a).length);
  const blocks = companies.map((s, i) => {
    const side = new THREE.MeshLambertMaterial({ transparent: true }), top = new THREE.MeshLambertMaterial({ transparent: true });
    const mesh = new THREE.Mesh(box, [side, side, top, side, side, side]);
    mesh.castShadow = mesh.receiveShadow = true; city.add(mesh);
    // opening layout: a tight 8-wide grid
    const a = new THREE.Vector3((i % 8 - 3.5) * 2.2, 0, (Math.floor(i / 8) - 2) * 2.2);
    // sector layout: one district per sector, four districts to a row
    const k = sectors.indexOf(s.sector), members = companies.filter((x) => x.sector === s.sector), j = members.indexOf(s);
    const b = new THREE.Vector3((k % 4 - 1.5) * 7.4 + (j % 3 - 1) * 1.9, 0, (Math.floor(k / 4) - 1) * 7.6 + (Math.floor(j / 3) - 1) * 1.9);
    const block = { s, mesh, side, top, a, b, h: 1, color: "" };
    mesh.userData = block;
    return block;
  });
  function paint(bl) {
    const p = app.priceText[bl.s.ticker];
    const color = p ? (p.up ? COLORS.up : COLORS.down) : COLORS.idle;
    if (color === bl.color) return;
    bl.color = color; bl.side.color.set(color); bl.side.color.offsetHSL(0, 0, -0.04);
    if (bl.top.map) bl.top.map.dispose();
    bl.top.map = label(bl.s.ticker, color); bl.top.needsUpdate = true;
  }
  blocks.forEach(paint);
  if (document.fonts) document.fonts.load('900 100px "Big Shoulders Display"').then(() => blocks.forEach((b) => { b.color = ""; paint(b); })).catch(() => {});

  // sector names standing in front of each district
  const names = sectors.map((n, k) => {
    const c = document.createElement("canvas"); c.width = 512; c.height = 96;
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = '700 62px "Big Shoulders Display", Impact, sans-serif'; g.fillText(n, 256, 52);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set((k % 4 - 1.5) * 7.4, 0.05, (Math.floor(k / 4) - 1) * 7.6 + 3.6); city.add(m);
    return m;
  });

  /* ---------- scroll + pointer ---------- */
  let w = 0, h = 0, progress = 0, shown = 0, spin = 0, drag = null, hover = null, picked = null;
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(9, 9), tip = $("tip3d");
  function resize() {
    w = stage.clientWidth; h = stage.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    ring.style.setProperty("--r", (w < 520 ? 215 : 300) + "px");
  }
  function readScroll() {
    const r = story.getBoundingClientRect(), span = r.height - stage.clientHeight;
    progress = span > 0 ? clamp((66 - r.top) / span) : 0;
  }
  addEventListener("scroll", readScroll, { passive: true });

  function pick(e) {
    const r = canvas.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = shown < 0.75 ? ray.intersectObjects(blocks.map((b) => b.mesh))[0] : null;
    return hit ? hit.object.userData : null;
  }
  canvas.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, spin, moved: false }; });
  canvas.addEventListener("pointermove", (e) => {
    if (drag && Math.abs(e.clientX - drag.x) > 5) { drag.moved = true; spin = drag.spin + (e.clientX - drag.x) * 0.006; }
    hover = pick(e);
    canvas.style.cursor = hover ? "pointer" : "grab";
    tip.hidden = !hover;
    if (hover) { const r = stage.getBoundingClientRect(); tip.textContent = hover.s.name; tip.style.left = Math.min(e.clientX - r.left + 14, w - 180) + "px"; tip.style.top = e.clientY - r.top + 14 + "px"; }
  });
  canvas.addEventListener("pointerup", (e) => { if (drag && !drag.moved) { const b = pick(e); if (b) choose(b); } drag = null; });
  canvas.addEventListener("pointerleave", () => { drag = null; hover = null; tip.hidden = true; });
  canvas.addEventListener("pointercancel", () => { drag = null; });

  const card = $("picked");
  function fillCard() {
    if (!picked) return;
    const s = picked.s, p = app.priceText[s.ticker];
    card.innerHTML = `<button class="x" aria-label="Close">×</button><h3></h3><p class="nm"></p><p>${p ? `<strong>${p.price}</strong> <span class="${p.up ? "up" : "down"}">${p.line}</span>` : "Price loading…"}</p><button class="btn primary full">Analyze</button>`;
    card.querySelector("h3").textContent = s.ticker; card.querySelector(".nm").textContent = s.name + ", " + s.sector;
  }
  async function choose(b) {
    picked = b; card.hidden = false; fillCard();
    await app.loadCardQuote(b.s.ticker); paint(b); fillCard();
    if (picked === b && !app.priceText[b.s.ticker]) card.querySelector("p:not(.nm)").textContent = "Price unavailable right now.";
  }
  card.addEventListener("click", (e) => {
    if (e.target.closest(".x")) { card.hidden = true; picked = null; }
    else if (e.target.closest(".btn")) app.openStock(picked.s.ticker);
  });

  $("lightUp").onclick = async () => {
    const btn = $("lightUp"); btn.disabled = true;
    let got = 0, miss = 0;
    for (const b of blocks) {
      btn.textContent = "Loading " + (got + miss + 1) + " of " + blocks.length + "…";
      await app.loadCardQuote(b.s.ticker);
      if (app.priceText[b.s.ticker]) { got++; miss = 0; paint(b); } else miss++;
      if (miss >= 3) break; // service down or rate limited: stop asking
      await new Promise((r) => setTimeout(r, 250));
    }
    btn.disabled = false; btn.textContent = "Show today's moves";
    $("legend3d").textContent = got ? got + " companies loaded. Taller means a bigger move today. Green is up, red is down." : "Live prices are unavailable right now. Try again in a minute.";
  };

  // keyboard users: bring a tool card to the front by scrolling to the last chapter
  ring.addEventListener("focusin", (e) => {
    const i = [...ring.children].indexOf(e.target); if (i < 0 || !e.target.matches(":focus-visible")) return;
    const span = story.offsetHeight - stage.clientHeight;
    scrollTo({ top: story.offsetTop + span * (0.68 + (i / 5) * 0.3) });
  });

  /* ---------- animation ---------- */
  const chapters = [stage.querySelector(".c1"), stage.querySelector(".c2"), stage.querySelector(".c3")];
  const giant = stage.querySelector(".giant"), rail = $("railFill");
  function show(el, o) { el.style.opacity = o.toFixed(3); el.style.visibility = o < 0.02 ? "hidden" : "visible"; el.style.transform = `translateY(${((1 - o) * 40).toFixed(1)}px)`; }
  const clock = new THREE.Clock();
  function frame() {
    requestAnimationFrame(frame);
    if (!stage.offsetParent || document.hidden) return;
    if (stage.clientWidth !== w || stage.clientHeight !== h) { resize(); readScroll(); }
    const time = clock.getElapsedTime();
    shown += (progress - shown) * 0.1;
    const toMap = ease(clamp((shown - 0.12) / 0.28)), toRing = ease(clamp((shown - 0.58) / 0.16));
    const narrow = clamp(1.5 - w / h, 0, 1.1); // portrait screens need the camera further back
    blocks.forEach((bl, i) => {
      const p = app.priceText[bl.s.ticker];
      // before the map: a decorative wave. On the map: flat, or today's move once loaded.
      const wave = 1.4 + Math.sin(time * 1.3 + bl.a.x * 0.45 + bl.a.z * 0.6) * 0.9;
      const data = p ? 0.6 + Math.min(Math.abs(p.percent), 8) * 0.8 : 1;
      bl.h += (mix(wave, data, toMap) - bl.h) * 0.15;
      // on the tool wheel the city settles into one tidy, faded skyline behind the cards
      const sky = { x: (i / (blocks.length - 1) - 0.5) * 64, z: -26 };
      bl.mesh.position.lerpVectors(bl.a, bl.b, toMap);
      bl.mesh.position.x = mix(bl.mesh.position.x, sky.x, toRing); bl.mesh.position.z = mix(bl.mesh.position.z, sky.z, toRing);
      bl.mesh.position.y = (Math.sin(Math.PI * toMap) * (2 + (i % 5)) + (bl === hover || bl === picked ? 0.8 : 0)) * (1 - toRing);
      bl.mesh.scale.y = mix(bl.h, 2 + ((i * 7) % 5) * 0.9, toRing);
      bl.side.opacity = bl.top.opacity = 1 - toRing * 0.7;
      paint(bl);
    });
    names.forEach((n) => { n.material.opacity = clamp((toMap - 0.7) / 0.3) * (1 - toRing); });
    city.rotation.y = (mix(-0.55 + Math.sin(time * 0.15) * 0.12, 0, toMap) + spin * toMap) * (1 - toRing);
    const camY = mix(mix(15, 27 + narrow * 30, toMap), 26, toRing), camZ = mix(mix(27 + narrow * 22, 25 + narrow * 34, toMap), 46, toRing);
    camera.position.set(0, camY, camZ);
    camera.lookAt(mix(w > 850 ? -5 : 0, w > 850 ? -3 : 0, toMap) * (1 - toRing), mix(mix(3.5, 0, toMap), 6, toRing), 0);
    renderer.render(scene, camera);

    show(chapters[0], 1 - clamp((shown - 0.08) / 0.1));
    show(chapters[1], clamp((shown - 0.3) / 0.08) * (1 - clamp((shown - 0.56) / 0.07)));
    show(chapters[2], clamp((shown - 0.64) / 0.08));
    giant.style.transform = `translateY(${(-shown * 140).toFixed(1)}%)`; giant.style.opacity = 1 - clamp(shown / 0.25);
    ring.style.transform = `translateZ(${-(w < 520 ? 215 : 300)}px) rotateY(${(-clamp((shown - 0.68) / 0.3) * 300).toFixed(1)}deg)`;
    rail.style.height = (shown * 100).toFixed(1) + "%";
    if (!card.hidden && shown > 0.6) { card.hidden = true; picked = null; }
  }
  resize(); readScroll(); shown = progress; frame();
})();
