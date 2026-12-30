// gui.js - мини-игра с пружинами (замена SpringLockScreen/CopyuScreen/ShatteredSpringLockScreen)
import { ActionFormData } from "@minecraft/server-ui";
import * as S from "./state.js";
import { MISC, COUNTERS, ENTITIES } from "./balance.js";

// Пути к текстурам БЕЗ /atlas/: фактические файлы лежат в
// SpringNightmare_RP/textures/ui/imagebutton_spring*.png
const SPRING_ICONS = [
  "textures/ui/imagebutton_spring1.png",
  "textures/ui/imagebutton_spring11.png",
  "textures/ui/imagebutton_spring12.png",
  "textures/ui/imagebutton_spring13.png",
  "textures/ui/imagebutton_spring14.png",
  "textures/ui/imagebutton_spring15.png"
];

const GUI = {
  spring_lock: { title: "Spring Lock", bg: "textures/ui/spring_lock.png", set: "bonnie" },
  shattered: { title: "Shattered Spring Lock", bg: "textures/ui/shattered_spring_lock.png", set: "shattered" },
  fredbear: { title: "Spring Lock Fredbear", bg: "textures/ui/springlock_fredbear.png", set: "fredbear" },
  fredbear_second: { title: "Spring Lock Fredbear", bg: "textures/ui/spring_lock_fred_bear_second.png", set: "fredbear_second" }
};

const SPRING_LABELS = [
  "Пружина 1",
  "Пружина 2",
  "Пружина 3",
  "Пружина 4",
  "Пружина 5",
  "Пружина 6"
];

export function springsReset(player) {
  S.setP(player, S.P.springCount, 0);
  S.setP(player, S.P.allSpringsReady, false);
  for (const key of S.P.springs) S.setP(player, key, false);
}

function findNearest(typeId, from, dimension, maxDist) {
  let best = null;
  let bestD = maxDist * maxDist;
  for (const e of dimension.getEntities({ type: typeId, location: from, maxDistance: maxDist })) {
    const d = (e.location.x - from.x) ** 2 + (e.location.y - from.y) ** 2 + (e.location.z - from.z) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

function killNear(typeId, from, dimension, dist) {
  for (const e of dimension.getEntities({ type: typeId, location: from, maxDistance: dist })) {
    try {
      e.remove();
    } catch {
      /* ignore */
    }
  }
}

function equipSet(player, prefix) {
  S.setArmorSlot(player, "Head", prefix + "_helmet");
  S.setArmorSlot(player, "Chest", prefix + "_chestplate");
  S.setArmorSlot(player, "Legs", prefix + "_leggings");
  S.setArmorSlot(player, "Feet", prefix + "_boots");
  S.setP(player, S.P.suitOn, true);
  S.setP(player, S.P.suitSet, prefix);
}

function healthOf(entity) {
  try {
    const h = entity.getComponent("health");
    return h ? h.currentValue : 0;
  } catch {
    return 0;
  }
}

// кнопка «Одеть костюм» (buttonID 0 в оригинале)
function putOnSuit(player, cfg) {
  const allReady = S.getP(player, S.P.allSpringsReady, false);
  if (!allReady) {
    S.setP(player, S.P.textIndicator, true);
    open(player, cfg.key);
    return;
  }
  S.setP(player, S.P.textIndicator, false);
  springsReset(player);

  if (!S.armorIsEmpty(player)) {
    open(player, cfg.key);
    return;
  }

  const dim = player.dimension;
  const loc = player.location;

  if (cfg.set === "bonnie" || cfg.set === "shattered") {
    const range = cfg.set === "bonnie" ? COUNTERS.manual.bonnie : COUNTERS.manual.shattered;
    S.setP(player, S.P.countOffHurt, S.randInt(range[0], range[1]));
    const anchor = findNearest(S.IDS.bunny, loc, dim, MISC.spawnerRadius);
    if (anchor) {
      try {
        player.teleport(anchor.location, { facingLocation: anchor.location });
      } catch {
        /* ignore */
      }
    }
    killNear(S.IDS.bunny, player.location, dim, MISC.killRadius);
    equipSet(player, cfg.set === "bonnie" ? S.SETS.bonnie : S.SETS.shattered);
    S.playSound(player, S.SOUNDS.takeon, 1, 1);
    return;
  }

  // fredbear / fredbear_second
  const range = COUNTERS.manual.fredbear;
  S.setP(player, S.P.hurtsFredbear, S.randInt(range[0], range[1]));
  const anchor = findNearest(S.IDS.bear, loc, dim, MISC.spawnerRadius);
  // живой (небитый) медведь -> нормальный костюм, иначе кровавый
  const healthy = anchor !== null && healthOf(anchor) > ENTITIES.bear.brokenHp;
  if (anchor) {
    try {
      player.teleport(anchor.location, { facingLocation: anchor.location });
    } catch {
      /* ignore */
    }
  }
  killNear(S.IDS.bear, player.location, dim, MISC.killRadius);
  S.playSound(player, S.SOUNDS.takeon, 1, 1);
  equipSet(player, healthy ? S.SETS.fredbear : S.SETS.bloody);
}

// кнопки пружин 1..6 (buttonID 1..6 в оригинале)
function clickSpring(player, index) {
  if (!S.getP(player, S.P.allSpringsReady, false)) {
    S.setP(player, S.P.springCount, S.getP(player, S.P.springCount, 0) + 1);
    S.setP(player, S.P.springs[index], true);
    if (S.getP(player, S.P.springCount, 0) === 6) {
      S.setP(player, S.P.allSpringsReady, true);
    }
  }
  // пружины 3 и 5 могут «выпасть» при клике (пулы индексов)
  if (index === 2 || index === 4) {
    let chance = S.getP(player, S.P.chanceOfSpringOff, 0);
    if (chance > 0) {
      S.setP(player, S.P.chanceOfSpringOff, chance - 1);
      const pool = index === 2 ? [0, 1, 2] : [0, 1, 3, 5];
      const pick = pool[S.randInt(0, pool.length - 1)];
      S.setP(player, S.P.springs[pick], false);
      const count = S.getP(player, S.P.springCount, 0) - 1;
      S.setP(player, S.P.springCount, count);
      if (count === 5) S.setP(player, S.P.allSpringsReady, false);
    }
  }
}

export async function open(player, key) {
  const cfg = GUI[key];
  if (!cfg) return;
  cfg.key = key;

  const form = new ActionFormData();
  form.title(cfg.title);

  const showError = S.getP(player, S.P.textIndicator, false);
  form.body(showError ? "Ошибка: пружины не готовы" : "Вставьте все 6 пружин, затем наденьте костюм.");

  // фоновый экран оригинала (если версия API поддерживает image у формы)
  try {
    form.image({ type: "path", text: cfg.bg });
  } catch {
    /* ignore */
  }

  // index 0 = «Одеть костюм», остальные = незасунутые пружины
  form.button("Одеть костюм");
  for (let i = 0; i < 6; i++) {
    if (!S.getP(player, S.P.springs[i], false)) {
      form.button(SPRING_LABELS[i], SPRING_ICONS[i]);
    }
  }

  let res;
  try {
    res = await form.show(player);
  } catch {
    return;
  }
  if (res.canceled || res.selection === undefined) return;

  if (res.selection === 0) {
    putOnSuit(player, cfg);
    return;
  }

  // соответствие номера кнопки -> номер пружины
  const visible = [];
  for (let i = 0; i < 6; i++) if (!S.getP(player, S.P.springs[i], false)) visible.push(i);
  const springIndex = visible[res.selection - 1];
  if (springIndex === undefined) return;

  clickSpring(player, springIndex);
  open(player, key);
}
