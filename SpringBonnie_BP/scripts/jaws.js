// jaws.js - «челюсти Fredbear»: укус, смерть игрока в пасти.
// Портирует SpringLockInWaterProcedure, FredbearAnimationForPlayerOnEffectActiveTickProcedure,
// PlayerDiesInFredbearsJawProcedure.
import { world, system } from "@minecraft/server";
import * as S from "./state.js";

const state = new Map(); // playerId -> { animTick, hurtTick, jawSound }

export function register() {
  system.runInterval(tick, 1);
  world.afterEvents.entityDie.subscribe(onDie);
}

function nearestFredbear(player, maxDist) {
  let best = null;
  let bestD = maxDist * maxDist;
  for (const e of player.dimension.getEntities({
    type: S.IDS.fredbear,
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

function isInWater(player) {
  try {
    const b = player.dimension.getBlock(player.location);
    return !!b && (b.typeId === "minecraft:water" || b.typeId === "minecraft:flowing_water");
  } catch {
    return false;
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

function tickInner() {
  for (const p of world.getAllPlayers()) {
    if (!p.isValid) continue;

    //Fredbear вплотную (±0.2), у него анимация песни и HP > 48, у игрока пустой шлем
    const armor = S.getArmor(p);
    const headFree = !armor.Head || armor.Head === "minecraft:air";
    const fb = headFree && isSurvival(p) ? nearestFredbear(p, 0.3) : null;

    if (!fb || !S.getEP(fb, S.EP.animTrigger, false) || healthOf(fb) <= 48) {
      state.delete(p.id);
      continue;
    }

    let st = state.get(p.id);
    if (!st) {
      st = { animTick: 0, hurtTick: 0, jawSound: false };
      state.set(p.id, st);
    }

    // подбросить игрока вперёд относительно Fredbear
    try {
      S.cmd(p, "tp @s ^ ^ ^0.15");
    } catch {
      /* ignore */
    }
    setHealth(fb, 49);

    // игрок медленно поворачивается к Fredbear'у
    try {
      p.lookAt(fb.location, { durationRange: { min: 0, max: 0 } });
    } catch {
      /* ignore */
    }

    // слабость/замедление на время укуса
    S.cmd(p, "effect @s slowness 1 10 true");

    // урон 2.0 раз в ~11 тиков
    if (st.hurtTick <= 0) {
      S.cmd(p, "damage @s 2.0 fly_into_wall");
      st.hurtTick = 10;
    } else {
      st.hurtTick -= 1;
    }

    // звук укуса один раз
    if (!st.jawSound) {
      st.jawSound = true;
      system.runTimeout(() => {
        if (p.isValid) S.playSound(p, S.SOUNDS.fredbearinjaw, 1, 1);
      }, 2);
    }

    // разослать анимацию соседям (в оригинале animStorage/animPlayer)
    if (st.animTick <= 0) {
      st.animTick = 18;
      broadcast(p, "fredbear");
    } else {
      st.animTick -= 1;
    }
  }
}

function broadcast(player, animName) {
  try {
    for (const e of player.dimension.getEntities({
      location: player.location,
      maxDistance: 10.5
    })) {
      if (e.id === player.id) continue;
      S.setP(e, S.P.animStorage, animName);
      S.setP(e, S.P.animPlayer, player.name);
    }
  } catch {
    /* ignore */
  }
}

// смерть игрока в пасти: снять песню и поставить Fredbear'у 48 HP (текстура станет кровавой)
function onDie(ev) {
  const dead = ev.deadEntity;
  if (!dead || dead.typeId !== "minecraft:player") return;
  state.delete(dead.id);

  const fb = nearestFredbear(dead, 15);
  if (!fb) return;
  S.setEP(fb, S.EP.animTrigger, false);
  setHealth(fb, 48);
  try {
    S.cmd(dead, "stopsound @a * springbonnie.bonniesong");
    S.cmd(dead, "stopsound @a * springbonnie.bonniesongbroken");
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
