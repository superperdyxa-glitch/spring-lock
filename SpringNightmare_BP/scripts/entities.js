// entities.js - логика аниматроников: тик, правый клик, смерть, спавн призрака.
// Источники чисел: balance.js (ENTITIES, MISC), идентификаторы: state.js (IDS, FAMILY, EP, P, SOUNDS).
import { world, system } from "@minecraft/server";
import * as S from "./state.js";
import * as GUI from "./gui.js";
import { ENTITIES, randInt } from "./balance.js";

const ANIM = {
  bunny: "animation.springnight.bunny.hiddeninsand",
  bear: "animation.springnight.bear.hiddeninsand"
};

const GHOST_PARTICLE = "springnight:ghost_particle";
const GHOST_SPAWNER = "springnight:ghost_spawner";

export function register() {
  // --- присед (заменяет проверку isShiftKeyDown в оригинале) ---
  world.afterEvents.entityStartSneaking.subscribe((ev) => {
    if (ev.entity && ev.entity.typeId === "minecraft:player") S.setSneak(ev.entity.id, true);
  });
  world.afterEvents.entityStopSneaking.subscribe((ev) => {
    if (ev.entity && ev.entity.typeId === "minecraft:player") S.setSneak(ev.entity.id, false);
  });

  // --- тик сущностей ---
  system.runInterval(tick, 2);

  // --- правый клик по аниматронику ---
  world.afterEvents.playerInteractWithEntity.subscribe(onInteract);

  // --- смерть ---
  world.afterEvents.entityDie.subscribe(onDie);

  // --- использование предметов ---
  world.afterEvents.itemStartUseOn.subscribe(onUseOn);
}

// ---------- хелперы ----------

function healOf(entity) {
  try {
    const h = entity.getComponent("health");
    return h ? h.currentValue : 0;
  } catch {
    return 0;
  }
}

// Абсолютный HP-порог «сломанности»: brokenThreshold - доля от max HP,
// у bear дополнительно есть абсолютный brokenHp.
function brokenThresholdHp(typeId) {
  if (typeId === S.IDS.bunny) {
    return ENTITIES.bunny.health * ENTITIES.bunny.brokenThreshold;
  }
  const bear = ENTITIES.bear;
  return Math.min(bear.health * bear.brokenThreshold, bear.brokenHp);
}

function isBroken(entity) {
  return healOf(entity) < brokenThresholdHp(entity.typeId);
}

function nearestPlayer(from, dimension, maxDist) {
  let best = null;
  let bestD = maxDist * maxDist;
  for (const p of world.getAllPlayers()) {
    if (p.dimension !== dimension) continue;
    const d =
      (p.location.x - from.x) ** 2 +
      (p.location.y - from.y) ** 2 +
      (p.location.z - from.z) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

function isAnimatronic(e) {
  return e.typeId === S.IDS.bunny || e.typeId === S.IDS.bear;
}

function songTicksOf(entity) {
  return entity.typeId === S.IDS.bunny ? ENTITIES.bunny.songTicks : ENTITIES.bear.songTicks;
}

function songRadiusOf(entity) {
  return entity.typeId === S.IDS.bunny ? ENTITIES.bunny.songRadius : ENTITIES.bear.songRadius;
}

function animOf(entity) {
  return entity.typeId === S.IDS.bunny ? ANIM.bunny : ANIM.bear;
}

function triggerAnim(entity, animName) {
  const ticks = songTicksOf(entity);
  S.setEP(entity, S.EP.animTrigger, true);
  system.runTimeout(() => {
    if (entity.isValid) S.setEP(entity, S.EP.animTrigger, false);
  }, ticks);
  try {
    entity.playAnimation(animName, { loop: "hold", blendTransition: 0.2 });
  } catch {
    /* ignore */
  }
}

function isPlayerSneaking(player) {
  if (S.isSneaking(player.id)) return true;
  try {
    const v = player.isSneaking;
    if (typeof v === "function") return v.call(player) === true;
    if (v === true) return true;
  } catch {
    /* ignore */
  }
  return false;
}

// ---------- тик ----------

function tickInner() {
  let entities = [];
  try {
    entities = world.getEntities({ families: [S.FAMILY] });
  } catch {
    return;
  }

  for (const e of entities) {
    if (!e.isValid) continue;
    if (!isAnimatronic(e)) continue;

    // distant_trigger: игрок рядом (радиус из balance.js)
    const nearRadius = ENTITIES.bunny.nearRadius;
    const near = nearestPlayer(e.location, e.dimension, nearRadius) !== null;
    S.setEP(e, S.EP.near, near);

    // смена текстуры по здоровью (в оригинале setTexture)
    S.setEP(e, S.EP.broken, isBroken(e));
  }
}

// ---------- песня ----------

export function playSong(entity) {
  const sound = isBroken(entity) ? S.SOUNDS.bonniesongbroken : S.SOUNDS.bonniesong;
  S.playSound(entity, sound, 0.5, 1);

  const animName = animOf(entity);
  triggerAnim(entity, animName);

  // Сосед ПРОТИВОПОЛОЖНОГО типа (в оригинале: ПКМ по Bonnie ищет Fredbear и наоборот)
  const neighbourType = entity.typeId === S.IDS.bunny ? S.IDS.bear : S.IDS.bunny;
  try {
    for (const n of entity.dimension.getEntities({
      type: neighbourType,
      location: entity.location,
      maxDistance: songRadiusOf(entity)
    })) {
      if (!n.isValid || n.id === entity.id) continue;
      if (S.getEP(n, S.EP.animTrigger, false)) continue;
      // у соседа СВОЯ анимация (bunny и bear - разные)
      triggerAnim(n, animOf(n));
    }
  } catch {
    /* ignore */
  }

  // сопротивление на время песни
  S.cmd(entity, "effect @s resistance 45 4 true");
}

// ---------- правый клик ----------

function onInteract(ev) {
  const player = ev.player;
  const target = ev.target;
  if (!player || !target) return;
  if (!isAnimatronic(target)) return;
  if (S.getEP(target, S.EP.animTrigger, false)) return;

  // ветка B: присед -> аниматроник поёт
  if (isPlayerSneaking(player)) {
    playSong(target);
    return;
  }

  // ветка A: открыть мини-игру пружин.
  // Как и в оригинале (distant_trigger), аниматроник должен быть рядом -
  // EP.near считается каждый тик в tickInner().
  if (!S.getEP(target, S.EP.near, false)) return;

  const broken = isBroken(target);
  let key;
  if (target.typeId === S.IDS.bunny) {
    key = broken ? "shattered" : "spring_lock";
  } else {
    key = broken ? "fredbear_second" : "fredbear";
  }

  // Пружины выпадают только у СЛОМАННОГО аниматроника.
  // У здорового в оригинале ChanseOfSpringOff = 0, иначе мини-игра
  // становится невозможной для «свежего» костюма.
  if (broken) {
    const range =
      target.typeId === S.IDS.bunny ? ENTITIES.bunny.songChance : ENTITIES.bear.songChance;
    S.setP(player, S.P.chanceOfSpringOff, randInt(range[0], range[1]));
  } else {
    S.setP(player, S.P.chanceOfSpringOff, 0);
  }

  GUI.open(player, key);

  if (S.armorIsEmpty(player)) GUI.springsReset(player);
}

// ---------- смерть ----------

function onDie(ev) {
  const dead = ev.deadEntity;
  if (!dead) return;

  // Bunny и Bear исчезают сразу (deathTime == 1 в оригинале)
  if (dead.typeId === S.IDS.bunny || dead.typeId === S.IDS.bear) {
    system.runTimeout(() => {
      try {
        if (dead.isValid) dead.remove();
      } catch {
        /* ignore */
      }
    }, 1);
    return;
  }

  // убитый житель игроком -> спавн призрака (GhostSpawningProcedure)
  if (dead.typeId !== "minecraft:villager") return;
  let killer = null;
  try {
    killer = ev.damageSource && ev.damageSource.damagingEntity;
  } catch {
    /* ignore */
  }
  if (!killer || killer.typeId !== "minecraft:player") return;

  const loc = { x: dead.location.x, y: dead.location.y, z: dead.location.z };
  try {
    dead.dimension.spawnEntity(S.IDS.ghost, loc);
  } catch {
    /* ignore */
  }
  for (let i = 0; i < ENTITIES.ghost.particleCount; i++) {
    try {
      dead.dimension.spawnParticle(GHOST_PARTICLE, loc);
    } catch {
      break;
    }
  }
}

// ---------- спавн призрака предметом ----------

function onUseOn(ev) {
  const item = ev.itemStack;
  if (!item || item.typeId !== GHOST_SPAWNER) return;
  const player = ev.player;
  if (!player || !ev.block) return;

  const loc = {
    x: ev.block.location.x,
    y: ev.block.location.y + 1,
    z: ev.block.location.z
  };
  try {
    const ghost = player.dimension.spawnEntity(S.IDS.ghost, loc);
    ghost.setRotation({ x: 0, y: randInt(1, 360) });
  } catch {
    /* ignore */
  }

  // уменьшить стак на 1
  try {
    const inv = player.getComponent("inventory");
    if (inv && inv.container) {
      const hand = player.selectedSlotIndex;
      const stack = inv.container.getItem(hand);
      if (stack && stack.typeId === GHOST_SPAWNER) {
        stack.amount -= 1;
        inv.container.setItem(hand, stack.amount > 0 ? stack : undefined);
      }
    }
  } catch {
    /* ignore */
  }
}

// Wrapper: an error in one tick must not stop the whole loop
function tick() {
  try {
    tickInner();
  } catch (e) {
    console.error("[SpringNightmare] entities tick: " + e);
  }
}
