import { DifficultyId, HeroId } from './types';

export const SAVE_STORAGE_KEY = 'neon_overclock_save_v1';

export type LangId = 'zh' | 'en';

export interface DifficultyDef {
  id: DifficultyId;
  name: string;
  desc: string;
  enemyHpMult: number;
  enemyDmgMult: number;
  spawnRateMult: number;
  creditMult: number;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyDef> = {
  normal: {
    id: 'normal',
    name: '标准协议',
    desc: '均衡扇区防火墙强度，适合首次潜入与熟悉武器进化树。',
    enemyHpMult: 1.0,
    enemyDmgMult: 1.0,
    spawnRateMult: 1.0,
    creditMult: 1.0,
  },
  overdrive: {
    id: 'overdrive',
    name: '超频炼狱',
    desc: '敌机耐久 +55%、攻击 +35%、刷新密度 +30%，信用点结算 +50%。',
    enemyHpMult: 1.55,
    enemyDmgMult: 1.35,
    spawnRateMult: 1.3,
    creditMult: 1.5,
  },
};

export type ShopItemId =
  | 'shop_hull'
  | 'shop_reactor'
  | 'shop_thruster'
  | 'shop_magnet'
  | 'shop_bounty';

export interface ShopItemDef {
  id: ShopItemId;
  name: string;
  desc: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
  perLevelBonus: number;
}

export const SHOP_ITEMS: ShopItemDef[] = [
  {
    id: 'shop_hull',
    name: '钛金义体骨架',
    desc: '每级基础最大生命值 +10%。',
    maxLevel: 5,
    baseCost: 80,
    costStep: 70,
    perLevelBonus: 0.1,
  },
  {
    id: 'shop_reactor',
    name: '零点超频炉',
    desc: '每级全武器与奥义基础伤害 +8%。',
    maxLevel: 5,
    baseCost: 100,
    costStep: 85,
    perLevelBonus: 0.08,
  },
  {
    id: 'shop_thruster',
    name: '超导时钟总线',
    desc: '每级武器与冲刺冷却缩减 4%。',
    maxLevel: 5,
    baseCost: 90,
    costStep: 75,
    perLevelBonus: 0.04,
  },
  {
    id: 'shop_magnet',
    name: '机动磁吸阵列',
    desc: '每级移速 +4%，晶钻拾取范围 +15%。',
    maxLevel: 5,
    baseCost: 70,
    costStep: 60,
    perLevelBonus: 0.15,
  },
  {
    id: 'shop_bounty',
    name: '备用重启协议',
    desc: '解锁 1 次致命伤纳米紧急重启（40% HP），且每级信用点 +12%。',
    maxLevel: 5,
    baseCost: 85,
    costStep: 75,
    perLevelBonus: 0.12,
  },
];

export const SHOP_ITEM_MAP: Record<ShopItemId, ShopItemDef> = Object.fromEntries(
  SHOP_ITEMS.map((it) => [it.id, it])
) as Record<ShopItemId, ShopItemDef>;

export interface SaveDataV1 {
  version: 1;
  credits: number;
  selectedHeroId: HeroId;
  selectedDifficulty: DifficultyId;
  shopLevels: Record<ShopItemId, number>;
  totalRuns: number;
  victories: number;
  bestSurvivalSec: number;
  lang?: LangId;
  sfxMuted?: boolean;
  screenShake?: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function createDefaultSave(): SaveDataV1 {
  return {
    version: 1,
    credits: 0,
    selectedHeroId: 'hero_zero',
    selectedDifficulty: 'normal',
    shopLevels: {
      shop_hull: 0,
      shop_reactor: 0,
      shop_thruster: 0,
      shop_magnet: 0,
      shop_bounty: 0,
    },
    totalRuns: 0,
    victories: 0,
    bestSurvivalSec: 0,
    lang: 'zh',
    sfxMuted: false,
    screenShake: true,
  };
}

function getDefaultStorage(): StorageLike | null {
  if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  return null;
}

export function getShopUpgradeCost(id: ShopItemId, currentLevel: number): number {
  const def = SHOP_ITEM_MAP[id];
  return def.baseCost + currentLevel * def.costStep;
}

export function loadSave(storage: StorageLike | null = getDefaultStorage()): SaveDataV1 {
  const fallback = createDefaultSave();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SaveDataV1>;
    if (parsed.version !== 1) return fallback;
    return {
      version: 1,
      credits: typeof parsed.credits === 'number' && parsed.credits >= 0 ? Math.floor(parsed.credits) : 0,
      selectedHeroId:
        parsed.selectedHeroId === 'hero_zero' ||
        parsed.selectedHeroId === 'hero_prism' ||
        parsed.selectedHeroId === 'hero_specter'
          ? parsed.selectedHeroId
          : 'hero_zero',
      selectedDifficulty: parsed.selectedDifficulty === 'overdrive' ? 'overdrive' : 'normal',
      shopLevels: {
        shop_hull: Math.max(0, Math.min(5, parsed.shopLevels?.shop_hull ?? 0)),
        shop_reactor: Math.max(0, Math.min(5, parsed.shopLevels?.shop_reactor ?? 0)),
        shop_thruster: Math.max(0, Math.min(5, parsed.shopLevels?.shop_thruster ?? 0)),
        shop_magnet: Math.max(0, Math.min(5, parsed.shopLevels?.shop_magnet ?? 0)),
        shop_bounty: Math.max(0, Math.min(5, parsed.shopLevels?.shop_bounty ?? 0)),
      },
      totalRuns: parsed.totalRuns ?? 0,
      victories: parsed.victories ?? 0,
      bestSurvivalSec: parsed.bestSurvivalSec ?? 0,
      lang: parsed.lang === 'en' ? 'en' : 'zh',
      sfxMuted: Boolean(parsed.sfxMuted),
      screenShake: parsed.screenShake !== undefined ? Boolean(parsed.screenShake) : true,
    };
  } catch {
    return fallback;
  }
}

export function saveGameData(
  data: SaveDataV1,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore quota error
  }
}

export function purchaseShopUpgrade(
  save: SaveDataV1,
  itemId: ShopItemId,
  storage: StorageLike | null = getDefaultStorage()
): { ok: boolean; cost: number; reason?: string } {
  const def = SHOP_ITEM_MAP[itemId];
  const curLv = save.shopLevels[itemId] ?? 0;
  if (curLv >= def.maxLevel) {
    return { ok: false, cost: 0, reason: 'max_level' };
  }
  const cost = getShopUpgradeCost(itemId, curLv);
  if (save.credits < cost) {
    return { ok: false, cost, reason: 'insufficient_credits' };
  }
  save.credits -= cost;
  save.shopLevels[itemId] = curLv + 1;
  saveGameData(save, storage);
  return { ok: true, cost };
}

export function findClosestNextShopUpgrade(
  save: SaveDataV1
): { id: ShopItemId; name: string; cost: number; creditsNeeded: number } | null {
  let best: { id: ShopItemId; name: string; cost: number; creditsNeeded: number } | null = null;
  for (const item of SHOP_ITEMS) {
    const lv = save.shopLevels[item.id] ?? 0;
    if (lv >= item.maxLevel) continue;
    const cost = getShopUpgradeCost(item.id, lv);
    const creditsNeeded = Math.max(0, cost - save.credits);
    if (
      !best ||
      creditsNeeded < best.creditsNeeded ||
      (creditsNeeded === best.creditsNeeded && cost < best.cost)
    ) {
      best = { id: item.id, name: item.name, cost, creditsNeeded };
    }
  }
  return best;
}
