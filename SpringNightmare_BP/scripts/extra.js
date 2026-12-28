// extra.js - новые механики «Пружинный Кошмар»:
//   1. Смазка для пружин  - чинит износ надетого костюма
//   2. Датчик движения    - находит ближайшего аниматроника/призрака
//   3. Кассета с песней   - вручную запускает песню (для Фредбера включает челюсти)
//
// НИЧЕГО из существующей логики не меняется: только новые подписки и новый файл.
// ВАЖНО: actionbar занят mask.js (канал HUD), поэтому сообщения идут через title.
import { world, system } from "@minecraft/server";
import * as S from "./state.js";
import { playSong } from "./entities.js";

// ---------- Настройки ----------
const OIL_REPAIR_RATIO = 0.15; // смазка возвращает 15% прочности каждого куска
const DETECTOR_RANGE = 24; // блоков
const DETECTOR_COOLDOWN = 40; // тиков (2 с)
const TAPE_RANGE = 6; // блоков
const TICK = 4;

const NAME_BY_TYPE = {
  [S.IDS.bunny]: "Пружинный Заяц",
  [S.IDS.bear]: "Золотой Фредбер",
  [S.IDS.trap]: "Пружинный Капкан",
  [S.IDS.ghost]: "Призрак"
};

const cooldown = new Map(); // playerId -> остаток тиков

export function register() {
  system.runInterval(tick, TICK);
  world.afterEvents.itemUse.subscribe(onUse);
}

function tick() {
  try {
    for (const [id, left] of cooldown) {
      const next = left - TICK;
      if (next <= 0) cooldown.delete(id);
      else cooldown.set(id, next);
    }
  } catch (e) {
    console.error("[SpringNightmare] extra tick: " + e);
  }
}

function onUse(ev) {
  const p = ev.player;
  const item = ev.itemStack;
  if (!p || !item || !p.isValid) return;
  try {
    if (item.typeId === "springnight:spring_oil") useOil(p);
    else if (item.typeId === "springnight:motion_detector") useDetector(p);
    else if (item.typeId === "springnight:music_tape") useTape(p);
  } catch (e) {
    console.error("[SpringNightmare] extra itemUse: " + e);
  }
}

// ---------- 1. Смазка для пружин ----------
function useOil(p) {
  let repaired = false;
  try {
    const eq = p.getComponent("equippable");
    if (eq) {
      for (const slot of ["Head", "Chest", "Legs", "Feet"]) {
        const it = eq.getEquipment(slot);
        if (!it || it.typeId === "minecraft:air") continue;
        const dur = it.getComponent("durability");
        if (!dur || !dur.maxDurability || !dur.damage) continue;
        const back = Math.max(0, dur.damage - Math.round(dur.maxDurability * OIL_REPAIR_RATIO));
        dur.damage = back;
        eq.setEquipment(slot, it);
        repaired = true;
      }
    }
  } catch {
    /* ignore */
  }

  S.playSound(p, S.SOUNDS.springlockdown, 1, 1);
  title(p, repaired ? "Смазка: пружины смазаны" : "Смазка: костюм цел");
  S.cmd(p, "clear @s springnight:spring_oil 0 1");
}

// ---------- 2. Датчик движения ----------
function nearestAnimatronic(p) {
  let best = null;
  let bestD = DETECTOR_RANGE * DETECTOR_RANGE;
  try {
    for (const e of p.dimension.getEntities({
      families: [S.FAMILY],
      location: p.location,
      maxDistance: DETECTOR_RANGE
    })) {
      if (!e.isValid || e.id === p.id) continue;
      const dx = e.location.x - p.location.x;
      const dy = e.location.y - p.location.y;
      const dz = e.location.z - p.location.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
  } catch {
    /* ignore */
  }
  return best;
}

function useDetector(p) {
  if ((cooldown.get(p.id) || 0) > 0) {
    title(p, "Датчик: перезарядка");
    return;
  }
  cooldown.set(p.id, DETECTOR_COOLDOWN);

  // щелчок реле
  try {
    p.dimension.playSound("random.click", p.location, { volume: 0.9, pitch: 1.4 });
  } catch {
    /* ignore */
  }

  const target = nearestAnimatronic(p);
  if (!target) {
    title(p, "Датчик: чисто");
    return;
  }

  // луч частиц от игрока к цели
  const a = p.location;
  const b = target.location;
  for (let i = 1; i <= 12; i++) {
    const t = i / 12;
    try {
      p.dimension.spawnParticle("springnight:ghost_particle", {
        x: a.x + (b.x - a.x) * t,
        y: a.y + 1.2 + (b.y + 1.0 - (a.y + 1.2)) * t,
        z: a.z + (b.z - a.z) * t
      });
    } catch {
      break;
    }
  }

  const dist = Math.sqrt(
    (b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y) + (b.z - a.z) * (b.z - a.z)
  );
  const name = NAME_BY_TYPE[target.typeId] || "сигнал";
  title(p, "Датчик: " + name + " — " + dist.toFixed(1) + " м");
}

// ---------- 3. Кассета с песней ----------
function useTape(p) {
  let target = null;
  let bestD = TAPE_RANGE * TAPE_RANGE;
  try {
    for (const e of p.dimension.getEntities({
      families: [S.FAMILY],
      location: p.location,
      maxDistance: TAPE_RANGE
    })) {
      if (e.typeId !== S.IDS.bunny && e.typeId !== S.IDS.bear) continue;
      if (!e.isValid) continue;
      const dx = e.location.x - p.location.x;
      const dy = e.location.y - p.location.y;
      const dz = e.location.z - p.location.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestD) {
        bestD = d;
        target = e;
      }
    }
  } catch {
    /* ignore */
  }

  if (!target) {
    title(p, "Кассета: рядом никого");
    return;
  }
  if (S.getEP(target, S.EP.animTrigger, false)) {
    title(p, "Кассета: уже играет");
    return;
  }

  // playSong сам ставит EP.animTrigger, играет звук и «заражает» соседа
  playSong(target);
  S.cmd(p, "clear @s springnight:music_tape 0 1");
  title(p, "Кассета: песня запущена");
}

// ---------- Помощники ----------
function title(p, text) {
  try {
    p.onScreenDisplay.setTitle(text, {
      fadeInDuration: 0,
      fadeOutDuration: 0,
      stayDuration: 40
    });
  } catch {
    /* ignore */
  }
}
