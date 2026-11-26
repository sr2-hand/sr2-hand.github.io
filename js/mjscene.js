// The SR² Hand's MuJoCo model drawn with three.js in the look of MuJoCo's own viewer and model gallery: a gradient
// skybox, a checker floor with lines along the squares' edges, a headlight, and an overhead light that casts shadows.
// The model is data/model.json (the simulation scene's bodies, hinges and visual geoms, metres) with data/meshes.bin
// (its meshes, decimated), both written by scripts/docs/website_export.py in the hand repository.
import * as THREE from "three";
import { OrbitControls } from "./OrbitControls.js";

export { THREE };
const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
export const quat = (q) => new THREE.Quaternion(q[1], q[2], q[3], q[0]);     // MuJoCo's wxyz to three.js's xyzw

// MuJoCo's gallery: <texture type="skybox" builtin="gradient" rgb1=".3 .5 .7" rgb2="0 0 0"/> and
// <texture type="2d" builtin="checker" mark="edge" rgb1=".2 .3 .4" rgb2=".1 .2 .3" markrgb=".8 .8 .8"/>
const SKY_TOP = srgb(0.3, 0.5, 0.7), SKY_BOTTOM = srgb(0, 0, 0);
const FLOOR = { rgb1: [0.2, 0.3, 0.4], rgb2: [0.1, 0.2, 0.3], mark: [0.8, 0.8, 0.8], square: 0.05, size: 6 };

let ASSETS = null;
export function loadAssets() {
  if (!ASSETS) ASSETS = (async () => {
    const [model, bin] = await Promise.all([fetch("data/model.json").then(r => r.json()),
                                            fetch("data/meshes.bin").then(r => r.arrayBuffer())]);
    const meshes = {};
    for (const [name, e] of Object.entries(model.meshes)) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(bin, e.v[0], 3 * e.v[1]), 3));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, e.f[0], 3 * e.f[1]), 1));
      g.computeVertexNormals();
      meshes[name] = g;
    }
    return { model, meshes };
  })();
  return ASSETS;
}

function checkerTexture() {
  const n = 256, c = document.createElement("canvas");
  c.width = c.height = n;
  const x = c.getContext("2d"), css = (v) => `rgb(${v.map(u => Math.round(255 * u)).join(",")})`;
  x.fillStyle = css(FLOOR.rgb1); x.fillRect(0, 0, n, n);
  x.fillStyle = css(FLOOR.rgb2); x.fillRect(0, 0, n / 2, n / 2); x.fillRect(n / 2, n / 2, n / 2, n / 2);
  x.strokeStyle = css(FLOOR.mark); x.lineWidth = 1.5;
  x.beginPath();
  for (const v of [0.75, n / 2]) { x.moveTo(v, 0); x.lineTo(v, n); x.moveTo(0, v); x.lineTo(n, v); }
  x.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(FLOOR.size / (2 * FLOOR.square), FLOOR.size / (2 * FLOOR.square));
  t.anisotropy = 8;
  return t;
}

function skySphere() {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: { top: { value: SKY_TOP }, bottom: { value: SKY_BOTTOM } },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 bottom; varying vec3 vDir;
      void main() {
        gl_FragColor = vec4(mix(bottom, top, clamp(0.5 + 0.5 * vDir.z, 0.0, 1.0)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(4, 48, 24), m);
  s.renderOrder = -1;
  s.frustumCulled = false;
  return s;
}

// The viewers on a page share one clock; each renders when its view changed or its tick() says its scene moved, and
// only while it is on the screen.
const VIEWERS = new Set();
function loop(now) {
  for (const v of VIEWERS) {
    const moved = v.tick ? v.tick(now) : false;
    if (v.visible && (moved || v.dirty)) v.render();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

export function createViewer(canvas, { aspect = 4 / 3 } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(SKY_TOP.clone().multiplyScalar(0.5), 0.9, 3.2);      // the floor fades into the horizon
  const sky = skySphere();
  scene.add(sky);
  scene.add(new THREE.HemisphereLight(srgb(0.85, 0.9, 1.0), srgb(0.12, 0.15, 0.2), 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);                         // MuJoCo's overhead light
  key.position.set(0.35, -0.3, 1.1);
  key.target.position.set(0, 0, -0.1);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -0.32, right: 0.32, top: 0.32, bottom: -0.32, near: 0.2, far: 3 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.0008;
  scene.add(key, key.target);
  const camera = new THREE.PerspectiveCamera(38, aspect, 0.005, 10);
  camera.up.set(0, 0, 1);
  const head = new THREE.DirectionalLight(0xffffff, 0.9);                        // MuJoCo's headlight
  head.position.set(0, 0, 0);
  head.target.position.set(0, 0, -1);
  camera.add(head, head.target);
  scene.add(camera);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR.size, FLOOR.size),
    new THREE.MeshPhongMaterial({ map: checkerTexture(), specular: srgb(0.08, 0.08, 0.08), shininess: 12 }));
  floor.receiveShadow = true;
  scene.add(floor);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.minDistance = 0.08;
  controls.maxDistance = 1.5;
  const v = { renderer, scene, camera, controls, floor, sky, key, canvas, dirty: true, visible: true, tick: null };
  controls.addEventListener("change", () => { v.dirty = true; });
  v.resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w && h && canvas.width !== Math.round(w * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false);
      if (!camera.view || !camera.view.enabled) { camera.aspect = w / h; camera.updateProjectionMatrix(); }
    }
  };
  v.render = () => {
    v.resize();
    sky.position.copy(camera.position);
    renderer.render(scene, camera);
    v.dirty = false;
  };
  new IntersectionObserver((es) => { v.visible = es[0].isIntersecting; if (v.visible) v.dirty = true; }).observe(canvas);
  window.addEventListener("resize", () => { v.dirty = true; });
  VIEWERS.add(v);
  return v;
}

const MATS = new Map();
export function material(rgba) {
  const key = rgba.join(",");
  if (!MATS.has(key)) {
    const m = new THREE.MeshPhongMaterial({ color: srgb(rgba[0], rgba[1], rgba[2]), specular: srgb(0.3, 0.3, 0.3),
                                            shininess: 36 });
    if (rgba[3] < 0.99) {
      m.transparent = true;
      m.opacity = rgba[3] < 0.3 ? rgba[3] : Math.max(rgba[3], 0.75);
      m.depthWrite = false;
    }
    MATS.set(key, m);
  }
  return MATS.get(key);
}
export function ghostMaterial(hex, opacity) {
  return new THREE.MeshPhongMaterial({ color: hex, specular: 0x222222, shininess: 20, transparent: true, opacity,
                                       depthWrite: false });
}

const PRIMS = new Map();
function geomOf(g, meshes) {
  if (g.type === "mesh") return meshes[g.mesh];
  const key = g.type + g.size.join(",");
  if (!PRIMS.has(key)) {
    const s = g.size;
    let geo = null;
    if (g.type === "sphere") geo = new THREE.SphereGeometry(s[0], 48, 24);
    else if (g.type === "box") geo = new THREE.BoxGeometry(2 * s[0], 2 * s[1], 2 * s[2]);
    else if (g.type === "cylinder") { geo = new THREE.CylinderGeometry(s[0], s[0], 2 * s[1], 40); geo.rotateX(Math.PI / 2); }
    PRIMS.set(key, geo);
  }
  return PRIMS.get(key);
}

// The model's palm plate is drawn see-through: the hand's real palm is open between the gantries.
const PALM_RGBA = [0.18, 0.2, 0.24, 0.3];
function addGeoms(parent, geoms, A, ghost) {
  for (const g of geoms) {
    const geo = geomOf(g, A.meshes);
    if (!geo) continue;
    const rgba = g.name === "palm_plate" ? PALM_RGBA : g.rgba;
    const mesh = new THREE.Mesh(geo, ghost || material(rgba));
    mesh.position.set(...g.pos);
    mesh.quaternion.copy(quat(g.quat));
    mesh.castShadow = !ghost && rgba[3] > 0.99;
    mesh.receiveShadow = !ghost && rgba[3] > 0.99;
    parent.add(mesh);
  }
}

// The sphere's two axes across its stem (the object's x and z; the stem lies along its -y), 35 mm long, drawn over the
// sphere so that a turn about the stem shows.
function sphereAxes(colors) {
  const g = new THREE.Group();
  for (const [dir, col] of [[[1, 0, 0], colors[0]], [[0, 0, 1], colors[1]]]) {
    const geo = new THREE.CylinderGeometry(0.0009, 0.0009, 0.035, 8);
    geo.translate(0, 0.0175, 0);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, depthTest: false, transparent: true }));
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir));
    m.renderOrder = 10;
    g.add(m);
  }
  return g;
}

// One hand with its sphere: the palm frame P at the origin, the bodies' tree with a pivot per hinge in qpos order.
// ghost: {links, object} materials for a see-through copy; skip(body) leaves a body's geoms out; axes: two colours
// to mark the sphere's axes across its stem.
export function buildHand(A, { ghost = null, skip = () => false, axes = null } = {}) {
  const { model } = A;
  const root = new THREE.Group(), groups = {}, pivots = [], mounts = {};
  model.bodies.forEach((b, i) => {
    if (b.name === "world" || b.name === "screwdriver_medium" || b.name === "post") return;
    const grp = new THREE.Group();
    let inner = grp;
    if (b.name !== "palm_pose") { grp.position.set(...b.pos); grp.quaternion.copy(quat(b.quat)); }
    if (b.joint) {
      const pv = new THREE.Group();
      pv.position.set(...b.joint.pos);
      inner = new THREE.Group();
      inner.position.set(-b.joint.pos[0], -b.joint.pos[1], -b.joint.pos[2]);
      grp.add(pv);
      pv.add(inner);
      pivots.push({ pv, axis: new THREE.Vector3(...b.joint.axis) });
    }
    if (!skip(b)) addGeoms(inner, b.geoms, A, ghost ? ghost.links : null);
    groups[i] = inner;
    if (b.name.endsWith("_mount")) mounts[b.name] = grp;
    (b.name === "palm_pose" ? root : groups[b.parent]).add(grp);
  });
  const object = new THREE.Group(), sizes = {};
  for (const [d, o] of Object.entries(model.objects)) {
    const g = new THREE.Group();
    addGeoms(g, o.geoms, A, ghost ? ghost.object : null);
    sizes[d] = g;
    object.add(g);
  }
  if (axes) object.add(sphereAxes(axes));
  root.add(object);
  return { root, pivots, mounts, object, sizes };
}

export function buildPost(A) {
  const g = new THREE.Group();
  addGeoms(g, A.model.bodies.find(b => b.name === "post").geoms, A, null);
  return g;
}

// Layout (x, y) in mm: the thumb's mount at (-x/2, 0) and the pair's at (x/2, +-y/2) in the palm frame
// (hand_object_scale_kin.mounts in the hand repository).
export function setMounts(h, xy) {
  const a = xy[0] / 2e3, b = xy[1] / 2e3;
  h.mounts.thumb_mount.position.set(-a, 0, 0);
  h.mounts.index_mount.position.set(a, b, 0);
  h.mounts.middle_mount.position.set(a, -b, 0);
}
export function setJoints(h, q) { h.pivots.forEach((p, j) => p.pv.quaternion.setFromAxisAngle(p.axis, q[j])); }
export function showSize(h, d) {
  for (const [k, g] of Object.entries(h.sizes)) g.visible = Math.abs(Number(k) - Number(d)) < 1;
}

// The three gantries' travel under the palm (mm, palm frame: per finger x from lo to hi, then y).
export function gantryPlates(gantry) {
  const grp = new THREE.Group();
  const fill = new THREE.MeshPhongMaterial({ color: srgb(0.72, 0.76, 0.82), transparent: true, opacity: 0.32,
                                             depthWrite: false, side: THREE.DoubleSide });
  const edge = new THREE.LineBasicMaterial({ color: srgb(0.85, 0.88, 0.92) });
  for (let f = 0; f < 3; f++) {
    const x0 = gantry.lo[2 * f] / 1e3, x1 = gantry.hi[2 * f] / 1e3, y0 = gantry.lo[2 * f + 1] / 1e3, y1 = gantry.hi[2 * f + 1] / 1e3;
    const geo = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
    const m = new THREE.Mesh(geo, fill);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0.0225);
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edge);
    e.position.copy(m.position);
    grp.add(m, e);
  }
  return grp;
}
