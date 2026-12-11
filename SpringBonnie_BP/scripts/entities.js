// entities.js - логика аниматроников: тик, правый клик, смерть, спавн призрака
import { world, system } from "@minecraft/server";
import * as S from "./state.js";
import * as GUI from "./gui.js";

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
  system.runInterval(tick, 2);

  // --- правый клик по аниматронику ---
  world.afterEvents.playerInteractWithEntity.subscribe(onInteract);

  // --- смерть ---
  world.afterEvents.entityDie.subscribe(onDie);

  // --- использование предметов ---
  world.afterEvents.itemStartUseOn.subscribe(onUseOn);
}

function healOf(entity) {
  try {
    const h = entity.getComponent("health");
    return h ? h.currentValue : 0;
  } catch {
    return 0;
  }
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
    entities = world.getEntities({ families: ["springbonnie"] });
  } catch {
    return;
  }

  for (const e of entities) {
    if (!e.isValid) continue;

    // distant_trigger: в оригинале выдаётся, пока игрок ближе 3 блоков
    if (e.typeId === S.IDS.bonnie || e.typeId === S.IDS.fredbear) {
      const near = nearestPlayer(e.location, e.dimension, 3) !== null;
      S.setEP(e, S.EP.near, near);

      // смена текстуры по здоровью (в оригинале setTexture)
      const hp = healOf(e);
      if (e.typeId === S.IDS.bonnie) {
        S.setEP(e, S.EP.broken, hp < 50);
      } else {
        // Fredbear: <50 - окровавленная голова, >50 - обычная, ровно 50 - без изменений
        if (hp < 50) S.setEP(e, S.EP.broken, true);
        else if (hp > 50) S.setEP(e, S.EP.broken, false);
      }
    }
  }
}

function playSong(entity) {
  const hp = healOf(entity);
  const sound = hp < 50 ? S.SOUNDS.bonniesongbroken : S.SOUNDS.bonniesong;
  S.playSound(entity, sound, 0.5, 1);

  S.setEP(entity, S.EP.animTrigger, true);
  system.runTimeout(() => {
    if (entity.isValid) S.setEP(entity, S.EP.animTrigger, false);
  }, 900);

  const isBonnie = entity.typeId === S.IDS.bonnie;
  const anim = isBonnie
    ? "animation.spring_bonnie_entity.hiddeninsand"
    : "animation.fred_bear_entity.hiddeninsand";
  try {
    entity.playAnimation(anim, { loop: "hold", blendTransition: 0.2 });
  } catch {
    /* ignore */
  }

  // в оригинале: ближайший «сосед» в кубе ±2.5 тоже начинает петь
  const neighbourType = isBonnie ? S.IDS.fredbear : S.IDS.bonnie;
  for (const n of entity.dimension.getEntities({
    type: neighbourType,
    location: entity.location,
    maxDistance: 2.5
  })) {
    if (S.getEP(n, S.EP.animTrigger, false)) continue;
    S.setEP(n, S.EP.animTrigger, true);
    system.runTimeout(() => {
      if (n.isValid) S.setEP(n, S.EP.animTrigger, false);
    }, 900);
    try {
      n.playAnimation(anim, { loop: "hold", blendTransition: 0.2 });
    } catch {
      /* ignore */
    }
  }
}

function onInteract(ev) {
  const player = ev.player;
  const target = ev.target;
  if (!player || !target) return;
  if (target.typeId !== S.IDS.bonnie && target.typeId !== S.IDS.fredbear) return;

  const animTrigger = S.getEP(target, S.EP.animTrigger, false);
  const isSneaking = sneaking.has(player.id) || player.isSneaking?.() === true;

  if (isSneaking) {
    // ветка B: аниматроник поёт
    if (animTrigger) return;
    S.cmd(target, "effect @s resistance 45 4 true");
    playSong(target);
    return;
  }

  // ветка A: открыть мини-игру пружин
  if (animTrigger) return;
  if (!S.getEP(target, S.EP.near, false)) return;

  const hp = healOf(target);
  const isBonnie = target.typeId === S.IDS.bonnie;

  if (hp < 50) {
    S.setP(player, S.P.chanceOfSpringOff, isBonnie ? S.randInt(1, 5) : S.randInt(4, 7));
    GUI.open(player, isBonnie ? "shattered" : "fredbear_second");
  } else {
    S.setP(player, S.P.chanceOfSpringOff, 0);
    GUI.open(player, isBonnie ? "spring_lock" : "fredbear");
  }

  if (S.armorIsEmpty(player)) GUI.springsReset(player);
}

function onDie(ev) {
  const dead = ev.deadEntity;
  if (!dead) return;

  // Bonnie и Fredbear исчезают сразу (deathTime == 1 в оригинале)
  if (dead.typeId === S.IDS.bonnie || dead.typeId === S.IDS.fredbear) {
    system.runTimeout(() => {
      try {
        if (dead.isValid) dead.remove();
      } catch {
        /* ignore */
      }
    }, 1);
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
  for (let i = 0; i < 15; i++) {
    try {
      dead.dimension.spawnParticle("springbonnie:ghost_particle", loc);
    } catch {
      break;
    }
  }
}

function onUseOn(ev) {
  const item = ev.itemStack;
  if (!item || item.typeId !== "springbonnie:ghost_spawner") return;
  const player = ev.player;
  if (!player || !ev.block) return;

  const loc = { x: ev.block.location.x, y: ev.block.location.y + 1, z: ev.block.location.z };
  try {
    const ghost = player.dimension.spawnEntity(S.IDS.ghost, loc);
    ghost.setRotation({ x: 0, y: S.randInt(1, 360) });
  } catch {
    /* ignore */
  }

  // уменьшить стак на 1
  try {
    const eq = player.getComponent("equippable");
    const slot = item.id ? undefined : undefined;
    const hand = player.selectedSlotIndex;
    const inv = player.getComponent("inventory");
    if (inv && inv.container) {
      const stack = inv.container.getItem(hand);
      if (stack && stack.typeId === "springbonnie:ghost_spawner") {
        stack.amount -= 1;
        inv.container.setItem(hand, stack.amount > 0 ? stack : undefined);
      }
    }
    void eq;
    void slot;
  } catch {
    /* ignore */
  }
}


// Wrapper: an error in one tick must not stop the whole loop
function tick() {
  try {
    tickInner();
  } catch (e) {
    console.error("[SpringBonnie] tick error: " + e);
  }
}
