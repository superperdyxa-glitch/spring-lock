// state.js - хранение состояния.
import { ItemStack } from "@minecraft/server";
// В Forge-версии это были PlayerVariables (capability). В Bedrock - dynamic properties.

export const P = {
  // переменные игрока (имена из SpringbonnieModVariables)
  breathTimer: "sbBreathTimer",
  springCount: "sbSpringCount",
  allSpringsReady: "sbAllSpringsReady",
  textIndicator: "sbTextIndicator",
  springs: ["sbSpring1", "sbSpring2", "sbSpring3", "sbSpring4", "sbSpring5", "sbSpring6"],
  chanceOfSpringOff: "sbChanceOfSpringOff",
  maskViewTimer: "sbMaskViewTimer",
  countOffHurt: "sbCountOffHurt",
  checkSpringCrack: "sbCheckSpringCrack",
  hurtsFredbear: "sbHurtsFredbear",
  springCrack2: "sbSpringCrack2",
  suitOn: "sbSuitOn",
  suitSet: "sbSuitSet",
  animStorage: "sbAnimStorage",
  animPlayer: "sbAnimPlayer",
  // состояния кастомных эффектов: счётчик оставшихся тиков
  fxBreath: "sfxBreath",
  fxBlink: "sfxBlink",
  fxSpringLock: "sfxSpringLock",
  fxFredbearJaw: "sfxFredbearJaw",
  fxAnimRender: "sfxAnimRender",
  fxAnimReset: "sfxAnimReset",
  jawSound: "sbJawSound",
  animationTick: "sbAnimationTick",
  hurtTick: "sbHurtTick",
  // замена кастомных эффектов, которые висели на мобе
  animTrigger: "sbAnimTrigger"
};

// Entity Properties из BP/entities/*.json (client_sync - читаются и в рендере)
export const EP = {
  near: "sb:near",
  broken: "sb:broken",
  animTrigger: "sb:anim_trigger",
  kill: "sb:kill"
};

export const IDS = {
  bonnie: "springbonnie:spring_bonnie_entity",
  fredbear: "springbonnie:fred_bear_entity",
  springtrap: "springbonnie:spring_trap",
  ghost: "springbonnie:ghost"
};

// Отслеживание приседа (в оригинале проверялось через isShiftKeyDown)
export const SNEAKING = new Set();
export function setSneak(id, on) {
  if (on) SNEAKING.add(id);
  else SNEAKING.delete(id);
}
export function isSneaking(id) {
  return SNEAKING.has(id);
}

export const SOUNDS = {
  breath1: "springbonnie.breath1",
  breath2: "springbonnie.breath2",
  takeon: "springbonnie.takeon",
  takeooff: "springbonnie.takeooff",
  springoff: "springbonnie.springoff",
  bonniesong: "springbonnie.bonniesong",
  bonniesongbroken: "springbonnie.bonniesongbroken",
  springlockdown: "springbonnie.springlockdown",
  fredbearspringlock: "springbonnie.fredbearspringlock",
  fredbearinjaw: "springbonnie.fredbearinjaw"
};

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

// Команда через сущность (с запасным вариантом через измерение)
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

// Случайное целое из диапазона [min, max] включительно (Mth.nextInt)
export function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function armorIsEmpty(player) {
  try {
    const eq = player.getComponent("equippable");
    if (!eq) return true;
    const slots = ["Head", "Chest", "Legs", "Feet"];
    return slots.every((s) => {
      const it = eq.getEquipment(s);
      return !it || it.typeId === "minecraft:air";
    });
  } catch {
    return true;
  }
}

const ARMOR_SLOTS = ["Head", "Chest", "Legs", "Feet"];

// Надеть предмет в слот брони (замена /item replace entity @s armor.*)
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

export function fullSetIs(player, prefix) {
  const a = getArmor(player);
  return (
    a.Head === prefix + "_helmet" &&
    a.Chest === prefix + "_chestplate" &&
    a.Legs === prefix + "_leggings" &&
    a.Feet === prefix + "_boots"
  );
}

export const SETS = {
  bonnie: "springbonnie:spring_bonnie",
  shattered: "springbonnie:spring_bonnie_shattered",
  fredbear: "springbonnie:spring_fread_bear",
  bloody: "springbonnie:spring_fread_bear_bloody",
  trap: "springbonnie:spring_trap_armor"
};
