// 3-Slot Versioned Auto-Save Manager (GDD Sections 3.1, 3.2, 8.2, 8.3)
export const SAVE_VERSION = 1;
const SLOT_PREFIX = "myma_save_slot_";

export function createDefaultState(slot = 1) {
  return {
    saveVersion: SAVE_VERSION,
    saveSlot: slot,
    playtimeSeconds: 0,
    player: {
      x: 0.14,
      y: 0.56,
      facing: "EAST",
      currentSceneId: "BG_INTRO_00",
      currentBiome: "Oakhaven (Plains)",
      silver: 0
    },
    timeOfDay: { phase: "NIGHT", cycleSeconds: 0 },
    hasLantern: false,
    lanternLit: false,
    inventory: [],
    flags: {},
    npcTrust: {
      maren: 0, bramwell: 0, lina: 0,
      kael: 0, orin: 0, freya: 0,
      zahir: 0, tariq: 0, nadia: 0,
      vespera: 0, gideon: 0, tamsin: 0,
      yara: 0, rowan: 0, sable: 0
    },
    metNpcs: [],
    lockedNpcs: [],
    deadNpcs: [],
    discoveredScenes: [],
    trackedQuest: null,
    activeQuests: [],
    completedQuests: [],
    messyQuests: [],
    failedQuests: [],
    trajectoryScores: {
      iron_pact: 0,
      shadow_syndicate: 0,
      sealed_roots: 0,
      wild_rebirth: 0,
      hidden_balance: 0
    },
    endingUnlocked: null
  };
}

export function migrateSave(raw, slot = 1) {
  const base = createDefaultState(slot);
  if (!raw || typeof raw !== "object") return base;
  return {
    ...base,
    ...raw,
    saveVersion: SAVE_VERSION,
    saveSlot: slot,
    player: { ...base.player, ...(raw.player || {}) },
    timeOfDay: { ...base.timeOfDay, ...(raw.timeOfDay || {}) },
    inventory: Array.isArray(raw.inventory) ? raw.inventory : [],
    flags: { ...(raw.flags || {}) },
    npcTrust: { ...base.npcTrust, ...(raw.npcTrust || {}) },
    metNpcs: Array.isArray(raw.metNpcs) ? raw.metNpcs : [],
    lockedNpcs: Array.isArray(raw.lockedNpcs) ? raw.lockedNpcs : [],
    deadNpcs: Array.isArray(raw.deadNpcs) ? raw.deadNpcs : [],
    discoveredScenes: Array.isArray(raw.discoveredScenes) ? raw.discoveredScenes : ["BG_OAK_01"],
    activeQuests: Array.isArray(raw.activeQuests) ? raw.activeQuests : [],
    completedQuests: Array.isArray(raw.completedQuests) ? raw.completedQuests : [],
    messyQuests: Array.isArray(raw.messyQuests) ? raw.messyQuests : [],
    failedQuests: Array.isArray(raw.failedQuests) ? raw.failedQuests : [],
    trajectoryScores: { ...base.trajectoryScores, ...(raw.trajectoryScores || {}) },
    npcNotes: { ...(raw.npcNotes || {}) },
    notedPrompted: Array.isArray(raw.notedPrompted) ? raw.notedPrompted : [],
    discoveredVillages: Array.isArray(raw.discoveredVillages) ? raw.discoveredVillages : [],
    waypoint: raw.waypoint || null
  };
}

export function loadSlot(slot) {
  try {
    const raw = localStorage.getItem(`${SLOT_PREFIX}${slot}`);
    if (!raw) return null;
    return migrateSave(JSON.parse(raw), slot);
  } catch {
    return null;
  }
}

export function saveSlot(state) {
  try {
    localStorage.setItem(`${SLOT_PREFIX}${state.saveSlot}`, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function copySlot(fromSlot, toSlot) {
  const data = loadSlot(fromSlot);
  if (!data) return false;
  data.saveSlot = toSlot;
  return saveSlot(data);
}

export function eraseSlot(slot) {
  localStorage.removeItem(`${SLOT_PREFIX}${slot}`);
}

export function getDominantTrajectory(scores) {
  const names = {
    iron_pact: "Iron Pact",
    shadow_syndicate: "Shadow Syndicate",
    sealed_roots: "Sealed Roots",
    wild_rebirth: "Wild Rebirth",
    hidden_balance: "Hidden Balance"
  };
  let bestKey = null;
  let bestVal = 0;
  for (const [k, v] of Object.entries(scores || {})) {
    if (v > bestVal) {
      bestVal = v;
      bestKey = k;
    }
  }
  if (!bestKey) return "Unaligned Wayfinder";
  const tier = bestVal >= 10 ? "Climax" : bestVal >= 5 ? "Tier 2" : "Tier 1";
  return `${names[bestKey]} [${tier}]`;
}

export function formatPlaytime(sec) {
  const s = Math.floor(sec || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}
