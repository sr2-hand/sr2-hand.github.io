// The trial viewer of the home page: per morphology of the hand's trials on one controller one trial's bench film, closed-loop
// simulations of the same plan under three contact models drawn from the MuJoCo model with the hand's measured pose over
// them, the sphere's turn, and every morphology's measured against predicted score (data/trials.json,
// data/trials/<id>.json and .bin, videos/trials/<id>.mp4).
import { THREE, loadAssets, createViewer, buildHand, buildPost, ghostMaterial } from "./mjscene.js";

const NS = "http://www.w3.org/2000/svg";
const PURPLE = "#6d28d9", AMBER = 0xf59e0b;
function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
function text(s, x, y, attrs, parent) { const e = el("text", { x, y, "font-size": 14, ...attrs }, parent); e.textContent = s; return e; }
const fmt = (x) => x.toFixed(2);
const NAME = { point: "point contact", condim4: "condim4", pads: "sphere pads" };

export async function initTrials(E) {
  const { video, canvas, chart, scatter } = E;
  const [A, index] = await Promise.all([loadAssets(), fetch("data/trials.json").then(r => r.json())]);
  let trial = null, frames = null, playing = true, camMode = true, camZ0 = 0, tgtZ0 = 0, playhead = null;
  let model = [...E.model].find(r => r.checked)?.value || "pads";

  // ------------------------------------------------------------------ the scene
  const V = createViewer(canvas);
  const { camera, controls } = V;
  controls.addEventListener("start", () => { camMode = false; });
  const hands = {
    sim: buildHand(A, { axes: [0xff3b30, 0x3b82f6] }),
    hand: buildHand(A, { ghost: { links: ghostMaterial(AMBER, 0.36), object: ghostMaterial(AMBER, 0.5) },
                         skip: (b) => b.name === "palm_pose" || b.name.endsWith("_mount"), axes: [0xffb4a8, 0xa8c8ff] }),
  };
  for (const h of Object.values(hands)) V.scene.add(h.root);
  const table = buildPost(A);
  V.scene.add(table);

  function cameraView() {
    const c = trial.camera, R = c.R_PC;              // columns: the camera's x (right), y (down), z (ahead) in P
    const x = new THREE.Vector3(R[0], R[3], R[6]), y = new THREE.Vector3(R[1], R[4], R[7]), z = new THREE.Vector3(R[2], R[5], R[8]);
    const p = new THREE.Vector3(...c.t_PC_mm).multiplyScalar(1e-3);
    camera.position.copy(p);
    camera.up.copy(y.clone().negate());
    camera.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y.clone().negate(), z.clone().negate()));
    camera.fov = 2 * Math.atan(c.h / 2 / c.fy) * 180 / Math.PI;
    camera.aspect = c.w / c.h;
    const [x0, y0, x1, y1] = c.crop;
    camera.setViewOffset(c.w, c.h, x0 - (c.cx - (c.w - 1) / 2), y0 - (c.cy - (c.h - 1) / 2), x1 - x0, y1 - y0);
    camera.updateProjectionMatrix();
    const o = hands.sim.object.position;
    controls.target.copy(p.clone().add(z.clone().multiplyScalar(z.dot(o.clone().sub(p)))));
    controls.update();
    camZ0 = camera.position.z; tgtZ0 = controls.target.z; camMode = true;
    V.dirty = true;
  }

  // ------------------------------------------------------------------ the states at a time
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qOff = new THREE.Quaternion();
  function pose(h, off, n, t, extra) {
    const f = trial.frames, F = f.hz * Math.max(0, t), i0 = Math.min(n - 1, Math.floor(F)), i1 = Math.min(n - 1, i0 + 1);
    const w = i1 > i0 ? F - i0 : 0, a = (off + i0) * 16, b = (off + i1) * 16, v = (k) => frames[a + k] * (1 - w) + frames[b + k] * w;
    h.object.position.set(v(0) * f.scale_pos, v(1) * f.scale_pos, v(2) * f.scale_pos);
    qa.set(frames[a + 4], frames[a + 5], frames[a + 6], frames[a + 3]).normalize();
    qb.set(frames[b + 4], frames[b + 5], frames[b + 6], frames[b + 3]).normalize();
    h.object.quaternion.slerpQuaternions(qa, qb, w);
    if (extra) h.object.quaternion.multiply(extra);
    h.pivots.forEach((p, j) => p.pv.quaternion.setFromAxisAngle(p.axis, v(7 + j) * f.scale_q));
  }
  function poseAt(t) {
    if (!frames) return;
    const f = trial.frames, k = Math.max(0, Math.min(trial.drop_mm.length - 1, Math.round(t * f.hz)));
    pose(hands.sim, trial.models.indexOf(model) * f.n_sim, f.n_sim, t, null);
    pose(hands.hand, trial.models.length * f.n_sim, f.n_hand, t, qOff);
    const drop = 1e-3 * trial.drop_mm[k];                 // the arm's rise since t = 0 moves the table and camera in P
    table.position.set(trial.post[0], trial.post[1], trial.post[2] + drop);
    V.floor.position.z = trial.post[2] + drop - 0.004;
    if (camMode) { camera.position.z = camZ0 + drop; controls.target.z = tgtZ0 + drop; }
  }

  // ------------------------------------------------------------------ the chart
  const CH = { w: 760, h: 230, l: 54, r: 12, t: 26, b: 40, ymin: -10, ymax: 100 };
  function drawChart() {
    chart.innerHTML = "";
    CH.w = Math.round(Math.max(400, Math.min(900, chart.clientWidth || 760)));   // text stays legible on a phone
    CH.t = CH.w < 600 ? 44 : 26; CH.h = CH.w < 600 ? 248 : 230;
    chart.setAttribute("viewBox", `0 0 ${CH.w} ${CH.h}`);
    const tr = trial.trace, T = trial.t_end;
    const X = (t) => CH.l + (t / T) * (CH.w - CH.l - CH.r);
    const Y = (v) => CH.t + (1 - (v - CH.ymin) / (CH.ymax - CH.ymin)) * (CH.h - CH.t - CH.b);
    el("rect", { x: X(2), y: CH.t, width: X(T) - X(2), height: CH.h - CH.t - CH.b, fill: "#f2f2f2" }, chart);
    for (let v = 0; v <= 90; v += 30) {
      el("line", { x1: CH.l, x2: CH.w - CH.r, y1: Y(v), y2: Y(v), stroke: "#ddd" }, chart);
      text(v, CH.l - 6, Y(v) + 5, { "text-anchor": "end" }, chart);
    }
    for (let t = 0; t <= T + 1e-9; t += 1) text(t, X(t), CH.h - CH.b + 17, { "text-anchor": "middle" }, chart);
    el("line", { x1: CH.l, x2: CH.w - CH.r, y1: CH.h - CH.b, y2: CH.h - CH.b, stroke: "#000" }, chart);
    el("line", { x1: CH.l, x2: CH.l, y1: CH.t, y2: CH.h - CH.b, stroke: "#000" }, chart);
    text("Time (s)", (CH.l + CH.w) / 2, CH.h - 5, { "text-anchor": "middle" }, chart);
    text("Turn (deg)", 14, CH.t + (CH.h - CH.t - CH.b) / 2, { "text-anchor": "middle",
         transform: `rotate(-90 14 ${CH.t + (CH.h - CH.t - CH.b) / 2})` }, chart);
    const path = (ys, attrs) => {
      let d = "", pen = false;
      tr.t.forEach((t, k) => { const v = ys[k]; if (v === null) { pen = false; return; }
        d += (pen ? "L" : "M") + X(t).toFixed(1) + " " + Y(Math.max(CH.ymin, Math.min(CH.ymax, v))).toFixed(1); pen = true; });
      el("path", { d, fill: "none", ...attrs }, chart);
    };
    tr.hands.forEach((h, k) => { if (k !== tr.shown) path(h.turn, { stroke: "#bbb", "stroke-width": 1.2 }); });
    path(tr.cmd, { stroke: "#777", "stroke-width": 1.5, "stroke-dasharray": "6 4" });
    path(tr.sim[model], { stroke: PURPLE, "stroke-width": 2.2 });
    path(tr.hands[tr.shown].turn, { stroke: "#000", "stroke-width": 2.2 });
    const lg = [["Commanded", "#777", "6 4"], ["This trial", "#000", ""], ["Other trials", "#bbb", ""],
                [`Simulated run, ${NAME[model]}`, PURPLE, ""]];
    const x0 = CH.w < 700 ? 8 : CH.l + 12;
    let lx = x0, ly = 16;
    for (const [s, c, dash] of lg) {
      if (s === "Other trials" && tr.hands.length < 2) continue;
      const label = text(s, lx + 30, ly + 5, {}, chart), w = 30 + label.getComputedTextLength() + 20;
      if (lx > x0 && lx + w - 20 > CH.w - CH.r) { lx = x0; ly += 18; label.setAttribute("x", lx + 30); label.setAttribute("y", ly + 5); }
      el("line", { x1: lx, x2: lx + 24, y1: ly, y2: ly, stroke: c, "stroke-width": 2.2, "stroke-dasharray": dash }, chart);
      lx += w;
    }
    playhead = el("line", { x1: X(0), x2: X(0), y1: CH.t, y2: CH.h - CH.b, stroke: "#c00", "stroke-width": 1.2 }, chart);
    playhead.userData = { X };
  }

  // ------------------------------------------------------------------ the scatter of all morphologies
  function drawScatter() {
    scatter.innerHTML = "";
    const S = { n: 400, l: 50, r: 12, t: 12, b: 44, max: 0.85 };
    const X = (v) => S.l + (v / S.max) * (S.n - S.l - S.r), Y = (v) => S.t + (1 - v / S.max) * (S.n - S.t - S.b);
    for (let v = 0; v <= 0.8 + 1e-9; v += 0.2) {
      text(v.toFixed(1), X(v), S.n - S.b + 17, { "text-anchor": "middle" }, scatter);
      text(v.toFixed(1), S.l - 6, Y(v) + 5, { "text-anchor": "end" }, scatter);
    }
    el("rect", { x: S.l, y: S.t, width: S.n - S.l - S.r, height: S.n - S.t - S.b, fill: "none", stroke: "#000" }, scatter);
    el("line", { x1: X(0), y1: Y(0), x2: X(S.max), y2: Y(S.max), stroke: "#999", "stroke-dasharray": "4 4" }, scatter);
    text(`Predicted, ${NAME[model]}`, (S.l + S.n) / 2, S.n - 8, { "text-anchor": "middle" }, scatter);
    text("Measured on the hand", 14, (S.t + S.n - S.b) / 2, { "text-anchor": "middle",
         transform: `rotate(-90 14 ${(S.t + S.n - S.b) / 2})` }, scatter);
    const order = [...index.plans].sort((a, b) => (trial && a.id === trial.id) - (trial && b.id === trial.id));
    for (const p of order) {
      const sel = trial && p.id === trial.id, r = sel ? 7 : 4.5, x = X(p.pred[model]), y = Y(p.hand_mean);
      const attrs = { fill: sel ? PURPLE : (p.lost ? "#fff" : "#000"), stroke: sel ? PURPLE : "#000", "stroke-width": 1.3,
                      cursor: "pointer" };
      const c = p.d_mm > 50 ? el("rect", { x: x - r * 0.9, y: y - r * 0.9, width: 1.8 * r, height: 1.8 * r, ...attrs }, scatter)
                            : el("circle", { cx: x, cy: y, r, ...attrs }, scatter);
      el("title", {}, c).textContent = `${p.d_mm} mm sphere, morphology (${p.xy[0]}, ${p.xy[1]}) mm: hand ` +
        `${p.hand_mean.toFixed(2)} over ${p.n} trial${p.n === 1 ? "" : "s"}, ${NAME[model]} ${p.pred[model].toFixed(2)}`;
      c.addEventListener("click", () => select(p.id));
    }
    const ord = (k) => k === 1 ? "first" : k + (k % 10 === 2 && k !== 12 ? "nd" : k % 10 === 3 && k !== 13 ? "rd" : "th");
    const st = (d) => { const s = index.sizes[d], m = s.models[model];
      return `at ${d}&nbsp;mm, over ${s.morphologies} morphologies, the rank correlation was ${m.rho.toFixed(2)} and the ` +
        `MAE ${m.mae.toFixed(2)}; ` + (m.best_rank === 1 ? "the first choice was the best tested morphology" :
        `the first choice lost ${m.R1.toFixed(2)} and the best tested morphology ranked ${ord(m.best_rank)}`); };
    if (E.fit) E.fit.innerHTML = `${NAME[model][0].toUpperCase() + NAME[model].slice(1)}: ${st("40")}; ${st("67")}.`;
  }

  // ------------------------------------------------------------------ selection and the clock
  async function select(id) {
    E.pick.value = id;
    const [rec, bin] = await Promise.all([fetch(`data/trials/${id}.json`).then(r => r.json()),
                                          fetch(`data/trials/${id}.bin`).then(r => r.arrayBuffer())]);
    trial = rec; frames = new Int16Array(bin);
    for (const h of Object.values(hands)) {
      for (const [name, p] of Object.entries(trial.mounts)) h.mounts[name].position.set(...p);
      for (const [d, g] of Object.entries(h.sizes)) g.visible = Math.abs(Number(d) - trial.d_mm) < 1;
    }
    poseAt(0);
    cameraView();
    show();
    video.src = trial.video;
    video.playbackRate = parseFloat(E.speed.value);
    if (playing && onScreen) video.play().catch(() => {});
  }

  function show() {
    const s = trial, run = s.sims[model];
    qOff.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.hand_twist_offset_rad[model]);
    poseAt(trial.video_t0 + video.currentTime);
    V.dirty = true;
    drawChart(); drawScatter();
    const runs = (m) => s.sims[m].runs.map(r => r.held ? fmt(r.score) : "0 (drop)").join(", ");
    const ended = s.trial.ended !== "end of schedule" ? ` It ended on the ${s.trial.ended}.` : "";
    E.scores.innerHTML = `${s.d_mm} mm sphere, morphology (${s.xy[0]}, ${s.xy[1]}) mm. This trial scored
      <b>${fmt(s.trial.score)}</b>; the morphology's ${s.n} trial${s.n > 1 ? "s" : ""} averaged ${fmt(s.hand_mean)}.${ended}
      Predicted: point contact ${fmt(s.pred.point)} (${runs("point")}), condim4 ${fmt(s.pred.condim4)}
      (${runs("condim4")}) and sphere pads ${fmt(s.pred.pads)} (${runs("pads")}), each the mean of three seeds. The run
      drawn is ${NAME[model]} at seed ${run.seed}, ${run.held ? fmt(run.score) : "a drop"}.`;
  }

  V.tick = () => {
    if (!trial) return false;
    const t = trial.video_t0 + video.currentTime;
    poseAt(t);
    if (playhead) { const x = playhead.userData.X(Math.max(0, Math.min(trial.t_end, t))); playhead.setAttribute("x1", x); playhead.setAttribute("x2", x); }
    E.tlabel.textContent = `t = ${t.toFixed(2)} s`;
    if (video.duration) E.time.value = Math.round(1000 * video.currentTime / video.duration);
    return true;
  };

  // the film plays while the viewer is on the screen
  let onScreen = false;
  new IntersectionObserver((es) => {
    onScreen = es[0].isIntersecting;
    if (onScreen && playing) video.play().catch(() => {}); else video.pause();
  }).observe(canvas);
  E.play.addEventListener("click", () => {
    playing = !playing; E.play.textContent = playing ? "Pause" : "Play";
    if (playing) video.play().catch(() => {}); else video.pause();
  });
  E.speed.addEventListener("change", () => { video.playbackRate = parseFloat(E.speed.value); });
  E.time.addEventListener("input", () => { if (video.duration) video.currentTime = video.duration * E.time.value / 1000; });
  E.camview.addEventListener("click", () => { if (trial) cameraView(); });
  E.ghost.addEventListener("change", () => { hands.hand.root.visible = E.ghost.checked; V.dirty = true; });
  E.pick.addEventListener("change", () => select(E.pick.value));
  for (const r of E.model) r.addEventListener("change", () => { if (r.checked) { model = r.value; if (trial) show(); } });
  let lastW = 0;
  window.addEventListener("resize", () => { const w = chart.clientWidth; if (trial && Math.abs(w - lastW) > 20) { lastW = w; drawChart(); } });

  for (const d of [40, 67]) {
    const og = document.createElement("optgroup");
    og.label = `${d} mm sphere`;
    const ps = index.plans.filter(p => Math.abs(p.d_mm - d) < 1).sort((a, b) => a.xy[0] - b.xy[0] || a.xy[1] - b.xy[1]);
    for (const p of ps) {
      const o = document.createElement("option");
      o.value = p.id;
      o.textContent = `(${p.xy[0]}, ${p.xy[1]}) mm: hand ${fmt(p.hand_mean)} over ${p.n} trial${p.n === 1 ? "" : "s"}`;
      og.appendChild(o);
    }
    if (ps.length) E.pick.appendChild(og);
  }
  const want = location.hash.slice(1);
  await select(index.plans.some(p => p.id === want) ? want : index.default);
  return { select, index };
}
