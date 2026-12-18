// Full 9-State Dialogue Engine & Script Matrix Effect Parser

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

  // 3. Leverage Override if holding decisive proof
  const lev = npcRows.find((d) => {
    if (d.state !== "09_LEVERAGE_OVERRIDE") return false;
    const trig = (d.trigger_condition || "").toLowerCase();
    if (trig.includes("water ledger") && state.inventory.includes("zahir_water_ledger")) return true;
    if (trig.includes("leyline") && state.inventory.includes("leyline_readings")) return true;
    if (trig.includes("pact seal") && state.inventory.includes("pact_seal")) return true;
    if (trig.includes("maren") && state.inventory.includes("maren_private_ledger")) return true;
    return false;
  });
  if (lev && !state.flags[`${lev.scene_id}_done`]) return lev;

  // 4. Betrayal Confrontation
  if (state.flags[`intent_to_betray_${npcId}`]) {
    const bet = npcRows.find((d) => d.state === "07_BETRAYAL_CONFRONT");
    if (bet) return bet;
  }

  // 5. Turn-In (Clean vs Messy) if quest accepted, objective ready, & not yet completed
  const hasAccepted = state.flags[`${npcId}_quest_accepted`];
  if (hasAccepted && !state.flags[`${npcId}_quest_turned_in`]) {
    if (state.flags[`${npcId}_quest_ready`]) {
      const isMessy = state.flags[`${npcId}_quest_messy`];
      const turnIn = npcRows.find((d) => d.state === (isMessy ? "06_TURN_IN_MESSY" : "05_TURN_IN_CLEAN"));
      if (turnIn) return turnIn;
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

  // 7. Mission Pitch if met and quest not yet accepted
  if (!hasAccepted) {
    const pitch = npcRows.find((d) => d.state === "03_MISSION_PITCH");
    if (pitch) return pitch;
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

  // Silver delta
  const silverMatch = raw.match(/silver\s*\+(\d+)/i);
  if (silverMatch) {
    const amt = parseInt(silverMatch[1], 10);
    state.player.silver += amt;
    logs.push(`+${amt} Silver`);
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
      if (!state.trackedQuest) state.trackedQuest = qid;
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

export function applyChoiceSelection(row, choice, choiceIdx, state, npcId, quests) {
  const logs = [];
  if (choice && choice.effects) {
    logs.push(...applyScriptEffects(choice.effects, state, npcId, quests));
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

  if (row && (row.state === "05_TURN_IN_CLEAN" || row.state === "06_TURN_IN_MESSY") && npcId) {
    const q = quests.find((x) => x.giver === npcId);
    state.flags[`${npcId}_quest_turned_in`] = true;
    if (q) {
      state.activeQuests = state.activeQuests.filter((x) => x !== q.id);
      if (!state.completedQuests.includes(q.id)) {
        state.completedQuests.push(q.id);
        if (row.state === "06_TURN_IN_MESSY" && !state.messyQuests.includes(q.id)) {
          state.messyQuests.push(q.id);
        }
        const reward = row.state === "05_TURN_IN_CLEAN" ? 150 : 90;
        state.player.silver += reward;
        logs.push(`Mission Completed: ${q.title} (+${reward} Silver)`);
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
  }

  return logs;
}
