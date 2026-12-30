// entities.js - логика аниматроников: тик, правый клик, смерть, спавн призрака
import { world, system } from "@minecraft/server";
import * as S from "./state.js";
import * as GUI from "./gui.js";
import { ENTITIES } from "./balance.js";

const TICKS_PER_SECOND = 20;
const TICK_INTERVAL = 2;            // шаг тика сущностей
const SONG_VOLUME = 0.5;            // громкость песни (оригинал: 0.5)
const SONG_RESISTANCE_AMPLIFIER = 4; // сопротивление на время песни
const DEATH_REMOVE_DELAY = 1;       // тик до удаления после смерти
const SONG_ANIM_BLEND = 0.2;        // blendTransition анимации песни
const GHOST_SPAWNER = "springnight:ghost_spawner";
const GHOST_PARTICLE = "springnight:ghost_particle";

const sneaking = S.SNEAKING;

export function register() {
  // --- присед (заменяет проверку isShiftKeyDown в оригинале) ---
  world.afterEvents.entityStartSneaking.subscribe((ev) => {
    if (ev.entity && ev.entity.typeId === "minecraft:player") S.setSneak(ev.entity.id, true);
  });
  world.afterEvents.entityStopSneaking.subscribe((ev) => {
    if (ev.entity && ev.entity.typeId === "minecraft:player") S.setSneak(ev.entity.id, false);
  });

  // --- тик сущностей ---
  system.runInterval(tick, TICK_INTERVAL);

  // --- правый клик по аниматронику ---
  world.afterEvents.playerInteractWithEntity.subscribe(onInteract);

  // --- смерть ---
  world.afterEvents.entityDie.subscribe(onDie);

  // --- использование предметов ---
  world.afterEvents.itemStartUseOn.subscribe(onUseOn);
}

function healthInfo(entity) {
  try {
    const h = entity.getComponent("health");
    if (!h) return { hp: 0, max: 0 };
    return { hp: h.currentValue, max: h.maxValue || 0 };
  } catch {
    return { hp: 0, max: 0 };
  }
}

function isBroken(hp, max, cfg) {
  const threshold = max > 0 ? max * cfg.brokenThreshold : 0;
  if (hp <= threshold) return true;
  // у медведя дополнительно порог brokenHp
  if (cfg.brokenHp !== undefined && hp <= cfg.brokenHp) return true;
  return false;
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

function tickInner() {
  let entities = [];
  try {
    entities = world.getEntities({ families: [S.FAMILY] });
  } catch {
    return;
  }

  for (const e of entities) {
    if (!e.isValid) continue;
    if (e.typeId !== S.IDS.bunny && e.typeId !== S.IDS.bear) continue;

    // distant_trigger: EP.near, пока игрок ближе ENTITIES.bunny.nearRadius
    const near = nearestPlayer(e.location, e.dimension, ENTITIES.bunny.nearRadius) !== null;
    S.setEP(e, S.EP.near, near);

    // смена текстуры по HP (пороги из balance.js)
    const { hp, max } = healthInfo(e);
    const cfg = e.typeId === S.IDS.bunny ? ENTITIES.bunny : ENTITIES.bear;
    if (e.typeId === S.IDS.bunny) {
      S.setEP(e, S.EP.broken, isBroken(hp, max, cfg));
    } else {
      // Fredbear: ровно на пороге - без изменений (в оригинале == 50 не трогаем)
      if (hp <= cfg.brokenHp || (max > 0 && hp < max * cfg.brokenThreshold)) {
        S.setEP(e, S.EP.broken, true);
      } else if (max > 0 && hp > max * cfg.brokenThreshold && hp > cfg.brokenHp) {
        S.setEP(e, S.EP.broken, false);
      }
    }
  }
}

export function playSong(entity) {
  const { hp, max } = healthInfo(entity);
  const cfg = entity.typeId === S.IDS.bunny ? ENTITIES.bunny : ENTITIES.bear;
  const broken = isBroken(hp, max, cfg);
  const sound = broken ? S.SOUNDS.bonniesongbroken : S.SOUNDS.bonniesong;
  S.playSound(entity, sound, SONG_VOLUME, 1);

  const songTicks = cfg.songTicks;
  S.setEP(entity, S.EP.animTrigger, true);
  system.runTimeout(() => {
    if (entity.isValid) S.setEP(entity, S.EP.animTrigger, false);
  }, songTicks);

  const isBunny = entity.typeId === S.IDS.bunny;
  const anim = isBunny ? "animation.springnight.bunny.hiddeninsand" : "animation.springnight.bear.hiddeninsand";
  try {
    entity.playAnimation(anim, { loop: "hold", blendTransition: SONG_ANIM_BLEND });
  } catch {
    /* ignore */
  }

  // в оригинале: ближайший «сосед» в радиусе songRadius тоже начинает петь
  const neighbourType = isBunny ? S.IDS.bear : S.IDS.bunny;
  for (const n of entity.dimension.getEntities({
    type: neighbourType,
    location: entity.location,
    maxDistance: cfg.songRadius
  })) {
    if (S.getEP(n, S.EP.animTrigger, false)) continue;
    S.setEP(n, S.EP.animTrigger, true);
    system.runTimeout(() => {
      if (n.isValid) S.setEP(n, S.EP.animTrigger, false);
    }, songTicks);
    try {
      n.playAnimation(anim, { loop: "hold", blendTransition: SONG_ANIM_BLEND });
    } catch {
      /* ignore */
    }
  }
}

function onInteract(ev) {
  const player = ev.player;
  const target = ev.target;
  if (!player || !target) return;
  if (target.typeId !== S.IDS.bunny && target.typeId !== S.IDS.bear) return;

  const animTrigger = S.getEP(target, S.EP.animTrigger, false);
  const isSneaking = sneaking.has(player.id) || player.isSneaking?.() === true;
  const isBunny = target.typeId === S.IDS.bunny;
  const cfg = isBunny ? ENTITIES.bunny : ENTITIES.bear;

  if (isSneaking) {
    // ветка B: аниматроник поёт
    if (animTrigger) return;
    S.cmd(target, "effect @s resistance " + Math.ceil(cfg.songTicks / TICKS_PER_SECOND) + " " + SONG_RESISTANCE_AMPLIFIER + " true");
    playSong(target);
    return;
  }

  // ветка A: открыть мини-игру пружин
  if (animTrigger) return;
  if (!S.getEP(target, S.EP.near, false)) return;

  const { hp, max } = healthInfo(target);
  const broken = isBroken(hp, max, cfg);

  if (broken) {
    // шанс «выпасть» пружине из пулов songChance
    const range = cfg.songChance;
    S.setP(player, S.P.chanceOfSpringOff, S.randInt(range[0], range[1]));
    GUI.open(player, isBunny ? "shattered" : "fredbear_second");
  } else {
    S.setP(player, S.P.chanceOfSpringOff, 0);
    GUI.open(player, isBunny ? "spring_lock" : "fredbear");
  }

  if (S.armorIsEmpty(player)) GUI.springsReset(player);
}

function onDie(ev) {
  const dead = ev.deadEntity;
  if (!dead) return;

  // Bonnie и Fredbear исчезают сразу (deathTime == 1 в оригинале)
  if (dead.typeId === S.IDS.bunny || dead.typeId === S.IDS.bear) {
    system.runTimeout(() => {
      try {
        if (dead.isValid) dead.remove();
      } catch {
        /* ignore */
      }
    }, DEATH_REMOVE_DELAY);
    return;
  }

  // убитый житель -> спавн призрака (GhostSpawningProcedure)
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

function onUseOn(ev) {
  const item = ev.itemStack;
  if (!item || item.typeId !== GHOST_SPAWNER) return;
  const player = ev.player;
  if (!player || !ev.block) return;

  const loc = { x: ev.block.location.x, y: ev.block.location.y + 1, z: ev.block.location.z };
  try {
    const ghost = player.dimension.spawnEntity(S.IDS.ghost, loc);
    ghost.rotation = { x: 0, y: S.randInt(1, 360) };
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
    console.error("[SpringNightmare] entities tick error: " + e);
  }
}
