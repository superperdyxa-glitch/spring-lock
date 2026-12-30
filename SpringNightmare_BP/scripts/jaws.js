// jaws.js - «челюсти Fredbear»: укус, смерть игрока в пасти.
// Портирует SpringLockInWaterProcedure, FredbearAnimationForPlayerOnEffectActiveTickProcedure,
// PlayerDiesInFredbearsJawProcedure.
// Пороги/урон/радиус - только из balance.js (ENTITIES.bear).
import { world, system } from "@minecraft/server";
import * as S from "./state.js";
import { ENTITIES, MISC, KNIFE_ESCAPE, JAW_GRIP_HP } from "./balance.js";

const TICK_INTERVAL = 1; // тик каждую гейм-тику
const JAW_PUSH = 0.15;   // подброс игрока вперёд относительно Fredbear
const JAW_SLOWNESS = { seconds: 1, amplifier: 10 }; // слабость/замедление на время укуса
const JAW_ANIM_REPEAT = 18;   // период повтора рассылки анимации соседям
const JAW_SOUND_DELAY = 2;    // задержка звука укуса
const DEATH_SEARCH_RADIUS = 15; // поиск Fredbear после смерти игрока

export function register() {
  system.runInterval(tick, TICK_INTERVAL);
  world.afterEvents.entityDie.subscribe(onDie);
}

function nearestBear(player, maxDist) {
  let best = null;
  let bestD = maxDist * maxDist;
  for (const e of player.dimension.getEntities({
    type: S.IDS.bear,
    location: player.location,
    maxDistance: maxDist
  })) {
    const d =
      (e.location.x - player.location.x) ** 2 +
      (e.location.y - player.location.y) ** 2 +
      (e.location.z - player.location.z) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

function healthOf(entity) {
  try {
    const h = entity.getComponent("health");
    return h ? h.currentValue : 0;
  } catch {
    return 0;
  }
}

function setHealth(entity, value) {
  try {
    const h = entity.getComponent("health");
    if (h) h.currentValue = value;
  } catch {
    /* ignore */
  }
}

function isSurvival(player) {
  try {
    const gm = String(player.getGameMode()).toLowerCase();
    return gm.includes("survival") || gm.includes("adventure");
  } catch {
    return true;
  }
}

function clearJawState(player) {
  S.setP(player, S.P.fxFredbearJaw, 0);
  S.setP(player, S.P.jawSound, false);
  S.setP(player, S.P.animationTick, 0);
  S.setP(player, S.P.hurtTick, 0);
  S.setP(player, S.P.jawActive, false);
  S.setP(player, S.P.jawKnifeTick, 0);
}

// Рука с ножом: сначала equippable (Mainhand), иначе слот инвентаря.
// Возвращает { stack, commit } либо null, если в руке не нож.
function knifeHandle(player) {
  try {
    const eq = player.getComponent("equippable");
    if (eq) {
      const it = eq.getEquipment("Mainhand");
      if (it && it.typeId === "springnight:knife") {
        return { stack: it, commit: (s) => eq.setEquipment("Mainhand", s) };
      }
    }
  } catch {
    /* ignore */
  }
  try {
    const inv = player.getComponent("inventory");
    const idx = player.selectedSlotIndex;
    if (inv && inv.container && typeof idx === "number") {
      const it = inv.container.getItem(idx);
      if (it && it.typeId === "springnight:knife") {
        return { stack: it, commit: (s) => inv.container.setItem(idx, s) };
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

// Ломаем нож: при исчерпании прочности он исчезает из руки
function wearKnife(player, handle, amount) {
  try {
    const dur = handle.stack.getComponent("durability");
    if (!dur || !dur.maxDurability) return;
    dur.damage = (dur.damage || 0) + amount;
    if (dur.damage >= dur.maxDurability) {
      handle.commit(undefined);
      S.playSound(player, "random.break", 1, 1);
    } else {
      handle.commit(handle.stack);
    }
  } catch {
    /* ignore */
  }
}

// Fredbear разжал челюсти: снимаем песню, отбрасываем игрока,
// возвращаем HP чуть выше порога, чтобы укус мог начаться снова
function releaseFromJaws(player, fb) {
  try {
    S.setEP(fb, S.EP.animTrigger, false);
  } catch {
    /* ignore */
  }
  setHealth(fb, ENTITIES.bear.jawHpHold);

  try {
    const dx = player.location.x - fb.location.x;
    const dz = player.location.z - fb.location.z;
    const len = Math.sqrt(dx * dx + dz * dz) || 1;
    const k = KNIFE_ESCAPE.knockback / len;
    player.teleport({
      x: player.location.x + dx * k,
      y: player.location.y,
      z: player.location.z + dz * k
    });
  } catch {
    /* ignore */
  }

  S.playSound(player, S.SOUNDS.springoff, 1, 1);
  try {
    player.onScreenDisplay.setTitle("Челюсти разжаты", {
      fadeInDuration: 0,
      fadeOutDuration: 0,
      stayDuration: 30
    });
  } catch {
    /* ignore */
  }
}

function tickInner() {
  const bear = ENTITIES.bear;

  for (const p of world.getAllPlayers()) {
    if (!p.isValid) continue;

    // Fredbear вплотную (jawRadius), у него анимация песни и HP > jawHp,
    // у игрока пустой шлем
    const armor = S.getArmor(p);
    const headFree = !armor.Head || armor.Head === "minecraft:air";
    const fb = headFree && isSurvival(p) ? nearestBear(p, bear.jawRadius) : null;

    const wasActive = S.getP(p, S.P.jawActive, false);
    const hp = fb ? healthOf(fb) : 0;

    if (!fb || !S.getEP(fb, S.EP.animTrigger, false) || hp <= bear.jawHp) {
      // хватка разомкнута: если укус был активен и HP упало ниже порога -
      // это выход ножом (или любой урон), Fredbear отпускает игрока
      if (wasActive && fb && hp > 0 && hp <= bear.jawHp) {
        releaseFromJaws(p, fb);
      }
      if (S.getP(p, S.P.fxFredbearJaw, 0) > 0) clearJawState(p);
      continue;
    }

    S.setP(p, S.P.fxFredbearJaw, 1);

    // первый тик укуса: фиксируем силу хватки ОДИН раз.
    // Раньше HP принудительно держали на jawHpHold каждый тик - это
    // обнуляло бы урон ножа, и выход из челюстей был бы невозможен.
    if (!wasActive) {
      setHealth(fb, JAW_GRIP_HP);
      S.setP(p, S.P.jawActive, true);
      S.setP(p, S.P.jawKnifeTick, 0);
    }

    // подбросить игрока вперёд относительно Fredbear
    S.cmd(p, "tp @s ^ ^ ^" + JAW_PUSH);

    // игрок медленно поворачивается к Fredbear'у
    try {
      p.lookAt(fb.location, { durationRange: { min: 0, max: 0 } });
    } catch {
      /* ignore */
    }

    // слабость/замедление на время укуса
    S.cmd(p, "effect @s slowness " + JAW_SLOWNESS.seconds + " " + JAW_SLOWNESS.amplifier + " true");

    // урон bear.jawDamage каждые bear.jawInterval тиков
    let hurtTick = S.getP(p, S.P.hurtTick, 0);
    if (hurtTick <= 0) {
      S.cmd(p, "damage @s " + bear.jawDamage + " fly_into_wall");
      S.setP(p, S.P.hurtTick, bear.jawInterval);
    } else {
      S.setP(p, S.P.hurtTick, hurtTick - 1);
    }

    // --- нож = выход из челюстей ---
    // Урон идёт ПОСЛЕ того, как HP хватки уже не перезаписывается каждый тик,
    // поэтому он накапливается: gripStrikes * damage = 3 удара до разжатия.
    const kh = knifeHandle(p);
    if (kh) {
      let knifeTick = S.getP(p, S.P.jawKnifeTick, 0) - 1;
      if (knifeTick <= 0) {
        S.setP(p, S.P.jawKnifeTick, KNIFE_ESCAPE.interval);
        S.cmd(fb, "damage @s " + KNIFE_ESCAPE.damage + " entity_attack");
        wearKnife(p, kh, KNIFE_ESCAPE.durabilityCost);
        S.playSound(p, S.SOUNDS.springlockdown, 0.7, 1.6);
      } else {
        S.setP(p, S.P.jawKnifeTick, knifeTick);
      }
    }

    // звук укуса один раз
    if (!S.getP(p, S.P.jawSound, false)) {
      S.setP(p, S.P.jawSound, true);
      system.runTimeout(() => {
        if (p.isValid) S.playSound(p, S.SOUNDS.fredbearinjaw, 1, 1);
      }, JAW_SOUND_DELAY);
    }

    // разослать анимацию соседям (в оригинале animStorage/animPlayer)
    let animTick = S.getP(p, S.P.animationTick, 0);
    if (animTick <= 0) {
      S.setP(p, S.P.animationTick, JAW_ANIM_REPEAT);
      broadcast(p, "fredbear");
    } else {
      S.setP(p, S.P.animationTick, animTick - 1);
    }
  }
}

function broadcast(player, animName) {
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

// смерть игрока в пасти: снять песню и поставить Fredbear'у bear.deathHp
// (текстура станет кровавой, укус прекращается)
function onDie(ev) {
  const dead = ev.deadEntity;
  if (!dead || dead.typeId !== "minecraft:player") return;
  clearJawState(dead);

  const fb = nearestBear(dead, DEATH_SEARCH_RADIUS);
  if (!fb) return;
  S.setEP(fb, S.EP.animTrigger, false);
  setHealth(fb, ENTITIES.bear.deathHp);
  try {
    S.cmd(dead, "stopsound @a * " + S.SOUNDS.bonniesong);
    S.cmd(dead, "stopsound @a * " + S.SOUNDS.bonniesongbroken);
  } catch {
    /* ignore */
  }
}

// Wrapper: an error in one tick must not stop the whole loop
function tick() {
  try {
    tickInner();
  } catch (e) {
    console.error("[SpringNightmare] jaws tick error: " + e);
  }
}
