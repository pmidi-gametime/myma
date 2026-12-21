// MYMA — Walkable Full-Scale Playable Story Beta (Pure WebGL + Full Quest/Dialogue/Vendor/Finale Loop)
import { createDefaultState, loadSlot, saveSlot, eraseSlot, migrateSave } from "./state.js";
import { selectDialogueForNpc, applyScriptEffects, applyChoiceSelection, FACTIONS, NPC_FACTION, getChoiceFactionHints } from "./dialogueEngine.js";
import { loadGlbMesh } from "./glbLoader.js?v=45";

const canvas = document.getElementById("glCanvas");
canvas.tabIndex = 0;
canvas.style.outline = "none";
const gl = canvas.getContext("webgl", { antialias: true });
if (!gl) {
  alert("WebGL is required for MYMA 3D.");
  throw new Error("WebGL unavailable");
}

// Load Narrative & Item Data
const [DIALOGUES, NPCS, QUESTS, ITEMS] = await Promise.all([
  fetch("./data/dialogue.json").then((r) => r.json()),
  fetch("./data/npcs.json").then((r) => r.json()),
  fetch("./data/quests.json").then((r) => r.json()),
  fetch("./data/items.json").then((r) => r.json()),
]);

let state = createDefaultState(1);
let isTestBenchMode = false;

function autoSave() {
  if (isTestBenchMode) return;
  state.player.x = player.x;
  state.player.y = player.z;
  state.player.yaw = player.yaw;
  state.player.inCave = player.inCave;
  state.timeOfDay.phase = player.isNight ? "NIGHT" : "DAY";
  state.saveSlot = state.saveSlot || 1;
  saveSlot(state);
}

// Settings & Rebindable Controls (persisted)
const DEFAULT_SETTINGS = {
  invertY: false,
  headBob: true,
  audio: true,
  sensitivity: 1.0,
  fov: 68,
  keys: {
    forward: "w",
    back: "s",
    left: "a",
    right: "d",
    jog: "shift",
    jump: " ",
    zoom: "z",
    interact: "e",
    lantern: "l",
    time: "t",
    menu: "escape",
  },
};

function loadSettings() {
  try {
    const raw = localStorage.getItem("myma3d_settings_v1");
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...parsed, keys: { ...DEFAULT_SETTINGS.keys, ...(parsed.keys || {}) } };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}
let settings = loadSettings();
function saveSettings() {
  try { localStorage.setItem("myma3d_settings_v1", JSON.stringify(settings)); } catch {}
}

// UI Refs
const npcLabelLayer = document.getElementById("npcLabelLayer");
const fadeOverlay = document.getElementById("fadeOverlay");
const caveHint = document.getElementById("caveHint");
const caveHintKeys = document.getElementById("caveHintKeys");
const startOverlay = document.getElementById("startOverlay");
const saveSlotsContainer = document.getElementById("saveSlotsContainer");
const titleSettingsBtn = document.getElementById("titleSettingsBtn");
const hudEl = document.getElementById("hud");
const openTestBenchBtn = document.getElementById("openTestBenchBtn");
const testBenchModal = document.getElementById("testBenchModal");
const closeTestBenchBtn = document.getElementById("closeTestBenchBtn");
const testBenchGrid = document.getElementById("testBenchGrid");

const headingReadout = document.getElementById("headingReadout");
const compassTarget = document.getElementById("compassTarget");
const pirateDial = document.getElementById("pirateDial");
const pirateMissionNeedle = document.getElementById("pirateMissionNeedle");
const pirateWaypointNeedle = document.getElementById("pirateWaypointNeedle");
const compassFocusLabel = document.getElementById("compassFocusLabel");
const compassTrack = document.getElementById("compassTrack");
const crosshairDist = document.getElementById("crosshairDist");
const telescopeOverlay = document.getElementById("telescopeOverlay");
const clearWaypointBtn = document.getElementById("clearWaypointBtn");
const regionNameEl = document.getElementById("regionName");
const timePhasePill = document.getElementById("timePhasePill");
const altitudeReadout = document.getElementById("altitudeReadout");
const silverReadout = document.getElementById("silverReadout");
const progressReadout = document.getElementById("progressReadout");
const interactPrompt = document.getElementById("interactPrompt");
const lanternBtn = document.getElementById("lanternBtn");
const lanternStateEl = document.getElementById("lanternState");
const timeBtn = document.getElementById("timeBtn");
const timeStateEl = document.getElementById("timeState");
const menuBtn = document.getElementById("menuBtn");
const controlsLegend = document.getElementById("controlsLegend");
const hudKeyLantern = document.getElementById("hudKeyLantern");
const hudKeyTime = document.getElementById("hudKeyTime");
const hudKeyMenu = document.getElementById("hudKeyMenu");
const toastContainer = document.getElementById("toastContainer");

const dialogueOverlay = document.getElementById("dialogueOverlay");
const dlgNameplate = document.getElementById("dlgNameplate");
const dlgText = document.getElementById("dlgText");
const dlgChoices = document.getElementById("dlgChoices");
const dlgContinue = document.getElementById("dlgContinue");

const betaModal = document.getElementById("betaModal");
const betaTitle = document.getElementById("betaTitle");
const betaBody = document.getElementById("betaBody");
const betaActions = document.getElementById("betaActions");
const betaCloseBtn = document.getElementById("betaCloseBtn");

const pauseOverlay = document.getElementById("pauseOverlay");
const pauseCloseBtn = document.getElementById("pauseCloseBtn");
const pauseTabBtns = document.querySelectorAll(".pause-tab-btn");
const dioramaMapFrame = document.getElementById("dioramaMapFrame");
const fastTravelList = document.getElementById("fastTravelList");
const missionsSummary = document.getElementById("missionsSummary");
const missionsList = document.getElementById("missionsList");
const contactsGrid = document.getElementById("contactsGrid");
const factionsPanel = document.getElementById("factionsPanel");
const packSummary = document.getElementById("packSummary");
const packList = document.getElementById("packList");
const invertYBtn = document.getElementById("invertYBtn");
const headBobBtn = document.getElementById("headBobBtn");
const audioBtn = document.getElementById("audioBtn");
const sensSlider = document.getElementById("sensSlider");
const sensVal = document.getElementById("sensVal");
const fovSlider = document.getElementById("fovSlider");
const fovVal = document.getElementById("fovVal");
const keybindList = document.getElementById("keybindList");
const resetKeysBtn = document.getElementById("resetKeysBtn");

function toast(msg) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

// ---------------------------------------------------------------------------
// Full-Scale World Mapping (700x700m)
// ---------------------------------------------------------------------------
const WORLD_SIZE = 700;
const HALF = WORLD_SIZE / 2;
const GRID = 180;
const DIORAMA_SCALE = 320 / WORLD_SIZE;
const HEIGHT_SCALE = 1.45;
const toWorld = (dx, dz) => [dx / DIORAMA_SCALE, dz / DIORAMA_SCALE];

function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}
function smoothNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
function fbm(x, z, octaves = 4) {
  let v = 0, amp = 0.5, freq = 1;
  for (let i = 0; i < octaves; i++) {
    v += amp * (smoothNoise(x * freq, z * freq) * 2 - 1);
    freq *= 2.03;
    amp *= 0.5;
  }
  return v;
}
function distToPolyline(x, z, pts, closed = false) {
  let minD = Infinity;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < minD) minD = d;
  }
  return minD;
}

const RING_LOOP = [
  [0, 78], [-32, 62], [-62, 26], [-84, -8], [-54, -36],
  [-14, -46], [22, -46], [46, -42], [46, -12], [44, 24],
  [54, 58], [28, 76]
];

function ringRoadDistD(dx, dz) {
  const dRing = distToPolyline(dx, dz, RING_LOOP, true);
  const dSouthSpoke = dz > 24 && dz < 114 ? Math.abs(dx - Math.sin(dz * 0.04) * 5) : 999;
  const dNorthSpoke = dz < -24 && dz > -126 ? Math.abs(dx - Math.sin(dz * 0.045) * 4) : 999;
  const dWestSpoke = dx < -76 && dx > -128 ? Math.abs(dz - (-18 + Math.sin(dx * 0.05) * 4)) : 999;
  const dCanopySpoke = dx > 54 && dx < 120 && dz > 56 && dz < 112 ? Math.abs((dx - 54) - (dz - 56)) * 0.707 : 999;
  return Math.min(dRing, dSouthSpoke, dNorthSpoke, dWestSpoke, dCanopySpoke);
}

function getBiomeWeightsD(dx, dz) {
  const dCrater = Math.hypot(dx, dz);
  const wFrostLat = Math.max(0, Math.min(1, (-42 - dz) / 42));
  const wFrostLon = Math.max(0, 1 - Math.abs(dx) / 68);
  const wFrost = wFrostLat * wFrostLon;
  const wSun = Math.max(0, Math.min(1, (-42 - dx) / 44)) * (1 - wFrost * 0.85);
  const wMire = Math.max(0, Math.min(1, (dx - 42) / 40)) * Math.max(0, Math.min(1, (36 - dz) / 42)) * (1 - wFrost * 0.85);
  const wCanopy = Math.max(0, Math.min(1, (dx - 34) / 42)) * Math.max(0, Math.min(1, (dz - 20) / 40));
  const wOak = Math.max(0, 1 - Math.max(wFrost, wSun, wMire, wCanopy));
  return { dCrater, wFrost, wSun, wMire, wCanopy, wOak };
}

function getHeight(wx, wz) {
  const x = wx * DIORAMA_SCALE, z = wz * DIORAMA_SCALE;
  const { dCrater, wFrost, wSun, wMire, wCanopy } = getBiomeWeightsD(x, z);
  let h = 2.8 + fbm(x * 0.018, z * 0.018, 4) * 5.2 + fbm(x * 0.055, z * 0.055, 2) * 1.1;

  const dOakVillage = Math.hypot(x, z - 80);
  if (dOakVillage < 24) { const t = 1 - dOakVillage / 24; h = h * (1 - t * 0.8) + 3.2 * (t * 0.8); }
  const dOakRim = Math.hypot(x, z - 114);
  if (dOakRim < 18) { const t = 1 - dOakRim / 18; h = h * (1 - t * 0.8) + 3.6 * (t * 0.8); }
  const dOakPond = Math.hypot(x + 38, z - 92);
  if (dOakPond < 13) { const t = 1 - dOakPond / 13; h = h * (1 - t * 0.85) + 0.2 * (t * 0.85); }

  if (wFrost > 0) {
    const ridge = 1 - Math.abs(fbm(x * 0.025 + 2.1, z * 0.025 - 1.4, 4));
    const passCarve = Math.exp(-Math.pow(x / 18, 2));
    h += wFrost * (11 + ridge * 32) * (1 - passCarve * 0.65);
  }
  const dFrostLake = Math.hypot(x + 32, z + 106);
  if (dFrostLake < 13) { const t = 1 - dFrostLake / 13; h = h * (1 - t * 0.9) + 9.2 * (t * 0.9); }

  if (wSun > 0) {
    const mesaRaw = smoothNoise(x * 0.036 + 7, z * 0.036 + 3);
    h += wSun * (4.0 + (Math.floor(mesaRaw * 4) / 4) * 17.5);
  }
  const dCistern = Math.hypot(x + 122, z - 4);
  if (dCistern < 17) { const t = 1 - dCistern / 17; h = h * (1 - t * 0.9) + (-0.2) * (t * 0.9); }

  if (wMire > 0) {
    const islet = smoothNoise(x * 0.08 + 3, z * 0.08 - 2);
    const basin = -0.55 + (islet > 0.65 ? (islet - 0.65) * 6 : 0);
    h = h * (1 - wMire * 0.92) + basin * (wMire * 0.92);
  }
  if (wCanopy > 0) h += wCanopy * (7.5 + fbm(x * 0.03 + 5, z * 0.03 + 5, 3) * 6.5);

  if (dCrater < 38) {
    const rim = Math.exp(-Math.pow((dCrater - 27) / 5.5, 2)) * 10.5;
    const pit = Math.max(0, 1 - dCrater / 21) * -11.5;
    h += rim + pit;
    if (dCrater < 14) { const flatT = 1 - dCrater / 14; h = h * (1 - flatT * 0.85) + (-7.5) * (flatT * 0.85); }
  }
  return h * HEIGHT_SCALE;
}

function getTerrainColor(wx, wz, hWorld, slope) {
  const x = wx * DIORAMA_SCALE, z = wz * DIORAMA_SCALE, h = hWorld / HEIGHT_SCALE;
  const { dCrater, wFrost, wSun, wMire, wCanopy } = getBiomeWeightsD(x, z);
  const dRoad = ringRoadDistD(x, z);
  if (dCrater < 18) { const g = Math.max(0, 1 - dCrater / 14); return [0.15 + g * 0.06, 0.17 + g * 0.14, 0.22 + g * 0.20]; }
  if (dRoad < 2.8 && wMire < 0.45 && slope < 0.48) return [0.59, 0.46, 0.28];
  if (wFrost > 0.35 || (h > 22 && z < -25)) return h > 19 && slope < 0.46 ? [0.89, 0.93, 0.98] : [0.43, 0.47, 0.54];
  if (wSun > 0.35) return slope > 0.35 ? [0.66, 0.34, 0.20] : [0.78, 0.53, 0.31];
  if (wMire > 0.35) return h < 0.1 ? [0.10, 0.24, 0.21] : [0.18, 0.36, 0.26];
  if (wCanopy > 0.35) return slope > 0.42 ? [0.34, 0.36, 0.32] : [0.16, 0.38, 0.19];
  if (slope > 0.42) return [0.42, 0.41, 0.37];
  const n = smoothNoise(x * 0.08, z * 0.08);
  return [0.38 + n * 0.16, 0.51 + n * 0.10, 0.24 + n * 0.05];
}

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------
const VS_SRC = `
  attribute vec3 aPos; attribute vec3 aNorm; attribute vec3 aColor; attribute float aEmissive;
  uniform mat4 uProj; uniform mat4 uView; uniform mat4 uModel;
  uniform float uWindTime; uniform float uSwayAmp;
  varying vec3 vWorldPos; varying vec3 vNorm; varying vec3 vColor; varying float vEmissive;
  void main() {
    vec3 p = aPos;
    if (uSwayAmp > 0.0) {
      float s = sin(uWindTime * 2.1 + p.x * 0.35 + p.z * 0.28) * uSwayAmp;
      p.x += s; p.z += s * 0.55;
    }
    vec4 wp = uModel * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    vNorm = normalize((uModel * vec4(aNorm, 0.0)).xyz);
    vColor = aColor; vEmissive = aEmissive;
    gl_Position = uProj * uView * wp;
  }
`;
const FS_SRC = `
  precision mediump float;
  varying vec3 vWorldPos; varying vec3 vNorm; varying vec3 vColor; varying float vEmissive;
  uniform vec3 uCamPos; uniform vec3 uSunDir; uniform vec3 uSunColor;
  uniform vec3 uAmbientSky; uniform vec3 uAmbientGround;
  uniform vec3 uFogColor; uniform float uFogDensity;
  uniform vec3 uLanternPos; uniform float uLanternStrength;
  uniform vec3 uFirePos; uniform float uFireStrength; uniform float uAlpha;
  uniform float uFoliageCutout;
  uniform float uConduitY; uniform float uConduitStrength;
  void main() {
    if (uFoliageCutout > 0.5) {
      vec2 cell = fract(vec2((vWorldPos.x + vWorldPos.z) * 2.4, vWorldPos.y * 2.8)) - 0.5;
      float petal = length(vec2(cell.x * 1.15, cell.y)) + 0.08 * sin(vWorldPos.x * 9.0 + vWorldPos.z * 9.0);
      if (petal > 0.41) discard;
    }
    vec3 N = normalize(vNorm);
    float ndl = max(dot(N, normalize(uSunDir)), 0.0);
    vec3 light = mix(uAmbientGround, uAmbientSky, N.y * 0.5 + 0.5) + uSunColor * ndl;
    vec3 lVec = uLanternPos - vWorldPos; float lDist = length(lVec);
    light += vec3(1.0, 0.72, 0.34) * max(dot(N, normalize(lVec)), 0.2) * (uLanternStrength / (1.0 + 0.03 * lDist + 0.008 * lDist * lDist));
    vec3 fVec = uFirePos - vWorldPos; float fDist = length(fVec);
    light += vec3(1.0, 0.45, 0.12) * max(dot(N, normalize(fVec)), 0.2) * (uFireStrength / (1.0 + 0.04 * fDist + 0.01 * fDist * fDist));
    vec3 cVec = vec3(0.0, uConduitY, 0.0) - vWorldPos; float cDist = length(cVec);
    light += vec3(0.24, 0.84, 1.0) * (uConduitStrength / (1.0 + 0.015 * cDist + 0.0022 * cDist * cDist));
    vec3 lit = vColor * light + vColor * vEmissive;
    float fog = 1.0 - exp(-pow(length(uCamPos - vWorldPos) * uFogDensity, 2.0));
    gl_FragColor = vec4(mix(lit, uFogColor, clamp(fog, 0.0, 1.0)), uAlpha);
  }
`;

function compileShader(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
const prog = gl.createProgram();
gl.attachShader(prog, compileShader(gl.VERTEX_SHADER, VS_SRC));
gl.attachShader(prog, compileShader(gl.FRAGMENT_SHADER, FS_SRC));
gl.linkProgram(prog);
gl.useProgram(prog);

const loc = {
  aPos: gl.getAttribLocation(prog, "aPos"),
  aNorm: gl.getAttribLocation(prog, "aNorm"),
  aColor: gl.getAttribLocation(prog, "aColor"),
  aEmissive: gl.getAttribLocation(prog, "aEmissive"),
  uProj: gl.getUniformLocation(prog, "uProj"),
  uView: gl.getUniformLocation(prog, "uView"),
  uModel: gl.getUniformLocation(prog, "uModel"),
  uCamPos: gl.getUniformLocation(prog, "uCamPos"),
  uSunDir: gl.getUniformLocation(prog, "uSunDir"),
  uSunColor: gl.getUniformLocation(prog, "uSunColor"),
  uAmbientSky: gl.getUniformLocation(prog, "uAmbientSky"),
  uAmbientGround: gl.getUniformLocation(prog, "uAmbientGround"),
  uFogColor: gl.getUniformLocation(prog, "uFogColor"),
  uFogDensity: gl.getUniformLocation(prog, "uFogDensity"),
  uLanternPos: gl.getUniformLocation(prog, "uLanternPos"),
  uLanternStrength: gl.getUniformLocation(prog, "uLanternStrength"),
  uFirePos: gl.getUniformLocation(prog, "uFirePos"),
  uFireStrength: gl.getUniformLocation(prog, "uFireStrength"),
  uAlpha: gl.getUniformLocation(prog, "uAlpha"),
  uWindTime: gl.getUniformLocation(prog, "uWindTime"),
  uSwayAmp: gl.getUniformLocation(prog, "uSwayAmp"),
  uFoliageCutout: gl.getUniformLocation(prog, "uFoliageCutout"),
  uConduitY: gl.getUniformLocation(prog, "uConduitY"),
  uConduitStrength: gl.getUniformLocation(prog, "uConduitStrength"),
};

const MAT4_ID = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
function mat4Character(x, y, z, yaw, sx, sy, sz, tiltZ = 0) {
  const cy = Math.cos(yaw), syw = Math.sin(yaw);
  const ct = Math.cos(tiltZ), st = Math.sin(tiltZ);
  return new Float32Array([
    cy * ct * sx, st * sx, -syw * ct * sx, 0,
    -cy * st * sy, ct * sy, syw * st * sy, 0,
    syw * sz, 0, cy * sz, 0,
    x, y, z, 1,
  ]);
}
function mat4Lying(x, y, z, yaw, s = 1.0, roll = 0, slopePitch = 0) {
  const cy = Math.cos(yaw), syw = Math.sin(yaw);
  const rx = -Math.PI * 0.5 + slopePitch;
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  // A = Ry(yaw) * Rx(rx), then M = A * Ry(roll)
  const a00 = cy,  a01 = syw * sx, a02 = syw * cx;
  const a10 = 0,   a11 = cx,       a12 = -sx;
  const a20 = -syw, a21 = cy * sx, a22 = cy * cx;
  const r00 = a00 * cr - a02 * sr, r10 = a10 * cr - a12 * sr, r20 = a20 * cr - a22 * sr;
  const r01 = a01,                 r11 = a11,                 r21 = a21;
  const r02 = a00 * sr + a02 * cr, r12 = a10 * sr + a12 * cr, r22 = a20 * sr + a22 * cr;
  return new Float32Array([
    r00 * s, r10 * s, r20 * s, 0,
    r01 * s, r11 * s, r21 * s, 0,
    r02 * s, r12 * s, r22 * s, 0,
    x, y, z, 1,
  ]);
}

// Poly Pizza CC0 Character Models (easy to swap per character)
const MODEL_FILES = {
  wizard:           "./assets/models/wizard.glb",
  wizardus_maximus: "./assets/models/wizardus_maximus.glb",
  farmer:           "./assets/models/farmer.glb",
  adventurer:       "./assets/models/adventurer.glb",
  viking:           "./assets/models/viking.glb",
  vapor_knight:     "./assets/models/vapor_knight.glb",
  soldier:          "./assets/models/soldier.glb",
  manaos_soldier:   "./assets/models/manaos_soldier.glb",
  witch:            "./assets/models/witch.glb",
  pm_wizard:        "./assets/models/pm_wizard.glb",
  tariq_templar:    "./assets/models/tariq_templar.glb",
  man_long_sleeves: "./assets/models/man_long_sleeves.glb",
  mask_woman:       "./assets/models/mask_woman.glb",
  swat:             "./assets/models/swat.glb",
  evil_wizard:      "./assets/models/evil_wizard.glb",
  hooded_stranger:  "./assets/models/hooded_stranger.glb",
  scifi_char:       "./assets/models/scifi_char.glb",
  pyresorcerer:     "./assets/models/pyresorcerer.glb",
  hooded_adventurer:"./assets/models/hooded_adventurer.glb",
  cloaked_assassin: "./assets/models/cloaked_assassin.glb",
  tribal_man:       "./assets/models/tribal_man.glb",
  ghoul:            "./assets/models/ghoul.glb",
  rigged_robot:     "./assets/models/rigged_robot.glb",
  eye_cleric:       "./assets/models/eye_cleric.glb",
  eye_fighter:      "./assets/models/eye_fighter.glb",
  eye_summoner:     "./assets/models/eye_summoner.glb",
  hotdog_man:       "./assets/models/hotdog_man.glb",
};
const MODEL_HEIGHT_MULT = {
  tariq_templar:    1.28,
  witch:            1.14,
  wizardus_maximus: 1.14,
  wizard:           1.12,
  eye_cleric:       1.14,
  eye_summoner:     1.14,
  hooded_stranger:  1.08,
};
const NPC_MODEL_MAP = {
  courier:  "courier_dead",
  maren:    "hooded_stranger",
  bramwell: "farmer",
  lina:     "adventurer",
  kael:     "viking",
  orin:     "vapor_knight",
  freya:    "witch",
  zahir:    "eye_cleric",
  tariq:    "tariq_templar",
  nadia:    "mask_woman",
  tamsin:   "hooded_adventurer",
  gideon:   "evil_wizard",
  vespera:  "eye_summoner",
  yara:     "pyresorcerer",
  rowan:    "tribal_man",
  sable:    "cloaked_assassin",
};
const VILLAGER_MODELS = [
  "man_long_sleeves", "soldier", "manaos_soldier", "pm_wizard", "scifi_char",
  "wizard", "wizardus_maximus", "swat", "eye_fighter", "ghoul",
  "rigged_robot", "hotdog_man",
];
const GLB_CACHE = {};

// Poly Pizza CC0 World Structures & Mission Reference Props
const STRUCT_FILES = {
  house_medieval: ["./assets/structures/house_medieval.glb", 7.8],
  tavern:         ["./assets/structures/tavern.glb",         9.6],
  windmill:       ["./assets/structures/windmill.glb",      13.5],
  fort_castle:    ["./assets/structures/fort_castle.glb",   16.0],
  watchtower:     ["./assets/structures/watchtower.glb",    13.5],
  desert_house:   ["./assets/structures/desert_house.glb",   6.8],
  tent_bazaar:    ["./assets/structures/tent_bazaar.glb",    4.6],
  swamp_hut:      ["./assets/structures/swamp_hut.glb",      6.4],
  treehouse:      ["./assets/structures/treehouse.glb",     14.5],
  market_stall:   ["./assets/structures/market_stall.glb",   3.9],
  wagon_cart:     ["./assets/structures/wagon_cart.glb",     3.3],
  well:           ["./assets/structures/well.glb",           3.4],
  crates:         ["./assets/structures/crates.glb",         1.6],
  chest:          ["./assets/structures/chest.glb",          1.4],
  shrine:         ["./assets/structures/shrine.glb",         6.4],
  campfire:       ["./assets/structures/campfire.glb",       1.5],
  anvil_forge:    ["./assets/structures/anvil_forge.glb",    1.7],
};
const STRUCT_CACHE = {};

// Sequential non-blocking GLB loader so startup never stalls cursor/input
(async function runGlbQueue() {
  const priorityChars = ["courier_dead", "hooded_stranger", "farmer", "adventurer", "man_long_sleeves", "wizard", "eye_fighter"];
  const priorityStructs = ["wagon_cart", "tavern", "windmill", "house_medieval", "market_stall", "well", "crates", "campfire"];
  const jobs = [];
  for (const k of priorityStructs) {
    const [url, th] = STRUCT_FILES[k];
    jobs.push(() => loadGlbMesh(gl, url, th, "idle", true).then((m) => { STRUCT_CACHE[k] = m; }));
  }
  for (const k of priorityChars) {
    if (k === "courier_dead") jobs.push(() => loadGlbMesh(gl, "./assets/models/man_long_sleeves.glb", 2.85, "death").then((m) => { GLB_CACHE.courier_dead = m; }));
    else jobs.push(() => loadGlbMesh(gl, MODEL_FILES[k], 2.85 * (MODEL_HEIGHT_MULT[k] || 1.0)).then((m) => { GLB_CACHE[k] = m; }));
  }
  for (const [k, [url, th]] of Object.entries(STRUCT_FILES)) {
    if (!priorityStructs.includes(k)) jobs.push(() => loadGlbMesh(gl, url, th, "idle", true).then((m) => { STRUCT_CACHE[k] = m; }));
  }
  for (const [k, url] of Object.entries(MODEL_FILES)) {
    if (!priorityChars.includes(k)) jobs.push(() => loadGlbMesh(gl, url, 2.85 * (MODEL_HEIGHT_MULT[k] || 1.0)).then((m) => { GLB_CACHE[k] = m; }));
  }
  for (const job of jobs) {
    try { await job(); } catch (e) { console.warn("GLB load failed:", e); }
    await new Promise((r) => setTimeout(r, 16));
  }
})();

const WORLD_STRUCTURES = (() => {
  const specs = [
    // Oakhaven (Plains) & Burning Pact Cart
    { key: "wagon_cart",     dx: -6,   dz: 110, yaw: 0.4,  scale: 1.05, colR: 2.2 },
    { key: "tavern",         dx: 0,    dz: 78,  yaw: 0.0,  scale: 1.0,  colR: 5.2 },
    { key: "windmill",       dx: -16,  dz: 72,  yaw: 0.6,  scale: 1.0,  colR: 3.8 },
    { key: "well",           dx: 6,    dz: 84,  yaw: 0.2,  scale: 1.0,  colR: 1.6 },
    { key: "house_medieval", dx: 18,   dz: 84,  yaw: -0.9, scale: 0.95, colR: 4.2 },
    { key: "house_medieval", dx: 22,   dz: 68,  yaw: -1.4, scale: 1.0,  colR: 4.2 },
    { key: "house_medieval", dx: -14,  dz: 88,  yaw: 1.1,  scale: 0.92, colR: 4.2 },
    { key: "house_medieval", dx: -24,  dz: 76,  yaw: 1.5,  scale: 1.0,  colR: 4.2 },
    { key: "house_medieval", dx: 8,    dz: 64,  yaw: 2.9,  scale: 0.90, colR: 4.0 },
    { key: "market_stall",   dx: 12,   dz: 76,  yaw: -0.6, scale: 1.0,  colR: 2.0 },
    { key: "market_stall",   dx: -8,   dz: 79,  yaw: 0.8,  scale: 1.0,  colR: 2.0 },
    { key: "market_stall",   dx: 4,    dz: 90,  yaw: 3.1,  scale: 1.0,  colR: 2.0 },
    { key: "wagon_cart",     dx: 15,   dz: 72,  yaw: 1.2,  scale: 1.0,  colR: 2.2 },
    { key: "crates",         dx: 17,   dz: 75,  yaw: 0.3,  scale: 1.0,  colR: 0 },
    { key: "campfire",       dx: 2,    dz: 87,  yaw: 0.0,  scale: 1.0,  colR: 0 },

    // Frostspire (Mountains)
    { key: "fort_castle",    dx: 0,    dz: -124, yaw: 0.0, scale: 1.0,  colR: 7.5 },
    { key: "watchtower",     dx: -18,  dz: -116, yaw: 0.4, scale: 1.0,  colR: 3.2 },
    { key: "watchtower",     dx: 18,   dz: -114, yaw: -0.4,scale: 1.0,  colR: 3.2 },
    { key: "watchtower",     dx: 0,    dz: -78,  yaw: 0.0, scale: 1.0,  colR: 3.2 }, // Frostspire Pass Checkpoint
    { key: "house_medieval", dx: -14,  dz: -102, yaw: 0.9, scale: 0.92, colR: 4.0 },
    { key: "house_medieval", dx: 14,   dz: -104, yaw: -0.8,scale: 0.92, colR: 4.0 },
    { key: "house_medieval", dx: -26,  dz: -108, yaw: 1.2, scale: 0.88, colR: 4.0 },
    { key: "anvil_forge",    dx: 16,   dz: -118, yaw: -0.5,scale: 1.1,  colR: 1.4 },
    { key: "crates",         dx: 18,   dz: -120, yaw: 0.7, scale: 1.0,  colR: 0 },
    { key: "campfire",       dx: 4,    dz: -112, yaw: 0.0, scale: 1.1,  colR: 0 },

    // Sunreach (Desert)
    { key: "desert_house",   dx: -124, dz: -18, yaw: 0.5,  scale: 1.15, colR: 5.0 }, // Zahir's Cistern Hall
    { key: "desert_house",   dx: -118, dz: -4,  yaw: 1.2,  scale: 0.95, colR: 4.2 },
    { key: "desert_house",   dx: -106, dz: -26, yaw: -0.4, scale: 0.90, colR: 4.0 },
    { key: "desert_house",   dx: -126, dz: 6,   yaw: 1.7,  scale: 0.95, colR: 4.2 },
    { key: "desert_house",   dx: -96,  dz: -24, yaw: -0.9, scale: 0.88, colR: 4.0 },
    { key: "tent_bazaar",    dx: -98,  dz: -12, yaw: 0.3,  scale: 1.05, colR: 2.4 },
    { key: "tent_bazaar",    dx: -104, dz: -8,  yaw: 1.4,  scale: 1.0,  colR: 2.4 },
    { key: "tent_bazaar",    dx: -94,  dz: -4,  yaw: -0.8, scale: 1.0,  colR: 2.4 },
    { key: "tent_bazaar",    dx: -112, dz: -14, yaw: 2.1,  scale: 1.0,  colR: 2.4 },
    { key: "market_stall",   dx: -100, dz: -16, yaw: 0.9,  scale: 1.0,  colR: 2.0 },
    { key: "market_stall",   dx: -108, dz: -2,  yaw: -1.1, scale: 1.0,  colR: 2.0 },
    { key: "well",           dx: -110, dz: 4,   yaw: 0.0,  scale: 1.05, colR: 1.6 },
    { key: "wagon_cart",     dx: -92,  dz: -14, yaw: 0.5,  scale: 1.0,  colR: 2.2 },
    { key: "crates",         dx: -96,  dz: -10, yaw: 0.4,  scale: 1.0,  colR: 0 },

    // Mirehollow (Swamp)
    { key: "swamp_hut",      dx: 116,  dz: -24, yaw: -0.6, scale: 1.15, colR: 4.2 },
    { key: "swamp_hut",      dx: 124,  dz: -34, yaw: -1.1, scale: 0.95, colR: 3.8 },
    { key: "swamp_hut",      dx: 84,   dz: -16, yaw: 0.8,  scale: 0.95, colR: 3.8 },
    { key: "swamp_hut",      dx: 98,   dz: -28, yaw: 0.2,  scale: 0.92, colR: 3.8 },
    { key: "swamp_hut",      dx: 72,   dz: -14, yaw: 1.4,  scale: 0.88, colR: 3.6 },
    { key: "crates",         dx: 110,  dz: -20, yaw: 0.5,  scale: 1.0,  colR: 0 },
    { key: "campfire",       dx: 102,  dz: -22, yaw: 0.0,  scale: 1.0,  colR: 0 },
    { key: "shrine",         dx: 126,  dz: -58, yaw: 0.3,  scale: 1.0,  colR: 3.2 }, // Swamp Resonance Monolith

    // Verdant Canopy (Forest)
    { key: "treehouse",      dx: 118,  dz: 108, yaw: -0.7, scale: 1.10, colR: 4.2 }, // Yara's Sanctum
    { key: "treehouse",      dx: 104,  dz: 112, yaw: 0.8,  scale: 0.95, colR: 3.8 },
    { key: "treehouse",      dx: 126,  dz: 96,  yaw: -1.4, scale: 0.95, colR: 3.8 },
    { key: "treehouse",      dx: 110,  dz: 88,  yaw: 0.4,  scale: 0.90, colR: 3.6 },
    { key: "watchtower",     dx: 92,   dz: 86,  yaw: -0.5, scale: 0.95, colR: 3.0 }, // Canopy Heartwood Outpost
    { key: "shrine",         dx: 108,  dz: 96,  yaw: 1.1,  scale: 0.95, colR: 3.0 }, // Canopy Sacred Grove
    { key: "campfire",       dx: 114,  dz: 100, yaw: 0.0,  scale: 1.0,  colR: 0 },

    // Mission Reference Props across all 15 Quest Objectives
    { key: "shrine",         dx: 38,   dz: 52,  yaw: 0.5,  scale: 0.90, colR: 2.8 }, // Ledger of Oaths: Border Shrine
    { key: "campfire",       dx: 42,   dz: 50,  yaw: 0.0,  scale: 1.1,  colR: 0 },   // Ashes of the Pact: Brazier
    { key: "wagon_cart",     dx: 62,   dz: 68,  yaw: 0.9,  scale: 1.0,  colR: 2.2 }, // Unmarked Crates: Ridge Drop
    { key: "crates",         dx: 64,   dz: 67,  yaw: 0.2,  scale: 1.1,  colR: 0 },
    { key: "crates",         dx: 2,    dz: -76, yaw: 0.4,  scale: 1.0,  colR: 0 },   // Cold Iron Warm Gold: Pass
    { key: "tent_bazaar",    dx: -36,  dz: -114,yaw: 0.3,  scale: 0.90, colR: 2.2 }, // Thaw's Warning: Glacier Camp
    { key: "well",           dx: -38,  dz: 62,  yaw: 0.0,  scale: 1.0,  colR: 1.6 }, // Dry Bargain: Oakhaven Well-Taps
    { key: "chest",          dx: -124, dz: -24, yaw: 0.7,  scale: 1.1,  colR: 0 },   // Borrowed Ledger: Zahir's Study
    { key: "chest",          dx: -122, dz: 4,   yaw: 1.2,  scale: 1.1,  colR: 0 },   // Sunken Valve: Flooded Vault
    { key: "tent_bazaar",    dx: 88,   dz: 24,  yaw: -0.4, scale: 0.90, colR: 2.2 }, // Spore Bridge: Trail Camp
    { key: "shrine",         dx: 68,   dz: 48,  yaw: 0.2,  scale: 0.88, colR: 2.8 }, // Root Wake: 3rd Border Grove
    { key: "wagon_cart",     dx: 54,   dz: 60,  yaw: -0.6, scale: 1.0,  colR: 2.2 }, // Ambush at Ridge: Caravan
    { key: "chest",          dx: 118,  dz: 108, yaw: 0.4,  scale: 1.1,  colR: 0 },   // Break the Cage: Sanctum Vault
  ];
  return specs.map((s) => {
    const [wx, wz] = toWorld(s.dx, s.dz);
    return { ...s, wx, wy: getHeight(wx, wz), wz };
  });
})();

// ---------------------------------------------------------------------------
// Mesh Builder, 16 NPCs & 15 Quest Objectives
// ---------------------------------------------------------------------------
class MeshBuilder {
  constructor() { this.pos = []; this.norm = []; this.col = []; this.em = []; }
  pushTri(p1, p2, p3, color, emissive = 0, customNorm = null) {
    let nx, ny, nz;
    if (customNorm) { [nx, ny, nz] = customNorm; }
    else {
      const ux = p2[0]-p1[0], uy = p2[1]-p1[1], uz = p2[2]-p1[2];
      const vx = p3[0]-p1[0], vy = p3[1]-p1[1], vz = p3[2]-p1[2];
      nx = uy*vz - uz*vy; ny = uz*vx - ux*vz; nz = ux*vy - uy*vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
    }
    for (const p of [p1, p2, p3]) {
      this.pos.push(p[0], p[1], p[2]);
      this.norm.push(nx, ny, nz);
      this.col.push(color[0], color[1], color[2]);
      this.em.push(emissive);
    }
  }
  addBox(cx, cy, cz, sx, sy, sz, color, emissive = 0, rotY = 0) {
    const hx = sx/2, hy = sy/2, hz = sz/2, c = Math.cos(rotY), s = Math.sin(rotY);
    const pt = (lx, ly, lz) => [cx + lx*c - lz*s, cy + ly, cz + lx*s + lz*c];
    const v = [pt(-hx,-hy,hz), pt(hx,-hy,hz), pt(hx,hy,hz), pt(-hx,hy,hz), pt(-hx,-hy,-hz), pt(hx,-hy,-hz), pt(hx,hy,-hz), pt(-hx,hy,-hz)];
    for (const [a,b,d,e] of [[0,1,2,3],[5,4,7,6],[4,0,3,7],[1,5,6,2],[3,2,6,7],[4,5,1,0]]) {
      this.pushTri(v[a], v[b], v[d], color, emissive);
      this.pushTri(v[a], v[d], v[e], color, emissive);
    }
  }
  addPyramid(cx, baseY, cz, radius, height, sides, color, emissive = 0) {
    const tip = [cx, baseY + height, cz];
    for (let i = 0; i < sides; i++) {
      const a0 = (i/sides)*Math.PI*2, a1 = ((i+1)/sides)*Math.PI*2;
      this.pushTri([cx+Math.cos(a0)*radius, baseY, cz+Math.sin(a0)*radius], tip, [cx+Math.cos(a1)*radius, baseY, cz+Math.sin(a1)*radius], color, emissive);
    }
  }
  addDisc(cx, y, cz, rx, rz, segs, color, emissive = 0) {
    const center = [cx, y, cz];
    for (let i = 0; i < segs; i++) {
      const a0 = (i/segs)*Math.PI*2, a1 = ((i+1)/segs)*Math.PI*2;
      this.pushTri(center, [cx+Math.cos(a1)*rx, y, cz+Math.sin(a1)*rz], [cx+Math.cos(a0)*rx, y, cz+Math.sin(a0)*rz], color, emissive, [0,1,0]);
    }
  }
  addFrustum(cx, baseY, cz, rBot, rTop, h, sides, color, emissive = 0, rotY = 0) {
    for (let i = 0; i < sides; i++) {
      const a0 = rotY + (i/sides)*Math.PI*2, a1 = rotY + ((i+1)/sides)*Math.PI*2;
      const b0 = [cx + Math.cos(a0)*rBot, baseY, cz + Math.sin(a0)*rBot];
      const b1 = [cx + Math.cos(a1)*rBot, baseY, cz + Math.sin(a1)*rBot];
      const t0 = [cx + Math.cos(a0)*rTop, baseY + h, cz + Math.sin(a0)*rTop];
      const t1 = [cx + Math.cos(a1)*rTop, baseY + h, cz + Math.sin(a1)*rTop];
      if (rBot > 0.001) {
        this.pushTri(b0, t0, t1, color, emissive);
        this.pushTri(b0, t1, b1, color, emissive);
      } else {
        this.pushTri([cx, baseY, cz], t0, t1, color, emissive);
      }
      if (rTop > 0.001) this.pushTri([cx, baseY + h, cz], t1, t0, color, emissive, [0, 1, 0]);
    }
  }
  addSphere(cx, cy, cz, rx, ry, rz, color, emissive = 0) {
    const segs = 10, rings = 6;
    for (let ir = 0; ir < rings; ir++) {
      const p0 = -Math.PI * 0.5 + (ir / rings) * Math.PI;
      const p1 = -Math.PI * 0.5 + ((ir + 1) / rings) * Math.PI;
      const cp0 = Math.cos(p0), sp0 = Math.sin(p0), cp1 = Math.cos(p1), sp1 = Math.sin(p1);
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
        const v00 = [cx + Math.cos(a0)*cp0*rx, cy + sp0*ry, cz + Math.sin(a0)*cp0*rz];
        const v10 = [cx + Math.cos(a1)*cp0*rx, cy + sp0*ry, cz + Math.sin(a1)*cp0*rz];
        const v01 = [cx + Math.cos(a0)*cp1*rx, cy + sp1*ry, cz + Math.sin(a0)*cp1*rz];
        const v11 = [cx + Math.cos(a1)*cp1*rx, cy + sp1*ry, cz + Math.sin(a1)*cp1*rz];
        if (ir < rings - 1) this.pushTri(v00, v01, v11, color, emissive);
        if (ir > 0) this.pushTri(v00, v11, v10, color, emissive);
      }
    }
  }
  upload() {
    const make = (arr) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
      return b;
    };
    return { count: this.pos.length / 3, pos: make(this.pos), norm: make(this.norm), col: make(this.col), em: make(this.em) };
  }
}

const VENDOR_MAP = {
  tariq: "tariq_bazaar",
  orin: "orin_forge",
  gideon: "gideon_alchemy",
  sable: "sable_rebel",
  zahir: "zahir_ministerial",
};

const NPC_PLACEMENTS = [
  { id: "courier",  name: "Dying Pact Courier", dx: -3,   dz: 109, coat: [0.35, 0.28, 0.22], skin: [0.80, 0.64, 0.56], hairCol: [0.24, 0.16, 0.12], eyeCol: [0.15, 0.15, 0.18], head: "hair",   prop: "satchel", slumped: true, trait: "courier_x", species: "human", build: "normal", hScale: 1.0 },
  { id: "maren",    name: "Elder Maren",        dx: 0,    dz: 84,  coat: [0.24, 0.34, 0.48], skin: [0.92, 0.78, 0.70], hairCol: [0.84, 0.86, 0.90], eyeCol: [0.76, 0.54, 0.18], head: "silver", prop: "staff",   trait: "spectacles",      species: "owl",     build: "tall_skinny", hScale: 1.10 },
  { id: "bramwell", name: "Bramwell",           dx: 18,   dz: 76,  coat: [0.54, 0.30, 0.14], skin: [0.52, 0.34, 0.22], hairCol: [0.58, 0.24, 0.12], eyeCol: [0.22, 0.36, 0.20], head: "hat",    prop: "satchel", trait: "big_mustache",    species: "bear",    build: "short_stout", hScale: 0.98 },
  { id: "lina",     name: "Lina",               dx: -16,  dz: 78,  coat: [0.22, 0.44, 0.62], skin: [0.76, 0.62, 0.46], hairCol: [0.14, 0.12, 0.16], eyeCol: [0.22, 0.78, 0.94], head: "bun",    prop: "scroll",  trait: "cyan_glasses",    species: "human",   build: "normal",      hScale: 0.98 },
  { id: "kael",     name: "Commander Kael",     dx: 0,    dz: -116,coat: [0.34, 0.38, 0.45], skin: [0.46, 0.48, 0.54], hairCol: [0.26, 0.26, 0.30], eyeCol: [0.96, 0.52, 0.18], head: "helm",   prop: "spear",   trait: "cheek_scar",      species: "wolf",    build: "broad",       hScale: 1.20 },
  { id: "orin",     name: "Orin",               dx: 16,   dz: -118,coat: [0.48, 0.22, 0.14], skin: [0.68, 0.48, 0.34], hairCol: [0.76, 0.26, 0.10], eyeCol: [0.92, 0.70, 0.24], head: "hair",   prop: "hammer",  trait: "full_beard",      species: "ram",     build: "short_stout", hScale: 0.96 },
  { id: "freya",    name: "Freya",              dx: -20,  dz: -102,coat: [0.20, 0.52, 0.68], skin: [0.90, 0.93, 0.97], hairCol: [0.88, 0.92, 0.98], eyeCol: [0.30, 0.86, 1.00], head: "hood",   prop: "staff",   trait: "frost_paint",     species: "fox",     build: "tall_skinny", hScale: 1.14 },
  { id: "zahir",    name: "Vizier Zahir",       dx: -116, dz: -18, coat: [0.72, 0.48, 0.14], skin: [0.62, 0.44, 0.24], hairCol: [0.16, 0.12, 0.10], eyeCol: [0.96, 0.78, 0.22], head: "turban", prop: "staff",   trait: "monocle_goatee",  species: "falcon",  build: "tall_skinny", hScale: 1.18 },
  { id: "tariq",    name: "Tariq",              dx: -98,  dz: -12, coat: [0.48, 0.22, 0.58], skin: [0.48, 0.30, 0.20], hairCol: [0.12, 0.10, 0.10], eyeCol: [0.28, 0.18, 0.10], head: "turban", prop: "satchel", trait: "curled_mustache", species: "human",   build: "short_stout", hScale: 0.98 },
  { id: "nadia",    name: "Nadia",              dx: -110, dz: 6,   coat: [0.18, 0.50, 0.52], skin: [0.38, 0.24, 0.16], hairCol: [0.10, 0.08, 0.10], eyeCol: [0.24, 0.88, 0.54], head: "hood",   prop: "lantern", trait: "veil",            species: "human",   build: "normal",      hScale: 1.00 },
  { id: "tamsin",   name: "Tamsin",             dx: 84,   dz: -16, coat: [0.26, 0.44, 0.46], skin: [0.82, 0.66, 0.48], hairCol: [0.48, 0.30, 0.16], eyeCol: [0.88, 0.68, 0.20], head: "bun",    prop: "lantern", trait: "freckles",        species: "human",   build: "normal",      hScale: 0.98 },
  { id: "gideon",   name: "Gideon",             dx: 112,  dz: -20, coat: [0.22, 0.40, 0.26], skin: [0.36, 0.56, 0.34], hairCol: [0.20, 0.34, 0.18], eyeCol: [0.38, 0.96, 0.48], head: "hood",   prop: "vials",   trait: "goggles",         species: "lizard",  build: "tall_skinny", hScale: 1.08 },
  { id: "vespera",  name: "Vespera",            dx: 124,  dz: -58, coat: [0.36, 0.20, 0.44], skin: [0.20, 0.19, 0.24], hairCol: [0.76, 0.78, 0.84], eyeCol: [0.76, 0.30, 0.86], head: "silver", prop: "staff",   trait: "dark_kohl",       species: "raven",   build: "tall_skinny", hScale: 1.12 },
  { id: "yara",     name: "Elder Yara",         dx: 114,  dz: 102, coat: [0.20, 0.50, 0.24], skin: [0.42, 0.28, 0.18], hairCol: [0.16, 0.14, 0.12], eyeCol: [0.94, 0.78, 0.24], head: "crown",  prop: "staff",   trait: "gold_rune",       species: "stag",    build: "tall_skinny", hScale: 1.24 },
  { id: "rowan",    name: "Rowan",              dx: 76,   dz: 76,  coat: [0.24, 0.42, 0.20], skin: [0.80, 0.38, 0.14], hairCol: [0.34, 0.20, 0.12], eyeCol: [0.32, 0.88, 0.36], head: "hood",   prop: "spear",   trait: "war_paint",       species: "fox",     build: "normal",      hScale: 1.04 },
  { id: "sable",    name: "Sable",              dx: 126,  dz: 114, coat: [0.36, 0.20, 0.48], skin: [0.18, 0.16, 0.22], hairCol: [0.10, 0.08, 0.12], eyeCol: [0.78, 0.56, 0.98], head: "hood",   prop: "lantern", trait: "silver_scar",     species: "panther", build: "normal",      hScale: 1.02 },
].map((n, idx) => {
  const [wx, wz] = toWorld(n.dx, n.dz);
  const wy = n.deckY !== undefined ? n.deckY : getHeight(wx, wz);
  return {
    ...n, wx, wy, wz,
    homeX: wx, homeZ: wz,
    wanderR: n.slumped ? 0 : (n.deckY !== undefined ? 3.0 : 8.5),
    yaw: hash2(idx, 5) * Math.PI * 2,
    targetX: wx, targetZ: wz,
    wait: 0.8 + hash2(idx, 7) * 2.5,
    walkPhase: 0,
    faceStyle: idx % 6,
    speed: 2.2 + hash2(idx, 19) * 0.8,
  };
});

const SPECIES_SKINS = {
  fox: [0.82, 0.42, 0.16],
  wolf: [0.50, 0.52, 0.58],
  bear: [0.50, 0.33, 0.21],
  owl: [0.78, 0.74, 0.66],
  ram: [0.68, 0.54, 0.40],
  falcon: [0.68, 0.50, 0.28],
  raven: [0.22, 0.21, 0.27],
  lizard: [0.34, 0.58, 0.36],
  stag: [0.56, 0.40, 0.25],
  panther: [0.20, 0.18, 0.24],
};
function speciesSkin(species, fallback) {
  return SPECIES_SKINS[species] || fallback;
}
const QUEST_SPECIES = ["raven", "bear", "lizard", "stag", "wolf", "fox", "falcon", "human", "panther", "owl", "ram", "lizard", "stag", "fox", "panther"];
const BG_BUILDS = ["normal", "tall_skinny", "short_stout", "broad"];

// All 15 Quest Objectives mapped across the 700x700m world (each with a 3D mission character)
const QUEST_OBJECTIVES = [
  { questId: "ledger_of_oaths",     giver: "maren",    label: "Border Shrine Pact Seal",        dx: 38,   dz: 52,   gateItem: null,                interceptId: "INT_002", killId: "KILL_003", killTarget: "maren",    rewardItem: "pact_seal",            coat: [0.36, 0.24, 0.42], skin: [0.70, 0.54, 0.44], head: "hood",   prop: "staff",   note: "Final version features Vespera's shrine standoff & stealth guard." },
  { questId: "unmarked_crates",     giver: "bramwell", label: "Forest-Plains Ridge Drop",       dx: 62,   dz: 68,   gateItem: null,                interceptId: "INT_001", killId: null,       killTarget: null,       rewardItem: null,                   coat: [0.32, 0.42, 0.24], skin: [0.74, 0.56, 0.42], head: "hood",   prop: "satchel", note: "Final version features Rowan's ridge patrol & crate haul." },
  { questId: "silent_stones",       giver: "lina",     label: "Swamp Resonance Monolith",       dx: 126,  dz: -58,  gateItem: "spore_filter_mask", interceptId: null,      killId: null,       killTarget: null,       rewardItem: "leyline_readings",     coat: [0.22, 0.40, 0.44], skin: [0.66, 0.50, 0.40], head: "hood",   prop: "lantern", note: "Final version features resonance tuning fork timing minigame." },
  { questId: "ember_tithe",         giver: "kael",     label: "Canopy Heartwood Outpost",       dx: 92,   dz: 86,   gateItem: "briar_shears",      interceptId: null,      killId: null,       killTarget: null,       rewardItem: null,                   coat: [0.24, 0.44, 0.22], skin: [0.62, 0.44, 0.32], head: "crown",  prop: "spear",   note: "Final version features Briar Guard patrol cones & timber seizure." },
  { questId: "cold_iron_warm_gold", giver: "orin",     label: "Frostspire Pass Checkpoint",     dx: 0,    dz: -78,  gateItem: null,                interceptId: "INT_003", killId: "KILL_004", killTarget: "kael",     rewardItem: null,                   coat: [0.34, 0.38, 0.46], skin: [0.74, 0.58, 0.48], head: "helm",   prop: "spear",   note: "Final version features Kael's pass stealth & geothermal valve sabotage." },
  { questId: "thaws_warning",       giver: "freya",    label: "Frostspire Glacier Ridge",       dx: -36,  dz: -114, gateItem: "ice_crampons",      interceptId: null,      killId: null,       killTarget: null,       rewardItem: null,                   coat: [0.26, 0.48, 0.62], skin: [0.80, 0.66, 0.60], head: "hood",   prop: "staff",   note: "Final version features icy ridge balance & vial delivery." },
  { questId: "dry_bargain",         giver: "zahir",    label: "Oakhaven Well-Taps Border",      dx: -38,  dz: 62,   gateItem: null,                interceptId: null,      killId: null,       killTarget: null,       rewardItem: null,                   coat: [0.58, 0.42, 0.18], skin: [0.62, 0.44, 0.32], head: "turban", prop: "spear",   note: "Final version features brass valve lock & Plains guard patrol." },
  { questId: "borrowed_ledger",     giver: "tariq",    label: "Zahir's Study & Chalice",        dx: -124, dz: -24,  gateItem: "lockpick_kit",      interceptId: null,      killId: "KILL_001", killTarget: "zahir",    rewardItem: "zahir_water_ledger",   coat: [0.52, 0.36, 0.20], skin: [0.64, 0.46, 0.34], head: "turban", prop: "scroll",  note: "Final version features lockpick timing minigame & chalice poison option." },
  { questId: "sunken_valve",        giver: "nadia",    label: "Flooded Oasis Vault",            dx: -122, dz: 4,    gateItem: "diving_respirator", interceptId: "INT_005", killId: null,       killTarget: null,       rewardItem: null,                   coat: [0.20, 0.48, 0.52], skin: [0.60, 0.42, 0.32], head: "hood",   prop: "lantern", note: "Final version features underwater breath-meter & Tariq intercept." },
  { questId: "ashes_of_the_pact",   giver: "vespera",  label: "Border Shrine Brazier",          dx: 42,   dz: 50,   gateItem: null,                interceptId: null,      killId: null,       killTarget: null,       rewardItem: null,                   coat: [0.42, 0.24, 0.20], skin: [0.70, 0.54, 0.44], head: "silver", prop: "staff",   note: "Final version features torch ignition & Pact Guard pursuit." },
  { questId: "bitter_harvest",      giver: "gideon",   label: "Canopy Sacred Grove",            dx: 108,  dz: 96,   gateItem: null,                interceptId: "INT_007", killId: null,       killTarget: null,       rewardItem: null,                   coat: [0.22, 0.44, 0.26], skin: [0.58, 0.40, 0.30], head: "crown",  prop: "spear",   note: "Final version features Rowan's sacred grove ambush." },
  { questId: "spore_bridge",        giver: "tamsin",   label: "Mirehollow-Forest Trail",        dx: 88,   dz: 24,   gateItem: "spore_filter_mask", interceptId: "INT_004", killId: "KILL_005", killTarget: "gideon",   rewardItem: null,                   coat: [0.24, 0.38, 0.30], skin: [0.76, 0.62, 0.52], head: "hood",   prop: "vials",   note: "Final version features spore-mist stealth & Gideon's lab swap." },
  { questId: "root_wake",           giver: "yara",     label: "3rd Border Grove Ritual",        dx: 68,   dz: 48,   gateItem: null,                interceptId: "INT_008", killId: null,       killTarget: null,       rewardItem: null,                   coat: [0.28, 0.46, 0.24], skin: [0.54, 0.36, 0.26], head: "crown",  prop: "staff",   note: "Final version features Sable's ritual disruption standoff." },
  { questId: "ambush_at_ridge",     giver: "rowan",    label: "Caravan Ambush Ridge",           dx: 54,   dz: 60,   gateItem: null,                interceptId: "INT_006", killId: "KILL_002", killTarget: "bramwell", rewardItem: null,                   coat: [0.46, 0.32, 0.18], skin: [0.72, 0.54, 0.40], head: "hat",    prop: "hammer",  note: "Final version features caravan timing ambush & Hearthstone rig." },
  { questId: "break_the_cage",      giver: "sable",    label: "Sanctum Heartwood Vault",        dx: 118,  dz: 108,  gateItem: "lockpick_kit",      interceptId: null,      killId: null,       killTarget: null,       rewardItem: null,                   coat: [0.32, 0.36, 0.44], skin: [0.68, 0.50, 0.38], head: "helm",   prop: "spear",   note: "Final version features lockpick minigame inside Yara's sanctum." },
].map((o, idx) => {
  const [wx, wz] = toWorld(o.dx, o.dz);
  const sp = QUEST_SPECIES[idx % QUEST_SPECIES.length];
  return {
    ...o, wx, wy: getHeight(wx, wz), wz,
    homeX: wx, homeZ: wz, wanderR: 3.5,
    yaw: hash2(idx, 23) * Math.PI * 2,
    targetX: wx, targetZ: wz,
    wait: 1.0 + hash2(idx, 31) * 2.0,
    walkPhase: 0, speed: 1.9, faceStyle: (idx + 2) % 6,
    species: sp, skin: speciesSkin(sp, o.skin),
    build: BG_BUILDS[(idx + 1) % BG_BUILDS.length],
    hScale: 0.96 + hash2(idx, 41) * 0.30,
  };
});

// Populated Background Villagers & Roaming Travelers (non-story ambient NPCs)
const AMBIENT_BARKS = [
  "Lovely breeze off the ring road today, Wayfinder.",
  "I keep hearing humming from the Great Conduit at night...",
  "Watch your boots near Mirehollow — the mud never lets go.",
  "Have you seen the prices at Tariq's bazaar lately? Daylight robbery!",
  "My cousin swore he saw a glowing pillar blink twice yesterday.",
  "Stay on the high ridges if you're heading toward Frostspire.",
  "Funny thing — I left my lantern on a fencepost and a crow flew off with it.",
  "Water quotas, iron tithes... folks just want a quiet supper.",
  "Don't mind me, just counting clouds until the shift bell rings.",
  "If you smell ozone, you're standing too close to a Waystone.",
  "Bramwell's wagons always creak louder when they're hauling 'flour.'",
  "Someone dropped three silver near the well and I'm still looking for it.",
  "Safe travels, stranger. Keep your cloak dry.",
  "I once tried to race a mountain goat up Frostspire. The goat won.",
  "The canopy trees whisper if you stand still long enough.",
  "Did you hear? A Pact courier's cart went up in flames near Oakhaven!",
  "Two moons? No, that's just me squinting after three cups of spore-tea.",
  "Good day! Or is it dusk already? Hard to tell under these pines.",
  "Always carry climbing gear if you're heading up the steep crags.",
  "I told my neighbor the Stonehenge stones moved an inch. He laughed.",
  "Nothing beats warm bread after patrolling the border road.",
  "Keep your lantern lit in the dark — unless you're trying not to be seen.",
  "They say Elder Maren hasn't slept since the last hearth council.",
  "Mind the aqueducts in Sunreach; Vizier Zahir's guards watch every valve.",
  // 12 lighthearted funny insults (1/3 of 36 total barks)
  "You look like someone who'd lose an argument with a signpost.",
  "That cloak has seen more mud than a Mirehollow pig, hasn't it?",
  "Bold of you to walk around looking like you slept in a haycart.",
  "If brains were silver, you'd still be borrowing copper for bread.",
  "You've got the posture of a startled heron and twice the confusion.",
  "I've met turnips with a sharper sense of direction than you, Wayfinder.",
  "Did a gust of Frostspire wind style your hair, or was that a badger?",
  "You're about as subtle as a brass gong in a library.",
  "Even the frogs around here look less damp than your boots.",
  "I'd offer you a map, but I'm not sure you'd hold it right-side up.",
  "You walk like you're trying to remember why you entered the room.",
  "Careful now — don't trip over your own towering sense of importance.",
];

const BG_COATS = [
  [0.38, 0.30, 0.22], [0.24, 0.36, 0.44], [0.46, 0.26, 0.20], [0.28, 0.42, 0.26],
  [0.52, 0.40, 0.20], [0.34, 0.26, 0.38], [0.42, 0.38, 0.32], [0.22, 0.34, 0.34],
];
const BG_SKINS = [
  [0.78, 0.62, 0.50], [0.70, 0.52, 0.40], [0.62, 0.44, 0.32], [0.52, 0.36, 0.26], [0.82, 0.68, 0.58],
];
const BG_HEADS = ["hair", "hood", "hat", "bun", "silver", "turban"];
const BG_PROPS = ["satchel", "scroll", "staff", "lantern", "satchel", "hammer"];

const BACKGROUND_NPCS = (() => {
  const list = [];
  let seq = 0;
  const TRAVELER_SPECIES = ["fox", "wolf", "owl", "bear", "falcon", "stag", "lizard", "raven", "ram", "panther", "human", "human"];
  const addCluster = (count, cxD, czD, spreadD, wanderR, roleLabel, speciesPool, fixedDeckY = undefined, globalRoam = false) => {
    for (let i = 0; i < count; i++) {
      const a = hash2(seq, 11) * Math.PI * 2;
      const r = (0.2 + hash2(seq, 29) * 0.8) * spreadD;
      const dx = cxD + Math.cos(a) * r;
      const dz = czD + Math.sin(a) * r;
      const [wx, wz] = toWorld(dx, dz);
      const wy = fixedDeckY !== undefined ? fixedDeckY : getHeight(wx, wz);
      const species = speciesPool[i % speciesPool.length];
      const baseSkin = BG_SKINS[(seq * 3) % BG_SKINS.length];
      list.push({
        id: `bg_${seq}`,
        roleLabel,
        wx, wy, wz,
        homeX: wx, homeZ: wz,
        wanderR,
        globalRoam,
        deckY: fixedDeckY,
        yaw: hash2(seq, 43) * Math.PI * 2,
        targetX: wx, targetZ: wz,
        wait: hash2(seq, 61) * 3.5,
        walkPhase: hash2(seq, 73) * Math.PI * 2,
        speed: 1.8 + hash2(seq, 89) * 1.1,
        coat: BG_COATS[seq % BG_COATS.length],
        skin: speciesSkin(species, baseSkin),
        head: BG_HEADS[(seq * 5) % BG_HEADS.length],
        prop: BG_PROPS[(seq * 7) % BG_PROPS.length],
        faceStyle: seq % 6,
        species,
        build: BG_BUILDS[seq % BG_BUILDS.length],
        hScale: 0.95 + hash2(seq, 93) * 0.35,
      });
      seq++;
    }
  };

  addCluster(14, 0, 80, 14, 24, "OAKHAVEN VILLAGER", ["human", "bear", "owl", "fox", "stag", "human"]);
  addCluster(10, 0, -114, 12, 20, "FROSTSPIRE TOWNSPERSON", ["wolf", "ram", "human", "owl", "bear", "human"]);
  addCluster(12, -112, -14, 13, 22, "SUNREACH CITIZEN", ["falcon", "human", "panther", "fox", "lizard", "human"]);
  addCluster(6, 98, -20, 10, 16, "MIREHOLLOW BOGFOLK", ["lizard", "raven", "human", "owl", "panther"]);
  addCluster(4, 62, -10, 6, 12, "MIREHOLLOW BOGFOLK", ["lizard", "raven", "owl", "human"]);
  addCluster(10, 112, 102, 13, 22, "CANOPY FORAGER", ["stag", "fox", "panther", "owl", "human", "bear"]);
  // Countryside & Ring Road roamers across the Shattered Ring
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.17;
    const rad = 52 + hash2(i, 97) * 52;
    const dx = Math.cos(a) * rad, dz = Math.sin(a) * rad;
    const [wx, wz] = toWorld(dx, dz);
    const species = TRAVELER_SPECIES[i % TRAVELER_SPECIES.length];
    const baseSkin = BG_SKINS[(seq * 3) % BG_SKINS.length];
    list.push({
      id: `bg_${seq}`,
      roleLabel: "WANDERING TRAVELER",
      wx, wy: getHeight(wx, wz), wz,
      homeX: 0, homeZ: 0,
      wanderR: 260,
      globalRoam: true,
      yaw: a + Math.PI * 0.5,
      targetX: wx, targetZ: wz,
      wait: hash2(seq, 61) * 2.5,
      walkPhase: hash2(seq, 73) * Math.PI * 2,
      speed: 2.4 + hash2(seq, 89) * 1.1,
      coat: BG_COATS[seq % BG_COATS.length],
      skin: speciesSkin(species, baseSkin),
      head: BG_HEADS[(seq * 5) % BG_HEADS.length],
      prop: BG_PROPS[(seq * 7) % BG_PROPS.length],
      faceStyle: seq % 6,
      species,
      build: BG_BUILDS[seq % BG_BUILDS.length],
      hScale: 0.95 + hash2(seq, 93) * 0.35,
    });
    seq++;
  }
  return list;
})();

function updateWanderer(p, dt, isFrozen) {
  if (p.slumped || p.wanderR <= 0) return;
  if (isFrozen) {
    const dx = player.x - p.wx, dz = player.z - p.wz;
    if (dx * dx + dz * dz > 0.01) p.yaw = Math.atan2(dx, dz);
    return;
  }
  if (p.wait > 0) {
    p.wait -= dt;
    return;
  }
  const dx = p.targetX - p.wx, dz = p.targetZ - p.wz;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.8) {
    p.wait = 1.5 + Math.random() * 3.8;
    const a = Math.random() * Math.PI * 2;
    const r = (p.globalRoam ? 0.25 + Math.random() * 0.75 : Math.random()) * p.wanderR;
    p.targetX = Math.max(-HALF + 22, Math.min(HALF - 22, p.homeX + Math.cos(a) * r));
    p.targetZ = Math.max(-HALF + 22, Math.min(HALF - 22, p.homeZ + Math.sin(a) * r));
    return;
  }
  const step = Math.min(dist, p.speed * dt);
  const nx = p.wx + (dx / dist) * step;
  const nz = p.wz + (dz / dist) * step;
  const ndx = nx * DIORAMA_SCALE, ndz = nz * DIORAMA_SCALE;
  const blockedGlobal = p.globalRoam && (Math.hypot(ndx, ndz) < 28 || (ndx > 50 && ndz < 28));
  const curH = p.deckY !== undefined ? p.deckY : getHeight(p.wx, p.wz);
  const nextH = p.deckY !== undefined ? p.deckY : getHeight(nx, nz);
  if (blockedGlobal || (p.deckY === undefined && Math.abs(nextH - curH) > 2.4)) {
    p.targetX = p.wx; p.targetZ = p.wz; p.wait = 0.5 + Math.random() * 1.5;
    return;
  }
  p.wx = nx;
  p.wz = nz;
  p.wy = nextH;
  p.yaw = Math.atan2(dx, dz);
  p.walkPhase += dt * 7.5;
}

function addNpc3D(mb, npc, rotY = 0, walkPhase = 0) {
  const { wx: x, wy: y, wz: z, coat, skin, head, prop, slumped, faceStyle = 0, trait, species = "human", build = "normal", hScale = 1.0 } = npc;
  const hairCol = npc.hairCol || (head === "silver" ? [0.78, 0.80, 0.84] : [0.22, 0.16, 0.14]);
  const eyeCol = npc.eyeCol || [0.10, 0.12, 0.16];
  const cos = Math.cos(rotY), sin = Math.sin(rotY);
  const wS = build === "tall_skinny" ? 0.80 : build === "short_stout" ? 1.28 : build === "broad" ? 1.16 : 1.0;
  const hS = hScale;
  const pt = (lx, ly, lz) => [x + lx * wS * cos + lz * wS * sin, y + ly * hS, z - lx * wS * sin + lz * wS * cos];
  const box = (lx, ly, lz, sx, sy, sz, col, em = 0, extraRot = 0) => {
    const [wx, wy, wz] = pt(lx, ly, lz);
    mb.addBox(wx, wy, wz, sx * wS, sy * hS, sz * wS, col, em, -rotY + extraRot);
  };
  const frust = (lx, ly, lz, rb, rt, h, sides, col, em = 0) => {
    const [wx, wy, wz] = pt(lx, ly, lz);
    mb.addFrustum(wx, wy, wz, rb * wS, rt * wS, h * hS, sides, col, em, -rotY);
  };
  const sphere = (lx, ly, lz, rx, ry, rz, col, em = 0) => {
    const [wx, wy, wz] = pt(lx, ly, lz);
    mb.addSphere(wx, wy, wz, rx * wS, ry * hS, rz * wS, col, em);
  };

  if (slumped) {
    // Full lying-down 3D courier body with red blood pool & X-eye
    const blood = [0.64, 0.04, 0.04];
    const bloodBright = [0.78, 0.08, 0.06];
    mb.addDisc(x + 0.15, y + 0.06, z + 0.18, 1.05, 0.72, 14, blood);
    mb.addDisc(x - 0.55, y + 0.07, z - 0.22, 0.48, 0.38, 10, bloodBright);
    box(-0.75, 0.18, -0.18, 0.85, 0.26, 0.26, [0.18, 0.15, 0.13]);
    box(-0.75, 0.18, 0.18, 0.85, 0.26, 0.26, [0.18, 0.15, 0.13]);
    box(0.05, 0.26, 0, 0.98, 0.42, 0.76, coat);
    box(0.02, 0.48, 0.08, 0.44, 0.04, 0.36, bloodBright);
    box(0.10, 0.20, -0.54, 0.28, 0.22, 0.62, coat);
    box(0.22, 0.20, 0.54, 0.28, 0.22, 0.62, coat);
    box(-0.18, 0.26, -0.46, 0.32, 0.36, 0.26, [0.52, 0.36, 0.20]);
    sphere(0.78, 0.32, 0, 0.27, 0.26, 0.27, skin);
    box(0.95, 0.35, 0, 0.20, 0.48, 0.50, hairCol);
    box(0.76, 0.585, -0.11, 0.14, 0.03, 0.035, [0.08, 0.05, 0.05], 0, 0.78);
    box(0.76, 0.585, -0.11, 0.14, 0.03, 0.035, [0.08, 0.05, 0.05], 0, -0.78);
    box(0.76, 0.58, 0.12, 0.04, 0.025, 0.11, [0.16, 0.12, 0.12]);
    box(0.65, 0.58, 0.02, 0.05, 0.03, 0.14, [0.42, 0.18, 0.18]);
    box(0.68, 0.57, -0.14, 0.12, 0.03, 0.10, bloodBright);
    return;
  }

  const sw = Math.sin(walkPhase) * 0.18;
  const darkTrim = [Math.max(0, coat[0] - 0.12), Math.max(0, coat[1] - 0.12), Math.max(0, coat[2] - 0.12)];
  // Tapered Boots & Legs
  frust(-0.19, 0.0, sw, 0.15, 0.11, 0.88, 6, [0.18, 0.14, 0.12]);
  frust(0.19, 0.0, -sw, 0.15, 0.11, 0.88, 6, [0.18, 0.14, 0.12]);
  // Stylized Sculpted Torso (V-shape for broad, round belly for stout, flared robe for tall_skinny)
  if (build === "short_stout") {
    frust(0, 0.68, 0, 0.54, 0.44, 0.48, 8, coat);
    sphere(0, 1.32, 0, 0.50, 0.48, 0.40, coat);
    frust(0, 1.02, 0, 0.49, 0.49, 0.12, 8, darkTrim); // belt
  } else if (build === "broad") {
    frust(0, 0.82, 0, 0.36, 0.50, 0.98, 7, coat);
    sphere(-0.52, 1.72, 0, 0.20, 0.16, 0.20, darkTrim); // pauldrons
    sphere(0.52, 1.72, 0, 0.20, 0.16, 0.20, darkTrim);
  } else if (build === "tall_skinny") {
    frust(0, 0.48, 0, 0.48, 0.32, 1.32, 8, coat); // long flowing flared robe
    frust(0, 1.24, 0, 0.34, 0.36, 0.10, 8, darkTrim);
  } else {
    frust(0, 0.72, 0, 0.44, 0.38, 1.08, 7, coat); // flared tunic
    frust(0, 1.15, 0, 0.40, 0.40, 0.10, 7, darkTrim);
  }
  // Tapered Arms, Shoulder Caps & Neck
  frust(0, 1.72, 0, 0.14, 0.12, 0.28, 7, skin);
  sphere(-0.44, 1.68, -sw * 0.2, 0.15, 0.15, 0.15, coat);
  sphere(0.44, 1.68, sw * 0.2, 0.15, 0.15, 0.15, coat);
  frust(-0.50, 1.00, -sw * 0.8, 0.10, 0.14, 0.74, 6, coat);
  frust(0.50, 1.00, sw * 0.8, 0.10, 0.14, 0.74, 6, coat);
  sphere(-0.50, 0.96, -sw * 0.8, 0.10, 0.10, 0.10, skin);
  sphere(0.50, 0.96, sw * 0.8, 0.10, 0.10, 0.10, skin);

  // Rounded Low-Poly Head (+z front)
  sphere(0, 2.16, 0, 0.30, 0.31, 0.29, skin);
  const noseCol = [Math.max(0, skin[0] - 0.11), Math.max(0, skin[1] - 0.11), Math.max(0, skin[2] - 0.10)];
  const lipCol = [Math.max(0, skin[0] - 0.22), Math.max(0, skin[1] - 0.25), Math.max(0, skin[2] - 0.22)];

  // Eyes (white sclera + distinct colored iris)
  box(-0.11, 2.19, 0.264, 0.10, 0.072, 0.025, [0.96, 0.96, 0.94]);
  box(0.11, 2.19, 0.264, 0.10, 0.072, 0.025, [0.96, 0.96, 0.94]);
  const eyeEm = (trait === "goggles" || trait === "frost_paint" || species === "stag" || species === "wolf") ? 0.45 : 0;
  box(-0.105, 2.19, 0.274, 0.058, 0.058, 0.022, eyeCol, eyeEm);
  box(0.105, 2.19, 0.274, 0.058, 0.058, 0.022, eyeCol, eyeEm);

  // Mythical Animal-Folk Features (Snouts, Beaks, Ears, Horns, Antlers, Tails)
  if (species === "stag") {
    box(0, 2.08, 0.32, 0.16, 0.14, 0.18, noseCol); // muzzle
    box(-0.24, 2.34, -0.02, 0.18, 0.08, 0.06, skin, 0, 0.4); // ears
    box(0.24, 2.34, -0.02, 0.18, 0.08, 0.06, skin, 0, -0.4);
    frust(-0.18, 2.40, 0, 0.04, 0.02, 0.65, 5, [0.52, 0.38, 0.22]); // branching glowing antlers
    frust(0.18, 2.40, 0, 0.04, 0.02, 0.65, 5, [0.52, 0.38, 0.22]);
    box(-0.28, 2.86, 0, 0.24, 0.06, 0.06, [0.68, 0.94, 0.48], 0.45, 0.4);
    box(0.28, 2.86, 0, 0.24, 0.06, 0.06, [0.68, 0.94, 0.48], 0.45, -0.4);
  } else if (species === "fox" || species === "wolf" || species === "panther") {
    const snLen = species === "fox" ? 0.24 : 0.20;
    box(0, 2.08, 0.28 + snLen * 0.4, 0.16, 0.13, snLen, skin); // animal snout
    box(0, 2.12, 0.30 + snLen * 0.85, 0.07, 0.05, 0.05, [0.10, 0.08, 0.08]); // nose tip
    frust(-0.17, 2.36, 0, 0.09, 0.01, 0.26, 4, skin); // pointed ears
    frust(0.17, 2.36, 0, 0.09, 0.01, 0.26, 4, skin);
    const tailCol = species === "fox" ? [0.95, 0.92, 0.86] : skin;
    box(sw * 0.7, 0.92, -0.48, 0.14, 0.14, 0.68, tailCol, 0, sw * 0.5); // swishing tail
  } else if (species === "ram") {
    box(0, 2.08, 0.30, 0.18, 0.14, 0.16, noseCol);
    box(-0.30, 2.32, -0.02, 0.16, 0.12, 0.24, [0.46, 0.38, 0.28], 0, 0.3); // curling ram horns
    box(0.30, 2.32, -0.02, 0.16, 0.12, 0.24, [0.46, 0.38, 0.28], 0, -0.3);
    box(-0.34, 2.18, 0.08, 0.10, 0.14, 0.14, [0.46, 0.38, 0.28]);
    box(0.34, 2.18, 0.08, 0.10, 0.14, 0.14, [0.46, 0.38, 0.28]);
  } else if (species === "falcon" || species === "raven") {
    const bkCol = species === "falcon" ? [0.92, 0.72, 0.20] : [0.14, 0.14, 0.18];
    box(0, 2.10, 0.36, 0.12, 0.10, 0.24, bkCol); // curved beak
    box(0, 2.04, 0.44, 0.08, 0.08, 0.08, bkCol);
    if (species === "raven") frust(0, 1.56, 0, 0.56, 0.36, 0.34, 7, [0.16, 0.14, 0.20]); // feathered shawl
  } else if (species === "owl") {
    sphere(0, 2.16, 0.22, 0.24, 0.20, 0.10, [0.92, 0.90, 0.86]); // pale facial feather disc
    box(0, 2.10, 0.34, 0.09, 0.10, 0.16, [0.88, 0.68, 0.22]); // curved golden beak
    frust(-0.18, 2.34, 0.02, 0.08, 0.01, 0.22, 4, hairCol); // feathered ear tufts
    frust(0.18, 2.34, 0.02, 0.08, 0.01, 0.22, 4, hairCol);
  } else if (species === "bear") {
    box(0, 2.08, 0.31, 0.22, 0.15, 0.18, noseCol); // broad bear snout
    box(0, 2.13, 0.40, 0.10, 0.06, 0.05, [0.10, 0.08, 0.08]); // dark nose
    sphere(-0.22, 2.38, 0, 0.10, 0.10, 0.07, skin); // rounded bear ears
    sphere(0.22, 2.38, 0, 0.10, 0.10, 0.07, skin);
  } else if (species === "lizard") {
    box(0, 2.08, 0.36, 0.18, 0.12, 0.26, skin); // reptilian snout
    box(0, 2.40, -0.04, 0.06, 0.18, 0.34, [0.24, 0.72, 0.42], 0.2); // dorsal crest
    box(sw * 0.6, 0.88, -0.52, 0.14, 0.14, 0.78, skin, 0, sw * 0.4); // tail
  } else {
    // Human Expressive Brows, Nose & Mouth
    box(-0.11, 2.27, 0.268, 0.12, 0.034, 0.025, hairCol);
    box(0.11, 2.27 + (faceStyle === 3 ? 0.02 : 0), 0.268, 0.12, 0.034, 0.025, hairCol);
    box(0, 2.125, 0.285, 0.085, 0.11, 0.08, noseCol);
    box(0, 2.015, 0.268, 0.15, 0.045, 0.03, lipCol);
  }

  // Dramatic Bespoke Main NPC Traits (or generic faceStyle for villagers)
  if (trait === "spectacles" || trait === "cyan_glasses") {
    const gc = trait === "cyan_glasses" ? [0.22, 0.85, 0.98] : [0.85, 0.72, 0.34];
    box(-0.11, 2.19, 0.286, 0.14, 0.10, 0.02, gc, trait === "cyan_glasses" ? 0.35 : 0);
    box(0.11, 2.19, 0.286, 0.14, 0.10, 0.02, gc, trait === "cyan_glasses" ? 0.35 : 0);
    box(0, 2.19, 0.286, 0.09, 0.025, 0.02, gc);
  } else if (trait === "big_mustache" || trait === "curled_mustache") {
    box(0, 2.055, 0.278, 0.28, 0.06, 0.04, hairCol);
    if (trait === "curled_mustache") {
      box(-0.15, 2.08, 0.278, 0.06, 0.06, 0.03, hairCol);
      box(0.15, 2.08, 0.278, 0.06, 0.06, 0.03, hairCol);
    }
  } else if (trait === "full_beard") {
    box(0, 1.94, 0.23, 0.44, 0.22, 0.18, hairCol);
  } else if (trait === "monocle_goatee") {
    box(0.11, 2.19, 0.285, 0.13, 0.11, 0.02, [0.94, 0.78, 0.24], 0.25);
  } else if (trait === "veil") {
    box(0, 1.99, 0.268, 0.46, 0.20, 0.08, coat);
  } else if (trait === "goggles") {
    box(-0.11, 2.19, 0.286, 0.15, 0.12, 0.04, [0.35, 0.96, 0.52], 0.65);
    box(0.11, 2.19, 0.286, 0.15, 0.12, 0.04, [0.35, 0.96, 0.52], 0.65);
  } else if (trait === "frost_paint" || trait === "war_paint" || trait === "dark_kohl") {
    const pc = trait === "frost_paint" ? [0.40, 0.86, 1.0] : trait === "war_paint" ? [0.22, 0.58, 0.24] : [0.16, 0.08, 0.20];
    box(-0.15, 2.11, 0.268, 0.10, 0.055, 0.02, pc, trait === "frost_paint" ? 0.25 : 0);
    box(0.15, 2.11, 0.268, 0.10, 0.055, 0.02, pc, trait === "frost_paint" ? 0.25 : 0);
  } else if (trait === "gold_rune") {
    box(0, 2.31, 0.272, 0.09, 0.09, 0.02, [0.98, 0.82, 0.22], 0.55);
  } else if (trait === "cheek_scar" || trait === "silver_scar") {
    const sc = trait === "silver_scar" ? [0.85, 0.88, 0.94] : [0.64, 0.18, 0.18];
    box(-0.13, 2.16, 0.274, 0.04, 0.20, 0.02, sc, 0, 0.35);
  } else if (trait === "freckles") {
    box(-0.15, 2.11, 0.266, 0.08, 0.04, 0.02, [0.58, 0.34, 0.20]);
    box(0.15, 2.11, 0.266, 0.08, 0.04, 0.02, [0.58, 0.34, 0.20]);
  } else if (species === "human") {
    if (faceStyle === 1 || faceStyle === 4) {
      box(0, 1.93, 0.24, 0.32, 0.14, 0.12, hairCol);
      box(0, 2.05, 0.275, 0.20, 0.04, 0.03, hairCol);
    } else if (faceStyle === 2) {
      box(-0.16, 2.10, 0.262, 0.07, 0.045, 0.02, [0.85, 0.42, 0.42]);
      box(0.16, 2.10, 0.262, 0.07, 0.045, 0.02, [0.85, 0.42, 0.42]);
    } else if (faceStyle === 3) {
      box(-0.13, 2.17, 0.272, 0.03, 0.15, 0.02, [0.55, 0.22, 0.22]);
    } else if (faceStyle === 5) {
      box(0.11, 2.19, 0.282, 0.11, 0.09, 0.02, [0.88, 0.74, 0.30], 0.15);
    }
  }

  // Headgear
  if (head === "helm") frust(0, 2.26, 0, 0.33, 0.24, 0.30, 6, [0.64, 0.70, 0.78]);
  else if (head === "turban") sphere(0, 2.42, 0, 0.35, 0.19, 0.35, [0.88, 0.76, 0.48]);
  else if (head === "hood") frust(0, 2.22, 0, 0.40, 0.04, 0.48, 6, coat);
  else if (head === "hat") { frust(0, 2.38, 0, 0.46, 0.42, 0.08, 8, [0.36, 0.24, 0.14]); frust(0, 2.44, 0, 0.24, 0.18, 0.20, 7, [0.36, 0.24, 0.14]); }
  else if (head === "crown") frust(0, 2.36, 0, 0.30, 0.34, 0.18, 6, [0.58, 0.86, 0.44], 0.25);
  else if (species === "human") sphere(0, 2.28, -0.02, 0.30, 0.22, 0.30, hairCol);

  // Held Props
  if (prop === "staff") {
    frust(0.64, 0.0, 0.1, 0.06, 0.05, 2.8, 5, [0.42, 0.28, 0.16]);
    sphere(0.64, 2.85, 0.1, 0.15, 0.18, 0.15, [0.35, 0.90, 1.0], 0.85);
  } else if (prop === "spear") {
    frust(0.64, 0.0, 0.1, 0.05, 0.04, 3.0, 5, [0.36, 0.24, 0.14]);
    frust(0.64, 3.0, 0.1, 0.12, 0.01, 0.45, 4, [0.74, 0.80, 0.88]);
  } else if (prop === "lantern") {
    box(-0.62, 1.05, 0.2, 0.22, 0.32, 0.22, [1.0, 0.80, 0.35], 0.9);
  } else if (prop === "hammer") {
    frust(0.62, 0.5, 0.2, 0.06, 0.06, 1.4, 5, [0.4, 0.26, 0.14]);
    box(0.62, 1.85, 0.2, 0.44, 0.26, 0.26, [0.55, 0.58, 0.64]);
  } else if (prop === "vials") {
    box(0.45, 1.2, 0.26, 0.20, 0.24, 0.14, [0.35, 0.95, 0.65], 0.7);
  } else {
    box(-0.44, 1.05, -0.1, 0.24, 0.34, 0.28, [0.52, 0.36, 0.20]);
  }
}

function addMangroveTree(mb, x, y, z, s) {
  const bark = [0.24, 0.17, 0.12];
  for (let r = 0; r < 4; r++) {
    const a = (r / 4) * Math.PI * 2 + x * 0.1;
    mb.addBox(x + Math.cos(a) * 1.4 * s, y + 1.4 * s, z + Math.sin(a) * 1.4 * s, 0.4 * s, 3.0 * s, 0.4 * s, bark, 0, a);
  }
  mb.addBox(x, y + 3.4 * s, z, 0.85 * s, 2.8 * s, 0.85 * s, bark);
  mb.addPyramid(x, y + 4.2 * s, z, 3.4 * s, 3.2 * s, 7, [0.14, 0.34, 0.20]);
  mb.addBox(x + 0.8 * s, y + 1.2 * s, z + 0.5 * s, 0.35 * s, 0.35 * s, 0.35 * s, [0.25, 0.92, 0.88], 0.85);
}

function buildWorldMesh() {
  const mb = new MeshBuilder();
  const step = WORLD_SIZE / GRID;
  const heights = Array.from({ length: GRID + 1 }, (_, iz) =>
    Array.from({ length: GRID + 1 }, (_, ix) => getHeight(-HALF + ix * step, -HALF + iz * step))
  );
  const normals = Array.from({ length: GRID + 1 }, (_, iz) =>
    Array.from({ length: GRID + 1 }, (_, ix) => {
      const hl = heights[iz][Math.max(0, ix - 1)], hr = heights[iz][Math.min(GRID, ix + 1)];
      const hd = heights[Math.max(0, iz - 1)][ix], hu = heights[Math.min(GRID, iz + 1)][ix];
      const nx = hl - hr, ny = 2 * step, nz = hd - hu;
      const len = Math.hypot(nx, ny, nz) || 1;
      return [nx / len, ny / len, nz / len];
    })
  );

  for (let iz = 0; iz < GRID; iz++) {
    for (let ix = 0; ix < GRID; ix++) {
      const x0 = -HALF + ix * step, z0 = -HALF + iz * step, x1 = x0 + step, z1 = z0 + step;
      const h00 = heights[iz][ix], h10 = heights[iz][ix + 1], h01 = heights[iz + 1][ix], h11 = heights[iz + 1][ix + 1];
      const slope = 1 - normals[iz][ix][1];
      const col = getTerrainColor(x0 + step * 0.5, z0 + step * 0.5, (h00 + h11) * 0.5, slope);
      const em = Math.hypot(x0 * DIORAMA_SCALE, z0 * DIORAMA_SCALE) < 13 ? 0.08 : 0;
      mb.pushTri([x0, h00, z0], [x0, h01, z1], [x1, h11, z1], col, em, normals[iz][ix]);
      mb.pushTri([x0, h00, z0], [x1, h11, z1], [x1, h10, z0], col, em, normals[iz][ix]);
    }
  }

  // Detailed Crashed & Burning Pact Cart + Spilled Cargo
  const [cartX, cartZ] = toWorld(-6, 110);
  const cy = getHeight(cartX, cartZ);
  mb.addBox(cartX, cy + 0.78, cartZ, 3.6, 0.45, 2.3, [0.36, 0.20, 0.11], 0, 0.38);          // overturned wagon bed
  mb.addBox(cartX - 0.5, cy + 1.25, cartZ + 0.4, 3.4, 0.85, 0.22, [0.30, 0.17, 0.09], 0, 0.38); // splintered side rail
  mb.addBox(cartX + 0.7, cy + 1.15, cartZ - 0.6, 2.8, 0.65, 0.20, [0.24, 0.14, 0.08], 0, 0.55); // charred beam
  mb.addDisc(cartX + 1.65, cy + 0.92, cartZ + 0.85, 0.95, 0.95, 12, [0.28, 0.17, 0.10]);       // wheel 1
  mb.addBox(cartX + 1.65, cy + 0.96, cartZ + 0.85, 0.35, 0.24, 0.35, [0.58, 0.46, 0.22]);      // brass hub
  mb.addDisc(cartX - 2.3, cy + 0.16, cartZ + 1.6, 0.88, 0.88, 12, [0.26, 0.16, 0.09]);         // snapped wheel on ground
  mb.addBox(cartX - 1.9, cy + 0.36, cartZ - 1.2, 0.95, 0.65, 0.85, [0.46, 0.30, 0.16], 0, 0.2);// spilled Pact crate
  mb.addBox(cartX + 2.2, cy + 0.30, cartZ - 0.9, 0.78, 0.52, 0.72, [0.42, 0.28, 0.15], 0, 0.9);// spilled crate 2
  mb.addDisc(cartX + 0.1, cy + 0.98, cartZ - 0.1, 0.9, 0.8, 10, [0.95, 0.36, 0.08], 0.95);     // glowing ember bed

  // Natural Hillside Cave Mouth (tapers smoothly into grassy earth behind it)
  const [ceX, ceZ] = toWorld(0, 121.5);
  const ceY = getHeight(ceX, ceZ);
  mb.addPyramid(ceX, ceY - 0.5, ceZ + 2.4, 7.6, 5.4, 8, [0.30, 0.44, 0.21]);       // main grassy hillock
  mb.addPyramid(ceX, ceY - 0.6, ceZ + 5.8, 9.2, 4.2, 8, [0.32, 0.46, 0.22]);       // rear slope tapering down
  mb.addPyramid(ceX, ceY - 0.6, ceZ + 9.4, 9.6, 2.2, 8, [0.34, 0.48, 0.23]);       // low tail blending into ground
  mb.addBox(ceX - 2.3, ceY + 1.5, ceZ + 0.4, 1.8, 3.2, 3.2, [0.24, 0.25, 0.28], 0, 0.25); // left rock crag
  mb.addBox(ceX + 2.3, ceY + 1.5, ceZ + 0.4, 1.8, 3.2, 3.2, [0.24, 0.25, 0.28], 0, -0.25);// right rock crag
  mb.addBox(ceX - 1.55, ceY + 1.6, ceZ - 0.8, 0.28, 3.2, 0.28, [0.36, 0.23, 0.13]); // mine timber left
  mb.addBox(ceX + 1.55, ceY + 1.6, ceZ - 0.8, 0.28, 3.2, 0.28, [0.36, 0.23, 0.13]); // mine timber right
  mb.addBox(ceX, ceY + 3.15, ceZ - 0.8, 3.6, 0.34, 0.34, [0.36, 0.23, 0.13]);       // mine lintel beam
  mb.addBox(ceX, ceY + 1.5, ceZ + 0.3, 2.9, 3.1, 2.4, [0.015, 0.015, 0.02]);       // dark cave interior

  const [wsX, wsZ] = toWorld(6, 98);
  const wsY = getHeight(wsX, wsZ);
  mb.addBox(wsX, wsY + 2.4, wsZ, 1.6, 4.8, 1.6, [0.48, 0.52, 0.56]);
  mb.addBox(wsX, wsY + 2.9, wsZ, 1.7, 0.9, 1.7, [0.30, 0.90, 1.0], 0.95);

  // Grounded Mirehollow Boardwalk & Monolith Crystal
  for (let bx = 64; bx <= 116; bx += 3) {
    const bz = -20 + Math.sin(bx * 0.12) * 6;
    const [wx, wz] = toWorld(bx, bz);
    const bY = getHeight(wx, wz) + 0.18;
    mb.addBox(wx, bY, wz, 7.2, 0.32, 4.4, [0.45, 0.31, 0.19]);
  }
  const [monX, monZ] = toWorld(126, -58);
  const monY = getHeight(monX, monZ);
  mb.addBox(monX, monY + 4.0, monZ, 2.4, 8.0, 2.4, [0.28, 0.88, 0.84], 0.85);

  for (let i = 0; i < 64; i++) {
    const mx = 56 + hash2(i, 71) * 92, mz = -142 + hash2(i, 83) * 168;
    if (Math.hypot(mx - 116, mz + 24) < 14) continue;
    if (Math.abs(mz - (-20 + Math.sin(mx * 0.12) * 6)) < 5 && mx >= 62 && mx <= 120) continue;
    if (mx < 70 && mz < -46) continue;
    const [wx, wz] = toWorld(mx, mz);
    addMangroveTree(mb, wx, getHeight(wx, wz) - 0.15, wz, 1.1 + hash2(i, 91) * 0.7);
  }

  const [craterFloorY_keep] = [getHeight(0, 0)];
  const craterFloorY = craterFloorY_keep, hengeR = 23;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, sx = Math.cos(a) * hengeR, sz = Math.sin(a) * hengeR, sy = getHeight(sx, sz);
    const hStone = i === 3 ? 6.2 : 8.5;
    mb.addBox(sx, sy + hStone * 0.5 - 0.3, sz, 2.8, hStone, 1.8, [0.26, 0.28, 0.33], 0, a + (i === 3 ? 0.22 : 0));
    mb.addBox(sx * 0.93, sy + hStone * 0.52, sz * 0.93, 0.8, 2.0, 0.8, [0.28, 0.88, 1.0], 0.85, a);
    if (i === 0 || i === 4 || i === 8) {
      const aN = ((i + 1) / 10) * Math.PI * 2;
      mb.addBox((sx + Math.cos(aN) * hengeR) * 0.5, sy + 8.6, (sz + Math.sin(aN) * hengeR) * 0.5, 2.2, 1.4, 15.5, [0.31, 0.33, 0.38], 0, (a + aN) * 0.5);
    }
  }
  mb.addBox(0, craterFloorY + 0.9, 0, 4.5, 1.8, 4.5, [0.26, 0.28, 0.33], 0, 0.3);
  mb.addBox(0, craterFloorY + 2.1, 0, 1.8, 1.0, 1.8, [0.42, 0.82, 1.0], 0.95, 0.3);

  const [canX, canZ] = toWorld(118, 108);
  const canY = getHeight(canX, canZ);
  mb.addBox(canX, canY + 7, canZ, 5.5, 14, 5.5, [0.34, 0.20, 0.12]);
  mb.addPyramid(canX, canY + 12, canZ, 12, 11, 7, [0.16, 0.44, 0.22]);

  // Creative Multi-Scale Groves, Plains Copses, Frostspire Conifers & Desert Palms (~3x terrain-aware)
  const canopyGroves = [[60, 44], [84, 52], [112, 42], [136, 56], [70, 82], [96, 74], [122, 82], [140, 106], [78, 118], [104, 128], [132, 134], [54, 102]];
  for (let i = 0; i < 700; i++) {
    const g = canopyGroves[i % canopyGroves.length];
    const ang = hash2(i, 19) * Math.PI * 2;
    const rad = Math.pow(hash2(i, 23), 0.72) * 28;
    const dx = g[0] + Math.cos(ang) * rad, dz = g[1] + Math.sin(ang) * rad;
    if (dx < 34 || dz < 18 || Math.hypot(dx - 118, dz - 108) < 12 || ringRoadDistD(dx, dz) < 5.0) continue;
    const [wx, wz] = toWorld(dx, dz);
    const wy = getHeight(wx, wz);
    const s = 0.60 + Math.pow(hash2(i, 41), 1.35) * 2.0; // 0.6x saplings to 2.6x towering elders
    const tint = (hash2(i, 61) - 0.5) * 0.08;
    const trunkCol = [0.27 + tint * 0.3, 0.17, 0.10];
    const leafCol = [0.13 + tint * 0.5, 0.37 + tint, 0.18 + tint * 0.3];
    mb.addBox(wx, wy + 1.45 * s, wz, 0.68 * s, 2.9 * s, 0.68 * s, trunkCol);
    if (i % 4 === 0) {
      mb.addBox(wx, wy + 3.4 * s, wz, 3.8 * s, 2.2 * s, 3.8 * s, [leafCol[0] + 0.03, leafCol[1] + 0.04, leafCol[2]]);
    } else {
      mb.addPyramid(wx, wy + 2.5 * s, wz, 2.6 * s, 4.9 * s, 6, leafCol);
      if (s > 1.5) mb.addPyramid(wx, wy + 4.4 * s, wz, 1.9 * s, 3.8 * s, 6, [leafCol[0] + 0.02, leafCol[1] + 0.05, leafCol[2] + 0.02]);
    }
  }
  // Oakhaven Plains & Border Ridge Copses (520 varied trees hugging hills & edges)
  const plainsCopses = [[-16, 62], [22, 68], [-28, 108], [26, 106], [42, 34], [-48, 72], [44, 96], [-18, 42], [-66, 98], [-58, 48], [32, 132], [-24, 134], [48, 12], [-44, 124]];
  for (let i = 0; i < 520; i++) {
    const c = plainsCopses[i % plainsCopses.length];
    const ang = hash2(i, 13) * Math.PI * 2;
    const rad = Math.pow(hash2(i, 37), 0.7) * 26;
    const dx = c[0] + Math.cos(ang) * rad, dz = c[1] + Math.sin(ang) * rad;
    if ((dx > 34 && dz > 16) || (dx > 38 && dz < 32) || dx < -68) continue;
    if (Math.hypot(dx, dz) < 33 || Math.hypot(dx + 38, dz - 92) < 14 || ringRoadDistD(dx, dz) < 5.4) continue;
    const [wx, wz] = toWorld(dx, dz);
    const wy = getHeight(wx, wz);
    if (wy > 28) continue;
    const s = 0.55 + Math.pow(hash2(i, 53), 1.3) * 1.75;
    const tint = (hash2(i, 67) - 0.5) * 0.08;
    mb.addBox(wx, wy + 1.3 * s, wz, 0.62 * s, 2.6 * s, 0.62 * s, [0.30, 0.19, 0.11]);
    mb.addPyramid(wx, wy + 2.3 * s, wz, 2.3 * s, 4.5 * s, 6, [0.16 + tint * 0.4, 0.39 + tint, 0.18]);
  }
  // Frostspire Alpine Snow-Dusted Conifers (240)
  for (let i = 0; i < 240; i++) {
    const dx = -52 + hash2(i, 131) * 104, dz = -140 + hash2(i, 137) * 86;
    if (Math.hypot(dx, dz + 118) < 18 || Math.hypot(dx + 32, dz + 106) < 14 || ringRoadDistD(dx, dz) < 5.2) continue;
    const [wx, wz] = toWorld(dx, dz);
    const wy = getHeight(wx, wz);
    if (wy < 9 || wy > 38) continue;
    const s = 0.65 + hash2(i, 149) * 1.5;
    mb.addBox(wx, wy + 1.3 * s, wz, 0.58 * s, 2.6 * s, 0.58 * s, [0.24, 0.18, 0.14]);
    mb.addPyramid(wx, wy + 2.2 * s, wz, 2.1 * s, 4.0 * s, 6, [0.14, 0.30, 0.24]);
    mb.addPyramid(wx, wy + 3.8 * s, wz, 1.4 * s, 2.8 * s, 6, [0.76, 0.84, 0.90]);
  }
  // Sunreach Oasis Palms & Scrub Trees (80)
  for (let i = 0; i < 80; i++) {
    const a = (i / 80) * Math.PI * 2 + 0.2;
    const r = 13 + (i % 5) * 4.2 + (i > 36 ? 12 : 0);
    const dx = -122 + Math.cos(a) * r, dz = 4 + Math.sin(a) * r;
    if (Math.hypot(dx + 122, dz - 4) < 13 || ringRoadDistD(dx, dz) < 5.0) continue;
    const [wx, wz] = toWorld(dx, dz);
    const wy = getHeight(wx, wz);
    if (wy < 0.8 || wy > 24) continue;
    const s = 0.85 + hash2(i, 163) * 1.05;
    mb.addBox(wx, wy + 2.6 * s, wz, 0.45 * s, 5.2 * s, 0.45 * s, [0.48, 0.34, 0.20]);
    mb.addPyramid(wx, wy + 4.8 * s, wz, 2.8 * s, 1.6 * s, 7, [0.24, 0.48, 0.20]);
  }

  return mb.upload();
}

function buildWaterMesh() {
  const mb = new MeshBuilder();
  const wy = -0.35 * HEIGHT_SCALE;
  const [x0, z0] = toWorld(50, -148), [x1, z1] = toWorld(154, 28);
  const sc = [0.09, 0.38, 0.36];
  mb.pushTri([x0, wy, z0], [x0, wy, z1], [x1, wy, z1], sc, 0.10, [0, 1, 0]);
  mb.pushTri([x0, wy, z0], [x1, wy, z1], [x1, wy, z0], sc, 0.10, [0, 1, 0]);
  const [ox, oz] = toWorld(-122, 4); mb.addDisc(ox, 1.2 * HEIGHT_SCALE, oz, 32, 32, 24, [0.16, 0.68, 0.74], 0.12);
  const [fx, fz] = toWorld(-32, -106); mb.addDisc(fx, 11.0 * HEIGHT_SCALE, fz, 26, 26, 24, [0.22, 0.60, 0.84], 0.08);
  const [px, pz] = toWorld(-38, 92); mb.addDisc(px, 1.6 * HEIGHT_SCALE, pz, 23, 23, 20, [0.18, 0.54, 0.72], 0.08);
  return mb.upload();
}

const worldMesh = buildWorldMesh();
const waterMesh = buildWaterMesh();

function buildStarMesh() {
  const mb = new MeshBuilder();
  const starCols = [[1.0, 0.98, 0.92], [0.82, 0.90, 1.0], [1.0, 0.90, 0.72]];
  for (let i = 0; i < 260; i++) {
    const theta = hash2(i, 101) * Math.PI * 2;
    const phi = 0.14 + hash2(i, 203) * 1.32;
    const r = 320;
    const x = Math.cos(theta) * Math.cos(phi) * r;
    const y = Math.sin(phi) * r;
    const z = Math.sin(theta) * Math.cos(phi) * r;
    const s = 0.55 + hash2(i, 307) * 0.85;
    const col = starCols[i % starCols.length];
    mb.pushTri([x - s, y, z], [x, y + s, z], [x + s, y, z], col, 1.8, [0, 1, 0]);
    mb.pushTri([x - s, y, z], [x + s, y, z], [x, y - s, z], col, 1.8, [0, 1, 0]);
  }
  return mb.upload();
}

function addXCard(mb, x, y, z, w, h, col, em = 0) {
  const hw = w * 0.5;
  for (const ang of [Math.PI * 0.25, -Math.PI * 0.25]) {
    const dx = Math.cos(ang) * hw, dz = Math.sin(ang) * hw;
    // Open-edged crossed diamond/foliage card so it reads see-through & airy
    mb.pushTri([x - dx, y, z - dz], [x + dx, y, z + dz], [x + dx * 0.65, y + h, z + dz * 0.65], col, em, [0, 1, 0]);
    mb.pushTri([x - dx, y, z - dz], [x + dx * 0.65, y + h, z + dz * 0.65], [x - dx * 0.65, y + h, z - dz * 0.65], col, em, [0, 1, 0]);
    mb.pushTri([x - dx * 0.55, y + h * 0.45, z - dz * 0.55], [x + dx * 0.55, y + h * 0.45, z + dz * 0.55], [x, y + h * 1.25, z], col, em, [0, 1, 0]);
  }
}

function buildFoliageMesh() {
  const mb = new MeshBuilder();
  // 12 walkable X-card bush/shrub/young-tree varieties across the 5 biomes
  const VARIETIES = [
    { w: 1.8, h: 1.3, col: [0.22, 0.48, 0.20], em: 0 },    // 0: Oakhaven meadow shrub
    { w: 1.3, h: 1.0, col: [0.58, 0.52, 0.18], em: 0 },    // 1: Golden gorse bush
    { w: 1.2, h: 1.0, col: [0.64, 0.48, 0.12], em: 0 },    // 2: Dark yellow ochre bramble
    { w: 2.2, h: 2.6, col: [0.16, 0.38, 0.22], em: 0 },    // 3: Young woodland sapling
    { w: 2.4, h: 1.7, col: [0.12, 0.34, 0.16], em: 0 },    // 4: Canopy broad fern
    { w: 1.7, h: 1.4, col: [0.24, 0.52, 0.28], em: 0 },    // 5: Canopy moss shrub
    { w: 1.5, h: 2.2, col: [0.20, 0.44, 0.36], em: 0 },    // 6: Mirehollow tall bog reed
    { w: 1.3, h: 1.1, col: [0.18, 0.78, 0.72], em: 0.45 }, // 7: Luminous swamp spore-fern
    { w: 1.4, h: 1.1, col: [0.58, 0.48, 0.26], em: 0 },    // 8: Sunreach dry desert sage
    { w: 1.0, h: 1.8, col: [0.26, 0.44, 0.20], em: 0 },    // 9: Desert agave / cactus cluster
    { w: 1.6, h: 1.5, col: [0.24, 0.38, 0.34], em: 0 },    // 10: Frostspire hardy juniper
    { w: 1.4, h: 1.2, col: [0.64, 0.74, 0.80], em: 0 },    // 11: Frost-dusted alpine scrub
  ];

  for (let i = 0; i < 9500; i++) {
    const dx = (hash2(i, 401) * 2 - 1) * 145;
    const dz = (hash2(i, 503) * 2 - 1) * 145;
    if (Math.hypot(dx, dz) < 27 || ringRoadDistD(dx, dz) < 4.2) continue;
    if (Math.hypot(dx + 122, dz - 4) < 15 || Math.hypot(dx + 32, dz + 106) < 12 || Math.hypot(dx + 38, dz - 92) < 11) continue;
    const [wx, wz] = toWorld(dx, dz);
    const wy = getHeight(wx, wz);
    if (wy < -0.2 || wy > 39) continue;
    const { wFrost, wSun, wMire, wCanopy } = getBiomeWeightsD(dx, dz);
    let vIdx = i % 4; // Plains default (0..3)
    if (wFrost > 0.35) vIdx = 10 + (i % 2);
    else if (wSun > 0.35) vIdx = 8 + (i % 2);
    else if (wMire > 0.35) vIdx = 6 + (i % 2);
    else if (wCanopy > 0.35) vIdx = 3 + (i % 3);
    const v = VARIETIES[vIdx];
    const scale = 0.45 + Math.pow(hash2(i, 607), 1.2) * 1.65; // Wide organic scale range (0.45x tufts to 2.1x bushes)
    addXCard(mb, wx, wy, wz, v.w * scale, v.h * scale, v.col, v.em);
  }
  return mb.upload();
}

const starMesh = buildStarMesh();
const foliageMesh = buildFoliageMesh();

// Procedural Web Audio Engine (zero audio files)
const SoundFX = (() => {
  let ctx = null, windFilter = null, windGain = null, nextCricketAt = 0;
  function ensure() {
    if (!settings.audio) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      windFilter = ctx.createBiquadFilter();
      windFilter.type = "lowpass"; windFilter.frequency.value = 320;
      windGain = ctx.createGain();
      windGain.gain.value = 0.0;
      src.connect(windFilter).connect(windGain).connect(ctx.destination);
      src.start();
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }
  return {
    wake() { ensure(); },
    footstep(jog, inSwamp = false) {
      const c = ensure(); if (!c) return;
      const now = c.currentTime;
      const osc = c.createOscillator(), g = c.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(inSwamp ? 72 : (jog ? 105 : 88), now);
      osc.frequency.exponentialRampToValueAtTime(inSwamp ? 28 : 38, now + 0.09);
      g.gain.setValueAtTime(jog ? 0.065 : 0.045, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.10);
      osc.connect(g).connect(c.destination);
      osc.start(now); osc.stop(now + 0.11);
      if (inSwamp) {
        const nb = c.createBuffer(1, Math.floor(c.sampleRate * 0.11), c.sampleRate);
        const d = nb.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
        const src = c.createBufferSource(); src.buffer = nb;
        const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 680; bp.Q.value = 1.6;
        const sg = c.createGain(); sg.gain.setValueAtTime(0.09, now); sg.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        src.connect(bp).connect(sg).connect(c.destination);
        src.start(now);
      }
    },
    chime(freq = 540, dur = 0.22) {
      const c = ensure(); if (!c) return;
      const now = c.currentTime;
      const osc = c.createOscillator(), g = c.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.25, now + dur);
      g.gain.setValueAtTime(0.04, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(g).connect(c.destination);
      osc.start(now); osc.stop(now + dur + 0.02);
    },
    tick(freq = 420) {
      const c = ensure(); if (!c) return;
      const now = c.currentTime;
      const osc = c.createOscillator(), g = c.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.035, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(g).connect(c.destination);
      osc.start(now); osc.stop(now + 0.055);
    },
    conduitWarp() {
      const c = ensure(); if (!c) return;
      const now = c.currentTime;
      for (const [type, f0, f1, vol] of [["sine", 65, 220, 0.08], ["triangle", 130, 520, 0.045]]) {
        const osc = c.createOscillator(), g = c.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(f0, now);
        osc.frequency.exponentialRampToValueAtTime(f1, now + 9.5);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(vol, now + 2.2);
        g.gain.linearRampToValueAtTime(vol * 1.15, now + 9.2);
        g.gain.exponentialRampToValueAtTime(0.001, now + 10.0);
        osc.connect(g).connect(c.destination);
        osc.start(now); osc.stop(now + 10.1);
      }
    },
    updateAmbient(nowMs, active, isNight, inCave, wFrost, wCanopy) {
      if (!ctx || !windGain || !windFilter) return;
      const t = ctx.currentTime;
      if (!settings.audio || !active) { windGain.gain.setTargetAtTime(0, t, 0.15); return; }
      const targetVol = inCave ? 0.012 : (0.018 + wFrost * 0.032 + wCanopy * 0.01);
      const targetHz = inCave ? 140 : (280 + wFrost * 420 + wCanopy * 110);
      windGain.gain.setTargetAtTime(targetVol, t, 0.35);
      windFilter.frequency.setTargetAtTime(targetHz, t, 0.35);
      if (isNight && !inCave && nowMs > nextCricketAt) {
        nextCricketAt = nowMs + 1800 + Math.random() * 2400;
        for (let p = 0; p < 2; p++) {
          const osc = ctx.createOscillator(), g = ctx.createGain();
          const st = t + p * 0.09;
          osc.type = "sine"; osc.frequency.setValueAtTime(4100 + Math.random() * 350, st);
          g.gain.setValueAtTime(0.008, st);
          g.gain.exponentialRampToValueAtTime(0.0005, st + 0.055);
          osc.connect(g).connect(ctx.destination);
          osc.start(st); osc.stop(st + 0.06);
        }
      }
    },
  };
})();
window.addEventListener("pointerdown", () => SoundFX.wake(), { passive: true });
window.addEventListener("keydown", () => SoundFX.wake(), { passive: true });

// Ambient Non-Interactive Wildlife (Butterflies, Frogs, Foxes by Day; Fireflies at Night)
const CRITTERS = (() => {
  const list = [];
  const bCols = [[0.98, 0.88, 0.24], [0.45, 0.88, 1.0], [1.0, 0.56, 0.24], [0.82, 0.62, 0.98]];
  for (let i = 0; i < 240; i++) {
    const zone = i % 3;
    const cx = zone === 0 ? 0 : zone === 1 ? 95 : -24, cz = zone === 0 ? 82 : zone === 1 ? 95 : 58;
    const dx = cx + (hash2(i, 701) * 2 - 1) * 44, dz = cz + (hash2(i, 709) * 2 - 1) * 44;
    const [wx, wz] = toWorld(dx, dz);
    list.push({ type: "butterfly", wx, wy: getHeight(wx, wz), wz, phase: hash2(i, 719) * 6.28, col: bCols[i % bCols.length] });
  }
  const pondCenters = [[90, -20], [-38, 92], [-122, 4], [76, -34]];
  for (let i = 0; i < 180; i++) {
    const pc = pondCenters[i % pondCenters.length];
    const a = hash2(i, 727) * Math.PI * 2, r = 10 + hash2(i, 733) * 14;
    const [wx, wz] = toWorld(pc[0] + Math.cos(a) * r, pc[1] + Math.sin(a) * r);
    list.push({
      type: "frog", wx, wy: Math.max(0.2, getHeight(wx, wz)), wz,
      yaw: hash2(i, 739) * 6.28, hopProg: 1, wait: hash2(i, 743) * 1.6,
      speed: 3.4 + hash2(i, 745) * 2.4, hopHeight: 0.45 + hash2(i, 747) * 0.4,
    });
  }
  const foxHomes = [[-22, 74], [24, 86], [56, 62], [74, 84], [104, 78], [-16, -68], [34, 48], [88, 112], [-44, 64], [14, 108]];
  for (let i = 0; i < foxHomes.length; i++) {
    const [wx, wz] = toWorld(foxHomes[i][0], foxHomes[i][1]);
    list.push({
      type: "fox", wx, wy: getHeight(wx, wz), wz,
      homeX: wx, homeZ: wz, wanderR: 30, targetX: wx, targetZ: wz,
      yaw: hash2(i, 751) * 6.28, wait: hash2(i, 757) * 2, walkPhase: 0, speed: 4.8,
    });
  }
  for (let i = 0; i < 45; i++) {
    const c = i % 3 === 0 ? [0, 82] : i % 3 === 1 ? [98, 92] : [92, -20];
    const [wx, wz] = toWorld(c[0] + (hash2(i, 761) * 2 - 1) * 44, c[1] + (hash2(i, 769) * 2 - 1) * 44);
    list.push({ type: "firefly", wx, wy: Math.max(0.5, getHeight(wx, wz)), wz, phase: hash2(i, 773) * 6.28, col: i % 2 ? [0.98, 0.92, 0.36] : [0.58, 1.0, 0.45] });
  }
  // 45 dedicated Mirehollow Swamp fireflies visible Day & Night (3x swamp density)
  for (let i = 0; i < 45; i++) {
    const dx = 54 + hash2(i, 853) * 90, dz = -115 + hash2(i, 859) * 136;
    const [wx, wz] = toWorld(dx, dz);
    list.push({ type: "firefly", alwaysOn: true, wx, wy: Math.max(0.3, getHeight(wx, wz)), wz, phase: hash2(i, 863) * 6.28, col: i % 2 ? [0.62, 1.0, 0.48] : [0.42, 0.96, 0.84] });
  }
  for (let i = 0; i < 12; i++) {
    const dx = 60 + hash2(i, 809) * 78, dz = -105 + hash2(i, 811) * 118;
    const [wx, wz] = toWorld(dx, dz);
    list.push({
      type: "gator", wx, wy: getHeight(wx, wz), wz,
      homeX: wx, homeZ: wz, wanderR: 26, targetX: wx, targetZ: wz,
      yaw: hash2(i, 821) * 6.28, wait: hash2(i, 823) * 2.5, walkPhase: 0, speed: 2.1,
    });
  }
  return list;
})();

const MONUMENT_ORBS = (() => {
  const orbs = [];
  const cols = [[0.24, 0.88, 1.0], [0.46, 0.94, 1.0], [0.18, 0.68, 0.98]];
  const [wsX, wsZ] = toWorld(6, 98);
  const [monX, monZ] = toWorld(126, -58);
  const sites = [
    { x: 0, z: 0, y0: getHeight(0, 0) + 1.5, count: 28, rMin: 4, rMax: 25, hSpan: 11.5 },
    { x: wsX, z: wsZ, y0: getHeight(wsX, wsZ) + 1.2, count: 10, rMin: 1.8, rMax: 4.8, hSpan: 4.6 },
    { x: monX, z: monZ, y0: getHeight(monX, monZ) + 1.4, count: 10, rMin: 2.2, rMax: 5.5, hSpan: 7.0 },
  ];
  sites.forEach((s, si) => {
    for (let i = 0; i < s.count; i++) {
      const h1 = hash2(i + si * 50, 911), h2 = hash2(i + si * 50, 919), h3 = hash2(i + si * 50, 929);
      orbs.push({
        cx: s.x, cz: s.z, yBase: s.y0 + h1 * s.hSpan,
        r: s.rMin + h2 * (s.rMax - s.rMin),
        ang0: h3 * Math.PI * 2,
        speed: (i % 2 ? 1 : -1) * (0.45 + h1 * 0.85),
        size: 0.14 + Math.pow(h2, 1.4) * 0.30,
        phase: h3 * 6.28,
        col: cols[i % cols.length],
      });
    }
  });
  return orbs;
})();

function buildCaveMesh() {
  const mb = new MeshBuilder();
  const darkRock = [0.12, 0.13, 0.16];
  const floorRock = [0.14, 0.14, 0.17];
  // Enclosed 36m rock tunnel: x in [-3, 3], y in [0, 5], z in [-35, 3]
  mb.addBox(0, -0.3, -16, 6.6, 0.6, 39, floorRock); // floor
  mb.addBox(0, 5.2, -16, 6.6, 0.6, 39, darkRock);   // ceiling
  mb.addBox(-3.3, 2.5, -16, 0.6, 5.4, 39, darkRock); // west wall
  mb.addBox(3.3, 2.5, -16, 0.6, 5.4, 39, darkRock);  // east wall
  mb.addBox(0, 2.5, 3.3, 6.6, 5.4, 0.6, darkRock);   // back wall behind player
  // Dull glowing exit portal at far end (z = -34)
  mb.addBox(0, 2.2, -34.2, 2.4, 3.2, 0.4, [0.92, 0.62, 0.28], 0.45);
  return mb.upload();
}
const caveMesh = buildCaveMesh();

const npcTagEls = NPC_PLACEMENTS.map((npc) => {
  const el = document.createElement("div");
  el.className = "npc-tag";
  el.textContent = npc.name;
  el.style.display = "none";
  npcLabelLayer.appendChild(el);
  return { npc, el };
});

// ---------------------------------------------------------------------------
// Player State, Dialogue, Beta Modals, Vendors & Test Bench
// ---------------------------------------------------------------------------
const [startX, startZ] = toWorld(0, 117);
const [caveEntX, caveEntZ] = toWorld(0, 121.5);
const player = { x: 0, z: 0, y: 2.3, vy: 0, onGround: true, yaw: 0, pitch: -0.02, bob: 0, isNight: true, inCave: true, dayLight: 0.0, dawnTimer: -1, cycleSec: 0 };
let caveExiting = false;
let caveMoved = false;
let caveCooldown = 0;

const WAYSTONE_WORLD = (() => {
  const [wx, wz] = toWorld(6, 98);
  return { kind: "waystone", id: "waystone", name: "Five-Hearth Waystone", wx, wz };
})();
const CONDUIT_ALTAR = { kind: "conduit", id: "conduit_altar", name: "Great Conduit Stonehenge Altar", wx: 0, wz: 0 };

function cleanSpokenText(rawText) {
  if (!rawText) return "";
  let s = rawText.replace(/\[[^\]]*\]\s*/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/^(?:[A-Z][A-Z _-]+(?:\s*\([^)]*\))?:\s*)/, "").trim();
  s = s.replace(/"\s+"/g, " ");
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1).trim();
  return s || rawText;
}

let dialogueOpen = false;
let ambientDialogOpen = false;
let dlgContinueShownAt = 0;
let pauseOpen = false;
let betaModalOpen = false;
let conduitCutscene = null;

function showConduitOutcomeModal(isFinale) {
  if (!isFinale) {
    openBetaModal(
      "CONDUIT SEAL BARRIER — REJECTED",
      `<p>You hurtled through the Great Conduit Eye, but slammed into the <strong>Five Hearths' fractured barrier</strong> and snapped back to the crater floor.</p>
       <p class="beta-note">Progress: <strong>${state.completedQuests.length} / 5 Quests</strong> completed. Complete 5 quests (or reach 10 Faction Favor points) to shatter the barrier and pass through to the Finale!</p>`,
      [{ label: "Return to Crater", className: "hud-btn", onClick: closeBetaModal }]
    );
    return;
  }
  const topTraj = Object.entries(state.trajectoryScores).sort((a, b) => b[1] - a[1])[0];
  const hasTwist = state.inventory.includes("pact_seal") || (state.inventory.includes("leyline_readings") && state.inventory.includes("zahir_water_ledger"));
  openBetaModal(
    "FINALE REACHED! (PLAYTEST BETA)",
    `<p><strong>You pierced the Conduit Eye! That concludes the playtest beta version — stay tuned for the playable Finale beyond the portal.</strong></p>
     <div class="beta-note">
       <div><strong>Dominant Faction:</strong> ${topTraj[0].replace(/_/g, " ").toUpperCase()} (${topTraj[1]} pts)</div>
       <div><strong>Quests Completed:</strong> ${state.completedQuests.length} (${state.messyQuests.length} Messy)</div>
       <div><strong>Silver Held:</strong> ${state.player.silver} Silver</div>
       <div><strong>Hollywood Twist Ready:</strong> ${hasTwist ? "YES (Cross-Biome Leverage Held)" : "No"}</div>
     </div>`,
    [
      { label: "Keep Exploring World", className: "choice-btn", onClick: closeBetaModal },
      { label: "Open Test Bench / Title", className: "hud-btn", onClick: () => { closeBetaModal(); startOverlay.classList.remove("hidden"); } }
    ]
  );
}

function finishConduitCutscene(aborted = false) {
  if (!conduitCutscene) return;
  const isFin = conduitCutscene.isFinale;
  conduitCutscene = null;
  hudEl.classList.remove("hidden");
  if (!aborted) {
    SoundFX.tick(isFin ? 660 : 95);
    fadeOverlay.classList.add("active");
    setTimeout(() => {
      if (!isFin) {
        player.x = 0; player.z = 12;
        player.y = getHeight(0, 12) + 2.4;
        player.vy = 0; player.onGround = true;
      }
      fadeOverlay.classList.remove("active");
      showConduitOutcomeModal(isFin);
    }, 260);
  } else {
    relockPointer();
  }
}

function startConduitCutscene(isFinale) {
  dialogueOpen = false;
  pauseOpen = false;
  betaModalOpen = false;
  hudEl.classList.add("hidden");
  interactPrompt.classList.add("hidden");
  conduitCutscene = { t: 0, yaw: 0, pitch: 0, isFinale };
  SoundFX.conduitWarp();
  if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
    try { Promise.resolve(canvas.requestPointerLock()).catch(() => {}); } catch {}
  }
}
let activeDialogRow = null;
let activeDialogNpc = null;
let seenInDialogSession = new Set();

function isClimaxUnlocked() {
  return Boolean(state.endingUnlocked || state.completedQuests.length >= 5);
}

function getMissionTargetsForQuest(qId) {
  const q = QUESTS.find((x) => x.id === qId);
  const obj = QUEST_OBJECTIVES.find((o) => o.questId === qId);
  if (!q || !obj) return [];
  if (state.flags[`${q.giver}_quest_ready`]) {
    const giverNpc = NPC_PLACEMENTS.find((n) => n.id === q.giver);
    if (giverNpc) return [{ label: `Return to ${giverNpc.name} (${q.title})`, wx: giverNpc.wx, wz: giverNpc.wz }];
  }
  if (obj.gateItem && !state.inventory.includes(obj.gateItem)) {
    const item = ITEMS[obj.gateItem];
    if (item && state.player.silver >= (item.price || 0)) {
      const vendors = NPC_PLACEMENTS.filter((n) => !state.deadNpcs.includes(n.id) && VENDOR_MAP[n.id] === item.vendor);
      if (vendors.length > 0) {
        return vendors.map((v) => ({
          label: `Buy ${item.name} from ${v.name} (${q.title})`,
          wx: v.wx, wz: v.wz,
        }));
      }
    }
  }
  return [{ label: `${q.title}: ${obj.label}`, wx: obj.wx, wz: obj.wz }];
}

function getActiveObjectiveForNav() {
  if (isClimaxUnlocked()) return { label: "Great Conduit Stonehenge (FINALE READY!)", wx: 0, wz: 0 };
  if (state.trackedQuest && state.activeQuests.includes(state.trackedQuest)) {
    const targets = getMissionTargetsForQuest(state.trackedQuest);
    if (targets.length > 0) return targets[0];
  }
  if (!state.flags.courier_done) {
    const courier = NPC_PLACEMENTS[0];
    return { label: "Dying Pact Courier", wx: courier.wx, wz: courier.wz };
  }
  if (state.metNpcs.length === 0) {
    return { label: "Oakhaven Village (Elder Maren)", wx: NPC_PLACEMENTS[1].wx, wz: NPC_PLACEMENTS[1].wz };
  }
  return null;
}

function openBetaModal(title, htmlBody, buttons) {
  betaModalOpen = true;
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  betaTitle.textContent = title;
  betaBody.innerHTML = htmlBody;
  betaActions.innerHTML = "";
  for (const b of buttons) {
    const btn = document.createElement("button");
    btn.className = b.className || "choice-btn";
    btn.innerHTML = b.label;
    btn.addEventListener("click", b.onClick);
    betaActions.appendChild(btn);
  }
  betaModal.classList.remove("hidden");
}

function relockPointer() {
  if (dialogueOpen || pauseOpen || betaModalOpen || !startOverlay.classList.contains("hidden")) return;
  if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
    try { Promise.resolve(canvas.requestPointerLock()).catch(() => {}); } catch {}
  }
}

function closeBetaModal() {
  betaModalOpen = false;
  betaModal.classList.add("hidden");
  relockPointer();
}
betaCloseBtn.addEventListener("click", closeBetaModal);

function openVendorShop(npc) {
  const vendorId = VENDOR_MAP[npc.id];
  const wares = Object.values(ITEMS).filter((it) => it.vendor === vendorId);
  const renderShop = () => {
    const rowsHtml = wares.map((it) => {
      const owned = state.inventory.includes(it.id);
      return `<div class="shop-row">
        <div><strong>${it.name}</strong><div class="test-item-sub">${it.description || ""}</div></div>
        <button class="hud-btn buy-btn" data-id="${it.id}" ${owned || state.player.silver < it.price ? "disabled" : ""}>
          ${owned ? "Owned" : `${it.price} Silver`}
        </button>
      </div>`;
    }).join("");
    openBetaModal(
      `${npc.name.toUpperCase()} — VENDOR SHOP (${state.player.silver} Silver)`,
      rowsHtml || "<p>No wares available.</p>",
      [{ label: "Done Shopping", className: "hud-btn", onClick: closeBetaModal }]
    );
    betaBody.querySelectorAll(".buy-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const it = ITEMS[btn.dataset.id];
        if (!it || state.inventory.includes(it.id) || state.player.silver < it.price) return;
        state.player.silver -= it.price;
        state.inventory.push(it.id);
        toast(`Purchased ${it.name}!`);
        autoSave();
        renderShop();
      });
    });
  };
  renderShop();
}

function openScriptRowDialogue(row, titleOverride = null) {
  if (!row) return;
  dialogueOpen = true;
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  activeDialogRow = row;
  dlgNameplate.textContent = titleOverride || `${(row.npc_name || "SYSTEM").toUpperCase()} — ${(row.village || "SHATTERED RING").toUpperCase()}`;
  dlgText.textContent = cleanSpokenText(row.text);
  dlgChoices.innerHTML = "";
  dlgContinue.classList.add("hidden");

  const logs = applyScriptEffects(row.effects_raw, state, row.npc_id, QUESTS);
  for (const l of logs) toast(l);

  if (row.choices && row.choices.length > 0) {
    row.choices.forEach((ch, idx) => {
      const btn = document.createElement("button");
      btn.className = "choice-btn";
      const hints = getChoiceFactionHints(row, ch, idx, row.npc_id)
        .map((h) => `<span class="faction-hint ${h.delta >= 0 ? "pos" : "neg"}">${h.delta >= 0 ? "+" : ""}${h.delta} ${h.name}</span>`)
        .join("");
      btn.innerHTML = `<span class="keycap">${idx + 1}</span> <span class="lever-tag lever-${ch.lever}">[${ch.lever}]</span> ${ch.label} ${hints}`;
      btn.addEventListener("click", () => {
        const cLogs = applyChoiceSelection(row, ch, idx, state, row.npc_id, QUESTS);
        for (const l of cLogs) toast(l);
        autoSave();
        if (ch.response) {
          dlgText.textContent = cleanSpokenText(ch.response);
          dlgChoices.innerHTML = "";
          dlgContinue.classList.remove("hidden");
          dlgContinueShownAt = performance.now();
        } else {
          closeDialogue(false);
        }
      });
      dlgChoices.appendChild(btn);
    });
  } else {
    dlgContinue.classList.remove("hidden");
    dlgContinueShownAt = performance.now();
  }
  dialogueOverlay.classList.remove("hidden");
}

function openNpcDialogue(npc) {
  SoundFX.chime(520, 0.18);
  if (npc.kind === "waystone") {
    openBetaModal(
      "FIVE-HEARTH WAYSTONE — OAKHAVEN RIM",
      '<p>"FIVE HEARTHS BOUND THE GREAT CONDUIT. WHEN THE PACT SEAL SHATTERS, ONLY THE WAYFINDER REMEMBERS."</p><p class="beta-note">Scratched into the base: "THE QUOTAS ARE A LIE. CHECK THE WATER LEDGER."</p>',
      [{ label: "Close", className: "hud-btn", onClick: closeBetaModal }]
    );
    return;
  }

  if (npc.kind === "conduit") {
    startConduitCutscene(isClimaxUnlocked());
    return;
  }

  if (npc.kind === "ambient") {
    const bgRef = BACKGROUND_NPCS.find((b) => b.id === npc.id);
    if (bgRef) bgRef.yaw = Math.atan2(player.x - bgRef.wx, player.z - bgRef.wz);
    dialogueOpen = true;
    ambientDialogOpen = true;
    dlgContinueShownAt = performance.now();
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    activeDialogRow = null;
    activeDialogNpc = null;
    dlgNameplate.textContent = npc.roleLabel || "VILLAGER";
    dlgText.textContent = AMBIENT_BARKS[Math.floor(Math.random() * AMBIENT_BARKS.length)];
    dlgChoices.innerHTML = "";
    dlgContinue.classList.add("hidden");
    const byeBtn = document.createElement("button");
    byeBtn.className = "choice-btn";
    byeBtn.innerHTML = `<span class="keycap">Click / Any Key</span> Safe travels.`;
    byeBtn.addEventListener("click", () => closeDialogue(true));
    dlgChoices.appendChild(byeBtn);
    dialogueOverlay.classList.remove("hidden");
    return;
  }

  if (npc.kind === "objective") {
    handleQuestObjectiveInteract(npc);
    return;
  }

  if (state.deadNpcs.includes(npc.id)) {
    toast(`${npc.name} is deceased.`);
    return;
  }

  activeDialogNpc = npc;
  seenInDialogSession = new Set();
  const row = selectDialogueForNpc(npc.id, state, DIALOGUES);
  if (!row) return;
  if (row.state === "DONE_BARK") {
    dialogueOpen = true;
    ambientDialogOpen = !VENDOR_MAP[npc.id];
    if (ambientDialogOpen) dlgContinueShownAt = performance.now();
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    activeDialogRow = row;
    dlgNameplate.textContent = npc.name.toUpperCase();
    dlgText.textContent = AMBIENT_BARKS[Math.floor(Math.random() * AMBIENT_BARKS.length)];
    dlgChoices.innerHTML = "";
    dlgContinue.classList.add("hidden");
    const byeBtn = document.createElement("button");
    byeBtn.className = "choice-btn";
    byeBtn.innerHTML = `<span class="keycap">${VENDOR_MAP[npc.id] ? "1" : "Click / Any Key"}</span> Safe travels.`;
    byeBtn.addEventListener("click", () => closeDialogue(true));
    dlgChoices.appendChild(byeBtn);
    if (VENDOR_MAP[npc.id]) {
      const shopBtn = document.createElement("button");
      shopBtn.className = "choice-btn";
      shopBtn.innerHTML = `<span class="keycap">$</span> <span class="lever-tag lever-LEVERAGE">[VENDOR]</span> Browse ${npc.name}'s Wares`;
      shopBtn.addEventListener("click", () => {
        closeDialogue(true, true);
        openVendorShop(npc);
      });
      dlgChoices.appendChild(shopBtn);
    }
    dialogueOverlay.classList.remove("hidden");
    return;
  }
  seenInDialogSession.add(row.scene_id);
  openScriptRowDialogue(row, `${npc.name.toUpperCase()} — ${(row.village || "SHATTERED RING").toUpperCase()}`);

  // Add Shop button for the 5 Vendors
  if (VENDOR_MAP[npc.id]) {
    const shopBtn = document.createElement("button");
    shopBtn.className = "choice-btn";
    shopBtn.innerHTML = `<span class="keycap">$</span> <span class="lever-tag lever-LEVERAGE">[VENDOR]</span> Browse ${npc.name}'s Wares`;
    shopBtn.addEventListener("click", () => {
      closeDialogue(true, true);
      openVendorShop(npc);
    });
    dlgChoices.appendChild(shopBtn);
  }
}

function handleQuestObjectiveInteract(obj) {
  const q = QUESTS.find((x) => x.id === obj.questId);
  if (obj.gateItem && !state.inventory.includes(obj.gateItem)) {
    const item = ITEMS[obj.gateItem];
    const seller = Object.entries(VENDOR_MAP).find(([, vId]) => vId === item?.vendor)?.[0] || "a vendor";
    openBetaModal(
      `LOCKED: ${obj.label.toUpperCase()}`,
      `<p>Requires <strong>${item ? item.name : obj.gateItem}</strong> (${item ? item.price : "?"} Silver).</p>
       <p class="beta-note">Purchase it from <strong>${seller.toUpperCase()}</strong> or use the Title Test Bench to jump in pre-equipped.</p>`,
      [{ label: "Got It", className: "hud-btn", onClick: closeBetaModal }]
    );
    return;
  }

  // Trigger Mid-Quest Intercept first if applicable
  if (obj.interceptId && !state.flags[`${obj.interceptId}_seen`]) {
    state.flags[`${obj.interceptId}_seen`] = true;
    const intRow = DIALOGUES.find((d) => d.scene_id === obj.interceptId);
    if (intRow) {
      openScriptRowDialogue(intRow, `MID-QUEST INTERCEPT (${obj.interceptId})`);
      return;
    }
  }

  const actions = [
    {
      label: "✅ Complete Cleanly (Beta Skip)",
      className: "choice-btn",
      onClick: () => {
        state.flags[`${obj.giver}_quest_accepted`] = true;
        state.flags[`${obj.giver}_quest_ready`] = true;
        state.flags[`${obj.giver}_quest_messy`] = false;
        if (obj.rewardItem && !state.inventory.includes(obj.rewardItem)) state.inventory.push(obj.rewardItem);
        toast(`Objective complete (Clean)! Return to ${obj.giver.toUpperCase()}.`);
        autoSave();
        closeBetaModal();
      }
    },
    {
      label: "⚠️ Force Through (Messy Outcome)",
      className: "choice-btn",
      onClick: () => {
        state.flags[`${obj.giver}_quest_accepted`] = true;
        state.flags[`${obj.giver}_quest_ready`] = true;
        state.flags[`${obj.giver}_quest_messy`] = true;
        if (obj.rewardItem && !state.inventory.includes(obj.rewardItem)) state.inventory.push(obj.rewardItem);
        toast(`Objective forced (Messy)! Return to ${obj.giver.toUpperCase()}.`);
        autoSave();
        closeBetaModal();
      }
    }
  ];

  if (obj.killId && (state.inventory.includes("gideon_neurotoxin") || obj.killId === "KILL_002" || obj.killId === "KILL_004" || obj.killId === "KILL_005")) {
    actions.push({
      label: `☠️ Assassinate ${obj.killTarget.toUpperCase()} (${obj.killId})`,
      className: "choice-btn",
      onClick: () => {
        closeBetaModal();
        const kRow = DIALOGUES.find((d) => d.scene_id === obj.killId);
        if (!state.deadNpcs.includes(obj.killTarget)) state.deadNpcs.push(obj.killTarget);
        state.flags[`${obj.killTarget}_dead`] = true;
        state.flags[`${obj.giver}_quest_ready`] = true;
        autoSave();
        if (kRow) openScriptRowDialogue(kRow, `ASSASSINATION (${obj.killId})`);
        else toast(`${obj.killTarget.toUpperCase()} eliminated!`);
      }
    });
  }

  openBetaModal(
    `BETA OBJECTIVE: ${q ? q.title.toUpperCase() : obj.label}`,
    `<p>${q ? q.objective : obj.label}</p>
     <p class="beta-note"><strong>Beta Playtest Note:</strong> ${obj.note} Click below to resolve this step and advance the story.</p>`,
    actions
  );
}

function renderNpcFaceSvg(npc, muted = false) {
  const p = NPC_PLACEMENTS.find((x) => x.id === npc.id);
  if (!p) return "";
  const rgb = (c) => `rgb(${Math.round(c[0]*255)},${Math.round(c[1]*255)},${Math.round(c[2]*255)})`;
  const skin = rgb(p.skin), coat = rgb(p.coat), hair = rgb(p.hairCol), eye = rgb(p.eyeCol);
  const t = p.trait;
  let extra = "";
  if (t === "spectacles" || t === "cyan_glasses") {
    const gc = t === "cyan_glasses" ? "#45e2ff" : "#d9b854";
    extra += `<rect x="18" y="30" width="14" height="10" rx="2" fill="none" stroke="${gc}" stroke-width="2.2"/><rect x="40" y="30" width="14" height="10" rx="2" fill="none" stroke="${gc}" stroke-width="2.2"/><line x1="32" y1="35" x2="40" y2="35" stroke="${gc}" stroke-width="2"/>`;
  } else if (t === "goggles") {
    extra += `<circle cx="25" cy="35" r="7" fill="#52f582" stroke="#333" stroke-width="2.2"/><circle cx="47" cy="35" r="7" fill="#52f582" stroke="#333" stroke-width="2.2"/>`;
  } else if (t === "big_mustache" || t === "curled_mustache") {
    extra += `<path d="M22,47 Q36,42 50,47 Q46,53 36,49 Q26,53 22,47 Z" fill="${hair}"/>`;
  } else if (t === "full_beard") {
    extra += `<path d="M18,43 Q36,68 54,43 L52,55 Q36,68 20,55 Z" fill="${hair}"/>`;
  } else if (t === "monocle_goatee") {
    extra += `<circle cx="47" cy="35" r="6.5" fill="none" stroke="#f0c848" stroke-width="2.2"/><polygon points="32,51 40,51 36,61" fill="${hair}"/>`;
  } else if (t === "veil") {
    extra += `<rect x="18" y="42" width="36" height="18" rx="4" fill="${coat}"/>`;
  } else if (t === "cheek_scar" || t === "silver_scar") {
    extra += `<line x1="20" y1="28" x2="29" y2="48" stroke="${t === "silver_scar" ? "#dce4f0" : "#a82e2e"}" stroke-width="2.4"/>`;
  } else if (t === "gold_rune") {
    extra += `<polygon points="36,19 40,24 36,29 32,24" fill="#fae042"/>`;
  } else if (t === "frost_paint" || t === "war_paint" || t === "dark_kohl") {
    const pc = t === "frost_paint" ? "#66dcff" : t === "war_paint" ? "#3b963d" : "#2b1536";
    extra += `<rect x="19" y="40" width="9" height="4" fill="${pc}"/><rect x="44" y="40" width="9" height="4" fill="${pc}"/>`;
  } else if (t === "freckles") {
    extra += `<circle cx="23" cy="42" r="1.3" fill="#8c5432"/><circle cx="27" cy="43" r="1.3" fill="#8c5432"/><circle cx="45" cy="42" r="1.3" fill="#8c5432"/><circle cx="49" cy="43" r="1.3" fill="#8c5432"/>`;
  }
  const hat = p.head === "turban" ? `<ellipse cx="36" cy="18" rx="22" ry="11" fill="#e0c27a"/>`
    : p.head === "helm" ? `<path d="M15,28 Q36,6 57,28 Z" fill="#a2b2c7"/>`
    : p.head === "hood" ? `<path d="M12,52 Q16,8 36,8 Q56,8 60,52 L54,26 Q36,16 18,26 Z" fill="${coat}"/>`
    : p.head === "hat" ? `<ellipse cx="36" cy="19" rx="26" ry="5" fill="#5c3d24"/><rect x="23" y="10" width="26" height="10" rx="3" fill="#5c3d24"/>`
    : p.head === "crown" ? `<path d="M18,23 L24,12 L30,20 L36,10 L42,20 L48,12 L54,23 Z" fill="#94db70"/>`
    : `<path d="M17,28 Q36,10 55,28 Z" fill="${hair}"/>`;
  const sp = p.species || "human";
  let spOverlay = "";
  if (sp === "stag") spOverlay = `<path d="M22,18 L14,4 M18,12 L10,10 M50,18 L58,4 M54,12 L62,10" stroke="#9be36b" stroke-width="2.6" stroke-linecap="round"/>`;
  else if (sp === "fox" || sp === "wolf" || sp === "panther") spOverlay = `<polygon points="16,26 20,7 29,20" fill="${skin}"/><polygon points="56,26 52,7 43,20" fill="${skin}"/>`;
  else if (sp === "ram") spOverlay = `<path d="M18,22 Q6,18 11,34 M54,22 Q66,18 61,34" fill="none" stroke="#856e50" stroke-width="4" stroke-linecap="round"/>`;
  else if (sp === "falcon" || sp === "raven") spOverlay = `<polygon points="32,39 40,39 36,48" fill="${sp === "falcon" ? "#ebc238" : "#22222c"}"/>`;
  else if (sp === "owl") spOverlay = `<polygon points="18,22 24,8 30,20" fill="${hair}"/><polygon points="54,22 48,8 42,20" fill="${hair}"/><polygon points="33,38 39,38 36,46" fill="#e0ad38"/>`;
  else if (sp === "bear") spOverlay = `<circle cx="20" cy="20" r="6" fill="${skin}"/><circle cx="52" cy="20" r="6" fill="${skin}"/>`;
  return `<svg viewBox="0 0 72 72" class="npc-portrait-svg${muted ? " muted" : ""}">
    <rect width="72" height="72" rx="6" fill="#0d1522"/>
    <path d="M12,72 Q14,54 36,54 Q58,54 60,72 Z" fill="${coat}"/>
    ${spOverlay}
    <circle cx="36" cy="37" r="18" fill="${skin}"/>
    <ellipse cx="26" cy="35" rx="4.2" ry="3.2" fill="#f7f7f2"/><ellipse cx="46" cy="35" rx="4.2" ry="3.2" fill="#f7f7f2"/>
    <circle cx="26" cy="35" r="2.3" fill="${eye}"/><circle cx="46" cy="35" r="2.3" fill="${eye}"/>
    <path d="M31,47 Q36,50 41,47" fill="none" stroke="#42261e" stroke-width="1.8" stroke-linecap="round"/>
    ${hat}${extra}
  </svg>`;
}

function openNpcNotePrompt(npc) {
  if (!state.npcNotes) state.npcNotes = {};
  const existing = state.npcNotes[npc.id] || "";
  openBetaModal(
    `JOURNAL NOTES: ${npc.name.toUpperCase()}`,
    `<div class="note-prompt-head">
       ${renderNpcFaceSvg(npc)}
       <div>
         <div class="contact-name">${npc.name}</div>
         <p style="margin-top:4px;">Record your notes, suspicions, or reminders about this person:</p>
       </div>
     </div>
     <textarea id="npcNoteInput" class="note-textarea" rows="3" placeholder="e.g. Wants the Pact Seal... seems untrustworthy...">${existing.replace(/</g, "&lt;")}</textarea>`,
    [
      {
        label: "Save Notes",
        className: "choice-btn",
        onClick: () => {
          const val = (document.getElementById("npcNoteInput")?.value || "").trim();
          state.npcNotes[npc.id] = val;
          autoSave();
          closeBetaModal();
          if (!pauseOpen) toast(val ? `Notes saved for ${npc.name}.` : `Cleared notes for ${npc.name}.`);
          else renderContactsTab();
        }
      },
      { label: "Skip", className: "hud-btn", onClick: closeBetaModal }
    ]
  );
  setTimeout(() => document.getElementById("npcNoteInput")?.focus(), 40);
}

function closeDialogue(forceClose = false, skipRelock = false) {
  if (
    !forceClose &&
    activeDialogNpc &&
    activeDialogRow &&
    activeDialogRow.scene_id !== "SYS_001" &&
    activeDialogRow.state !== "DONE_BARK" &&
    !activeDialogRow.scene_id.startsWith("REMINDER_") &&
    !activeDialogRow.scene_id.startsWith("INT_") &&
    !activeDialogRow.scene_id.startsWith("KILL_")
  ) {
    const nextRow = selectDialogueForNpc(activeDialogNpc.id, state, DIALOGUES);
    if (nextRow && !seenInDialogSession.has(nextRow.scene_id) && nextRow.state !== "REMINDER") {
      seenInDialogSession.add(nextRow.scene_id);
      openScriptRowDialogue(nextRow, `${activeDialogNpc.name.toUpperCase()} — ${(nextRow.village || "SHATTERED RING").toUpperCase()}`);
      if (VENDOR_MAP[activeDialogNpc.id]) {
        const npcRef = activeDialogNpc;
        const shopBtn = document.createElement("button");
        shopBtn.className = "choice-btn";
        shopBtn.innerHTML = `<span class="keycap">$</span> <span class="lever-tag lever-LEVERAGE">[VENDOR]</span> Browse ${npcRef.name}'s Wares`;
        shopBtn.addEventListener("click", () => {
          closeDialogue(true, true);
          openVendorShop(npcRef);
        });
        dlgChoices.appendChild(shopBtn);
      }
      autoSave();
      return;
    }
  }

  dialogueOpen = false;
  ambientDialogOpen = false;
  dialogueOverlay.classList.add("hidden");
  if (activeDialogRow?.scene_id === "SYS_001") {
    state.flags.courier_done = true;
    state.hasLantern = true;
    state.lanternLit = true;
    lanternBtn.classList.remove("hidden");
    lanternStateEl.textContent = "ON";
    player.dawnTimer = 0;
    player.isNight = false;
    timeStateEl.textContent = "DAWN";
    timePhasePill.textContent = "🌅 DAWN";
    toast("Golden dawn begins to break over Oakhaven Valley — the Shattered Ring is yours to explore.");
  }
  activeDialogRow = null;
  activeDialogNpc = null;
  seenInDialogSession.clear();
  autoSave();
  if (!skipRelock) relockPointer();
}
dlgContinue.addEventListener("click", (e) => { e.stopPropagation(); closeDialogue(false); });
window.addEventListener("click", () => {
  if (!dialogueOpen || betaModalOpen || pauseOpen) return;
  if (performance.now() - dlgContinueShownAt < 140) return;
  if (ambientDialogOpen) closeDialogue(true);
  else if (!dlgContinue.classList.contains("hidden")) closeDialogue(false);
});

const AIM_COS = Math.cos((10 * Math.PI) / 180);
function isAimedAt(tx, tz, maxDist) {
  const dx = tx - player.x, dz = tz - player.z;
  const d = Math.hypot(dx, dz);
  if (d > maxDist) return false;
  if (d < 0.05) return true;
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  return (dx * fx + dz * fz) / d >= AIM_COS;
}

function getNearbyTarget() {
  let best = null, bestD = 11;
  for (const npc of NPC_PLACEMENTS) {
    if (state.deadNpcs.includes(npc.id)) continue;
    if (npc.id === "courier" && state.flags.courier_done) continue;
    if (!isAimedAt(npc.wx, npc.wz, bestD)) continue;
    const d = Math.hypot(player.x - npc.wx, player.z - npc.wz);
    if (d < bestD) { bestD = d; best = npc; }
  }
  for (const obj of QUEST_OBJECTIVES) {
    if (!state.activeQuests.includes(obj.questId) && !isTestBenchMode) continue;
    if (state.flags[`${obj.giver}_quest_ready`]) continue;
    if (!isAimedAt(obj.wx, obj.wz, bestD)) continue;
    const d = Math.hypot(player.x - obj.wx, player.z - obj.wz);
    if (d < bestD) { bestD = d; best = { ...obj, kind: "objective", name: obj.label }; }
  }
  if (isAimedAt(WAYSTONE_WORLD.wx, WAYSTONE_WORLD.wz, bestD)) {
    const dw = Math.hypot(player.x - WAYSTONE_WORLD.wx, player.z - WAYSTONE_WORLD.wz);
    if (dw < bestD) { bestD = dw; best = WAYSTONE_WORLD; }
  }
  if (isAimedAt(CONDUIT_ALTAR.wx, CONDUIT_ALTAR.wz, bestD)) {
    const dc = Math.hypot(player.x - CONDUIT_ALTAR.wx, player.z - CONDUIT_ALTAR.wz);
    if (dc < bestD) { bestD = dc; best = CONDUIT_ALTAR; }
  }
  if (!best) {
    let bgBestD = 7.5;
    for (const bg of BACKGROUND_NPCS) {
      if (!isAimedAt(bg.wx, bg.wz, bgBestD)) continue;
      const d = Math.hypot(player.x - bg.wx, player.z - bg.wz);
      if (d < bgBestD) { bgBestD = d; best = { ...bg, kind: "ambient", name: bg.roleLabel }; }
    }
  }
  return best;
}

// Title Screen: 3 Live Save Slots, Title Settings & Test Bench
function renderTitleSlots() {
  saveSlotsContainer.innerHTML = "";
  for (let slot = 1; slot <= 3; slot++) {
    const data = loadSlot(slot);
    const card = document.createElement("div");
    card.className = "slot-card" + (data ? " occupied" : "");
    if (!data) {
      card.innerHTML = `
        <div>
          <div class="slot-title">Save Slot ${slot} &mdash; [Empty]</div>
          <div class="slot-sub">Awaken in the cave &bull; Full 3D Shattered Ring playthrough</div>
        </div>
        <div class="slot-actions">
          <button class="start-btn start-slot-btn" style="padding:8px 16px;font-size:13px;">Start New Game &#9656;</button>
        </div>
      `;
      card.querySelector(".start-slot-btn").addEventListener("click", () => startNewSlot(slot));
    } else {
      const doneCount = (data.completedQuests || []).length;
      const silver = data.player?.silver || 0;
      const phase = data.timeOfDay?.phase || "NIGHT";
      card.innerHTML = `
        <div>
          <div class="slot-title">Save Slot ${slot} &mdash; ${doneCount}/5 Quests</div>
          <div class="slot-sub">${silver} Silver &bull; ${phase} &bull; ${(data.metNpcs || []).length}/15 Contacts</div>
        </div>
        <div class="slot-actions">
          <button class="hud-btn cont-slot-btn">Continue &#9656;</button>
          <button class="hud-btn erase-slot-btn">Erase</button>
        </div>
      `;
      card.querySelector(".cont-slot-btn").addEventListener("click", () => continueSavedSlot(slot, data));
      card.querySelector(".erase-slot-btn").addEventListener("click", () => {
        if (confirm(`Erase Save Slot ${slot}?`)) { eraseSlot(slot); renderTitleSlots(); }
      });
    }
    saveSlotsContainer.appendChild(card);
  }
}

function enterCaveIntro() {
  player.inCave = true;
  player.x = 0; player.z = 0; player.y = 2.3; player.yaw = 0; player.pitch = -0.02;
  player.isNight = true;
  caveExiting = false;
  caveMoved = false;
  hudEl.classList.add("hidden");
  caveHint.classList.remove("hidden", "faded");
  caveHintKeys.innerHTML = `Use <span class="keycap">${formatKey(settings.keys.forward)} ${formatKey(settings.keys.left)} ${formatKey(settings.keys.back)} ${formatKey(settings.keys.right)}</span> to Walk &bull; <span class="keycap">Mouse / Arrows</span> to Look &mdash; Move toward the faint light ahead`;
}

function startNewSlot(slot) {
  isTestBenchMode = false;
  state = createDefaultState(slot);
  state.hasLantern = false;
  state.lanternLit = false;
  startOverlay.classList.add("hidden");
  enterCaveIntro();
  autoSave();
  if (canvas.requestPointerLock) { try { Promise.resolve(canvas.requestPointerLock()).catch(() => {}); } catch {} }
}

function continueSavedSlot(slot, data) {
  isTestBenchMode = false;
  state = migrateSave(data, slot);
  startOverlay.classList.add("hidden");
  if (state.player.inCave) {
    enterCaveIntro();
  } else {
    player.inCave = false;
    player.x = typeof state.player.x === "number" && Math.abs(state.player.x) > 1 ? state.player.x : startX;
    player.z = typeof state.player.y === "number" && Math.abs(state.player.y) > 1 ? state.player.y : startZ;
    player.y = getHeight(player.x, player.z) + 2.4;
    player.vy = 0; player.onGround = true;
    player.yaw = state.player.yaw || 0;
    player.isNight = (state.timeOfDay?.phase || "DAY") === "NIGHT";
    player.dayLight = player.isNight ? 0.0 : 1.0;
    player.dawnTimer = -1;
    player.cycleSec = player.isNight ? 700 : 120;
    timeStateEl.textContent = player.isNight ? "NIGHT" : "DAY";
    timePhasePill.textContent = player.isNight ? "🌙 NIGHT" : "☀️ DAY";
    lanternBtn.classList.toggle("hidden", !state.hasLantern);
    lanternStateEl.textContent = state.lanternLit ? "ON" : "OFF";
    hudEl.classList.remove("hidden");
    caveHint.classList.add("hidden");
    toast(`Resumed Slot ${slot} (${state.completedQuests.length}/5 Quests, ${state.player.silver} Silver)`);
  }
  if (canvas.requestPointerLock) { try { Promise.resolve(canvas.requestPointerLock()).catch(() => {}); } catch {} }
}

renderTitleSlots();
titleSettingsBtn.addEventListener("click", () => openPauseMenu("settings"));

function buildTestBench() {
  testBenchGrid.innerHTML = "";
  const addTestCard = (title, sub, onLaunch) => {
    const btn = document.createElement("button");
    btn.className = "test-item";
    btn.innerHTML = `<div class="test-item-title">${title}</div><div class="test-item-sub">${sub}</div>`;
    btn.addEventListener("click", () => {
      isTestBenchMode = true;
      player.inCave = false;
      caveHint.classList.add("hidden");
      hudEl.classList.remove("hidden");
      lanternBtn.classList.remove("hidden");
      testBenchModal.classList.add("hidden");
      startOverlay.classList.add("hidden");
      onLaunch();
    });
    testBenchGrid.appendChild(btn);
  };

  addTestCard("0. Cold Open (SYS_001)", "Dying Pact Courier at Burning Cart", () => {
    state = createDefaultState(1);
    const [wx, wz] = toWorld(0, 114);
    player.x = wx; player.z = wz; player.yaw = 0.2;
    toast("Test Bench: Walk forward or press E near Courier");
  });

  for (const q of QUESTS) {
    const obj = QUEST_OBJECTIVES.find((o) => o.questId === q.id);
    const npc = NPC_PLACEMENTS.find((n) => n.id === q.giver);
    addTestCard(q.title, `${q.giver.toUpperCase()} • ${obj?.gateItem ? `Needs ${obj.gateItem}` : "Open"}`, () => {
      state = createDefaultState(1);
      state.hasLantern = true; state.lanternLit = true;
      state.player.silver = 250;
      if (obj?.gateItem) state.inventory.push(obj.gateItem);
      state.activeQuests.push(q.id);
      state.trackedQuest = q.id;
      state.metNpcs.push(q.giver);
      state.flags[`${q.giver}_quest_accepted`] = true;
      if (npc) {
        player.x = npc.wx; player.z = npc.wz + 9;
        player.y = getHeight(player.x, player.z) + 2.4; player.yaw = 0;
      }
      toast(`Test Bench: ${q.title} active! Gear equipped & Compass set.`);
    });
  }

  for (const kId of ["KILL_001", "KILL_002", "KILL_003", "KILL_004", "KILL_005"]) {
    const obj = QUEST_OBJECTIVES.find((o) => o.killId === kId);
    addTestCard(`Assassination: ${kId}`, `Target: ${obj?.killTarget?.toUpperCase() || "?"}`, () => {
      state = createDefaultState(1);
      state.player.silver = 200;
      state.inventory.push("gideon_neurotoxin");
      if (obj) {
        state.activeQuests.push(obj.questId);
        state.trackedQuest = obj.questId;
        state.flags[`${obj.giver}_quest_accepted`] = true;
        if (obj.gateItem) state.inventory.push(obj.gateItem);
        player.x = obj.wx; player.z = obj.wz + 9;
        player.y = getHeight(player.x, player.z) + 2.4; player.yaw = 0;
      }
      toast(`Test Bench: ${kId} ready at objective beacon!`);
    });
  }

  addTestCard("★ Great Conduit Beta Finale", "5/5 Quests Unlocked at Stonehenge", () => {
    state = createDefaultState(1);
    state.completedQuests = ["ledger_of_oaths", "unmarked_crates", "silent_stones", "thaws_warning", "spore_bridge"];
    state.endingUnlocked = "hidden_balance";
    state.inventory.push("pact_seal", "leyline_readings", "zahir_water_ledger");
    const [wx, wz] = toWorld(0, 12);
    player.x = wx; player.z = wz; player.y = getHeight(wx, wz) + 2.4; player.yaw = 0;
    toast("Test Bench: Approach Stonehenge Altar at center and press E!");
  });
}

openTestBenchBtn.addEventListener("click", () => { buildTestBench(); testBenchModal.classList.remove("hidden"); });
closeTestBenchBtn.addEventListener("click", () => testBenchModal.classList.add("hidden"));

// Fast Travel & Pause Tabs
const FAST_TRAVEL = [
  { label: "Oakhaven — Burning Cart & Waystone", dx: 0, dz: 116, yaw: 0 },
  { label: "Oakhaven — Village Square (Maren)", dx: 0, dz: 90, yaw: 0 },
  { label: "Frostspire — Iron Keep (Kael / Orin / Freya)", dx: 0, dz: -106, yaw: 0 },
  { label: "Sunreach — Cisterns (Zahir / Tariq / Nadia)", dx: -106, dz: -16, yaw: 1.4 },
  { label: "Mirehollow — Bog Pier (Tamsin / Gideon / Vespera)", dx: 76, dz: -18, yaw: -1.5 },
  { label: "Verdant Canopy — Sanctum (Yara / Rowan / Sable)", dx: 102, dz: 98, yaw: -0.9 },
  { label: "Great Conduit — Stonehenge Crater", dx: 0, dz: 18, yaw: 0 },
];
FAST_TRAVEL.forEach((ft) => {
  const btn = document.createElement("button");
  btn.className = "ft-btn";
  btn.textContent = ft.label;
  btn.addEventListener("click", () => {
    const [wx, wz] = toWorld(ft.dx, ft.dz);
    player.x = wx; player.z = wz; player.y = getHeight(wx, wz) + 2.4; player.vy = 0; player.onGround = true; player.yaw = ft.yaw;
    closePauseMenu();
    toast(`Fast-traveled: ${ft.label}`);
  });
  fastTravelList.appendChild(btn);
});

function renderMiniMap() {
  if (!dioramaMapFrame || !dioramaMapFrame.contentWindow) return;
  const objNav = getActiveObjectiveForNav();
  const px = player.inCave ? startX : player.x;
  const pz = player.inCave ? startZ : player.z;
  dioramaMapFrame.contentWindow.postMessage({
    type: "MYMA_MAP_UPDATE",
    player: { dx: px * DIORAMA_SCALE, dz: pz * DIORAMA_SCALE },
    objective: objNav ? { dx: objNav.wx * DIORAMA_SCALE, dz: objNav.wz * DIORAMA_SCALE, label: objNav.label } : null,
    waypoint: state.waypoint ? { dx: state.waypoint.wx * DIORAMA_SCALE, dz: state.waypoint.wz * DIORAMA_SCALE } : null,
  }, "*");
}
if (dioramaMapFrame) dioramaMapFrame.addEventListener("load", renderMiniMap);
if (clearWaypointBtn) {
  clearWaypointBtn.addEventListener("click", () => {
    state.waypoint = null;
    autoSave();
    renderMiniMap();
    toast("♠ Waypoint cleared.");
  });
}
window.addEventListener("message", (ev) => {
  if (!ev.data || ev.data.type !== "MYMA_WAYPOINT_SET") return;
  const [wx, wz] = toWorld(ev.data.dx, ev.data.dz);
  state.waypoint = { wx, wz };
  autoSave();
  renderMiniMap();
  toast("♠ Waypoint set on 3D map!");
});

const VILLAGES = [
  { id: "oakhaven", name: "Oakhaven Village", dx: 0, dz: 84 },
  { id: "frostspire", name: "Frostspire Keep", dx: 0, dz: -116 },
  { id: "sunreach", name: "Sunreach Cisterns", dx: -112, dz: -14 },
  { id: "mirehollow", name: "Mirehollow Bog", dx: 98, dz: -20 },
  { id: "canopy", name: "Verdant Canopy", dx: 114, dz: 102 },
].map((v) => { const [wx, wz] = toWorld(v.dx, v.dz); return { ...v, wx, wz }; });

function formatDist(m) {
  return m >= 1000 ? `${(m / 1000).toFixed(2)}km` : `${Math.round(m)}m`;
}

function updateCompasses(playerDeg, objNav) {
  if (!state.discoveredVillages) state.discoveredVillages = [];
  for (const v of VILLAGES) {
    if (!state.discoveredVillages.includes(v.id) && Math.hypot(player.x - v.wx, player.z - v.wz) < 55) {
      state.discoveredVillages.push(v.id);
    }
  }

  const relAngle = (tx, tz) => {
    const tDeg = ((Math.atan2(tx - player.x, -(tz - player.z)) * 180) / Math.PI + 360) % 360;
    return ((tDeg - playerDeg + 540) % 360) - 180;
  };

  // Top-right spinning brass pirate compass
  if (pirateDial) pirateDial.setAttribute("transform", `rotate(${-playerDeg.toFixed(1)} 50 50)`);
  if (pirateMissionNeedle) {
    if (objNav) {
      pirateMissionNeedle.classList.remove("hidden");
      pirateMissionNeedle.setAttribute("transform", `rotate(${relAngle(objNav.wx, objNav.wz).toFixed(1)} 50 50)`);
    } else {
      pirateMissionNeedle.classList.add("hidden");
    }
  }
  if (pirateWaypointNeedle) {
    if (state.waypoint) {
      pirateWaypointNeedle.classList.remove("hidden");
      pirateWaypointNeedle.setAttribute("transform", `rotate(${relAngle(state.waypoint.wx, state.waypoint.wz).toFixed(1)} 50 50)`);
    } else {
      pirateWaypointNeedle.classList.add("hidden");
    }
  }

  // Bottom flowing compass bar
  if (!compassTrack) return;
  let html = "";
  const halfSpan = 90;
  const CARDINALS = [
    ["N", 0, true], ["NE", 45, false], ["E", 90, true], ["SE", 135, false],
    ["S", 180, true], ["SW", 225, false], ["W", 270, true], ["NW", 315, false],
  ];
  for (const [lbl, deg, major] of CARDINALS) {
    const diff = ((deg - playerDeg + 540) % 360) - 180;
    if (Math.abs(diff) <= halfSpan) {
      const pct = 50 + (diff / halfSpan) * 48;
      html += `<span class="compass-cardinal${major ? " major" : ""}" style="left:${pct.toFixed(1)}%">${lbl}</span>`;
    }
  }

  const markers = [];
  if (state.trackedQuest && state.activeQuests.includes(state.trackedQuest)) {
    for (const t of getMissionTargetsForQuest(state.trackedQuest)) {
      markers.push({ glyph: "★", label: t.label, wx: t.wx, wz: t.wz, cls: "solid mission", clamp: true });
    }
  } else if (objNav) {
    markers.push({
      glyph: "★", label: objNav.label, wx: objNav.wx, wz: objNav.wz,
      cls: "solid mission", clamp: true,
    });
  }
  if (state.waypoint) {
    markers.push({
      glyph: "♠", label: "Custom Waypoint", wx: state.waypoint.wx, wz: state.waypoint.wz,
      cls: "solid waypoint", clamp: true,
    });
  }
  const sortedVillages = VILLAGES
    .map((v) => ({ ...v, d: Math.hypot(player.x - v.wx, player.z - v.wz) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 2);
  for (const v of sortedVillages) {
    const known = state.discoveredVillages.includes(v.id);
    markers.push({
      glyph: "⌂", label: v.name, wx: v.wx, wz: v.wz,
      cls: `${known ? "solid" : "hollow"} village`, clamp: false,
    });
  }
  for (const npc of NPC_PLACEMENTS) {
    if (state.deadNpcs.includes(npc.id)) continue;
    const d = Math.hypot(player.x - npc.wx, player.z - npc.wz);
    if (d > 150) continue;
    const met = state.metNpcs.includes(npc.id);
    markers.push({
      glyph: met ? "●" : "!", label: npc.name, wx: npc.wx, wz: npc.wz,
      cls: `${met ? "solid" : "hollow"} npc`, clamp: false,
    });
  }

  let focusBest = null, focusAbs = 14;
  for (const m of markers) {
    const diff = relAngle(m.wx, m.wz);
    const dist = Math.hypot(player.x - m.wx, player.z - m.wz);
    if (!m.clamp && Math.abs(diff) > halfSpan) continue;
    const clampedDiff = Math.max(-halfSpan, Math.min(halfSpan, diff));
    const norm = clampedDiff / halfSpan;
    const pct = 50 + norm * 48;
    const scale = 1.22 - 0.40 * Math.min(1, Math.abs(norm));
    if (Math.abs(diff) < focusAbs) {
      focusAbs = Math.abs(diff);
      focusBest = `${m.label} • ${formatDist(dist)}`;
    }
    html += `<div class="compass-icon ${m.cls}" style="left:${pct.toFixed(1)}%;transform:translate(-50%,-50%) scale(${scale.toFixed(2)})">` +
      `<span class="compass-glyph">${m.glyph}</span><span class="compass-dist">${formatDist(dist)}</span></div>`;
  }
  compassTrack.innerHTML = html;
  if (compassFocusLabel) compassFocusLabel.textContent = focusBest || "";
}

function renderMissionsTab() {
  missionsSummary.textContent = `Completed: ${state.completedQuests.length} / 5 needed for Finale • Active: ${state.activeQuests.length}`;
  missionsList.innerHTML = "";
  for (const q of QUESTS) {
    const done = state.completedQuests.includes(q.id);
    const active = state.activeQuests.includes(q.id);
    const tracked = state.trackedQuest === q.id;
    const status = done ? (state.messyQuests.includes(q.id) ? "COMPLETED (MESSY)" : "COMPLETED (CLEAN)") : active ? "ACTIVE" : "UNDISCOVERED";
    const row = document.createElement("div");
    row.className = "mission-row" + (tracked ? " tracked" : "");
    row.innerHTML = `<div><div class="contact-name">${q.title} (${q.giver.toUpperCase()}) — ${status}</div><div class="contact-bio">${q.objective}</div></div>`;
    if (active) {
      const btn = document.createElement("button");
      btn.className = "hud-btn";
      btn.textContent = tracked ? "★ Tracked" : "Track";
      btn.addEventListener("click", () => { state.trackedQuest = q.id; renderMissionsTab(); });
      row.appendChild(btn);
    }
    missionsList.appendChild(row);
  }
}

function renderContactsTab() {
  if (factionsPanel) {
    factionsPanel.innerHTML = `<div class="side-title" style="margin-bottom:8px;">FACTION STANDINGS (-10 TO +10)</div>` +
      `<div class="factions-grid">` +
      FACTIONS.map((f) => {
        const val = Math.max(-10, Math.min(10, state.trajectoryScores?.[f.id] || 0));
        const pct = Math.abs(val) * 5; // 0..50% from center
        const leftPct = val >= 0 ? 50 : 50 - pct;
        const barCol = val >= 0 ? f.color : "#ff7070";
        return `<div class="faction-card">
          <div class="faction-top">
            <strong style="color:${f.color}">${f.name}</strong>
            <span class="faction-score ${val > 0 ? "pos" : val < 0 ? "neg" : ""}">${val > 0 ? "+" : ""}${val}</span>
          </div>
          <div class="faction-desc">${f.desc}</div>
          <div class="faction-members">${f.members.join(" • ")}</div>
          <div class="faction-bar-track">
            <div class="faction-bar-mid"></div>
            <div class="faction-bar-fill" style="left:${leftPct}%;width:${pct}%;background:${barCol};"></div>
          </div>
        </div>`;
      }).join("") +
      `</div>`;
  }
  contactsGrid.innerHTML = "";
  if (!state.npcNotes) state.npcNotes = {};
  for (const npc of NPCS) {
    const met = state.metNpcs.includes(npc.id);
    const dead = state.deadNpcs.includes(npc.id);
    const note = state.npcNotes[npc.id] || "";
    const fObj = FACTIONS.find((x) => x.id === NPC_FACTION[npc.id]);
    const card = document.createElement("div");
    card.className = "contact-card" + (met ? " met" : "");
    card.innerHTML = `<div class="contact-head">
        ${renderNpcFaceSvg(npc, !met)}
        <div>
          <div class="contact-name">${npc.name} (${npc.village})</div>
          <div class="contact-role">${npc.role} &bull; ${dead ? "DECEASED" : met ? "Met" : "Unmet"}</div>
          ${fObj ? `<div class="npc-faction-pill" style="color:${fObj.color};border-color:${fObj.color}">${fObj.name}</div>` : ""}
        </div>
      </div>
      <div class="contact-bio">${npc.bio}</div>
      ${note ? `<div class="contact-note"><strong>Your Notes:</strong> ${note.replace(/</g, "&lt;")}</div>` : ""}
      <button class="hud-btn note-edit-btn" style="margin-top:8px;font-size:11px;padding:3px 8px;">${note ? "Edit Notes" : "+ Add Note"}</button>`;
    card.querySelector(".note-edit-btn").addEventListener("click", () => openNpcNotePrompt(npc));
    contactsGrid.appendChild(card);
  }
}

function renderPackTab() {
  packSummary.textContent = `Silver: ${state.player.silver} • Items Held: ${state.inventory.length}`;
  packList.innerHTML = "";
  if (state.inventory.length === 0) {
    packList.innerHTML = '<div class="contact-card"><div class="contact-bio">No items yet. Talk to the Dying Pact Courier or Biome Vendors.</div></div>';
    return;
  }
  for (const id of state.inventory) {
    const it = ITEMS[id];
    const card = document.createElement("div");
    card.className = "contact-card met";
    card.innerHTML = `<div class="contact-name">${it ? it.name : id}</div><div class="contact-bio">${it?.description || "Key Story Item"}</div>`;
    packList.appendChild(card);
  }
}

const KEY_LABELS = [
  ["forward", "Move Forward"], ["back", "Move Backward"], ["left", "Strafe Left"], ["right", "Strafe Right"],
  ["jog", "Jog"], ["jump", "Jump"], ["zoom", "Telescope Zoom"], ["interact", "Interact / Talk"], ["lantern", "Toggle Lantern"], ["time", "Toggle Day / Night"], ["menu", "Pause / Map / Settings"],
];
let listeningAction = null;
function formatKey(k) { return k === " " ? "Space" : k === "escape" ? "Esc" : k === "shift" ? "Shift" : k.toUpperCase(); }
function syncSettingsUI() {
  invertYBtn.textContent = settings.invertY ? "ON" : "OFF";
  invertYBtn.classList.toggle("active", settings.invertY);
  headBobBtn.textContent = settings.headBob ? "ON" : "OFF";
  headBobBtn.classList.toggle("active", settings.headBob);
  if (audioBtn) {
    audioBtn.textContent = settings.audio ? "ON" : "OFF";
    audioBtn.classList.toggle("active", settings.audio);
  }
  sensSlider.value = settings.sensitivity; sensVal.textContent = `${settings.sensitivity.toFixed(1)}×`;
  fovSlider.value = settings.fov; fovVal.textContent = `${settings.fov}°`;
  hudKeyLantern.textContent = formatKey(settings.keys.lantern);
  hudKeyTime.textContent = formatKey(settings.keys.time);
  hudKeyMenu.textContent = formatKey(settings.keys.menu);
  controlsLegend.innerHTML = `<span><span class="keycap">${formatKey(settings.keys.forward)}${formatKey(settings.keys.left)}${formatKey(settings.keys.back)}${formatKey(settings.keys.right)}</span> Move</span>
    <span><span class="keycap">${formatKey(settings.keys.jump)}</span> Jump</span>
    <span><span class="keycap">${formatKey(settings.keys.zoom)}</span> Zoom</span>
    <span><span class="keycap">Right-Click / ${formatKey(settings.keys.interact)}</span> Interact</span>
    <span><span class="keycap">${formatKey(settings.keys.jog)}</span> Jog</span>`;
  keybindList.innerHTML = "";
  for (const [act, label] of KEY_LABELS) {
    const row = document.createElement("div"); row.className = "keybind-row";
    const btn = document.createElement("button");
    btn.className = "keybind-btn" + (listeningAction === act ? " listening" : "");
    btn.textContent = listeningAction === act ? "Press Key..." : formatKey(settings.keys[act]);
    btn.addEventListener("click", () => { listeningAction = act; syncSettingsUI(); });
    row.innerHTML = `<span>${label}</span>`; row.appendChild(btn); keybindList.appendChild(row);
  }
}

invertYBtn.addEventListener("click", () => { settings.invertY = !settings.invertY; saveSettings(); syncSettingsUI(); });
headBobBtn.addEventListener("click", () => { settings.headBob = !settings.headBob; saveSettings(); syncSettingsUI(); });
if (audioBtn) audioBtn.addEventListener("click", () => { settings.audio = !settings.audio; saveSettings(); syncSettingsUI(); SoundFX.tick(520); });
sensSlider.addEventListener("input", () => { settings.sensitivity = parseFloat(sensSlider.value); saveSettings(); syncSettingsUI(); });
fovSlider.addEventListener("input", () => { settings.fov = parseInt(fovSlider.value, 10); saveSettings(); syncSettingsUI(); });
resetKeysBtn.addEventListener("click", () => { settings = structuredClone(DEFAULT_SETTINGS); saveSettings(); syncSettingsUI(); });

function openPauseMenu(tab = "map") {
  pauseOpen = true;
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  pauseOverlay.classList.remove("hidden");
  switchPauseTab(tab);
}
function closePauseMenu() {
  pauseOpen = false;
  listeningAction = null;
  pauseOverlay.classList.add("hidden");
  if (!startOverlay.classList.contains("hidden")) renderTitleSlots();
  else relockPointer();
}
function switchPauseTab(tab) {
  const onTitle = !startOverlay.classList.contains("hidden");
  pauseTabBtns.forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
    if (onTitle) b.classList.toggle("hidden", b.dataset.tab !== "settings");
    else b.classList.remove("hidden");
  });
  for (const t of ["map", "missions", "contacts", "pack", "settings"]) {
    document.getElementById(`pane-${t}`).classList.toggle("hidden", t !== tab);
  }
  if (tab === "map") renderMiniMap();
  if (tab === "missions") renderMissionsTab();
  if (tab === "contacts") renderContactsTab();
  if (tab === "pack") renderPackTab();
  if (tab === "settings") syncSettingsUI();
}
pauseTabBtns.forEach((b) => b.addEventListener("click", () => switchPauseTab(b.dataset.tab)));
pauseCloseBtn.addEventListener("click", closePauseMenu);
menuBtn.addEventListener("click", () => (pauseOpen ? closePauseMenu() : openPauseMenu("map")));

// Controls & Mouse Look
const keys = {};
let lastMouseX = null, lastMouseY = null;
let wasPointerLocked = false;
document.addEventListener("pointerlockchange", () => {
  const locked = document.pointerLockElement === canvas;
  if (locked && (dialogueOpen || pauseOpen || betaModalOpen || !startOverlay.classList.contains("hidden"))) {
    document.exitPointerLock();
    wasPointerLocked = false;
    return;
  }
  if (wasPointerLocked && !locked && !dialogueOpen && !pauseOpen && !betaModalOpen && !caveExiting && startOverlay.classList.contains("hidden")) {
    openPauseMenu("map");
  }
  wasPointerLocked = locked;
});
let lastPlErr = 0;
document.addEventListener("pointerlockerror", () => {
  const t = performance.now();
  if (t - lastPlErr > 3000 && !dialogueOpen && !pauseOpen && !betaModalOpen && startOverlay.classList.contains("hidden")) {
    lastPlErr = t;
    toast("Click once on the game screen to lock mouse look.");
  }
});

canvas.addEventListener("click", () => {
  if (!startOverlay.classList.contains("hidden") || dialogueOpen || pauseOpen || betaModalOpen) return;
  if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
    try { canvas.focus(); Promise.resolve(canvas.requestPointerLock()).catch(() => {}); } catch {}
  }
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("mousedown", (e) => {
  if (!caveExiting && fadeOverlay.classList.contains("active")) fadeOverlay.classList.remove("active");
  if (!startOverlay.classList.contains("hidden") || dialogueOpen || pauseOpen || betaModalOpen) return;
  if (e.button === 2) {
    const near = getNearbyTarget();
    if (near) openNpcDialogue(near);
    return;
  }
  lastMouseX = e.clientX; lastMouseY = e.clientY;
});
window.addEventListener("blur", () => { lastMouseX = null; lastMouseY = null; });
document.addEventListener("mouseleave", () => { lastMouseX = null; lastMouseY = null; });

window.addEventListener("mousemove", (e) => {
  if (conduitCutscene) {
    const ySign = settings.invertY ? -1 : 1, sens = settings.sensitivity;
    const locked = document.pointerLockElement === canvas || document.pointerLockElement === document.body;
    if (locked) {
      conduitCutscene.yaw -= e.movementX * 0.0024 * sens;
      conduitCutscene.pitch = Math.max(-1.2, Math.min(1.2, conduitCutscene.pitch - e.movementY * 0.0022 * sens * ySign));
    } else {
      if (lastMouseX !== null) {
        const dx = e.clientX - lastMouseX, dy = e.clientY - lastMouseY;
        if (Math.abs(dx) < 120 && Math.abs(dy) < 120) {
          conduitCutscene.yaw -= dx * 0.0036 * sens;
          conduitCutscene.pitch = Math.max(-1.2, Math.min(1.2, conduitCutscene.pitch - dy * 0.0032 * sens * ySign));
        }
      }
      lastMouseX = e.clientX; lastMouseY = e.clientY;
    }
    return;
  }
  if (dialogueOpen || pauseOpen || betaModalOpen || !startOverlay.classList.contains("hidden")) {
    lastMouseX = null; lastMouseY = null;
    return;
  }
  const ySign = settings.invertY ? -1 : 1, sens = settings.sensitivity;
  const locked = document.pointerLockElement === canvas || document.pointerLockElement === document.body;
  if (locked) {
    player.yaw -= e.movementX * 0.0024 * sens;
    player.pitch = Math.max(-1.1, Math.min(1.1, player.pitch - e.movementY * 0.0022 * sens * ySign));
  } else {
    if (lastMouseX !== null) {
      const dx = e.clientX - lastMouseX, dy = e.clientY - lastMouseY;
      if (Math.abs(dx) < 120 && Math.abs(dy) < 120) {
        player.yaw -= dx * 0.0036 * sens;
        player.pitch = Math.max(-1.1, Math.min(1.1, player.pitch - dy * 0.0032 * sens * ySign));
      }
    }
    lastMouseX = e.clientX; lastMouseY = e.clientY;
  }
});

function toggleLantern() { state.lanternLit = !state.lanternLit; lanternStateEl.textContent = state.lanternLit ? "ON" : "OFF"; SoundFX.tick(state.lanternLit ? 620 : 340); }
function toggleDayNight() {
  const toNight = player.dayLight >= 0.5;
  player.isNight = toNight;
  player.dayLight = toNight ? 0.0 : 1.0;
  player.dawnTimer = -1;
  player.cycleSec = toNight ? 700 : 120;
  timeStateEl.textContent = toNight ? "NIGHT" : "DAY";
  timePhasePill.textContent = toNight ? "🌙 NIGHT" : "☀️ DAY";
}
lanternBtn.addEventListener("click", toggleLantern);
timeBtn.addEventListener("click", toggleDayNight);

window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (k === "escape") {
    if (betaModalOpen) { if (document.activeElement) document.activeElement.blur(); closeBetaModal(); return; }
    if (!testBenchModal.classList.contains("hidden")) { testBenchModal.classList.add("hidden"); return; }
  }
  if (document.activeElement && ["TEXTAREA", "INPUT"].includes(document.activeElement.tagName)) return;
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
  if (listeningAction) { settings.keys[listeningAction] = k; listeningAction = null; saveSettings(); syncSettingsUI(); return; }
  keys[k] = true;

  if (conduitCutscene) {
    if (k === "escape") finishConduitCutscene(true);
    return;
  }
  if (betaModalOpen) return;
  if (dialogueOpen) {
    if (ambientDialogOpen || k === "escape") { closeDialogue(true); return; }
    if ((k === " " || k === "enter") && !dlgContinue.classList.contains("hidden")) closeDialogue(false);
    else if (/^[1-5]$/.test(k)) { const b = dlgChoices.querySelectorAll(".choice-btn")[parseInt(k, 10) - 1]; if (b) b.click(); }
    return;
  }
  if (pauseOpen && !document.getElementById("pane-map").classList.contains("hidden") && /^[1-7]$/.test(k)) {
    const ft = FAST_TRAVEL[parseInt(k, 10) - 1];
    if (ft) {
      const [wx, wz] = toWorld(ft.dx, ft.dz);
      state.waypoint = { wx, wz };
      autoSave();
      renderMiniMap();
      toast(`♠ Waypoint set: ${ft.label}`);
    }
    return;
  }
  if (!startOverlay.classList.contains("hidden")) {
    if (k === "escape" && pauseOpen) closePauseMenu();
    return;
  }

  if (k === settings.keys.menu || k === "escape") { pauseOpen ? closePauseMenu() : openPauseMenu("map"); return; }
  if (k === "m" && !pauseOpen) { openPauseMenu("map"); return; }
  if (k === "j" && !pauseOpen) { openPauseMenu("missions"); return; }
  if (k === "i" && !pauseOpen) { openPauseMenu("pack"); return; }
  if (pauseOpen) return;

  if (k === settings.keys.lantern) toggleLantern();
  if (k === settings.keys.time) toggleDayNight();
  if (k === settings.keys.jump) {
    if (player.onGround && !player.inCave && !dialogueOpen && !pauseOpen && !betaModalOpen && !caveExiting && startOverlay.classList.contains("hidden")) {
      player.vy = 11.5;
      player.onGround = false;
      SoundFX.tick(240);
    }
    e.preventDefault();
  }
  if (k === settings.keys.interact) {
    const near = getNearbyTarget();
    if (near) openNpcDialogue(near);
  }
});
window.addEventListener("keyup", (e) => { keys[e.key.toLowerCase()] = false; });

let telescopeFov = 24;
let currentFov = settings.fov;
window.addEventListener("wheel", (e) => {
  if (!startOverlay.classList.contains("hidden") || dialogueOpen || pauseOpen || betaModalOpen || player.inCave) return;
  if (keys[settings.keys.zoom]) {
    telescopeFov = Math.max(10, Math.min(48, telescopeFov + (e.deltaY > 0 ? 3 : -3)));
  }
}, { passive: true });

syncSettingsUI();

// ---------------------------------------------------------------------------
// Matrix & Render Loop
// ---------------------------------------------------------------------------
function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1 / Math.tan(fovRad / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
function mat4View(px, py, pz, yaw, pitch) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const rx = cy, ry = 0, rz = -sy, ux = sy * sp, uy = cp, uz = cy * sp, fx = sy * cp, fy = -sp, fz = cy * cp;
  return new Float32Array([
    rx, ux, fx, 0, ry, uy, fy, 0, rz, uz, fz, 0,
    -(rx * px + ry * py + rz * pz), -(ux * px + uy * py + uz * pz), -(fx * px + fy * py + fz * pz), 1
  ]);
}
function mulMat4Vec4(m, v) {
  return [
    m[0]*v[0] + m[4]*v[1] + m[8]*v[2] + m[12]*v[3],
    m[1]*v[0] + m[5]*v[1] + m[9]*v[2] + m[13]*v[3],
    m[2]*v[0] + m[6]*v[1] + m[10]*v[2] + m[14]*v[3],
    m[3]*v[0] + m[7]*v[1] + m[11]*v[2] + m[15]*v[3],
  ];
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  gl.viewport(0, 0, canvas.width, canvas.height);
}
window.addEventListener("resize", resize);
resize();

function drawBuffers(m) {
  for (const [attr, buf, sz] of [[loc.aPos, m.pos, 3], [loc.aNorm, m.norm, 3], [loc.aColor, m.col, 3], [loc.aEmissive, m.em, 1]]) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(attr);
    gl.vertexAttribPointer(attr, sz, gl.FLOAT, false, 0, 0);
  }
  gl.drawArrays(gl.TRIANGLES, 0, m.count);
}

const dynBuf = { pos: gl.createBuffer(), norm: gl.createBuffer(), col: gl.createBuffer(), em: gl.createBuffer(), count: 0 };
let prevTime = performance.now();

function frame(now) {
  const dt = Math.min(0.05, (now - prevTime) / 1000);
  prevTime = now;

  if (!dialogueOpen && !pauseOpen && !betaModalOpen && !caveExiting && startOverlay.classList.contains("hidden")) {
    const ySign = settings.invertY ? -1 : 1;
    if (keys["arrowleft"]) player.yaw += 1.9 * dt;
    if (keys["arrowright"]) player.yaw -= 1.9 * dt;
    if (keys["arrowup"]) player.pitch = Math.max(-1.1, Math.min(1.1, player.pitch + 1.3 * dt * ySign));
    if (keys["arrowdown"]) player.pitch = Math.max(-1.1, Math.min(1.1, player.pitch - 1.3 * dt * ySign));

    let fwd = 0, strafe = 0;
    if (keys[settings.keys.forward]) fwd += 1;
    if (keys[settings.keys.back]) fwd -= 1;
    if (keys[settings.keys.left]) strafe -= 1;
    if (keys[settings.keys.right]) strafe += 1;

    if (fwd !== 0 || strafe !== 0) {
      const len = Math.hypot(fwd, strafe); fwd /= len; strafe /= len;
      const speed = player.inCave ? 7.5 : (keys[settings.keys.jog] ? 24.0 : 13.5);
      const sinY = Math.sin(player.yaw), cosY = Math.cos(player.yaw);
      if (player.inCave) {
        player.x = Math.max(-2.1, Math.min(2.1, player.x + (-sinY * fwd + cosY * strafe) * speed * dt));
        player.z = Math.max(-33.5, Math.min(2.0, player.z + (-cosY * fwd - sinY * strafe) * speed * dt));
        if (!caveMoved && Math.hypot(player.x, player.z) > 1.5) {
          caveMoved = true;
          caveHint.classList.add("faded");
        }
      } else {
        const nx = Math.max(-HALF + 16, Math.min(HALF - 16, player.x + (-sinY * fwd + cosY * strafe) * speed * dt));
        const nz = Math.max(-HALF + 16, Math.min(HALF - 16, player.z + (-cosY * fwd - sinY * strafe) * speed * dt));
        const maxStep = player.onGround ? 3.2 : 1.5;
        if (getHeight(nx, nz) + 2.4 - player.y < maxStep) { player.x = nx; player.z = nz; }
        // Smooth circular collision push-out for solid buildings & props
        for (const s of WORLD_STRUCTURES) {
          if (!s.colR) continue;
          const dx = player.x - s.wx, dz = player.z - s.wz;
          const dist = Math.hypot(dx, dz);
          if (dist < s.colR && dist > 0.001) {
            player.x = s.wx + (dx / dist) * s.colR;
            player.z = s.wz + (dz / dist) * s.colR;
          }
        }
      }
      const prevBob = player.bob;
      player.bob += dt * (keys[settings.keys.jog] ? 13 : 9);
      if (player.onGround && Math.floor(prevBob / Math.PI) !== Math.floor(player.bob / Math.PI)) {
        const stB = getBiomeWeightsD(player.x * DIORAMA_SCALE, player.z * DIORAMA_SCALE);
        SoundFX.footstep(Boolean(keys[settings.keys.jog]), stB.wMire > 0.35);
      }
    }
  }

  // Cave Exit -> Teleport to Burning Pact Cart & Cave Mouth
  if (player.inCave && !caveExiting && now > caveCooldown && player.z < -29.5) {
    caveExiting = true;
    caveCooldown = now + 2000;
    fadeOverlay.classList.add("active");
    setTimeout(() => {
      player.inCave = false;
      player.x = startX; player.z = startZ;
      player.y = getHeight(startX, startZ) + 2.4;
      player.vy = 0; player.onGround = true;
      player.yaw = 0.22; player.pitch = -0.04;
      if (!state.flags.courier_done) {
        player.isNight = true;
        player.dayLight = 0.0;
        timeStateEl.textContent = "NIGHT";
        timePhasePill.textContent = "🌙 NIGHT";
      }
      caveHint.classList.add("hidden");
      hudEl.classList.remove("hidden");
      autoSave();
      fadeOverlay.classList.remove("active");
      caveExiting = false;
    }, 480);
  }

  // Re-enter Spawn Cave via the Cave Mouth Archway
  if (!player.inCave && !caveExiting && !dialogueOpen && !pauseOpen && !betaModalOpen && startOverlay.classList.contains("hidden") && now > caveCooldown) {
    if (Math.hypot(player.x - caveEntX, player.z - caveEntZ) < 3.6) {
      caveExiting = true;
      caveCooldown = now + 2000;
      fadeOverlay.classList.add("active");
      setTimeout(() => {
        player.inCave = true;
        player.x = 0; player.z = -24; player.y = 2.3;
        player.vy = 0; player.onGround = true;
        player.yaw = Math.PI; player.pitch = 0;
        fadeOverlay.classList.remove("active");
        caveExiting = false;
        toast("Entered the dark cave. Walk back toward the glow to exit.");
      }, 480);
    }
  }

  if (conduitCutscene) {
    conduitCutscene.t += dt;
    const t = conduitCutscene.t;
    gl.clearColor(0.0, 0.0, 0.0, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    const warpFov = t < 2.2 ? 66 : (76 + Math.min(20, (t - 2.2) * 3.5));
    const projC = mat4Perspective((warpFov * Math.PI) / 180, canvas.width / canvas.height, 0.2, 420);
    const viewC = mat4View(0, 0, 0, conduitCutscene.yaw, conduitCutscene.pitch);
    gl.uniformMatrix4fv(loc.uProj, false, projC);
    gl.uniformMatrix4fv(loc.uView, false, viewC);
    gl.uniformMatrix4fv(loc.uModel, false, MAT4_ID);
    gl.uniform3f(loc.uCamPos, 0, 0, 0);
    gl.uniform1f(loc.uFogDensity, 0.0);
    gl.uniform1f(loc.uSwayAmp, 0.0);
    gl.uniform1f(loc.uFoliageCutout, 0.0);
    gl.uniform1f(loc.uLanternStrength, 0.0);
    gl.uniform1f(loc.uFireStrength, 0.0);
    gl.uniform1f(loc.uConduitStrength, 0.0);
    gl.uniform1f(loc.uAlpha, 1.0);

    const cd = new MeshBuilder();
    if (t < 2.2) {
      // Phase 1: Pitch black -> glowing portal core rushing toward camera
      const p = t / 2.2;
      const zOrb = -180 + p * p * 174;
      const sz = 1.2 + p * 4.5;
      cd.addPyramid(0, -sz * 0.5, zOrb, sz, sz * 1.4, 6, [0.45, 0.94, 1.0], 1.8);
      cd.addPyramid(0, -sz * 0.25, zOrb + 0.5, sz * 0.5, sz * 0.7, 6, [1.0, 1.0, 1.0], 2.2);
    } else {
      // Phase 2: Lightspeed Portal -> Infinite Looping Fractal Eye Tunnel & 360° Galaxies
      const wt = t - 2.2;
      // 20 looping nested fractal iris rings
      for (let i = 0; i < 20; i++) {
        const z = -((240 - ((i * 12 + wt * 68) % 240)) - 12);
        const rot = wt * (i % 2 ? 1.4 : -1.1) + i * 0.45;
        const hue = (i * 0.16 + wt * 0.35) % 1;
        const col = hue < 0.33 ? [0.22, 0.88, 1.0] : hue < 0.66 ? [0.78, 0.42, 1.0] : [1.0, 0.80, 0.32];
        const r = 7.5 + (i % 3) * 3.0;
        for (let k = 0; k < 8; k++) {
          const a = rot + (k / 8) * Math.PI * 2;
          cd.addBox(Math.cos(a) * r, Math.sin(a) * r, z, 2.8, 0.55, 4.2, col, 1.5, a);
        }
      }
      // Infinite-zoom cosmic eye iris at far center
      const eyePulse = 1 + ((wt * 1.6) % 1) * 3.5;
      for (let k = 0; k < 12; k++) {
        const a = wt * 0.9 + (k / 12) * Math.PI * 2;
        cd.addBox(Math.cos(a) * 4.5 * eyePulse, Math.sin(a) * 4.5 * eyePulse, -125, 2.2, 0.8, 1.2, [0.35, 0.95, 1.0], 1.7, a);
      }
      cd.addDisc(0, 0, -135, 8.5, 8.5, 14, [0.02, 0.02, 0.05], 0.1);
      // 160 warp star-streaks & 4 spiral galaxy clusters in 360 degrees
      for (let i = 0; i < 160; i++) {
        const th = hash2(i, 951) * Math.PI * 2;
        const ph = (hash2(i, 953) - 0.5) * 2.2;
        const dist = 18 + ((hash2(i, 957) * 140 - wt * 95) % 140 + 140) % 140;
        const sx = Math.cos(th) * Math.cos(ph) * dist;
        const sy = Math.sin(ph) * dist;
        const sz = Math.sin(th) * Math.cos(ph) * dist;
        const col = i % 3 === 0 ? [0.65, 0.90, 1.0] : i % 3 === 1 ? [1.0, 0.88, 0.55] : [0.85, 0.65, 1.0];
        cd.addBox(sx, sy, sz, 0.25, 0.25, 4.5, col, 1.8);
      }
      for (let g = 0; g < 4; g++) {
        const gx = Math.cos(g * 1.57 + wt * 0.25) * 58, gy = Math.sin(g * 2.1) * 34;
        const gz = -((200 - ((g * 50 + wt * 42) % 200)) - 20);
        for (let arm = 0; arm < 10; arm++) {
          const aa = arm * 0.62 + wt * 1.8, ar = 1.5 + arm * 0.9;
          cd.addBox(gx + Math.cos(aa) * ar, gy + Math.sin(aa) * ar, gz, 0.9, 0.9, 0.9, g % 2 ? [0.95, 0.65, 1.0] : [0.35, 0.92, 1.0], 1.7);
        }
      }
      // 9.3s - 10.0s: Early-game Seal Barrier Wall OR Late-game Golden Breakthrough
      if (t > 9.3) {
        const wp = (t - 9.3) / 0.7;
        const wz = -140 + wp * 138;
        if (!conduitCutscene.isFinale) {
          cd.addBox(0, 0, wz, 48, 48, 2.5, [0.95, 0.22, 0.22], 1.8);
        } else {
          cd.addDisc(0, 0, wz, 28 * wp, 28 * wp, 16, [1.0, 0.90, 0.45], 2.0);
        }
      }
    }

    for (const [key, arr] of [["pos", cd.pos], ["norm", cd.norm], ["col", cd.col], ["em", cd.em]]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf[key]);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.DYNAMIC_DRAW);
    }
    dynBuf.count = cd.pos.length / 3;
    drawBuffers(dynBuf);

    if (t >= 10.0) finishConduitCutscene(false);
    requestAnimationFrame(frame);
    return;
  }

  const onTitle = !startOverlay.classList.contains("hidden");
  const ambB = getBiomeWeightsD(player.x * DIORAMA_SCALE, player.z * DIORAMA_SCALE);
  SoundFX.updateAmbient(now, !onTitle && !pauseOpen && !dialogueOpen, player.isNight, player.inCave, ambB.wFrost, ambB.wCanopy);
  if (player.inCave && !onTitle) {
    player.y = 2.3 + (settings.headBob ? Math.sin(player.bob) * 0.08 : 0);
    gl.clearColor(0.0, 0.0, 0.0, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
    const proj = mat4Perspective((settings.fov * Math.PI) / 180, canvas.width / canvas.height, 0.2, 80);
    const view = mat4View(player.x, player.y, player.z, player.yaw, player.pitch);
    gl.uniformMatrix4fv(loc.uProj, false, proj);
    gl.uniformMatrix4fv(loc.uView, false, view);
    gl.uniformMatrix4fv(loc.uModel, false, MAT4_ID);
    gl.uniform3f(loc.uCamPos, player.x, player.y, player.z);
    gl.uniform3f(loc.uSunDir, 0, 1, 0);
    gl.uniform3f(loc.uSunColor, 0.0, 0.0, 0.0);
    gl.uniform3f(loc.uAmbientSky, 0.015, 0.018, 0.025);
    gl.uniform3f(loc.uAmbientGround, 0.01, 0.01, 0.015);
    gl.uniform3f(loc.uFogColor, 0.0, 0.0, 0.0);
    gl.uniform1f(loc.uFogDensity, 0.045);
    gl.uniform3f(loc.uLanternPos, 0, 0, 0);
    gl.uniform1f(loc.uLanternStrength, 0.0);
    gl.uniform1f(loc.uConduitStrength, 0.0);
    const caveFlicker = 1 + Math.sin(now * 0.011) * 0.08;
    gl.uniform3f(loc.uFirePos, 0, 2.2, -33.5);
    gl.uniform1f(loc.uFireStrength, 2.2 * caveFlicker);
    gl.disable(gl.BLEND); gl.uniform1f(loc.uAlpha, 1.0);
    drawBuffers(caveMesh);
    requestAnimationFrame(frame);
    return;
  }

  if (!onTitle) {
    const groundY = getHeight(player.x, player.z);
    if (player.onGround) {
      player.y += (groundY + 2.4 - player.y) * Math.min(1, dt * 14);
      player.vy = 0;
    } else {
      player.vy -= 28 * dt;
      player.y += player.vy * dt;
      if (player.y <= groundY + 2.4) {
        player.y = groundY + 2.4;
        player.vy = 0;
        player.onGround = true;
      }
    }

    // HUD
    const { dCrater, wFrost, wSun, wMire, wCanopy } = getBiomeWeightsD(player.x * DIORAMA_SCALE, player.z * DIORAMA_SCALE);
    regionNameEl.textContent = dCrater < 30 ? "GREAT CONDUIT CRATER"
      : wFrost > 0.35 ? "FROSTSPIRE MOUNTAINS"
      : wSun > 0.35 ? "SUNREACH DESERT"
      : wMire > 0.35 ? "MIREHOLLOW SWAMP"
      : wCanopy > 0.35 ? "VERDANT CANOPY" : "OAKHAVEN PLAINS";

    const deg = (((-player.yaw * 180) / Math.PI) % 360 + 360) % 360;
    headingReadout.textContent = `${["N","NE","E","SE","S","SW","W","NW"][Math.round(deg / 45) % 8]} ${Math.round(deg)}°`;
    altitudeReadout.textContent = `Elev ${Math.round(groundY)}m`;
    silverReadout.textContent = `${state.player.silver} Silver`;
    progressReadout.textContent = isClimaxUnlocked() ? "FINALE READY!" : `${state.completedQuests.length}/5 Quests`;

    const near = getNearbyTarget();
    if (near && !dialogueOpen && !pauseOpen && !betaModalOpen) {
      interactPrompt.textContent = `[${formatKey(settings.keys.interact)} / Right-Click] ${near.name}`;
      interactPrompt.classList.remove("hidden");
    } else {
      interactPrompt.classList.add("hidden");
    }

    const objNav = getActiveObjectiveForNav();
    if (objNav) {
      const objDist = Math.round(Math.hypot(player.x - objNav.wx, player.z - objNav.wz));
      compassTarget.textContent = `${objNav.label} (${objDist}m)`;
    } else {
      compassTarget.textContent = "Explore the Shattered Ring";
    }
    updateCompasses(deg, objNav);
  }

  if (!onTitle && !player.inCave && !pauseOpen && !betaModalOpen) {
    if (player.dawnTimer >= 0) {
      player.dawnTimer += dt;
      player.dayLight = Math.min(1.0, player.dawnTimer / 60.0);
      if (player.dawnTimer >= 60.0) { player.dawnTimer = -1; player.cycleSec = 60.0; }
    } else if (state.flags.courier_done) {
      // Automatic 10-min Day (600s) / 5-min Night (300s) cycle
      player.cycleSec = (player.cycleSec + dt) % 900.0;
      if (player.cycleSec < 540.0) player.dayLight = 1.0;
      else if (player.cycleSec < 600.0) player.dayLight = 1.0 - (player.cycleSec - 540.0) / 60.0;
      else if (player.cycleSec < 840.0) player.dayLight = 0.0;
      else player.dayLight = (player.cycleSec - 840.0) / 60.0;
    }
    player.isNight = player.dayLight < 0.45;
    if (player.dawnTimer >= 0 || player.cycleSec >= 840.0) {
      timeStateEl.textContent = "DAWN"; timePhasePill.textContent = "🌅 DAWN";
    } else if (player.cycleSec >= 540.0 && player.cycleSec < 600.0 && state.flags.courier_done) {
      timeStateEl.textContent = "DUSK"; timePhasePill.textContent = "🌇 DUSK";
    } else {
      timeStateEl.textContent = player.isNight ? "NIGHT" : "DAY";
      timePhasePill.textContent = player.isNight ? "🌙 NIGHT" : "☀️ DAY";
    }
  }

  // Render 3D (live orbiting Shattered Ring camera when on Title Screen)
  const dl = onTitle ? 1.0 : player.dayLight;
  const useNight = dl < 0.45;
  const warm = Math.sin(dl * Math.PI);
  const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const baseFog = mix3([0.04, 0.07, 0.14], [0.58, 0.72, 0.86], dl);
  const dCraterNow = Math.hypot(player.x * DIORAMA_SCALE, player.z * DIORAMA_SCALE);
  const craterMist = (!onTitle && dCraterNow < 30)
    ? (1 - dCraterNow / 30) * Math.max(0, Math.min(1, (8 - player.y) / 18))
    : 0;
  const fogCol = mix3(mix3(baseFog, [0.76, 0.46, 0.30], warm * 0.45), [0.14, 0.32, 0.42], craterMist * 0.48);
  gl.clearColor(fogCol[0], fogCol[1], fogCol[2], 1.0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);

  const zoomActive = !onTitle && !dialogueOpen && !pauseOpen && !betaModalOpen && keys[settings.keys.zoom];
  if (telescopeOverlay) telescopeOverlay.classList.toggle("hidden", !zoomActive);
  currentFov += ((zoomActive ? telescopeFov : settings.fov) - currentFov) * Math.min(1, dt * 14);

  const titleAngle = now * 0.00011;
  const camX = onTitle ? Math.sin(titleAngle) * 215 : player.x;
  const camY = onTitle ? 96 : player.y + (settings.headBob && player.onGround ? Math.sin(player.bob) * 0.11 : 0);
  const camZ = onTitle ? Math.cos(titleAngle) * 215 : player.z;
  const camYaw = onTitle ? titleAngle : player.yaw;
  const camPitch = onTitle ? -0.32 : player.pitch;

  // Crosshair m/km distance raymarch
  if (crosshairDist && !onTitle) {
    const dx = -Math.sin(camYaw) * Math.cos(camPitch);
    const dy = Math.sin(camPitch);
    const dz = -Math.cos(camYaw) * Math.cos(camPitch);
    let hit = null;
    for (let d = 4; d <= 650; d += d < 80 ? 2.5 : 8) {
      const rx = camX + dx * d, ry = camY + dy * d, rz = camZ + dz * d;
      if (Math.abs(rx) > HALF || Math.abs(rz) > HALF) break;
      if (ry <= getHeight(rx, rz)) { hit = d; break; }
    }
    crosshairDist.textContent = hit ? formatDist(hit) : "—";
  }

  const proj = mat4Perspective(((onTitle ? 58 : currentFov) * Math.PI) / 180, canvas.width / canvas.height, 0.3, onTitle ? 900 : 420);
  const view = mat4View(camX, camY, camZ, camYaw, camPitch);
  gl.uniformMatrix4fv(loc.uProj, false, proj);
  gl.uniform1f(loc.uWindTime, now * 0.001);
  gl.uniform1f(loc.uSwayAmp, 0.0);
  gl.uniform1f(loc.uFoliageCutout, 0.0);
  gl.uniformMatrix4fv(loc.uView, false, view);
  gl.uniformMatrix4fv(loc.uModel, false, MAT4_ID);
  gl.uniform3f(loc.uCamPos, camX, camY, camZ);

  const sunDir = mix3([-0.4, 0.65, -0.5], [0.55, 0.78, 0.32], dl);
  const sunCol = mix3(mix3([0.24, 0.32, 0.52], [1.05, 0.96, 0.82], dl), [1.10, 0.62, 0.34], warm * 0.5);
  const ambSky = mix3(mix3([0.18, 0.24, 0.40], [0.42, 0.54, 0.68], dl), [0.48, 0.34, 0.34], warm * 0.35);
  const ambGnd = mix3([0.08, 0.10, 0.14], [0.26, 0.24, 0.18], dl);
  gl.uniform3f(loc.uSunDir, sunDir[0], sunDir[1], sunDir[2]);
  gl.uniform3f(loc.uSunColor, sunCol[0], sunCol[1], sunCol[2]);
  gl.uniform3f(loc.uAmbientSky, ambSky[0], ambSky[1], ambSky[2]);
  gl.uniform3f(loc.uAmbientGround, ambGnd[0], ambGnd[1], ambGnd[2]);
  const finalFogDensity = onTitle ? 0.0013 : (0.0055 + (0.0032 - 0.0055) * dl + craterMist * 0.010);
  gl.uniform3f(loc.uFogColor, fogCol[0], fogCol[1], fogCol[2]);
  gl.uniform1f(loc.uFogDensity, finalFogDensity);

  const flicker = 1 + Math.sin(now * 0.013) * 0.1 + Math.sin(now * 0.029) * 0.06;
  gl.uniform3f(loc.uLanternPos, player.x, player.y - 0.3, player.z);
  gl.uniform1f(loc.uLanternStrength, !onTitle && state.lanternLit ? 3.2 * flicker : 0.0);

  const conduitY = getHeight(0, 0) + 3.0;
  const conduitPulse = 2.6 + Math.sin(now * 0.0024) * 1.6;
  gl.uniform1f(loc.uConduitY, conduitY);
  gl.uniform1f(loc.uConduitStrength, conduitPulse);

  const [cartX, cartZ] = toWorld(-6, 110);
  const cartY = getHeight(cartX, cartZ);
  gl.uniform3f(loc.uFirePos, cartX, cartY + 2.4, cartZ);
  gl.uniform1f(loc.uFireStrength, 4.2 * flicker);

  // Night Sky Stars (drawn behind world with zero fog)
  if (useNight) {
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.uniformMatrix4fv(loc.uView, false, mat4View(0, 0, 0, camYaw, camPitch));
    gl.uniform1f(loc.uFogDensity, 0.0);
    drawBuffers(starMesh);
    gl.uniform1f(loc.uFogDensity, finalFogDensity);
    gl.uniformMatrix4fv(loc.uView, false, view);
    gl.enable(gl.CULL_FACE);
    gl.depthMask(true);
  }

  gl.disable(gl.BLEND); gl.uniform1f(loc.uAlpha, 1.0);
  drawBuffers(worldMesh);

  // 12 Varieties of Walkable Wind-Swaying X-Card Bushes & Shrubs (leaf-stencil cutout)
  gl.disable(gl.CULL_FACE);
  gl.uniform1f(loc.uSwayAmp, 0.16);
  gl.uniform1f(loc.uFoliageCutout, 1.0);
  drawBuffers(foliageMesh);
  gl.uniform1f(loc.uFoliageCutout, 0.0);
  gl.uniform1f(loc.uSwayAmp, 0.0);
  gl.enable(gl.CULL_FACE);

  // Update & Render Wandering Main NPCs, 3D Quest Characters + Beacons, and Background Villagers
  const dyn = new MeshBuilder();
  const fH = 1.8 + Math.sin(now * 0.018) * 0.4;
  dyn.addPyramid(cartX, cartY + 1.4, cartZ, 1.0, fH, 5, [1.0, 0.52, 0.10], 1.1);
  dyn.addPyramid(cartX + 0.5, cartY + 1.3, cartZ - 0.3, 0.6, fH * 0.8, 5, [1.0, 0.82, 0.22], 1.2);

  const canWander = !pauseOpen && !betaModalOpen && startOverlay.classList.contains("hidden");
  const glbQueue = [];
  const queueOrFallback = (charObj, modelKey) => {
    const mesh = GLB_CACHE[modelKey];
    if (!mesh) {
      addNpc3D(dyn, charObj, charObj.yaw, charObj.walkPhase);
      return;
    }
    if (charObj.slumped) {
      const syw = Math.sin(charObj.yaw), cyw = Math.cos(charObj.yaw);
      const hC = getHeight(charObj.wx, charObj.wz);
      const hF = getHeight(charObj.wx + syw * 1.1, charObj.wz + cyw * 1.1);
      const hB = getHeight(charObj.wx - syw * 1.1, charObj.wz - cyw * 1.1);
      const baseY = Math.max(hC, hF, hB) + 0.06;
      dyn.addDisc(charObj.wx, baseY - 0.02, charObj.wz, 1.35, 0.95, 14, [0.64, 0.04, 0.04]);
      dyn.addDisc(charObj.wx + 0.35, baseY - 0.01, charObj.wz - 0.25, 0.58, 0.44, 10, [0.78, 0.08, 0.06]);
      dyn.addBox(charObj.wx + 0.95, baseY + 0.10, charObj.wz + 0.45, 0.34, 0.24, 0.38, [0.46, 0.30, 0.16]);
      let roll = 0, yawAnim = charObj.yaw, lift = 0;
      if (!state.flags.courier_done) {
        const wr = now * 0.001;
        roll = Math.sin(wr * 2.6) * 0.16 + Math.sin(wr * 6.3) * 0.04;
        yawAnim = charObj.yaw + Math.sin(wr * 1.9) * 0.06;
        lift = Math.max(0, Math.sin(wr * 2.6)) * 0.06;
      }
      glbQueue.push({ mesh, mat: mat4Character(charObj.wx, baseY + lift, charObj.wz, yawAnim, 1.0, 1.0, 1.0, roll) });
      return;
    }
    const b = charObj.build || "normal";
    const hS = charObj.hScale || 1.0;
    const wS = hS * (b === "tall_skinny" ? 0.94 : b === "short_stout" ? 1.12 : b === "broad" ? 1.08 : 1.0);
    const moving = charObj.wait <= 0 && !charObj.slumped;
    const bob = moving ? Math.abs(Math.sin(charObj.walkPhase)) * 0.09 : 0;
    const tilt = moving ? Math.sin(charObj.walkPhase) * 0.05 : 0;
    glbQueue.push({ mesh, mat: mat4Character(charObj.wx, charObj.wy + bob, charObj.wz, charObj.yaw, wS, hS, wS, tilt) });
  };

  for (const npc of NPC_PLACEMENTS) {
    if (state.deadNpcs.includes(npc.id)) continue;
    if (canWander) {
      const talking = dialogueOpen && activeDialogNpc?.id === npc.id;
      updateWanderer(npc, dt, talking);
    }
    if (Math.hypot(player.x - npc.wx, player.z - npc.wz) < 185) {
      queueOrFallback(npc, NPC_MODEL_MAP[npc.id] || "adventurer");
    }
  }

  for (let qi = 0; qi < QUEST_OBJECTIVES.length; qi++) {
    const obj = QUEST_OBJECTIVES[qi];
    if (!state.activeQuests.includes(obj.questId) && !isTestBenchMode) continue;
    if (state.flags[`${obj.giver}_quest_ready`]) continue;
    if (canWander) {
      const nearTalking = betaModalOpen && Math.hypot(player.x - obj.wx, player.z - obj.wz) < 14;
      updateWanderer(obj, dt, nearTalking);
    }
    if (Math.hypot(player.x - obj.wx, player.z - obj.wz) < 185) {
      queueOrFallback(obj, VILLAGER_MODELS[(qi * 3) % VILLAGER_MODELS.length]);
    }
    const bob = Math.sin(now * 0.004 + obj.wx) * 0.25;
    dyn.addPyramid(obj.wx, obj.wy + 3.1 + bob, obj.wz, 0.42, 0.95, 4, [0.35, 0.92, 1.0], 0.95);
  }

  for (let bi = 0; bi < BACKGROUND_NPCS.length; bi++) {
    const bg = BACKGROUND_NPCS[bi];
    if (canWander) {
      const talkingBg = dialogueOpen && !activeDialogRow && Math.hypot(player.x - bg.wx, player.z - bg.wz) < 9;
      updateWanderer(bg, dt, talkingBg);
    }
    if (Math.hypot(player.x - bg.wx, player.z - bg.wz) < 155) {
      queueOrFallback(bg, VILLAGER_MODELS[bi % VILLAGER_MODELS.length]);
    }
  }

  // Ambient Wildlife (Butterflies, Frogs, Foxes by Day; Fireflies at Night)
  const tSec = now * 0.001;
  // Pulsing Great Conduit Core + Swirling Blue Monument Sprites
  if (Math.hypot(camX, camZ) < 210) {
    const coreScale = 0.75 + Math.sin(now * 0.0024) * 0.28;
    dyn.addPyramid(0, conduitY - 0.4, 0, coreScale, coreScale * 1.8, 4, [0.42, 0.92, 1.0], 1.6 + Math.sin(now * 0.0024) * 0.6);
  }
  for (const orb of MONUMENT_ORBS) {
    if (Math.hypot(camX - orb.cx, camZ - orb.cz) > 165) continue;
    const a = orb.ang0 + tSec * orb.speed;
    const ox = orb.cx + Math.cos(a) * orb.r;
    const oz = orb.cz + Math.sin(a) * orb.r;
    const oy = orb.yBase + Math.sin(tSec * 1.8 + orb.phase) * 0.9;
    dyn.addPyramid(ox, oy, oz, orb.size, orb.size * 1.9, 4, orb.col, 1.85);
  }
  for (const c of CRITTERS) {
    if (c.type === "gator") {
      if (canWander) updateWanderer(c, dt, false);
      if (Math.hypot(camX - c.wx, camZ - c.wz) > 110) continue;
      const cos = Math.cos(c.yaw), sin = Math.sin(c.yaw);
      const gbox = (lx, ly, lz, sx, sy, sz, col, em = 0) => dyn.addBox(c.wx + lx * cos + lz * sin, c.wy + ly, c.wz - lx * sin + lz * cos, sx, sy, sz, col, em, -c.yaw);
      const sway = Math.sin(c.walkPhase) * 0.14;
      gbox(0, 0.24, 0, 0.72, 0.28, 1.55, [0.16, 0.26, 0.14]);              // torso
      gbox(0, 0.40, 0.05, 0.36, 0.10, 1.25, [0.12, 0.20, 0.10]);           // ridged spine
      gbox(0, 0.24, 1.15, 0.46, 0.20, 0.85, [0.17, 0.27, 0.15]);           // snout
      gbox(-0.15, 0.37, 0.82, 0.09, 0.07, 0.09, [0.96, 0.84, 0.22], 0.45); // left eye
      gbox(0.15, 0.37, 0.82, 0.09, 0.07, 0.09, [0.96, 0.84, 0.22], 0.45);  // right eye
      gbox(sway, 0.19, -1.25, 0.34, 0.18, 1.25, [0.15, 0.24, 0.13]);       // swinging tail
    } else if (c.type === "firefly") {
      if (!useNight && !c.alwaysOn) continue;
      const fx = c.wx + Math.sin(tSec * 0.9 + c.phase) * 2.4;
      const fz = c.wz + Math.cos(tSec * 0.7 + c.phase * 1.3) * 2.4;
      if (Math.hypot(camX - fx, camZ - fz) > 95) continue;
      const fy = c.wy + 1.2 + Math.sin(tSec * 1.7 + c.phase) * 0.65;
      dyn.addPyramid(fx, fy, fz, 0.14, 0.24, 4, c.col, 1.7);
    } else if (!useNight) {
      if (c.type === "butterfly") {
        const bx = c.wx + Math.sin(tSec * 1.3 + c.phase) * 2.6;
        const bz = c.wz + Math.cos(tSec * 1.0 + c.phase) * 2.6;
        if (Math.hypot(camX - bx, camZ - bz) > 85) continue;
        const by = c.wy + 1.4 + Math.sin(tSec * 2.4 + c.phase) * 0.45;
        const fl = 0.08 + Math.abs(Math.sin(tSec * 11 + c.phase)) * 0.14;
        dyn.addBox(bx - 0.10, by + fl * 0.4, bz, 0.18, 0.04, 0.22, c.col, 0.1);
        dyn.addBox(bx + 0.10, by + fl * 0.4, bz, 0.18, 0.04, 0.22, c.col, 0.1);
      } else if (c.type === "frog") {
        if (canWander) {
          if (c.hopProg < 1) {
            c.hopProg = Math.min(1, c.hopProg + dt * 2.4);
            let nx = c.wx + Math.sin(c.yaw) * c.speed * dt;
            let nz = c.wz + Math.cos(c.yaw) * c.speed * dt;
            if (Math.abs(nx) > HALF - 18 || Math.abs(nz) > HALF - 18) {
              c.yaw += Math.PI * 0.85;
              nx = Math.max(-HALF + 18, Math.min(HALF - 18, nx));
              nz = Math.max(-HALF + 18, Math.min(HALF - 18, nz));
            }
            c.wx = nx; c.wz = nz; c.wy = Math.max(0.15, getHeight(nx, nz));
          } else {
            c.wait -= dt;
            if (c.wait <= 0) {
              c.yaw += (Math.random() - 0.5) * 3.6;
              c.hopProg = 0;
              c.wait = 0.22 + Math.random() * 1.35;
            }
          }
        }
        if (Math.hypot(camX - c.wx, camZ - c.wz) > 80) continue;
        const hop = c.hopProg < 1 ? Math.sin(c.hopProg * Math.PI) * c.hopHeight : 0;
        dyn.addBox(c.wx, c.wy + 0.16 + hop, c.wz, 0.30, 0.20, 0.38, [0.22, 0.58, 0.22], 0, -c.yaw);
        dyn.addBox(c.wx + Math.sin(c.yaw) * 0.18, c.wy + 0.26 + hop, c.wz + Math.cos(c.yaw) * 0.18, 0.22, 0.12, 0.16, [0.28, 0.66, 0.26], 0, -c.yaw);
      } else if (c.type === "fox") {
        if (canWander) updateWanderer(c, dt, false);
        if (Math.hypot(camX - c.wx, camZ - c.wz) > 110) continue;
        const cos = Math.cos(c.yaw), sin = Math.sin(c.yaw);
        const fbox = (lx, ly, lz, sx, sy, sz, col) => dyn.addBox(c.wx + lx * cos + lz * sin, c.wy + ly, c.wz - lx * sin + lz * cos, sx, sy, sz, col, 0, -c.yaw);
        const prance = Math.abs(Math.sin(c.walkPhase)) * 0.16;
        fbox(0, 0.36 + prance, 0, 0.44, 0.38, 0.92, [0.84, 0.36, 0.12]);
        fbox(0, 0.54 + prance, 0.52, 0.34, 0.30, 0.36, [0.86, 0.38, 0.14]);
        fbox(-0.11, 0.74 + prance, 0.46, 0.08, 0.16, 0.08, [0.22, 0.14, 0.10]);
        fbox(0.11, 0.74 + prance, 0.46, 0.08, 0.16, 0.08, [0.22, 0.14, 0.10]);
        fbox(0, 0.44 + prance, -0.62, 0.18, 0.18, 0.52, [0.95, 0.92, 0.86]);
      }
    }
  }

  for (const [key, arr] of [["pos", dyn.pos], ["norm", dyn.norm], ["col", dyn.col], ["em", dyn.em]]) {
    gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf[key]);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.DYNAMIC_DRAW);
  }
  dynBuf.count = dyn.pos.length / 3;
  drawBuffers(dynBuf);

  for (const s of WORLD_STRUCTURES) {
    const smesh = STRUCT_CACHE[s.key];
    if (!smesh || Math.hypot(camX - s.wx, camZ - s.wz) > 250) continue;
    glbQueue.push({ mesh: smesh, mat: mat4Character(s.wx, s.wy - 0.15, s.wz, s.yaw, s.scale, s.scale, s.scale, 0) });
  }

  if (glbQueue.length) {
    gl.disable(gl.CULL_FACE);
    for (const item of glbQueue) {
      gl.uniformMatrix4fv(loc.uModel, false, item.mat);
      drawBuffers(item.mesh);
    }
    gl.uniformMatrix4fv(loc.uModel, false, MAT4_ID);
    gl.enable(gl.CULL_FACE);
  }

  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniform1f(loc.uAlpha, 0.76);
  drawBuffers(waterMesh);
  gl.disable(gl.BLEND);

  const w = window.innerWidth, h = window.innerHeight;
  for (const { npc, el } of npcTagEls) {
    const dist = Math.hypot(player.x - npc.wx, player.z - npc.wz);
    if (dist > 60 || pauseOpen || betaModalOpen || !startOverlay.classList.contains("hidden") || state.deadNpcs.includes(npc.id) || (npc.id === "courier" && state.flags.courier_done)) {
      el.style.display = "none"; continue;
    }
    const vClip = mulMat4Vec4(proj, mulMat4Vec4(view, [npc.wx, npc.wy + (npc.slumped ? 1.5 : 3.1), npc.wz, 1]));
    if (vClip[3] <= 0.2) { el.style.display = "none"; continue; }
    const ndcX = vClip[0] / vClip[3], ndcY = vClip[1] / vClip[3];
    if (ndcX < -1 || ndcX > 1 || ndcY < -1 || ndcY > 1) { el.style.display = "none"; continue; }
    el.style.display = "block";
    el.style.left = `${(ndcX * 0.5 + 0.5) * w}px`;
    el.style.top = `${(-ndcY * 0.5 + 0.5) * h}px`;
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
