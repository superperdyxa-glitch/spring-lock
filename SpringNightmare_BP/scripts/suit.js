// suit.js - костюмы, пружинные ловушки и превращения («Пружинный Кошмар»).
// Портирует оригинальные tick-процедуры костюмов, WhenPlayerGetHurtProcedure,
// надевание костюма маской и снятие костюма (присед + ПКМ пустой рукой).
import { world, system } from "@minecraft/server";
import * as S from "./state.js";
import { BREATH, COUNTERS, MISC, SPRING_LOCK } from "./balance.js";

// Период обновления, тики (спецификация: system.runInterval(tick, 4)).
// На него же уменьшаются все тиковые счётчики: fxBlink, fxResistance, fxSpringLock.
const TICK_INTERVAL = 4;
// Длительность пачки эффектов полного набора trap, секунд (спецификация).
// Амплитуды эффектов берутся из SPRING_LOCK.effects (balance.js).
const TRAP_EFFECT_SECONDS = 2;

// шлем/штаны -> имя набора
const HELMETS = {};
const LEGGINGS = {};
for (const key of Object.keys(S.SETS)) {
  HELMETS[S.SETS[key] + "_helmet"] = key;
  LEGGINGS[S.SETS[key] + "_leggings"] = key;
}

let breathTick = 0;

export function register() {
  system.runInterval(tick, TICK_INTERVAL);
  world.afterEvents.entityHurt.subscribe(onHurt);

  // ПКМ маской = надеть костюм (только при полностью пустой броне)
  world.afterEvents.itemUse.subscribe(onMaskUse);

  // присед + ПКМ пустой рукой по блоку = снять костюм
  world.afterEvents.playerInteractWithBlock.subscribe((ev) => {
    if (!ev.player) return;
    if (!sneakingNow(ev.player)) return;
    const held = ev.itemStack;
    if (held && held.typeId && held.typeId !== "minecraft:air") return;
    tryTakeOff(ev.player);
  });
}

// ---------- Вспомогательные ----------

function sneakingNow(player) {
  return S.isSneaking(player.id) || player.isSneaking?.() === true;
}

function headId(player) {
  const a = S.getArmor(player);
  return a.Head || "minecraft:air";
}

function legsId(player) {
  const a = S.getArmor(player);
  return a.Legs || "minecraft:air";
}

// тики -> секунды для команды /effect
function seconds(ticks) {
  return Math.ceil(ticks / 20);
}

// jumpBoost -> jump_boost, weakness -> weakness, slowness -> slowness
function effectId(name) {
  return name.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());
}

// Надеть полный набор разом (4 слота брони)
function setFullSet(player, prefix) {
  S.setArmorSlot(player, "Head", prefix + "_helmet");
  S.setArmorSlot(player, "Chest", prefix + "_chestplate");
  S.setArmorSlot(player, "Legs", prefix + "_leggings");
  S.setArmorSlot(player, "Feet", prefix + "_boots");
}

// Имя набора ("bonnie", "shattered", ...), если надет полный набор
function detectSet(player) {
  for (const name of Object.keys(S.SETS)) {
    if (S.fullSetIs(player, S.SETS[name])) return name;
  }
  return "";
}

// Счётчик деградации: table[setName] - либо диапазон [min, max] (COUNTERS.manual,
// надето вручную), либо фиксированное число (COUNTERS.mask, надето маской).
// Ключ свойства выбирается по типу набора.
function setCounter(player, setName, table) {
  const value = table[setName];
  if (value === undefined) return;
  const counter = Array.isArray(value) ? S.randInt(value[0], value[1]) : value;
  S.setP(player, setName === "fredbear" ? S.P.hurtsFredbear : S.P.countOffHurt, counter);
}

// Ставит suitOn/suitSet и счётчики, если игрок надел полный набор вручную
// (не через маску): перебор S.SETS через S.fullSetIs, значения из COUNTERS.manual.
export function initSuitIfNeeded(player) {
  if (S.getP(player, S.P.suitOn, false)) return;
  const name = detectSet(player);
  if (!name) return;

  S.setP(player, S.P.suitOn, true);
  S.setP(player, S.P.suitSet, S.SETS[name]);
  setCounter(player, name, COUNTERS.manual);
}

// Эффекты слома пружин: тики -> секунды, амплитуда из SPRING_LOCK.effects
function applyBreakEffects(entity) {
  for (const key of Object.keys(SPRING_LOCK.effects)) {
    const e = SPRING_LOCK.effects[key];
    S.cmd(entity, "effect @s " + effectId(key) + " " + seconds(e.ticks) + " " + e.amplifier + " true");
  }
}

// Призраки в радиусе слома получают slowness/weakness на ghostFreezeTicks
function freezeGhosts(player) {
  try {
    for (const g of player.dimension.getEntities({
      type: S.IDS.ghost,
      location: player.location,
      maxDistance: SPRING_LOCK.ghostFreezeRadius
    })) {
      const secs = seconds(SPRING_LOCK.ghostFreezeTicks);
      S.cmd(g, "effect @s slowness " + secs + " " + SPRING_LOCK.effects.slowness.amplifier + " true");
      S.cmd(g, "effect @s weakness " + secs + " " + SPRING_LOCK.effects.weakness.amplifier + " true");
    }
  } catch {
    /* ignore */
  }
}

// Рассылка анимации соседним сущностям (animStorage/animPlayer)
function broadcastAnim(player, animName) {
  try {
    for (const e of player.dimension.getEntities({
      location: player.location,
      maxDistance: MISC.animBroadcastRadius
    })) {
      if (e.id === player.id) continue;
      S.setP(e, S.P.animStorage, animName);
      S.setP(e, S.P.animPlayer, player.name);
    }
  } catch {
    /* ignore */
  }
}

// ---------- Основной цикл ----------

// Вода = пружинная ловушка (SpringLockInWaterProcedure из оригинала).
// В оригинале разрушение срабатывало КАЖДЫЙ тик, и костюм рвался за 0.3 с -
// это выглядело багом. В своей версии: раз в WATER_DAMAGE_INTERVAL тиков.
const WATER_DAMAGE_INTERVAL = 20;
const waterCd = new Map();

function isInWater(player) {
  try {
    const b = player.dimension.getBlock(player.location);
    return !!b && (b.typeId === "minecraft:water" || b.typeId === "minecraft:flowing_water");
  } catch {
    return false;
  }
}

function tickInner() {
  breathTick += TICK_INTERVAL;
  const doBreath = breathTick >= BREATH.cycleTicks;
  if (doBreath) breathTick = 0;

  for (const p of world.getAllPlayers()) {
    if (!p.isValid) continue;

    // костюм надет вручную (не через маску/GUI) - инициализируем счётчики
    initSuitIfNeeded(p);

    // ---- вода: пружинная ловушка срабатывает от купания ----
    // Логика та же, что и при получении урона (onHurt), но с кулдауном.
    if (isInWater(p)) {
      const cd = waterCd.get(p.id) || 0;
      if (cd <= 0) {
        onHurt({ hurtEntity: p });
        waterCd.set(p.id, WATER_DAMAGE_INTERVAL);
      } else {
        waterCd.set(p.id, cd - TICK_INTERVAL);
      }
    } else if (waterCd.has(p.id)) {
      waterCd.delete(p.id);
    }

    // ---- дыхание под маской: цикл BREATH.cycleTicks ----
    const helmetSet = HELMETS[headId(p)];
    if (helmetSet && doBreath) {
      const phase = S.getP(p, S.P.breathTimer, false);
      S.setP(p, S.P.breathTimer, !phase);
      S.playSound(p, phase ? S.SOUNDS.breath2 : S.SOUNDS.breath1, 1, 1);
      // моргание через randInt(BREATH.blinkDelay) -> P.fxBlink = BREATH.blinkTicks
      const delay = S.randInt(BREATH.blinkDelay[0], BREATH.blinkDelay[1]);
      system.runTimeout(() => {
        if (p.isValid) S.setP(p, S.P.fxBlink, BREATH.blinkTicks);
      }, delay);
    }

    const blink = S.getP(p, S.P.fxBlink, 0) - TICK_INTERVAL;
    S.setP(p, S.P.fxBlink, blink > 0 ? blink : 0);

    // ---- штаны: Slowness I, пока надеты ----
    if (LEGGINGS[legsId(p)]) S.cmd(p, "effect @s slowness 1 1 true");

    // ---- полный набор trap: пачка эффектов каждый тик ----
    if (S.fullSetIs(p, S.SETS.trap)) {
      for (const key of Object.keys(SPRING_LOCK.effects)) {
        const e = SPRING_LOCK.effects[key];
        S.cmd(p, "effect @s " + effectId(key) + " " + TRAP_EFFECT_SECONDS + " " + e.amplifier + " true");
      }
    }

    // ---- окно сопротивления после слома ----
    const res = S.getP(p, S.P.fxResistance, 0);
    if (res > 0) {
      const v = res - TICK_INTERVAL;
      S.setP(p, S.P.fxResistance, v > 0 ? v : 0);
    }

    // ---- однократная анимация слома пружин ----
    const lock = S.getP(p, S.P.fxSpringLock, 0);
    if (lock > 0) {
      const v = lock - TICK_INTERVAL;
      S.setP(p, S.P.fxSpringLock, v > 0 ? v : 0);
      if (v <= SPRING_LOCK.breakAnimThreshold && !S.getP(p, S.P.lockAnimDone, false)) {
        S.setP(p, S.P.lockAnimDone, true);
        broadcastAnim(p, "springlockdown");
      }
    } else if (S.getP(p, S.P.lockAnimDone, false)) {
      S.setP(p, S.P.lockAnimDone, false);
    }

    // ---- шанс превращения в trap после окна сопротивления ----
    if (
      S.fullSetIs(p, S.SETS.shattered) &&
      S.getP(p, S.P.checkSpringCrack, false) &&
      S.getP(p, S.P.fxResistance, 0) <= 0 &&
      Math.random() < SPRING_LOCK.trapChancePerHit
    ) {
      transformToTrap(p);
    }

    // ---- защита костюма от самостоятельного снятия (замена binding_curse) ----
    enforceSuit(p);
  }
}

// ---------- Разрушение костюма при получении урона ----------

function onHurt(ev) {
  const p = ev.hurtEntity;
  if (!p || p.typeId !== "minecraft:player" || !p.isValid) return;

  initSuitIfNeeded(p);
  if (!S.getP(p, S.P.suitOn, false)) return;
  const set = S.getP(p, S.P.suitSet, "");
  if (!set) return;

  // bloody: каждый кусок теряет прочность за удар
  if (set === S.SETS.bloody) {
    wearDown(p, COUNTERS.durabilityPerHit);
    return;
  }

  let counterKey = null;
  if (set === S.SETS.bonnie || set === S.SETS.shattered) counterKey = S.P.countOffHurt;
  else if (set === S.SETS.fredbear) counterKey = S.P.hurtsFredbear;
  if (!counterKey) return;

  const counter = S.getP(p, counterKey, 0);
  if (counter > 0) {
    S.setP(p, counterKey, counter - 1);
    return;
  }

  if (set === S.SETS.bonnie) {
    // костюм треснул: bonnie -> shattered через 1 тик
    S.setP(p, counterKey, COUNTERS.setOnBreak);
    system.runTimeout(() => {
      if (!p.isValid) return;
      setFullSet(p, S.SETS.shattered);
      S.setP(p, S.P.suitSet, S.SETS.shattered);
      S.playSound(p, "minecraft:anvil.break", 1, 1);
    }, 1);
    return;
  }

  if (set === S.SETS.shattered) {
    if (S.getP(p, S.P.checkSpringCrack, false)) return;
    S.playSound(p, S.SOUNDS.springlockdown, 1, 1);
    S.setP(p, S.P.fxSpringLock, SPRING_LOCK.breakAnimTicks);
    S.setP(p, S.P.fxResistance, SPRING_LOCK.resistanceWindow);
    applyBreakEffects(p);
    S.setP(p, S.P.checkSpringCrack, true);
    freezeGhosts(p);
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
      setFullSet(p, S.SETS.bloody);
      S.setP(p, S.P.suitSet, S.SETS.bloody);
    }, 2);
  }
}

// Износ bloody-набора: amount прочности на каждый из 4 слотов
function wearDown(player, amount) {
  const eq = player.getComponent("equippable");
  if (!eq) return;
  for (const slot of ["Head", "Chest", "Legs", "Feet"]) {
    try {
      const it = eq.getEquipment(slot);
      if (!it || it.typeId === "minecraft:air") continue;
      const d = it.getComponent("durability");
      if (!d) continue;
      const dmg = (d.damage ?? 0) + amount;
      if (d.maxDurability > 0 && dmg >= d.maxDurability) eq.setEquipment(slot, undefined);
      else d.damage = dmg;
    } catch {
      /* ignore */
    }
  }
}

// Превращение shattered -> trap: полный shattered + checkSpringCrack +
// fxResistance <= 0 + бросок SPRING_LOCK.trapChancePerHit
function transformToTrap(player) {
  S.setP(player, S.P.checkSpringCrack, false);
  setFullSet(player, S.SETS.trap);
  S.setP(player, S.P.suitSet, S.SETS.trap);
}

// Пустой слот -> надеваем обратно (замена binding_curse);
// чужой предмет в слоте -> снимаем пометку suitOn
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
      S.setArmorSlot(player, slot, need[slot]);
    } else {
      S.setP(player, S.P.suitOn, false);
      return;
    }
  }
}

// Снятие костюма: присед + ПКМ пустой рукой по блоку.
// Сломанный костюм (checkSpringCrack) снять нельзя.
export function tryTakeOff(player) {
  if (!S.getP(player, S.P.suitOn, false)) return false;
  if (S.getP(player, S.P.checkSpringCrack, false)) return false;

  const set = S.getP(player, S.P.suitSet, "");
  S.setP(player, S.P.suitOn, false);
  S.clearArmor(player);

  // спавним аниматроника обратно
  const spawnId =
    set === S.SETS.bonnie || set === S.SETS.shattered
      ? S.IDS.bunny
      : set === S.SETS.trap
        ? S.IDS.trap
        : S.IDS.bear;
  try {
    const loc = player.location;
    const e = player.dimension.spawnEntity(spawnId, { x: loc.x, y: loc.y, z: loc.z });
    e.setRotation({ x: 0, y: player.getRotation().y });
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

// ---------- Надевание маской ----------

function onMaskUse(ev) {
  const player = ev.player;
  const item = ev.itemStack;
  if (!player || !item) return;
  const name = S.MASK_ITEMS[item.typeId];
  if (!name) return;

  // общее предусловие: все 4 слота брони пустые
  if (!S.armorIsEmpty(player)) return;

  const prefix = S.SETS[name];
  setFullSet(player, prefix);
  setCounter(player, name, COUNTERS.mask);
  S.setP(player, S.P.suitOn, true);
  S.setP(player, S.P.suitSet, prefix);

  S.playSound(player, S.SOUNDS.takeon, 1, 1);
  S.cmd(player, "clear @s " + item.typeId + " 0 1");
}

// Wrapper: an error in one tick must not stop the whole loop
function tick() {
  try {
    tickInner();
  } catch (e) {
    console.error("[SpringNightmare] suit tick: " + e);
  }
}
