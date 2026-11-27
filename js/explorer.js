// The layout landscapes of the home page: the predicted twist score of every layout at 40 and 67 mm, the hand's
// measured scores, the MuJoCo model of the hand at the chosen layout in each sphere's best grasp, and the palm radius
// against the sphere's size (data/landscape.json and data/trials.json).
import { THREE, loadAssets, createViewer, buildHand, buildPost, setMounts, setJoints, showSize, gantryPlates, quat }
  from "./mjscene.js";

const NS = "http://www.w3.org/2000/svg";
const PURPLE = "#6d28d9", C40 = "#0f8a8a", C67 = "#6d28d9";
function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
function text(s, x, y, attrs, parent) { const e = el("text", { x, y, "font-size": 14, ...attrs }, parent); e.textContent = s; return e; }
// a label set in runs: [string, "i" for italic, "sub" for a subscript, which dy lowers and the next run raises again]
function runs(parts, x, y, attrs, parent) {
  const e = el("text", { x, y, "font-size": 14, ...attrs }, parent);
  let down = 0;
  for (const [s, kind] of parts) {
    const t = el("tspan", {}, e);
    if (kind === "i") t.setAttribute("font-style", "italic");
    if (kind === "sub") { t.setAttribute("font-size", "10"); t.setAttribute("dy", 4); down = 4; }
    else if (down) { t.setAttribute("dy", -down); down = 0; }
    t.textContent = s;
  }
  return e;
}

// a sequential scale from pale yellow to dark blue (YlGnBu stops)
const STOPS = [[255, 255, 217], [199, 233, 180], [65, 182, 196], [34, 94, 168], [8, 29, 88]];
const SMAX = 0.85;
export function colour(s) {
  const u = Math.max(0, Math.min(1, s / SMAX)) * (STOPS.length - 1), i = Math.min(STOPS.length - 2, Math.floor(u)), f = u - i;
  return `rgb(${STOPS[i].map((v, k) => Math.round(v + f * (STOPS[i + 1][k] - v))).join(",")})`;
}

const M = { n: 370, l: 46, r: 8, t: 26, b: 40, x0: 40, x1: 160, y0: 50, y1: 170 };
const MX = (x) => M.l + (x - M.x0 + 2.5) / (M.x1 - M.x0 + 5) * (M.n - M.l - M.r);
const MY = (y) => M.t + (1 - (y - M.y0 + 2.5) / (M.y1 - M.y0 + 5)) * (M.n - M.t - M.b);
const UX = (px) => M.x0 + 5 * Math.round(((px - M.l) / (M.n - M.l - M.r) * (M.x1 - M.x0 + 5) - 2.5) / 5);
const UY = (py) => M.y0 + 5 * Math.round(((1 - (py - M.t) / (M.n - M.t - M.b)) * (M.y1 - M.y0 + 5) - 2.5) / 5);
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const same = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];

export async function initExplorer(E) {
  const [L, idx, A] = await Promise.all([fetch("data/landscape.json").then(r => r.json()),
                                         fetch("data/trials.json").then(r => r.json()), loadAssets()]);
  const tested = {};
  for (const p of idx.plans) (tested[[p.d_mm, ...p.xy].join(",")] ||= []).push(p);
  const find = (d, xy) => L.sizes[d].layouts.find(q => same(q.xy, xy));
  let sel = null, SRC = "sim";

  // ------------------------------------------------------------------ the MuJoCo model at a layout, per sphere
  const restQuat = quat(A.model.bodies.find(b => b.name === "screwdriver_medium").quat);
  const views = {};
  function sizeView(d, canvas, label) {
    const v = createViewer(canvas);
    const h = buildHand(A);
    showSize(h, d);
    h.object.quaternion.copy(restQuat);
    const post = buildPost(A), pfc = A.model.objects[d].post_from_centre;
    v.scene.add(h.root, post, gantryPlates(L.gantry_mm));
    const zs = L.sizes[d].layouts.filter(e => e.c).map(e => e.c[2] / 1e3).sort((a, b) => a - b);
    const zMid = zs[Math.floor(zs.length / 2)];
    const S = { xy: [100, 110], q: new Array(9).fill(0), c: [0, 0, zMid] };
    let anim = null;
    const apply = () => {
      setMounts(h, S.xy);
      setJoints(h, S.q);
      h.object.position.set(...S.c);
      post.position.set(S.c[0] + pfc[0], S.c[1] + pfc[1], S.c[2] + pfc[2]);
      v.floor.position.z = S.c[2] + pfc[2] - 0.004;                      // the post stands on the floor
    };
    apply();
    v.tick = (now) => {
      if (!anim) return false;
      // a frame's timestamp can precede go()'s performance.now(), and a first selection has dur 0
      const u = anim.dur > 0 ? Math.max(0, Math.min(1, (now - anim.t0) / anim.dur)) : 1;
      const w = ease(u), f = anim.from, t = anim.to;
      S.xy = f.xy.map((x, k) => x + w * (t.xy[k] - x));
      S.q = f.q.map((x, k) => x + w * (t.q[k] - x));
      S.c = f.c.map((x, k) => x + w * (t.c[k] - x));
      apply();
      if (u >= 1) anim = null;
      return true;
    };
    // the camera looks between the thumb and the middle finger at the middle of the size's grasps, from about the
    // palm's height, far enough out to show the palm, the fingers and the post
    v.controls.target.set(0.005, 0, zMid + 0.005);
    v.camera.position.set(0.005 - 0.19, -0.37, zMid + 0.075);
    v.controls.update();
    const go = (xy, e) => {
      const to = e && e.q ? { xy, q: e.q.map(x => x * Math.PI / 180), c: e.c.map(x => x / 1e3) }
                          : { xy, q: new Array(9).fill(0), c: [xy[1] * xy[1] / (8 * xy[0]) / 1e3, 0, zMid] };
      anim = { t0: performance.now(), dur: anim || S.q.some(x => x) ? 650 : 0, from: { xy: [...S.xy], q: [...S.q], c: [...S.c] }, to };
      label.textContent = `${d} mm sphere` + (e && e.s !== null ? `: predicted ${e.s.toFixed(2)}` :
        e && e.q ? ": no grasp keeps the fingers 10 mm apart; one of its 16 grasps is drawn" :
        e ? ": no grasp" : ": outside this size's simulated layouts");
    };
    views[d] = { v, go };
  }
  sizeView("40", E.view40, E.label40);
  sizeView("67", E.view67, E.label67);
  // turning one view turns the other the same way about its own sphere
  let syncing = false;
  for (const [a, b] of [["40", "67"], ["67", "40"]]) {
    views[a].v.controls.addEventListener("change", () => {
      if (syncing) return;
      syncing = true;
      const A_ = views[a].v, B_ = views[b].v;
      B_.camera.position.copy(A_.camera.position.clone().sub(A_.controls.target).add(B_.controls.target));
      B_.controls.update();
      syncing = false;
    });
  }

  // ------------------------------------------------------------------ the maps
  function drawMap(svg, size) {
    svg.innerHTML = "";
    const S = L.sizes[size], cw = MX(45) - MX(40);
    text(`${size} mm sphere: ${S.feasible} of ${S.n} layouts with a grasp`, M.l, 17, { "font-size": 15 }, svg);
    let best = null;
    for (const e of S.layouts) {
      const r = el("rect", { x: MX(e.xy[0]) - cw / 2, y: MY(e.xy[1]) - cw / 2, width: cw + 0.3, height: cw + 0.3,
        fill: e.s === null ? "#e4e4e4" : colour(e.s) }, svg);
      el("title", {}, r).textContent = `(${e.xy[0]}, ${e.xy[1]}) mm: ` +
        (e.s === null ? "no grasp keeps the fingers 10 mm apart" : `predicted ${e.s.toFixed(2)}`);
      if (e.s !== null && (!best || e.s > best.s)) best = e;
    }
    el("rect", { x: M.l, y: M.t, width: M.n - M.l - M.r, height: M.n - M.t - M.b, fill: "none", stroke: "#000" }, svg);
    for (let v = 50; v <= 150; v += 50) text(v, MX(v), M.n - M.b + 17, { "text-anchor": "middle" }, svg);
    for (let v = 50; v <= 150; v += 50) text(v, M.l - 6, MY(v) + 5, { "text-anchor": "end" }, svg);
    runs([["Thumb to index–middle line, "], ["s", "i"], ["1", "sub"], [" (mm)"]], (M.l + M.n) / 2, M.n - 6,
      { "text-anchor": "middle" }, svg);
    const ym = (M.t + M.n - M.b) / 2;
    runs([["Index–middle spacing, "], ["s", "i"], ["2", "sub"], [" (mm)"]], 13, ym,
      { "text-anchor": "middle", transform: `rotate(-90 13 ${ym})` }, svg);
    const hp = L.scale.hand.points[size] || [], at1 = new Set(hp.map(p => p[0] + "," + p[1]));
    for (const e of L.tested) {                       // layouts the hand ran at 2.5 N only
      if (Math.abs(e.d_mm - Number(size)) > 1 || at1.has(e.xy.join(","))) continue;
      el("circle", { cx: MX(e.xy[0]), cy: MY(e.xy[1]), r: cw * 0.16, fill: "#000", "pointer-events": "none" }, svg);
    }
    for (const p of hp) el("circle", { cx: MX(p[0]), cy: MY(p[1]), r: cw * 0.36, fill: colour(p[3]), stroke: "#000",
      "stroke-width": 1.4, "pointer-events": "none" }, svg);
    if (best) text("★", MX(best.xy[0]), MY(best.xy[1]) + 6, { "text-anchor": "middle", "font-size": 19, fill: "#ffd400",
      stroke: "#000", "stroke-width": 0.9, "pointer-events": "none" }, svg);
    if (sel) el("rect", { x: MX(sel[0]) - cw / 2 - 1, y: MY(sel[1]) - cw / 2 - 1, width: cw + 2, height: cw + 2,
      fill: "none", stroke: PURPLE, "stroke-width": 2.5, "pointer-events": "none" }, svg);
  }
  // a click picks a layout; with a mouse, dragging across the map moves the hand through the layouts it passes
  for (const [size, svg] of [["40", E.map40], ["67", E.map67]]) {
    let dragging = false;
    const pick = (ev) => {
      const p = svg.createSVGPoint();
      p.x = ev.clientX; p.y = ev.clientY;
      const q = p.matrixTransform(svg.getScreenCTM().inverse()), xy = [UX(q.x), UY(q.y)];
      if (!same(xy, sel) && find(size, xy)) select(xy);
    };
    svg.addEventListener("pointerdown", (ev) => {
      if (ev.pointerType === "mouse") { dragging = true; svg.setPointerCapture(ev.pointerId); }
      pick(ev);
    });
    svg.addEventListener("pointermove", (ev) => { if (dragging) pick(ev); });
    for (const t of ["pointerup", "pointercancel"]) svg.addEventListener(t, () => { dragging = false; });
  }

  function drawLegend() {
    const g = E.legend;
    g.innerHTML = "";
    const x0 = 170, w = 250;
    for (let i = 0; i < 60; i++) el("rect", { x: x0 + i * w / 60, y: 4, width: w / 60 + 0.5, height: 12,
      fill: colour(SMAX * (i + 0.5) / 60) }, g);
    el("rect", { x: x0, y: 4, width: w, height: 12, fill: "none", stroke: "#000" }, g);
    for (const v of [0, 0.2, 0.4, 0.6, 0.8]) text(v.toFixed(1), x0 + w * v / SMAX, 31, { "text-anchor": "middle", "font-size": 13 }, g);
    text("Tracking score", x0 - 8, 15, { "text-anchor": "end" }, g);
    el("rect", { x: x0 + w + 18, y: 4, width: 12, height: 12, fill: "#e4e4e4", stroke: "#000" }, g);
    text("No grasp", x0 + w + 36, 15, {}, g);
  }

  // ------------------------------------------------------------------ the palm radius against the sphere's size
  function drawScale() {
    const g = E.scale;
    g.innerHTML = "";
    const P = { l: 56, r: 14, t: 30, b: 44, w: 760, h: 300, x0: 35, x1: 100, y0: 0, y1: 0.85 };
    const X = (v) => P.l + (v - P.x0) / (P.x1 - P.x0) * (P.w - P.l - P.r), Y = (v) => P.t + (1 - (v - P.y0) / (P.y1 - P.y0)) * (P.h - P.t - P.b);
    el("rect", { x: P.l, y: P.t, width: P.w - P.l - P.r, height: P.h - P.t - P.b, fill: "none", stroke: "#000" }, g);
    for (let v = 40; v <= 100; v += 10) text(v, X(v), P.h - P.b + 17, { "text-anchor": "middle" }, g);
    for (let v = 0; v <= 0.8 + 1e-9; v += 0.2) text(v.toFixed(1), P.l - 6, Y(v) + 5, { "text-anchor": "end" }, g);
    text("Palm radius (mm)", (P.l + P.w) / 2, P.h - 6, { "text-anchor": "middle" }, g);
    const ym = (P.t + P.h - P.b) / 2;
    text(SRC === "sim" ? "Predicted score" : "Measured score", 14, ym, { "text-anchor": "middle", transform: `rotate(-90 14 ${ym})` }, g);
    const sc = L.scale, H = sc.hand;
    const bandR = (k) => SRC === "sim" ? sc.band.R_mm[k] : H.band.hand["R" + k];
    const vline = (x, attrs) => el("line", { x1: X(x), x2: X(x), y1: P.t, y2: P.h - P.b, ...attrs }, g);
    for (const [k, c] of [["40", C40], ["67", C67]]) {
      let pts;
      if (SRC === "sim") pts = L.sizes[k].layouts.filter(e => e.R !== undefined && e.s !== null);
      else {
        const best = Math.max(...H.points[k].map(p => p[3]));
        pts = H.points[k].map(p => ({ xy: [p[0], p[1]], R: p[2], s: p[3], n: p[4], band: p[3] >= H.band.fraction * best }));
      }
      for (const e of pts) {
        const on = same(sel, e.xy), r0 = SRC === "sim" ? 3.2 : 4.8;
        const m = el("circle", { cx: X(e.R), cy: Y(e.s), r: on ? 6.5 : r0, fill: e.band ? c : "#fff",
          stroke: on ? "#000" : c, "stroke-width": on ? 2 : 1.2, "fill-opacity": e.band ? 0.8 : 1, cursor: "pointer" }, g);
        el("title", {}, m).textContent = `(${e.xy[0]}, ${e.xy[1]}) mm, ${k} mm sphere: palm radius ${e.R} mm, ` +
          (SRC === "sim" ? `predicted ${e.s.toFixed(2)}` : `measured ${e.s.toFixed(2)} over ${e.n} trial${e.n === 1 ? "" : "s"}`);
        m.addEventListener("click", () => select(e.xy));
      }
      vline(bandR(k), { stroke: c, "stroke-width": 2 });
    }
    const bdR = bandR("40") + (sc.r_mm["67"] - sc.r_mm["40"]);
    vline(bdR, { stroke: "#555", "stroke-width": 1.5, "stroke-dasharray": "6 4" });
    text(`40 mm sphere, band mean ${bandR("40").toFixed(1)} mm`, P.l + 8, P.t - 10, { fill: C40, "font-size": 14 }, g);
    text(`67 mm sphere, band mean ${bandR("67").toFixed(1)} mm`, P.l + 290, P.t - 10, { fill: C67, "font-size": 14 }, g);
    text(`Rule: ${bdR.toFixed(1)} mm`, P.w - P.r, P.t - 10, { fill: "#555", "font-size": 14, "text-anchor": "end" }, g);
  }

  function select(xy) {
    sel = xy;
    drawMap(E.map40, "40");
    drawMap(E.map67, "67");
    for (const d of ["40", "67"]) views[d].go(xy, find(d, xy));
    drawScale();
    const parts = [];
    for (const d of [40, 67]) {
      const T = tested[[d, ...xy].join(",")];
      if (T) parts.push(`With the ${d}&nbsp;mm sphere the hand ran ` + T.map(p => `<a href="#twists" data-plan="${p.id}">` +
        `${p.control}</a> (${p.hand_mean.toFixed(2)} over ${p.n} trial${p.n === 1 ? "" : "s"})`).join("; ") + ".");
    }
    E.info.innerHTML = `Layout (${xy[0]}, ${xy[1]}) mm. ` + (parts.length ? parts.join(" ") + " A link shows that plan's trial below."
                                                                       : "Not yet run on the hand.");
    for (const a of E.info.querySelectorAll("a[data-plan]")) a.addEventListener("click", (ev) => {
      ev.preventDefault();
      if (E.onPlan) E.onPlan(a.dataset.plan);
    });
  }

  for (const r of E.src) r.addEventListener("change", () => { SRC = r.value; drawScale(); });
  drawLegend();
  const b = L.sizes["40"].layouts.filter(e => e.s !== null).sort((p, q) => q.s - p.s)[0];
  select(b.xy);
  return { select, L, idx };
}
