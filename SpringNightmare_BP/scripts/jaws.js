// jaws.js - «челюсти Fredbear»: укус вплотную и смерть игрока в пасти.
// Портирует FredbearAnimationForPlayerOnEffectActiveTickProcedure и
// PlayerDiesInFredbearsJawProcedure.
import { world, system } from "@minecraft/server";
import * as S from "./state.js";
import { ENTITIES, MISC } from "./balance.js";

// Период рассылки анимации укуса соседям, тики (спецификация)
const JAW_ANIM_INTERVAL = 18;
// Задержка звука укуса после начала, тики (оригинал)
const JAW_SOUND_DELAY = 2;
// Радиус поиска Fredbear при смерти игрока, блоков (оригинал)
const DEATH_BEAR_RADIUS = 15;

export function register() {
  system.runInterval(tick, 1);
  world.afterEvents.entityDie.subscribe(onDie);
}

// ---------- Вспомогательные ----------

function nearestBear(player, maxDist) {
  let best = null;
  let bestD = maxDist * maxDist;
  try {
    for (const e of player.dimension.getEntities({
      type: S.IDS.bear,
      location: player.location,
      maxDistance: maxDist
    })) {
      const dx = e.location.x - player.location.x;
      const dy = e.location.y - player.location.y;
      const dz = e.location.z - player.location.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d <= bestD) {
        bestD = d;
        best = e;
      }
    }
  } catch {
    /* ignore */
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

// Сброс счётчиков укуса, когда условия укуса не выполнены
function resetBite(player) {
  if (S.getP(player, S.P.jawSound, false)) S.setP(player, S.P.jawSound, false);
  if (S.getP(player, S.P.hurtTick, 0) !== 0) S.setP(player, S.P.hurtTick, 0);
  if (S.getP(player, S.P.animationTick, 0) !== 0) S.setP(player, S.P.animationTick, 0);
}

// Рассылка анимации соседям (animStorage/animPlayer)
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

// ---------- Укус ----------

function tickInner() {
  for (const p of world.getAllPlayers()) {
    if (!p.isValid) continue;

    // пустой шлем + survival/adventure + Fredbear вплотную с animTrigger и HP > jawHp
    const armor = S.getArmor(p);
    const headFree = !armor.Head || armor.Head === "minecraft:air";
    const bear = headFree && isSurvival(p) ? nearestBear(p, ENTITIES.bear.jawRadius) : null;

    if (!bear || !S.getEP(bear, S.EP.animTrigger, false) || healthOf(bear) <= ENTITIES.bear.jawHp) {
      resetBite(p);
      continue;
    }

    // подбросить игрока вперёд относительно Fredbear
    S.cmd(p, "tp @s ^ ^ ^0.15");

    // Fredbear держится на jawHpHold - иначе укус сразу прекратится
    setHealth(bear, ENTITIES.bear.jawHpHold);

    // игрок поворачивается к Fredbear'у
    try {
      p.lookAt(bear.location, { durationRange: { min: 0, max: 0 } });
    } catch {
      /* ignore */
    }

    // замедление на время укуса
    S.cmd(p, "effect @s slowness 1 10 true");

    // урон jawDamage каждые jawInterval тиков
    const hurt = S.getP(p, S.P.hurtTick, 0);
    if (hurt <= 0) {
      S.cmd(p, "damage @s " + ENTITIES.bear.jawDamage + " fly_into_wall");
      S.setP(p, S.P.hurtTick, ENTITIES.bear.jawInterval);
    } else {
      S.setP(p, S.P.hurtTick, hurt - 1);
    }

    // звук укуса один раз
    if (!S.getP(p, S.P.jawSound, false)) {
      S.setP(p, S.P.jawSound, true);
      system.runTimeout(() => {
        if (p.isValid) S.playSound(p, S.SOUNDS.fredbearinjaw, 1, 1);
      }, JAW_SOUND_DELAY);
    }

    // анимация укуса соседям каждые JAW_ANIM_INTERVAL тиков
    const anim = S.getP(p, S.P.animationTick, 0);
    if (anim <= 0) {
      S.setP(p, S.P.animationTick, JAW_ANIM_INTERVAL);
      broadcast(p, "fredbear");
    } else {
      S.setP(p, S.P.animationTick, anim - 1);
    }
  }
}

// Смерть игрока в пасти: снять песню и поставить Fredbear'у deathHp
function onDie(ev) {
  const dead = ev.deadEntity;
  if (!dead || dead.typeId !== "minecraft:player") return;
  resetBite(dead);

  const bear = nearestBear(dead, DEATH_BEAR_RADIUS);
  if (!bear) return;
  S.setEP(bear, S.EP.animTrigger, false);
  setHealth(bear, ENTITIES.bear.deathHp);
  S.cmd(dead, "stopsound @a * " + S.SOUNDS.bonniesong);
  S.cmd(dead, "stopsound @a * " + S.SOUNDS.bonniesongbroken);
}

// Wrapper: an error in one tick must not stop the whole loop
function tick() {
  try {
    tickInner();
  } catch (e) {
    console.error("[SpringNightmare] jaws tick: " + e);
  }
}
