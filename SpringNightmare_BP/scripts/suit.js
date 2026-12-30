// suit.js - костюмы, пружинные ловушки, превращения.
// Портирует: SpringBonnie/Leggings/Helmet/FreadBear/SpringTrap tick-процедуры,
// WhenPlayerGetHurtProcedure, SpringLockInWaterProcedure.
// Все числа баланса берутся ТОЛЬКО из balance.js (импорт ниже).
import { world, system } from "@minecraft/server";
import * as S from "./state.js";
import { BREATH, COUNTERS, SPRING_LOCK, MISC, ENTITIES } from "./balance.js";

const TICKS_PER_SECOND = 20;
const TICK_INTERVAL = 5; // шаг тика костюма (тик каждые 5 гейм-тиков)
const WATER_DAMAGE_INTERVAL = 20; // кулдаун «урона от воды» для пружин (1 с)

// balance.js не описывает пассивные эффекты полного trap-набора и замедление
// от штанов - вынесены именованными константами, чтобы числа не были «магическими».
const LEGGINGS_SLOWNESS = { seconds: 1, amplifier: 1 };
const TRAP_SET_EFFECTS = [
  { effect: "invisibility", seconds: 1, amplifier: 1 },
  { effect: "blindness", seconds: 1, amplifier: 3 },
  { effect: "weakness", seconds: 1, amplifier: 1 },
  { effect: "strength", seconds: 1, amplifier: 2 },
  { effect: "resistance", seconds: 1, amplifier: 4 }
];

// шлем/штаны -> набор
const HELMETS = {};
for (const key of Object.keys(S.SETS)) HELMETS[S.SETS[key] + "_helmet"] = key;
const LEGGINGS = {};
for (const key of Object.keys(S.SETS)) LEGGINGS[S.SETS[key] + "_leggings"] = key;

let breathTick = 0;

export function register() {
  system.runInterval(tick, TICK_INTERVAL);
  world.afterEvents.entityHurt.subscribe(onHurt);

  // ПКМ маской = одеть костюм (MASK_ITEMS из state.js)
  world.afterEvents.itemUse.subscribe(onMaskUse);

  // снятие костюма: присед + ПКМ пустой рукой по блоку (замена клавиши G)
  world.afterEvents.playerInteractWithBlock.subscribe((ev) => {
    if (!ev.player) return;
    if (!sneakingNow(ev.player)) return;
    const held = ev.itemStack;
    if (held && held.typeId && held.typeId !== "minecraft:air") return;
    tryTakeOff(ev.player);
  });
}

function onMaskUse(ev) {
  const player = ev.player;
  const item = ev.itemStack;
  if (!player || !item) return;
  const set = S.MASK_ITEMS[item.typeId];
  if (!set) return;

  // общее предусловие: все 4 слота брони пустые
  if (!S.armorIsEmpty(player)) return;

  const prefix = S.SETS[set];
  S.setArmorSlot(player, "Head", prefix + "_helmet");
  S.setArmorSlot(player, "Chest", prefix + "_chestplate");
  S.setArmorSlot(player, "Legs", prefix + "_leggings");
  S.setArmorSlot(player, "Feet", prefix + "_boots");

  // счётчики из COUNTERS.mask (фиксированы за ритуал одевания маской)
  S.setP(player, set === "fredbear" ? S.P.hurtsFredbear : S.P.countOffHurt, COUNTERS.mask[set]);
  S.setP(player, S.P.suitOn, true);
  S.setP(player, S.P.suitSet, prefix);

  S.playSound(player, S.SOUNDS.takeon, 1, 1);
  S.cmd(player, "clear @s " + item.typeId + " 0 1");
}

function sneakingNow(player) {
  return S.isSneaking(player.id) || player.isSneaking?.() === true;
}

function head(player) {
  const a = S.getArmor(player);
  return a.Head || "minecraft:air";
}
function legs(player) {
  const a = S.getArmor(player);
  return a.Legs || "minecraft:air";
}

function seconds(ticks) {
  return Math.max(1, Math.ceil(ticks / TICKS_PER_SECOND));
}

function setHealth(entity, value) {
  try {
    const h = entity.getComponent("health");
    if (h) h.currentValue = value;
  } catch {
    /* ignore */
  }
}

function tickInner() {
  breathTick += TICK_INTERVAL;
  const doBreath = breathTick >= BREATH.cycleTicks;
  if (doBreath) breathTick = 0;

  for (const p of world.getAllPlayers()) {
    if (!p.isValid) continue;

    // ---- дыхание в маске (breath_timer / blink_trigger) ----
    const helmetSet = HELMETS[head(p)];
    if (helmetSet && doBreath) {
      const phase = S.getP(p, S.P.breathTimer, false);
      S.setP(p, S.P.breathTimer, !phase);
      S.playSound(p, phase ? S.SOUNDS.breath2 : S.SOUNDS.breath1, 1, 1);
      // моргание через BREATH.blinkDelay тиков -> переключает кадр оверлея
      const delay = S.randInt(BREATH.blinkDelay[0], BREATH.blinkDelay[1]);
      system.runTimeout(() => {
        if (p.isValid) S.setP(p, S.P.fxBlink, BREATH.blinkTicks);
      }, delay);
    }
    if (S.getP(p, S.P.fxBlink, 0) > 0) {
      const v = S.getP(p, S.P.fxBlink, 0) - TICK_INTERVAL;
      S.setP(p, S.P.fxBlink, v > 0 ? v : 0);
    }

    // ---- штаны: Slowness, пока надеты ----
    if (LEGGINGS[legs(p)]) {
      S.cmd(p, "effect @s slowness " + LEGGINGS_SLOWNESS.seconds + " " + LEGGINGS_SLOWNESS.amplifier + " true");
    }

    // ---- полный набор spring_trap: пачка эффектов каждый тик ----
    if (S.fullSetIs(p, S.SETS.trap)) {
      for (const fx of TRAP_SET_EFFECTS) {
        S.cmd(p, "effect @s " + fx.effect + " " + fx.seconds + " " + fx.amplifier + " true");
      }
    }

    // ---- слом пружин: таймер сопротивления (окно до превращения) ----
    const res = S.getP(p, S.P.fxResistance, 0);
    if (res > 0) {
      const v = res - TICK_INTERVAL;
      S.setP(p, S.P.fxResistance, v > 0 ? v : 0);
    }

    // ---- анимация слома: проигрывается на остатке breakAnimThreshold ----
    const lock = S.getP(p, S.P.fxSpringLock, 0);
    if (lock > 0) {
      const v = lock - TICK_INTERVAL;
      S.setP(p, S.P.fxSpringLock, v > 0 ? v : 0);
      if (v <= SPRING_LOCK.breakAnimThreshold && !S.getP(p, S.P.lockAnimDone, false)) {
        S.setP(p, S.P.lockAnimDone, true);
        broadcastAnim(p, "springlockdown");
      }
    } else {
      S.setP(p, S.P.lockAnimDone, false);
    }

    // ---- вода как «получение урона» ----
    if (isInWater(p)) {
      const cd = S.getP(p, S.P.waterCd, 0);
      if (cd <= 0) {
        onHurt({ hurtEntity: p, damageSource: { cause: "drown" }, water: true });
        S.setP(p, S.P.waterCd, WATER_DAMAGE_INTERVAL);
      } else {
        S.setP(p, S.P.waterCd, cd - TICK_INTERVAL);
      }
    } else if (S.getP(p, S.P.waterCd, 0) !== 0) {
      S.setP(p, S.P.waterCd, 0);
    }

    // ---- костюм надет вручную (не через GUI/маску): инициализируем счётчики ----
    initSuitIfNeeded(p);

    // ---- защита костюма от самостоятельного снятия (замена binding_curse) ----
    enforceSuit(p);
  }
}

function detectSet(player) {
  for (const key of Object.keys(S.SETS)) {
    if (S.fullSetIs(player, S.SETS[key])) return S.SETS[key];
  }
  return "";
}

// Ставит suitOn/suitSet и счётчики, если игрок просто надел полный набор брони
// (инициализация идёт от фактического набора, а не только от флага suitOn)
function initSuitIfNeeded(player) {
  const set = detectSet(player);
  if (!set) return;

  const on = S.getP(player, S.P.suitOn, false);
  const stored = S.getP(player, S.P.suitSet, "");
  if (on && stored) return;

  S.setP(player, S.P.suitOn, true);
  S.setP(player, S.P.suitSet, set);

  if (set === S.SETS.bonnie || set === S.SETS.shattered) {
    if (S.getP(player, S.P.countOffHurt, 0) <= 0) {
      const range = set === S.SETS.bonnie ? COUNTERS.manual.bonnie : COUNTERS.manual.shattered;
      S.setP(player, S.P.countOffHurt, S.randInt(range[0], range[1]));
    }
  } else if (set === S.SETS.fredbear) {
    if (S.getP(player, S.P.hurtsFredbear, 0) <= 0) {
      const range = COUNTERS.manual.fredbear;
      S.setP(player, S.P.hurtsFredbear, S.randInt(range[0], range[1]));
    }
  }
}

function isInWater(player) {
  try {
    const b = player.dimension.getBlock(player.location);
    return !!b && (b.typeId === "minecraft:water" || b.typeId === "minecraft:flowing_water");
  } catch {
    return false;
  }
}

function broadcastAnim(player, animName) {
  // в оригинале: всем сущностям в ±MISC.animBroadcastRadius пишется animStorage/animPlayer
  const others = [];
  try {
    for (const e of player.dimension.getEntities({
      location: player.location,
      maxDistance: MISC.animBroadcastRadius
    })) {
      if (e.id !== player.id) others.push(e);
    }
  } catch {
    /* ignore */
  }
  for (const e of others) {
    S.setP(e, S.P.animStorage, animName);
    S.setP(e, S.P.animPlayer, player.name);
  }
}

function transformToTrap(player) {
  S.setP(player, S.P.checkSpringCrack, false);
  S.setArmorSlot(player, "Head", S.SETS.trap + "_helmet");
  S.setArmorSlot(player, "Chest", S.SETS.trap + "_chestplate");
  S.setArmorSlot(player, "Legs", S.SETS.trap + "_leggings");
  S.setArmorSlot(player, "Feet", S.SETS.trap + "_boots");
  S.setP(player, S.P.suitSet, S.SETS.trap);
  S.setP(player, S.P.countOffHurt, 0);
}

// эффекты слома пружин из SPRING_LOCK.effects
function applyBreakEffects(player) {
  const fx = SPRING_LOCK.effects;
  S.cmd(player, "effect @s jump_boost " + seconds(fx.jumpBoost.ticks) + " " + fx.jumpBoost.amplifier + " true");
  S.cmd(player, "effect @s weakness " + seconds(fx.weakness.ticks) + " " + fx.weakness.amplifier + " true");
  S.cmd(player, "effect @s slowness " + seconds(fx.slowness.ticks) + " " + fx.slowness.amplifier + " true");
}

// призраки рядом получают заморозку (радиус и длительность из SPRING_LOCK)
function freezeNearGhosts(player) {
  try {
    for (const g of player.dimension.getEntities({
      type: S.IDS.ghost,
      location: player.location,
      maxDistance: SPRING_LOCK.ghostFreezeRadius
    })) {
      S.cmd(g, "effect @s slowness " + seconds(SPRING_LOCK.ghostFreezeTicks) + " " + SPRING_LOCK.effects.slowness.amplifier + " true");
      S.cmd(g, "effect @s weakness " + seconds(SPRING_LOCK.ghostFreezeTicks) + " " + SPRING_LOCK.effects.weakness.amplifier + " true");
    }
  } catch {
    /* ignore */
  }
}

// ---- разрушение костюма при получении урона (WhenPlayerGetHurtProcedure) ----
function onHurt(ev) {
  const p = ev.hurtEntity;
  if (!p || p.typeId !== "minecraft:player") return;
  if (!p.isValid) return;

  initSuitIfNeeded(p);

  const set = S.getP(p, S.P.suitSet, "");
  if (!set || !S.getP(p, S.P.suitOn, false)) return;

  // bloody-набор: каждый кусок теряет COUNTERS.durabilityPerHit прочности за удар
  if (set === S.SETS.bloody) {
    wearDown(p, COUNTERS.durabilityPerHit);
    return;
  }

  let counterKey = null;
  if (set === S.SETS.bonnie || set === S.SETS.shattered) counterKey = S.P.countOffHurt;
  else if (set === S.SETS.fredbear) counterKey = S.P.hurtsFredbear;
  if (!counterKey) return;

  let counter = S.getP(p, counterKey, 0);
  if (counter > 0) {
    S.setP(p, counterKey, counter - 1);
    return;
  }

  if (set === S.SETS.bonnie) {
    // костюм превращается в shattered
    S.setP(p, counterKey, COUNTERS.setOnBreak);
    system.runTimeout(() => {
      if (!p.isValid) return;
      S.setArmorSlot(p, "Head", S.SETS.shattered + "_helmet");
      S.setArmorSlot(p, "Chest", S.SETS.shattered + "_chestplate");
      S.setArmorSlot(p, "Legs", S.SETS.shattered + "_leggings");
      S.setArmorSlot(p, "Feet", S.SETS.shattered + "_boots");
      S.setP(p, S.P.suitSet, S.SETS.shattered);
      S.playSound(p, "minecraft:anvil.break", 1, 1);
    }, 1);
    return;
  }

  if (set === S.SETS.shattered) {
    if (S.getP(p, S.P.checkSpringCrack, false)) {
      // уже сломан: окно сопротивления истекло - каждый удар может довести до trap
      if (S.getP(p, S.P.fxResistance, 0) <= 0 && Math.random() < SPRING_LOCK.trapChancePerHit) {
        transformToTrap(p);
      }
      return;
    }
    // слом пружин: звук, анимация, окно сопротивления и наказание игроку
    S.playSound(p, S.SOUNDS.springlockdown, 1, 1);
    S.setP(p, S.P.fxSpringLock, SPRING_LOCK.breakAnimTicks);
    S.setP(p, S.P.fxResistance, SPRING_LOCK.resistanceWindow);
    applyBreakEffects(p);
    S.setP(p, S.P.checkSpringCrack, true);
    freezeNearGhosts(p);
    return;
  }

  if (set === S.SETS.fredbear) {
    if (S.getP(p, S.P.springCrack2, false)) return;
    S.setP(p, S.P.fxSpringLock, SPRING_LOCK.breakAnimTicks);
    S.setP(p, S.P.fxResistance, SPRING_LOCK.resistanceWindow);
    applyBreakEffects(p);
    S.setP(p, S.P.springCrack2, true);
    system.runTimeout(() => {
      if (p.isValid) S.playSound(p, S.SOUNDS.fredbearspringlock, 1, 1);
    }, 2);
    system.runTimeout(() => {
      if (!p.isValid) return;
      S.setArmorSlot(p, "Head", S.SETS.bloody + "_helmet");
      S.setArmorSlot(p, "Chest", S.SETS.bloody + "_chestplate");
      S.setArmorSlot(p, "Legs", S.SETS.bloody + "_leggings");
      S.setArmorSlot(p, "Feet", S.SETS.bloody + "_boots");
      S.setP(p, S.P.suitSet, S.SETS.bloody);
    }, 2);
  }
}

function wearDown(player, amount) {
  const eq = player.getComponent("equippable");
  if (!eq) return;
  for (const slot of ["Head", "Chest", "Legs", "Feet"]) {
    try {
      const it = eq.getEquipment(slot);
      if (!it || it.typeId === "minecraft:air") continue;
      const dmg = (it.getComponent("durability")?.damage ?? 0) + amount;
      const max = it.getComponent("durability")?.maxDurability ?? 0;
      if (max > 0 && dmg >= max) eq.setEquipment(slot, undefined);
      else it.getComponent("durability").damage = dmg;
    } catch {
      /* ignore */
    }
  }
}

function enforceSuit(player) {
  if (!S.getP(player, S.P.suitOn, false)) return;
  const set = S.getP(player, S.P.suitSet, "");
  if (!set) return;

  const need = {
    Head: set + "_helmet",
    Chest: set + "_chestplate",
    Legs: set + "_leggings",
    Feet: set + "_boots"
  };
  const a = S.getArmor(player);
  for (const slot of Object.keys(need)) {
    const cur = a[slot] || "minecraft:air";
    if (cur === need[slot]) continue;
    if (cur === "minecraft:air") {
      // пустой слот -> надеваем обратно: так в оригинале работало binding_curse
      S.setArmorSlot(player, slot, need[slot]);
    } else {
      // слот кем-то занят другим предметом - не вмешиваемся
      S.setP(player, S.P.suitOn, false);
      return;
    }
  }
}

// Снятие костюма: в оригинале клавиша G, в Bedrock кастомных биндов нет.
// Замена: присед + ПКМ пустой рукой по блоку.
export function tryTakeOff(player) {
  if (!S.getP(player, S.P.suitOn, false)) return false;
  if (S.getP(player, S.P.checkSpringCrack, false)) return false; // сломанный костюм снять нельзя

  const set = S.getP(player, S.P.suitSet, "");
  S.setP(player, S.P.suitOn, false);
  S.clearArmor(player);

  // спавним аниматроника обратно
  const loc = player.location;
  const spawnId =
    set === S.SETS.bonnie || set === S.SETS.shattered
      ? S.IDS.bunny
      : set === S.SETS.trap
        ? S.IDS.trap
        : S.IDS.bear;
  try {
    const e = player.dimension.spawnEntity(spawnId, {
      x: loc.x,
      y: loc.y,
      z: loc.z
    });
    if (set === S.SETS.shattered) {
      // треснувший возвращается уже сломанным: HP чуть ниже порога brokenThreshold
      const brokenHp = Math.max(1, Math.floor(ENTITIES.bunny.health * ENTITIES.bunny.brokenThreshold) - 1);
      setHealth(e, brokenHp);
    }
    try {
      e.rotation = { x: 0, y: player.rotation?.y ?? 0 };
    } catch {
      /* ignore */
    }
  } catch {
    /* ignore */
  }

  S.playSound(player, S.SOUNDS.takeooff, 1, 1);
  system.runTimeout(() => {
    if (player.isValid) S.playSound(player, S.SOUNDS.springoff, 1, 1);
  }, MISC.suitTakeOffDelay);

  // сброс пружин
  S.setP(player, S.P.allSpringsReady, false);
  for (const key of S.P.springs) S.setP(player, key, false);
  S.setP(player, S.P.springCount, 0);
  return true;
}

// Wrapper: an error in one tick must not stop the whole loop
function tick() {
  try {
    tickInner();
  } catch (e) {
    console.error("[SpringNightmare] suit tick error: " + e);
  }
}
