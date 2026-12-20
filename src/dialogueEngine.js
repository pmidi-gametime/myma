// Full 9-State Dialogue Engine, 5-Faction Favor System & Effect Parser

export const FACTIONS = [
  { id: "iron_pact",        name: "Iron Pact",        color: "#f3d286", desc: "Enforce the Five Hearths treaty & order",        members: ["Elder Maren", "Commander Kael", "Vizier Zahir"] },
  { id: "shadow_syndicate", name: "Shadow Syndicate", color: "#c79cff", desc: "Smugglers, black-market profit & leverage",      members: ["Bramwell", "Tariq", "Gideon"] },
  { id: "sealed_roots",     name: "Sealed Roots",     color: "#7dffb0", desc: "Defend regional borders & keep outsiders out",   members: ["Elder Yara", "Rowan", "Orin"] },
  { id: "wild_rebirth",     name: "Wild Rebirth",     color: "#ff8080", desc: "Burn down the old Pact & free the oppressed",    members: ["Vespera", "Sable", "Nadia"] },
  { id: "hidden_balance",   name: "Hidden Balance",   color: "#7ae6ff", desc: "Truth, science & healing the Great Conduit",     members: ["Lina", "Freya", "Tamsin"] },
];

export const NPC_FACTION = {
  maren: "iron_pact", kael: "iron_pact", zahir: "iron_pact",
  bramwell: "shadow_syndicate", tariq: "shadow_syndicate", gideon: "shadow_syndicate",
  yara: "sealed_roots", rowan: "sealed_roots", orin: "sealed_roots",
  vespera: "wild_rebirth", sable: "wild_rebirth", nadia: "wild_rebirth",
  lina: "hidden_balance", freya: "hidden_balance", tamsin: "hidden_balance",
};

const REAL_BETRAYAL = {
  maren: (s) => Boolean(s.flags.vespera_quest_turned_in),
  vespera: (s) => Boolean(s.flags.maren_quest_turned_in),
  yara: (s) => Boolean(s.flags.sable_quest_turned_in || s.flags.kael_quest_turned_in),
  sable: (s) => Boolean(s.flags.yara_quest_turned_in),
  zahir: (s) => Boolean(s.flags.nadia_quest_turned_in || s.flags.tariq_quest_turned_in),
  kael: (s) => Boolean(s.flags.orin_quest_turned_in || s.flags.rowan_quest_turned_in),
  bramwell: (s) => Boolean(s.flags.rowan_quest_turned_in),
  gideon: (s) => Boolean(s.flags.tamsin_quest_turned_in),
};

export function selectDialogueForNpc(npcId, state, dialogues) {
  if (npcId === "courier") {
    return dialogues.find((d) => d.scene_id === "SYS_001") || null;
  }
  if (state.deadNpcs.includes(npcId)) return null;

  const npcRows = dialogues.filter((d) => d.npc_id === npcId && !/_\d[a-z]$/.test(d.scene_id));
  if (npcRows.length === 0) return null;

  // 1. Permanent Lockout Bark
  if (state.lockedNpcs.includes(npcId)) {
    return npcRows.find((d) => d.state === "08_LOCKOUT_BARK") || npcRows[0];
  }

  // 2. Death Reactions
  if (npcId === "vespera" && state.flags.maren_dead && !state.flags.react_001_seen) {
    const r = dialogues.find((d) => d.scene_id === "REACT_001");
    if (r) return r;
  }
  if (npcId === "freya" && state.flags.kael_dead && !state.flags.react_002_seen) {
    const r = dialogues.find((d) => d.scene_id === "REACT_002");
    if (r) return r;
  }
  if (npcId === "rowan" && state.flags.gideon_dead && !state.flags.react_003_seen) {
    const r = dialogues.find((d) => d.scene_id === "REACT_003");
    if (r) return r;
  }

  // Helper: check if holding decisive leverage proof
  const lev = npcRows.find((d) => {
    if (d.state !== "09_LEVERAGE_OVERRIDE") return false;
    if (state.flags[`${d.scene_id}_done`] || state.flags[`${d.scene_id}_used`]) return false;
    const trig = (d.trigger_condition || "").toLowerCase();
    if (trig.includes("water ledger") && state.inventory.includes("zahir_water_ledger")) return true;
    if (trig.includes("leyline") && state.inventory.includes("leyline_readings")) return true;
    if (trig.includes("pact seal") && state.inventory.includes("pact_seal")) return true;
    if (trig.includes("maren") && state.inventory.includes("maren_private_ledger")) return true;
    return false;
  });

  // 3. Turn-In (Clean vs Messy) ALWAYS available when quest ready; append optional [LEVERAGE] choices
  const hasAccepted = state.flags[`${npcId}_quest_accepted`];
  const turnedIn = Boolean(state.flags[`${npcId}_quest_turned_in`]);
  if (hasAccepted && !turnedIn) {
    if (state.flags[`${npcId}_quest_ready`]) {
      const isMessy = state.flags[`${npcId}_quest_messy`];
      const turnIn = npcRows.find((d) => d.state === (isMessy ? "06_TURN_IN_MESSY" : "05_TURN_IN_CLEAN"));
      if (turnIn) {
        if (lev && lev.choices?.length) {
          return {
            ...turnIn,
            choices: [
              ...(turnIn.choices || []),
              ...lev.choices.map((c) => ({ ...c, _leverageSceneId: lev.scene_id })),
            ],
          };
        }
        return turnIn;
      }
    }
    const cold = npcRows.find((d) => d.state === "01_COLD_OPEN");
    return {
      scene_id: `REMINDER_${npcId}`,
      npc_id: npcId,
      npc_name: cold ? cold.npc_name : npcId,
      village: cold ? cold.village : "Oakhaven",
      state: "REMINDER",
      text: "We had an agreement, Wayfinder. Check your Compass, finish the objective, and come back to me.",
      choices: []
    };
  }

  // 4. Real Betrayal Confrontation (only if player actually completed an opposing rival's quest)
  if (!state.flags[`betrayal_${npcId}_done`] && REAL_BETRAYAL[npcId]?.(state)) {
    const bet = npcRows.find((d) => d.state === "07_BETRAYAL_CONFRONT");
    if (bet) return bet;
  }

  // 5. Standalone Leverage Override (when not turning in a ready quest; skip seal leverage if already turned in)
  if (lev && !(turnedIn && lev.scene_id.includes("_seal"))) return lev;

  // 6. Tainted Intro vs Cold Open vs Mission Pitch
  const met = state.metNpcs.includes(npcId);
  if (!met) {
    const tainted = npcRows.find((d) => {
      if (d.state !== "02_TAINTED_INTRO") return false;
      if (npcId === "vespera" && state.flags.maren_quest_accepted) return true;
      if (npcId === "maren" && (state.metNpcs.includes("vespera") || state.flags.vespera_quest_accepted)) return true;
      if (npcId === "kael" && (state.metNpcs.includes("yara") || state.metNpcs.includes("rowan"))) return true;
      if (npcId === "yara" && state.metNpcs.includes("gideon")) return true;
      if (npcId === "rowan" && state.metNpcs.includes("gideon")) return true;
      return false;
    });
    if (tainted) return tainted;
    return npcRows.find((d) => d.state === "01_COLD_OPEN") || npcRows[0];
  }

  // 7. Mission Pitch if met and quest not yet accepted or turned in
  if (!hasAccepted && !turnedIn) {
    const pitch = npcRows.find((d) => d.state === "03_MISSION_PITCH");
    if (pitch) return pitch;
  }

  if (turnedIn) {
    return {
      scene_id: `DONE_BARK_${npcId}`,
      npc_id: npcId,
      state: "DONE_BARK",
      text: "",
      choices: [],
    };
  }

  return npcRows.find((d) => d.state === "01_COLD_OPEN") || npcRows[0];
}

export function applyScriptEffects(effectsRaw, state, npcId, quests) {
  if (!effectsRaw) return [];
  const logs = [];
  const raw = effectsRaw;

  // Record met NPC
  if (npcId && npcId !== "system" && npcId !== "courier" && !state.metNpcs.includes(npcId)) {
    state.metNpcs.push(npcId);
    logs.push(`Contact Added: ${npcId.toUpperCase()}`);
  }

  // Silver delta (+N or -N)
  for (const m of raw.matchAll(/silver\s*([+-]\d+)/gi)) {
    const amt = parseInt(m[1], 10);
    state.player.silver = Math.max(0, state.player.silver + amt);
    logs.push(`${amt >= 0 ? "+" : ""}${amt} Silver`);
    if (npcId === "maren" && amt === 50) state.flags.maren_paid_upfront = true;
  }

  // Inventory add
  for (const m of raw.matchAll(/inventory\.add\(['"]([^'"]+)['"]\)/g)) {
    if (!state.inventory.includes(m[1])) {
      state.inventory.push(m[1]);
      logs.push(`Item: ${m[1].replace(/_/g, " ")}`);
    }
  }
  if (raw.includes("wayfinders_lantern") && !state.hasLantern) {
    state.hasLantern = true;
    state.lanternLit = true;
  }

  // Active Quests add
  for (const m of raw.matchAll(/activeQuests\.add\(['"]([^'"]+)['"]\)/g)) {
    const qid = m[1];
    if (!state.activeQuests.includes(qid) && !state.completedQuests.includes(qid)) {
      state.activeQuests.push(qid);
      state.trackedQuest = qid;
      const q = quests.find((x) => x.id === qid);
      logs.push(`Mission Accepted: ${q ? q.title : qid}`);
    }
  }

  // Quest completions
  const compMatch = raw.match(/Completes\s+([a-z0-9_]+)/i);
  if (compMatch) {
    const qid = compMatch[1];
    state.activeQuests = state.activeQuests.filter((q) => q !== qid);
    if (!state.completedQuests.includes(qid)) state.completedQuests.push(qid);
    if (npcId) state.flags[`${npcId}_quest_turned_in`] = true;
    if (raw.toLowerCase().includes("messy") && !state.messyQuests.includes(qid)) {
      state.messyQuests.push(qid);
    }
    if (state.trackedQuest === qid) {
      state.trackedQuest = state.activeQuests[0] || null;
    }
    logs.push(`Mission Completed: ${qid.replace(/_/g, " ")}`);
  }

  // Locked NPCs
  for (const m of raw.matchAll(/lockedNpcs\.add\(['"]([^'"]+)['"]\)/g)) {
    if (!state.lockedNpcs.includes(m[1])) {
      state.lockedNpcs.push(m[1]);
      logs.push(`Locked Out: ${m[1].toUpperCase()}`);
    }
  }

  // Dead NPCs
  for (const m of raw.matchAll(/deadNpcs\.add\(['"]([^'"]+)['"]\)/g)) {
    if (!state.deadNpcs.includes(m[1])) {
      state.deadNpcs.push(m[1]);
      state.flags[`${m[1]}_dead`] = true;
      logs.push(`Deceased: ${m[1].toUpperCase()}`);
    }
  }

  // Trust deltas
  for (const m of raw.matchAll(/([a-z]+)_trust\s*([+-]\d+)/g)) {
    const target = m[1];
    const delta = parseInt(m[2], 10);
    if (state.npcTrust[target] !== undefined) {
      state.npcTrust[target] += delta;
    }
  }

  // Trajectory deltas
  for (const m of raw.matchAll(/trajectory\.([a-z_]+)\s*([+-]\d+)/g)) {
    const traj = m[1];
    const delta = parseInt(m[2], 10);
    if (state.trajectoryScores[traj] !== undefined) {
      state.trajectoryScores[traj] += delta;
      if (state.trajectoryScores[traj] >= 10 && !state.endingUnlocked) {
        state.endingUnlocked = traj;
        logs.push(`Climax Unlocked: ${traj.replace(/_/g, " ").toUpperCase()}!`);
      }
    }
  }

  // Generic flags
  for (const m of raw.matchAll(/([a-z0-9_]+)\s*=\s*true/g)) {
    state.flags[m[1]] = true;
  }

  return logs;
}

const QUEST_SILVER = {
  ledger_of_oaths: [150, 50],
  unmarked_crates: [200, 100],
  silent_stones: [150, 90],
  ember_tithe: [220, 150],
  cold_iron_warm_gold: [180, 100],
  thaws_warning: [160, 100],
  dry_bargain: [200, 120],
  borrowed_ledger: [220, 120],
  sunken_valve: [180, 100],
  ashes_of_the_pact: [180, 100],
  bitter_harvest: [200, 110],
  spore_bridge: [150, 90],
  root_wake: [180, 100],
  ambush_at_ridge: [200, 110],
  break_the_cage: [220, 120],
};

function completeQuestTurnIn(q, state, npcId, isMessy, silverOverride, logs) {
  state.flags[`${npcId}_quest_turned_in`] = true;
  if (!q) return;
  if (q.id === "ledger_of_oaths" || q.id === "ashes_of_the_pact") {
    state.inventory = state.inventory.filter((x) => x !== "pact_seal");
  }
  state.activeQuests = state.activeQuests.filter((x) => x !== q.id);
  if (!state.completedQuests.includes(q.id)) {
    state.completedQuests.push(q.id);
    if (isMessy && !state.messyQuests.includes(q.id)) {
      state.messyQuests.push(q.id);
    }
    const [cleanAmt, messyAmt] = QUEST_SILVER[q.id] || [150, 90];
    let reward = silverOverride !== null ? silverOverride : (isMessy ? messyAmt : cleanAmt);
    if (silverOverride === null && q.id === "ledger_of_oaths" && !isMessy && state.flags.maren_paid_upfront) {
      reward = Math.max(0, reward - 50);
    }
    if (reward > 0) state.player.silver += reward;
    logs.push(`Mission Completed: ${q.title}${reward > 0 ? ` (+${reward} Silver)` : ""}`);
    if (q.trajectory && state.trajectoryScores[q.trajectory] !== undefined) {
      state.trajectoryScores[q.trajectory] += 3;
      if ((state.trajectoryScores[q.trajectory] >= 10 || state.completedQuests.length >= 5) && !state.endingUnlocked) {
        state.endingUnlocked = q.trajectory;
        logs.push("Great Conduit Finale Unlocked! Head to Stonehenge at (0, 0).");
      }
    }
  }
  if (state.trackedQuest === q.id) state.trackedQuest = state.activeQuests[0] || null;
}

export function getChoiceFactionHints(row, choice, choiceIdx, npcId) {
  const hints = [];
  const raw = choice?.effects || "";
  for (const m of raw.matchAll(/trajectory\.([a-z_]+)\s*([+-]\d+)/g)) {
    const f = FACTIONS.find((x) => x.id === m[1]);
    if (f) hints.push({ id: f.id, name: f.name, delta: parseInt(m[2], 10) });
  }
  if (hints.length > 0) return hints;

  const fId = NPC_FACTION[npcId];
  const fObj = FACTIONS.find((x) => x.id === fId);
  if (!fObj || !row) return hints;

  if (row.state === "09_LEVERAGE_OVERRIDE" || choice?._leverageSceneId) {
    const lbl = (choice?.label || "").toLowerCase();
    if (/extort|blackmail|sell|double pay|massive reward/.test(lbl)) {
      hints.push({ id: fId, name: fObj.name, delta: -2 });
      if (fId !== "shadow_syndicate") hints.push({ id: "shadow_syndicate", name: "Shadow Syndicate", delta: 2 });
    } else {
      hints.push({ id: "hidden_balance", name: "Hidden Balance", delta: 2 });
      if (fId !== "hidden_balance") hints.push({ id: fId, name: fObj.name, delta: -1 });
    }
    return hints;
  }

  if (row.state === "05_TURN_IN_CLEAN") {
    hints.push({ id: fId, name: fObj.name, delta: 2 });
  } else if (row.state === "06_TURN_IN_MESSY") {
    hints.push({ id: fId, name: fObj.name, delta: 1 });
  } else if (row.state === "03_MISSION_PITCH") {
    if (choice?.lever === "HOSTILE" && choiceIdx === 2) {
      hints.push({ id: fId, name: fObj.name, delta: -1 });
    } else {
      hints.push({ id: fId, name: fObj.name, delta: 1 });
      if (choice?.lever === "DECEPTIVE" && fId !== "shadow_syndicate") {
        hints.push({ id: "shadow_syndicate", name: "Shadow Syndicate", delta: 1 });
      }
    }
  } else if (["01_COLD_OPEN", "02_TAINTED_INTRO", "07_BETRAYAL_CONFRONT"].includes(row.state)) {
    if (choice?.lever === "HOSTILE") hints.push({ id: fId, name: fObj.name, delta: -1 });
    else if (choice?.lever === "EMPATHETIC" || choiceIdx === 0) hints.push({ id: fId, name: fObj.name, delta: 1 });
  }
  return hints;
}

export function applyChoiceSelection(row, choice, choiceIdx, state, npcId, quests) {
  const logs = [];
  const prevSilver = state.player.silver;
  const hadExplicitTraj = Boolean(choice?.effects && /trajectory\./.test(choice.effects));
  if (choice && choice.effects) {
    logs.push(...applyScriptEffects(choice.effects, state, npcId, quests));
  }

  if (row?.state === "07_BETRAYAL_CONFRONT" && npcId) {
    state.flags[`betrayal_${npcId}_done`] = true;
  }

  // Apply implicit faction favor hints (unless already handled by explicit trajectory.* or turn-in)
  const isTurnInRow = row && (row.state === "05_TURN_IN_CLEAN" || row.state === "06_TURN_IN_MESSY") && !choice?._leverageSceneId;
  if (!hadExplicitTraj && !isTurnInRow) {
    for (const h of getChoiceFactionHints(row, choice, choiceIdx, npcId)) {
      if (state.trajectoryScores[h.id] !== undefined) {
        state.trajectoryScores[h.id] = Math.max(-10, Math.min(10, state.trajectoryScores[h.id] + h.delta));
        logs.push(`${h.delta >= 0 ? "+" : ""}${h.delta} ${h.name}`);
      }
    }
  }

  if (row && row.state === "03_MISSION_PITCH" && npcId) {
    const q = quests.find((x) => x.giver === npcId);
    const isRefusal = choice && choice.lever === "HOSTILE" && choiceIdx === 2;
    if (!isRefusal && q) {
      state.flags[`${npcId}_quest_accepted`] = true;
      if (!state.activeQuests.includes(q.id) && !state.completedQuests.includes(q.id)) {
        state.activeQuests.push(q.id);
        state.trackedQuest = q.id;
        logs.push(`Mission Accepted: ${q.title}`);
      }
      if (choice && choice.lever === "DECEPTIVE") {
        state.flags[`${npcId}_deceptive_accept`] = true;
      }
    } else if (isRefusal) {
      logs.push("Mission declined.");
    }
  }

  const levId = choice?._leverageSceneId || (row?.state === "09_LEVERAGE_OVERRIDE" ? row.scene_id : null);
  if (levId && npcId) {
    state.flags[`${levId}_done`] = true;
    state.flags[`${levId}_used`] = true;
    const lbl = choice?.label || "";
    const mSilver = lbl.match(/(\d+)\s*silver/i);
    let paidLev = false;
    if (mSilver && state.player.silver === prevSilver) {
      const amt = parseInt(mSilver[1], 10);
      state.player.silver += amt;
      logs.push(`+${amt} Silver`);
      paidLev = true;
    }
    if (state.flags[`${npcId}_quest_ready`] && !state.flags[`${npcId}_quest_turned_in`]) {
      const q = quests.find((x) => x.giver === npcId);
      completeQuestTurnIn(q, state, npcId, Boolean(state.flags[`${npcId}_quest_messy`]), paidLev ? 0 : null, logs);
    }
    return logs;
  }

  if (row && row.state === "04_MID_QUEST_INTERCEPT" && state.player.silver === prevSilver) {
    const lbl = choice?.label || "";
    if (/take bribe|250 silver/i.test(lbl)) {
      state.player.silver += 250;
      logs.push("+250 Silver (Bribe)");
    } else if (/pay for silence|take the 100 silver/i.test(lbl)) {
      state.player.silver = Math.max(0, state.player.silver - 100);
      logs.push("-100 Silver (Silence Bribe)");
    }
  }

  if (isTurnInRow && npcId) {
    const q = quests.find((x) => x.giver === npcId);
    completeQuestTurnIn(q, state, npcId, row.state === "06_TURN_IN_MESSY", null, logs);
  }

  return logs;
}
