import {
  BASE_WEAPONS,
  EVOLVED_WEAPONS,
  PASSIVE_LIST,
  PASSIVES,
  SYNERGY_LIST,
} from '../data/weapons';
import {
  BaseWeaponId,
  EvolvedWeaponId,
  PassiveId,
  PendingChestReward,
  UpgradeCard,
} from '../data/types';
import type { GameSim } from './gameSim';

export function checkAndUnlockSynergies(sim: GameSim): string[] {
  const newlyUnlocked: string[] = [];
  for (const syn of SYNERGY_LIST) {
    if (sim.activeSynergies.has(syn.id)) continue;
    if (syn.exclusiveHeroId && syn.exclusiveHeroId !== sim.heroId) continue;

    if (syn.requiredWeapon) {
      const slot = sim.weapons.find((w) => w.baseId === syn.requiredWeapon);
      const minLv = syn.requiredWeaponMinLv ?? 1;
      if (!slot || (slot.level < minLv && !slot.evolved)) continue;
    }

    if (syn.requiredPassives) {
      let ok = true;
      for (const req of syn.requiredPassives) {
        if ((sim.passives[req.id] ?? 0) < req.minLv) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
    }

    sim.activeSynergies.add(syn.id);
    newlyUnlocked.push(syn.id);
  }
  return newlyUnlocked;
}

export function getEligibleEvolutionBaseWeapons(sim: GameSim): BaseWeaponId[] {
  if (sim.overclockCores <= 0) return [];
  const list: BaseWeaponId[] = [];
  for (const slot of sim.weapons) {
    if (!slot.evolved && slot.level >= 5) {
      list.push(slot.baseId);
    }
  }
  return list;
}

function buildEvoBranchCards(baseId: BaseWeaponId, seq: number): [UpgradeCard, UpgradeCard] {
  const baseDef = BASE_WEAPONS[baseId];
  const [evoAId, evoBId] = baseDef.evolutions;
  const evoA = EVOLVED_WEAPONS[evoAId];
  const evoB = EVOLVED_WEAPONS[evoBId];

  const cardA: UpgradeCard = {
    uid: `evo_${evoA.id}_${seq}`,
    kind: 'weapon_evo',
    targetId: evoA.id,
    baseWeaponId: baseId,
    title: evoA.name,
    subtitle: `超频进化 · ${baseDef.name} 分支 A`,
    desc: `${evoA.desc} ${evoA.lockNotice}`,
    lockedSiblingId: evoA.siblingId,
    lockedSiblingName: evoA.siblingName,
    lockWarning: evoA.lockNotice,
  };

  const cardB: UpgradeCard = {
    uid: `evo_${evoB.id}_${seq}`,
    kind: 'weapon_evo',
    targetId: evoB.id,
    baseWeaponId: baseId,
    title: evoB.name,
    subtitle: `超频进化 · ${baseDef.name} 分支 B`,
    desc: `${evoB.desc} ${evoB.lockNotice}`,
    lockedSiblingId: evoB.siblingId,
    lockedSiblingName: evoB.siblingName,
    lockWarning: evoB.lockNotice,
  };

  return [cardA, cardB];
}

function buildRegularCandidatePool(sim: GameSim, seq: number): UpgradeCard[] {
  const pool: UpgradeCard[] = [];
  const ownedBaseIds = new Set(sim.weapons.map((w) => w.baseId));

  for (const slot of sim.weapons) {
    if (!slot.evolved && slot.level < 5) {
      const def = BASE_WEAPONS[slot.baseId];
      const nextLv = slot.level + 1;
      pool.push({
        uid: `wup_${slot.baseId}_${nextLv}_${seq}`,
        kind: 'weapon_up',
        targetId: slot.baseId,
        nextLevel: nextLv,
        title: def.name,
        subtitle: `武器升级 Lv.${slot.level} → Lv.${nextLv}`,
        desc: def.desc,
      });
    }
  }

  if (sim.weapons.length < 4) {
    for (const baseId of Object.keys(BASE_WEAPONS) as BaseWeaponId[]) {
      if (!ownedBaseIds.has(baseId)) {
        const def = BASE_WEAPONS[baseId];
        pool.push({
          uid: `wnew_${baseId}_${seq}`,
          kind: 'weapon_new',
          targetId: baseId,
          nextLevel: 1,
          title: def.name,
          subtitle: '新武器挂载 Lv.1',
          desc: def.desc,
        });
      }
    }
  }

  const ownedPassiveCount = Object.keys(sim.passives).length;
  for (const pDef of PASSIVE_LIST) {
    const curLv = sim.passives[pDef.id] ?? 0;
    if (curLv > 0 && curLv < pDef.maxLevel) {
      pool.push({
        uid: `pup_${pDef.id}_${curLv + 1}_${seq}`,
        kind: 'passive',
        targetId: pDef.id,
        nextLevel: curLv + 1,
        title: pDef.name,
        subtitle: `义体插件 Lv.${curLv} → Lv.${curLv + 1}`,
        desc: pDef.desc,
      });
    } else if (curLv === 0 && ownedPassiveCount < 5) {
      pool.push({
        uid: `pnew_${pDef.id}_1_${seq}`,
        kind: 'passive',
        targetId: pDef.id,
        nextLevel: 1,
        title: pDef.name,
        subtitle: '新义体插件 Lv.1',
        desc: pDef.desc,
      });
    }
  }

  return pool;
}

function buildFallbackCards(seq: number): UpgradeCard[] {
  return [
    {
      uid: `fb_heal_${seq}`,
      kind: 'fallback_heal',
      targetId: 'fallback_heal',
      title: '纳米应急修复',
      subtitle: '超频保底协议',
      desc: '立即恢复 30% 最大生命值。',
    },
    {
      uid: `fb_credit_${seq}`,
      kind: 'fallback_credit',
      targetId: 'fallback_credit',
      title: '暗网算力套现',
      subtitle: '超频保底协议',
      desc: '立即获得 +35 信用点。',
    },
    {
      uid: `fb_power_${seq}`,
      kind: 'fallback_power',
      targetId: 'fallback_power',
      title: '总线极限加压',
      subtitle: '超频保底协议',
      desc: '本局全武器伤害永久额外提升 +5%。',
    },
  ];
}

export function rollUpgradeCards(sim: GameSim): UpgradeCard[] {
  const seq = ++sim.cardRollSeq;
  const eligibleEvos = getEligibleEvolutionBaseWeapons(sim);
  sim.eligibleEvoWeapons = eligibleEvos;

  const regularPool = buildRegularCandidatePool(sim, seq);
  // Deterministic Fisher-Yates shuffle
  for (let i = regularPool.length - 1; i > 0; i--) {
    const j = sim.rng.int(0, i);
    const tmp = regularPool[i];
    regularPool[i] = regularPool[j];
    regularPool[j] = tmp;
  }

  const fallbacks = buildFallbackCards(seq);

  if (eligibleEvos.length > 0) {
    const activeBase = eligibleEvos[0];
    sim.activeEvoBaseWeaponId = activeBase;
    const [cardA, cardB] = buildEvoBranchCards(activeBase, seq);
    const thirdCard = regularPool.length > 0 ? regularPool[0] : fallbacks[0];
    sim.currentCards = [cardA, cardB, thirdCard];
    sim.pendingLevelUp = true;
    return sim.currentCards;
  }

  sim.activeEvoBaseWeaponId = null;
  const chosen: UpgradeCard[] = [];
  for (let i = 0; i < regularPool.length && chosen.length < 3; i++) {
    chosen.push(regularPool[i]);
  }
  let fbIdx = 0;
  while (chosen.length < 3) {
    chosen.push(fallbacks[fbIdx++ % fallbacks.length]);
  }

  sim.currentCards = chosen;
  sim.pendingLevelUp = true;
  return sim.currentCards;
}

export function buildCardByTargetId(sim: GameSim, targetId: string, seq: number): UpgradeCard {
  if (targetId in EVOLVED_WEAPONS) {
    const evo = EVOLVED_WEAPONS[targetId as EvolvedWeaponId];
    const baseDef = BASE_WEAPONS[evo.baseWeaponId];
    const branch = baseDef.evolutions[0] === evo.id ? 'A' : 'B';
    return {
      uid: `evo_${evo.id}_${seq}`,
      kind: 'weapon_evo',
      targetId: evo.id,
      baseWeaponId: evo.baseWeaponId,
      nextLevel: 6,
      title: evo.name,
      subtitle: `超频进化 · ${baseDef.name} 分支 ${branch}`,
      desc: `${evo.desc} ${evo.lockNotice}`,
      lockedSiblingId: evo.siblingId,
      lockedSiblingName: evo.siblingName,
      lockWarning: evo.lockNotice,
    };
  }
  if (targetId in BASE_WEAPONS) {
    const bId = targetId as BaseWeaponId;
    const def = BASE_WEAPONS[bId];
    const slot = sim.weapons.find((w) => w.baseId === bId);
    const nextLv = slot ? Math.min(5, slot.level + 1) : 1;
    return {
      uid: `${slot ? 'wup' : 'wnew'}_${bId}_${nextLv}_${seq}`,
      kind: slot ? 'weapon_up' : 'weapon_new',
      targetId: bId,
      nextLevel: nextLv,
      title: def.name,
      subtitle: slot ? `武器升级 Lv.${slot.level} → Lv.${nextLv}` : '新武器挂载 Lv.1',
      desc: def.desc,
    };
  }
  if (targetId in PASSIVES) {
    const pId = targetId as PassiveId;
    const pDef = PASSIVES[pId];
    const cur = sim.passives[pId] ?? 0;
    const nextLv = Math.min(pDef.maxLevel, cur + 1);
    return {
      uid: `p_${pId}_${nextLv}_${seq}`,
      kind: 'passive',
      targetId: pId,
      nextLevel: nextLv,
      title: pDef.name,
      subtitle: cur > 0 ? `义体插件 Lv.${cur} → Lv.${nextLv}` : '新义体插件 Lv.1',
      desc: pDef.desc,
    };
  }
  const fbs = buildFallbackCards(seq);
  return fbs.find((f) => f.targetId === targetId) ?? fbs[0];
}

export function forceUpgradeCardsOnSim(sim: GameSim, targetIds: string[]): UpgradeCard[] {
  const seq = ++sim.cardRollSeq;
  sim.eligibleEvoWeapons = getEligibleEvolutionBaseWeapons(sim);
  const cards = targetIds.map((tid) => buildCardByTargetId(sim, tid, seq));
  const firstEvo = cards.find((c) => c.kind === 'weapon_evo');
  sim.activeEvoBaseWeaponId = firstEvo?.baseWeaponId ?? null;
  sim.currentCards = cards;
  sim.pendingLevelUp = true;
  return cards;
}

export function switchEvoWeapon(sim: GameSim, targetBaseWeaponId: BaseWeaponId): boolean {
  if (!sim.pendingLevelUp || sim.currentCards.length < 3) return false;
  if (!sim.eligibleEvoWeapons.includes(targetBaseWeaponId)) return false;

  const preservedThirdCard = sim.currentCards[2];
  const [cardA, cardB] = buildEvoBranchCards(targetBaseWeaponId, sim.cardRollSeq);
  sim.activeEvoBaseWeaponId = targetBaseWeaponId;
  sim.currentCards = [cardA, cardB, preservedThirdCard];
  return true;
}

export function applyUpgradeCard(sim: GameSim, cardIndex: number): boolean {
  if (!sim.pendingLevelUp || cardIndex < 0 || cardIndex >= sim.currentCards.length) {
    return false;
  }
  const card = sim.currentCards[cardIndex];

  switch (card.kind) {
    case 'weapon_new': {
      const baseId = card.targetId as BaseWeaponId;
      if (!sim.weapons.some((w) => w.baseId === baseId) && sim.weapons.length < 4) {
        sim.weapons.push({
          id: baseId,
          baseId,
          level: 1,
          evolved: false,
          cooldownTimer: 0.1,
          orbitAngle: 0,
          empTimer: 1.5,
        });
      }
      break;
    }
    case 'weapon_up': {
      const baseId = card.targetId as BaseWeaponId;
      const slot = sim.weapons.find((w) => w.baseId === baseId);
      if (slot && !slot.evolved && slot.level < 5) {
        slot.level += 1;
      }
      break;
    }
    case 'weapon_evo': {
      const evoId = card.targetId as EvolvedWeaponId;
      const evoDef = EVOLVED_WEAPONS[evoId];
      const slot = sim.weapons.find((w) => w.baseId === evoDef.baseWeaponId);
      if (slot && !slot.evolved && sim.overclockCores > 0) {
        sim.overclockCores -= 1;
        slot.id = evoId;
        slot.evolved = true;
        slot.level = 6;
        slot.cooldownTimer = 0.05;
        sim.lockedEvolutions.add(evoDef.siblingId);
      }
      break;
    }
    case 'passive': {
      const pId = card.targetId as PassiveId;
      const pDef = PASSIVES[pId];
      const prevMaxHp = sim.player.maxHp;
      const cur = sim.passives[pId] ?? 0;
      if (cur < pDef.maxLevel) {
        sim.passives[pId] = cur + 1;
      }
      sim.recomputePlayerStats();
      if (pId === 'p_nano' && sim.player.maxHp > prevMaxHp) {
        sim.player.hp = Math.min(sim.player.maxHp, sim.player.hp + (sim.player.maxHp - prevMaxHp));
      }
      break;
    }
    case 'fallback_heal': {
      sim.healPlayer(sim.player.maxHp * 0.3);
      break;
    }
    case 'fallback_credit': {
      sim.addCredits(35);
      break;
    }
    case 'fallback_power': {
      sim.bonusPowerMult += 0.05;
      break;
    }
  }

  checkAndUnlockSynergies(sim);
  sim.syncDroneBits();

  sim.currentCards = [];
  sim.eligibleEvoWeapons = [];
  sim.activeEvoBaseWeaponId = null;

  if (sim.queuedLevelUps > 0) {
    sim.queuedLevelUps -= 1;
    rollUpgradeCards(sim);
  } else {
    sim.pendingLevelUp = false;
  }

  return true;
}

export function rollPendingChestReward(sim: GameSim, isBossChest = false): PendingChestReward {
  // Lock rule: once pre-rolled before modal open, never re-roll until claimed!
  if (sim.pendingChestReward) {
    return sim.pendingChestReward;
  }

  const chestId = ++sim.chestSeq;
  const bonusCredits = Math.round((isBossChest ? 120 : 45) * sim.creditMultiplier);
  const healAmount = Math.round(sim.player.maxHp * (isBossChest ? 0.4 : 0.2));
  const grantsCore = isBossChest;

  // Prefer weapon upgrade -> passive upgrade -> overclock bonus
  const upgradableWeapons = sim.weapons.filter((w) => !w.evolved && w.level < 5);
  const upgradablePassives = (Object.keys(sim.passives) as PassiveId[]).filter(
    (pid) => (sim.passives[pid] ?? 0) > 0 && (sim.passives[pid] ?? 0) < PASSIVES[pid].maxLevel
  );

  let reward: PendingChestReward;

  if (upgradableWeapons.length > 0) {
    const picked = sim.rng.pick(upgradableWeapons);
    const def = BASE_WEAPONS[picked.baseId];
    reward = {
      chestId,
      isBossChest,
      upgradeType: 'weapon_up',
      targetId: picked.baseId,
      title: `${def.name} → Lv.${picked.level + 1}`,
      desc: `${isBossChest ? '【主脑神赐秘匣】' : '【全息战术秘匣】'}强化 ${def.name}，恢复 ${healAmount} 生命并获得 +${bonusCredits} 信用点${grantsCore ? ' 与 1 枚【超频核心】' : ''}。`,
      bonusCredits,
      healAmount,
      grantsCore,
    };
  } else if (upgradablePassives.length > 0) {
    const pId = sim.rng.pick(upgradablePassives);
    const pDef = PASSIVES[pId];
    const nextLv = (sim.passives[pId] ?? 0) + 1;
    reward = {
      chestId,
      isBossChest,
      upgradeType: 'passive_up',
      targetId: pId,
      title: `${pDef.name} → Lv.${nextLv}`,
      desc: `${isBossChest ? '【主脑神赐秘匣】' : '【全息战术秘匣】'}强化 ${pDef.name}，恢复 ${healAmount} 生命并获得 +${bonusCredits} 信用点${grantsCore ? ' 与 1 枚【超频核心】' : ''}。`,
      bonusCredits,
      healAmount,
      grantsCore,
    };
  } else {
    reward = {
      chestId,
      isBossChest,
      upgradeType: 'overclock_bonus',
      targetId: 'overclock_bonus',
      title: '全频超导增幅 +8%',
      desc: `${isBossChest ? '【主脑神赐秘匣】' : '【全息战术秘匣】'}全武器伤害永久 +8%，恢复 ${healAmount} 生命并获得 +${bonusCredits} 信用点${grantsCore ? ' 与 1 枚【超频核心】' : ''}。`,
      bonusCredits,
      healAmount,
      grantsCore,
    };
  }

  sim.pendingChestReward = reward;
  return reward;
}

export function claimPendingChestReward(sim: GameSim): PendingChestReward | null {
  const reward = sim.pendingChestReward;
  if (!reward) return null;

  sim.addCredits(reward.bonusCredits);
  sim.healPlayer(reward.healAmount);
  if (reward.grantsCore) {
    sim.overclockCores += 1;
  }

  if (reward.upgradeType === 'weapon_up') {
    const slot = sim.weapons.find((w) => w.baseId === reward.targetId);
    if (slot && !slot.evolved && slot.level < 5) {
      slot.level += 1;
    }
  } else if (reward.upgradeType === 'passive_up') {
    const pId = reward.targetId as PassiveId;
    const pDef = PASSIVES[pId];
    const cur = sim.passives[pId] ?? 0;
    if (cur < pDef.maxLevel) {
      sim.passives[pId] = cur + 1;
      sim.recomputePlayerStats();
    }
  } else {
    sim.bonusPowerMult += 0.08;
  }

  checkAndUnlockSynergies(sim);
  sim.syncDroneBits();
  sim.pendingChestReward = null;
  return reward;
}
