// suit.js - костюмы, пружинные ловушки, превращения.
// Портирует: SpringBonnie/Leggings/Helmet/FreadBear/SpringTrap tick-процедуры,
// WhenPlayerGetHurtProcedure, SpringLockInWaterProcedure.
import { world, system } from "@minecraft/server";
import * as S from "./state.js";

const HELMETS = {};
for (const [set] of Object.entries(S.SETS)) HELMETS[S.SETS[set] + "_helmet"] = set;
const LEGGINGS = {};
for (const [set] of Object.entries(S.SETS)) LEGGINGS[S.SETS[set] + "_leggings"] = set;

let breathTick = 0;

export function register() {
  system.runInterval(tick, 5);
  world.afterEvents.entityHurt.subscribe(onHurt);

  // ПКМ маской = одеть костюм (SpringBonnie/Shattered/FredBearArmorRightclickedProcedure)
  world.afterEvents.itemUse.subscribe(onMaskUse);

  world.afterEvents.playerInteractWithBlock.subscribe((ev) => {
    if (!ev.player) return;
    if (!sneakingNow(ev.player)) return;
    const held = ev.itemStack;
    if (held && held.typeId && held.typeId !== "minecraft:air") return;
    tryTakeOff(ev.player);
  });
}

const MASKS = {
  "springbonnie:spring_bonnie_armor": { set: "bonnie", counter: () => 3 },
  "springbonnie:shattered_spring_bonnie_armor": { set: "shattered", counter: () => 2 },
  "springbonnie:fred_bear_armor": { set: "fredbear", counter: () => 4 }
};

function onMaskUse(ev) {
  const player = ev.player;
  const item = ev.itemStack;
  if (!player || !item) return;
  const cfg = MASKS[item.typeId];
  if (!cfg) return;

  // общее предусловие: все 4 слота брони пустые
  if (!S.armorIsEmpty(player)) return;

  const prefix = S.SETS[cfg.set];
  S.setArmorSlot(player, "Head", prefix + "_helmet");
  S.setArmorSlot(player, "Chest", prefix + "_chestplate");
  S.setArmorSlot(player, "Legs", prefix + "_leggings");
  S.setArmorSlot(player, "Feet", prefix + "_boots");

  S.setP(player, cfg.set === "fredbear" ? S.P.hurtsFredbear : S.P.countOffHurt, cfg.counter());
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
  return Math.max(1, Math.ceil(ticks / 20));
}

function tickInner() {
  breathTick += 5;
  const doBreath = breathTick >= 90;
  if (doBreath) breathTick = 0;

  for (const p of world.getAllPlayers()) {
    if (!p.isValid) continue;

    // ---- дыхание в маске (breath_timer / blink_trigger) ----
    const helmetSet = HELMETS[head(p)];
    if (helmetSet && doBreath) {
      const phase = S.getP(p, S.P.breathTimer, false);
      S.setP(p, S.P.breathTimer, !phase);
      S.playSound(p, phase ? S.SOUNDS.breath2 : S.SOUNDS.breath1, 1, 1);
      // моргание через 1..25 тиков -> переключает кадр оверлея
      const delay = S.randInt(1, 25);
      system.runTimeout(() => {
        if (p.isValid) S.setP(p, S.P.fxBlink, 10);
      }, delay);
    }
    if (S.getP(p, S.P.fxBlink, 0) > 0) {
      const v = S.getP(p, S.P.fxBlink, 0) - 5;
      S.setP(p, S.P.fxBlink, v > 0 ? v : 0);
    }

    // ---- штаны: Slowness I, пока надеты ----
    if (LEGGINGS[legs(p)]) S.cmd(p, "effect @s slowness 1 1 true");

    // ---- полный набор spring_trap: пачка эффектов каждый тик ----
    if (S.fullSetIs(p, S.SETS.trap)) {
      S.cmd(p, "effect @s invisibility 1 1 true");
      S.cmd(p, "effect @s blindness 1 3 true");
      S.cmd(p, "effect @s weakness 1 1 true");
      S.cmd(p, "effect @s strength 1 2 true");
      S.cmd(p, "effect @s resistance 1 4 true");
    }

    // ---- слом пружин: таймер сопротивления ----
    const res = S.getP(p, S.P.fxResistance, 0);
    if (res > 0) {
      const v = res - 5;
      S.setP(p, S.P.fxResistance, v > 0 ? v : 0);
    }

    // ---- shattered: ветка A (снять spring_lock_broke через 5 тиков) ----
    const lock = S.getP(p, S.P.fxSpringLock, 0);
    if (lock > 0) {
      const v = lock - 5;
      S.setP(p, S.P.fxSpringLock, v > 0 ? v : 0);
      if (v <= 55 && !S.getP(p, S.P.lockAnimDone, false)) {
        S.setP(p, S.P.lockAnimDone, true);
        broadcastAnim(p, "springlockdown");
      }
    } else {
      S.setP(p, S.P.lockAnimDone, false);
    }

    // ---- ветка B: checkSpringCrack + закончилось сопротивление -> SpringTrap ----
    if (
      S.fullSetIs(p, S.SETS.shattered) &&
      S.getP(p, S.P.checkSpringCrack, false) &&
      S.getP(p, S.P.fxResistance, 0) <= 0
    ) {
      transformToTrap(p);
    }

    // ---- вода как «получение урона" ----
    if (isInWater(p)) onHurt({ hurtEntity: p, damageSource: { cause: "drown" }, water: true });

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
function initSuitIfNeeded(player) {
  if (S.getP(player, S.P.suitOn, false)) return;
  const set = detectSet(player);
  if (!set) return;

  S.setP(player, S.P.suitOn, true);
  S.setP(player, S.P.suitSet, set);

  if (set === S.SETS.bonnie || set === S.SETS.shattered) {
    S.setP(player, S.P.countOffHurt, set === S.SETS.bonnie ? S.randInt(2, 10) : S.randInt(2, 4));
  } else if (set === S.SETS.fredbear) {
    S.setP(player, S.P.hurtsFredbear, S.randInt(4, 10));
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
  // в оригинале: всем сущностям в ±10.5 бл. пишется animStorage/animPlayer
  const others = [];
  try {
    for (const e of player.dimension.getEntities({
      location: player.location,
      maxDistance: 10.5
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
}

// ---- разрушение костюма при получении урона (WhenPlayerGetHurtProcedure) ----
function onHurt(ev) {
  const p = ev.hurtEntity;
  if (!p || p.typeId !== "minecraft:player") return;
  if (!p.isValid) return;

  initSuitIfNeeded(p);

  const set = S.getP(p, S.P.suitSet, "");
  if (!set || !S.getP(p, S.P.suitOn, false)) return;

  // bloody-набор: каждый кусок теряет 10 прочности за удар
  if (set === S.SETS.bloody) {
    wearDown(p, 10);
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
    S.setP(p, counterKey, 1);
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
    if (S.getP(p, S.P.checkSpringCrack, false)) return;
    S.playSound(p, S.SOUNDS.springlockdown, 1, 1);
    S.setP(p, S.P.fxSpringLock, 60);
    S.setP(p, S.P.fxResistance, 400);
    S.cmd(p, "effect @s jump_boost " + seconds(400) + " 150 true");
    S.cmd(p, "effect @s weakness " + seconds(460) + " 100 true");
    S.cmd(p, "effect @s slowness " + seconds(460) + " 100 true");
    S.setP(p, S.P.checkSpringCrack, true);

    // призрак рядом получает заморозку и слабость
    try {
      for (const g of p.dimension.getEntities({
        type: S.IDS.ghost,
        location: p.location,
        maxDistance: 5
      })) {
        S.cmd(g, "effect @s slowness " + seconds(460) + " 100 true");
        S.cmd(g, "effect @s weakness " + seconds(460) + " 100 true");
      }
    } catch {
      /* ignore */
    }
    return;
  }

  if (set === S.SETS.fredbear) {
    if (S.getP(p, S.P.springCrack2, false)) return;
    S.setP(p, S.P.fxSpringLock, 65);
    S.setP(p, S.P.fxResistance, 400);
    S.cmd(p, "effect @s jump_boost " + seconds(65) + " 150 true");
    S.cmd(p, "effect @s weakness " + seconds(65) + " 100 true");
    S.cmd(p, "effect @s slowness " + seconds(65) + " 100 true");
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
      ? S.IDS.bonnie
      : set === S.SETS.trap
        ? S.IDS.springtrap
        : S.IDS.fredbear;
  try {
    const e = player.dimension.spawnEntity(spawnId, {
      x: loc.x,
      y: loc.y,
      z: loc.z
    });
    if (set === S.SETS.shattered) S.cmd(e, "data merge entity @s {Health:49f}");
    e.setRotation({ x: 0, y: player.getRotation().y });
  } catch {
    /* ignore */
  }

  S.playSound(player, S.SOUNDS.takeooff, 1, 1);
  system.runTimeout(() => {
    if (player.isValid) S.playSound(player, S.SOUNDS.springoff, 1, 1);
  }, 10);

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
    console.error("[SpringBonnie] tick error: " + e);
  }
}
