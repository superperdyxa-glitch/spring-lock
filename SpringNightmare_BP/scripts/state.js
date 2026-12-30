// state.js - КОНТРАКТ ИДЕНТИФИКАТОРОВ нового мода «Пружинный Кошмар».
// Все остальные модули и JSON обязаны совпадать с тем, что объявлено здесь.
import { ItemStack } from "@minecraft/server";
import { SETS as BAL, randInt } from "./balance.js";

export { randInt };

// ---------- Сущности ----------
export const IDS = {
  bunny: "springnight:spring_bonnie_entity",
  bear: "springnight:fred_bear_entity",
  trap: "springnight:spring_trap",
  ghost: "springnight:ghost"
};

// Семейство для world.getEntities({ families: [...] }) - должно совпадать
// с "minecraft:type_family" в 4 файлах BP/entities/*.json
export const FAMILY = "springnight";

// ---------- Наборы брони (префиксы) ----------
// prefix + "_helmet" / "_chestplate" / "_leggings" / "_boots" = id предмета
export const SETS = {
  bonnie: BAL.bonnie.id,
  shattered: BAL.shattered.id,
  trap: BAL.trap.id,
  fredbear: BAL.fredbear.id,
  bloody: BAL.bloody.id
};

export const MASK_ITEMS = {
  "springnight:spring_bonnie_armor": "bonnie",
  "springnight:shattered_spring_bonnie_armor": "shattered",
  "springnight:fred_bear_armor": "fredbear"
};

// ---------- Звуки (должны совпадать с RP/sounds/sound_definitions.json) ----------
export const SOUNDS = {
  breathinmask: "springnight.breathinmask",
  takeooff: "springnight.takeooff",
  takeon: "springnight.takeon",
  breath1: "springnight.breath1",
  breath2: "springnight.breath2",
  springoff: "springnight.springoff",
  bonniesong: "springnight.bonniesong",
  bonniesongbroken: "springnight.bonniesongbroken",
  springlockdown: "springnight.springlockdown",
  fredbearspringlock: "springnight.fredbearspringlock",
  fredbearinjaw: "springnight.fredbearinjaw"
};

// ---------- Канал HUD (должен совпадать 1:1 с RP/ui/springnight_hud.json) ----------
export const HUD = {
  none: "springnight.none",
  frames: [
    "springnight.mask1.1", "springnight.mask1.2", "springnight.mask1.3", "springnight.mask1.4",
    "springnight.mask2.1", "springnight.mask2.2", "springnight.mask2.3", "springnight.mask2.4", "springnight.mask2.5",
    "springnight.mask3.1", "springnight.mask3.2", "springnight.mask3.3", "springnight.mask3.4",
    "springnight.mask4.1", "springnight.mask4.2",
    "springnight.mask5.1"
  ]
};

// ---------- Entity Properties (BP/entities/*.json -> description.properties) ----------
export const EP = {
  near: "sn:near",
  broken: "sn:broken",
  animTrigger: "sn:anim_trigger"
};

// ---------- Dynamic properties игрока ----------
export const P = {
  breathTimer: "snBreathTimer",
  springCount: "snSpringCount",
  allSpringsReady: "snAllSpringsReady",
  textIndicator: "snTextIndicator",
  springs: ["snSpring1", "snSpring2", "snSpring3", "snSpring4", "snSpring5", "snSpring6"],
  chanceOfSpringOff: "snChanceOfSpringOff",
  maskViewTimer: "snMaskViewTimer",
  countOffHurt: "snCountOffHurt",
  checkSpringCrack: "snCheckSpringCrack",
  hurtsFredbear: "snHurtsFredbear",
  springCrack2: "snSpringCrack2",
  suitOn: "snSuitOn",
  suitSet: "snSuitSet",
  animStorage: "snAnimStorage",
  animPlayer: "snAnimPlayer",
  // состояния эффектов: счётчик оставшихся тиков
  fxBreath: "sfxBreath",
  fxBlink: "sfxBlink",
  fxSpringLock: "sfxSpringLock",
  fxResistance: "sfxResistance",
  lockAnimDone: "snLockAnimDone",
  fxFredbearJaw: "sfxFredbearJaw",
  jawSound: "snJawSound",
  animationTick: "snAnimationTick",
  hurtTick: "snHurtTick",
  // хватка Fredbear: активен ли укус сейчас и счётчик до удара ножом
  jawActive: "snJawActive",
  jawKnifeTick: "snJawKnifeTick",
  // кулдаун «урона от воды» для пружин (см. suit.js)
  waterCd: "snWaterCd"
};

// ---------- Присед ----------
export const SNEAKING = new Set();
export function setSneak(id, on) {
  if (on) SNEAKING.add(id);
  else SNEAKING.delete(id);
}
export function isSneaking(id) {
  return SNEAKING.has(id);
}

// ---------- Хелперы ----------
export function getP(entity, key, def) {
  try {
    const v = entity.getDynamicProperty(key);
    return v === undefined ? def : v;
  } catch {
    return def;
  }
}

export function setP(entity, key, value) {
  try {
    entity.setDynamicProperty(key, value);
  } catch {
    /* ignore */
  }
}

export function getEP(entity, key, def) {
  try {
    const v = entity.getProperty(key);
    return v === undefined ? def : v;
  } catch {
    return def;
  }
}

export function setEP(entity, key, value) {
  try {
    entity.setProperty(key, value);
  } catch {
    /* ignore */
  }
}

export function cmd(entity, command) {
  try {
    entity.runCommand(command);
    return;
  } catch {
    /* ignore */
  }
  try {
    entity.dimension.runCommand(command);
  } catch {
    /* ignore */
  }
}

export function playSound(entity, sound, volume = 1, pitch = 1) {
  try {
    entity.dimension.playSound(sound, entity.location, { volume, pitch });
  } catch {
    /* ignore */
  }
}

export function playSoundAt(dimension, sound, location, volume = 1, pitch = 1) {
  try {
    dimension.playSound(sound, location, { volume, pitch });
  } catch {
    /* ignore */
  }
}

const ARMOR_SLOTS = ["Head", "Chest", "Legs", "Feet"];

export function setArmorSlot(player, slot, typeId) {
  try {
    const eq = player.getComponent("equippable");
    if (!eq) return false;
    eq.setEquipment(slot, new ItemStack(typeId, 1));
    return true;
  } catch {
    return false;
  }
}

export function clearArmor(player) {
  for (const s of ARMOR_SLOTS) setArmorSlot(player, s, "minecraft:air");
}

export function getArmor(player) {
  const out = {};
  try {
    const eq = player.getComponent("equippable");
    if (!eq) return out;
    for (const s of ARMOR_SLOTS) {
      const it = eq.getEquipment(s);
      out[s] = it ? it.typeId : "minecraft:air";
    }
  } catch {
    /* ignore */
  }
  return out;
}

export function armorIsEmpty(player) {
  const a = getArmor(player);
  return ARMOR_SLOTS.every((s) => !a[s] || a[s] === "minecraft:air");
}

export function fullSetIs(player, prefix) {
  const a = getArmor(player);
  return (
    a.Head === prefix + "_helmet" &&
    a.Chest === prefix + "_chestplate" &&
    a.Legs === prefix + "_leggings" &&
    a.Feet === prefix + "_boots"
  );
}
