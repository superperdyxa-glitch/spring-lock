// gui.js - мини-игра с пружинами (замена SpringLockScreen/CopyuScreen/ShatteredSpringLockScreen)
import { ActionFormData } from "@minecraft/server-ui";
import * as S from "./state.js";
import { COUNTERS, ENTITIES, MISC, randInt } from "./balance.js";

// Пути к иконкам кнопок (файлы лежат в SpringNightmare_RP/textures/ui/, без подкаталогов)
const SPRING_ICONS = [
  "textures/ui/imagebutton_spring1.png",
  "textures/ui/imagebutton_spring11.png",
  "textures/ui/imagebutton_spring12.png",
  "textures/ui/imagebutton_spring13.png",
  "textures/ui/imagebutton_spring14.png",
  "textures/ui/imagebutton_spring15.png"
];

const GUI = {
  spring_lock: { title: "Spring Lock", bg: "textures/ui/spring_lock", set: "bonnie" },
  copyu: { title: "Spring Lock", bg: "textures/ui/copyu", set: "bonnie" },
  shattered: { title: "Shattered Spring Lock", bg: "textures/ui/shattered_spring_lock", set: "shattered" },
  fredbear: { title: "Spring Lock Fredbear", bg: "textures/ui/springlock_fredbear", set: "fredbear" },
  fredbear_second: { title: "Spring Lock Fredbear", bg: "textures/ui/spring_lock_fred_bear_second", set: "fredbear_second" }
};

const LABELS = S.P.springs.map((_, i) => "Пружина " + (i + 1));

const SUIT_LABEL = "Одеть костюм";
const BODY_OK = "Вставьте все 6 пружин, затем наденьте костюм.";
const BODY_ERR = "Ошибка: пружины не готовы";

// ---------- сброс ----------

export function springsReset(player) {
  S.setP(player, S.P.springCount, 0);
  S.setP(player, S.P.allSpringsReady, false);
  for (const key of S.P.springs) S.setP(player, key, false);
}

// ---------- хелперы ----------

function healCheck(entity) {
  try {
    const h = entity.getComponent("health");
    return h ? h.currentValue : 0;
  } catch {
    return 0;
  }
}

// Абсолютный HP-порог «сломанности» (доля от max HP, у bear дополнительно brokenHp)
function brokenThresholdHp(typeId) {
  if (typeId === S.IDS.bunny) {
    return ENTITIES.bunny.health * ENTITIES.bunny.brokenThreshold;
  }
  const bear = ENTITIES.bear;
  return Math.min(bear.health * bear.brokenThreshold, bear.brokenHp);
}

function findNearest(typeId, from, dimension, maxDist) {
  let best = null;
  let bestD = maxDist * maxDist;
  for (const e of dimension.getEntities({ type: typeId, location: from, maxDistance: maxDist })) {
    const d =
      (e.location.x - from.x) ** 2 +
      (e.location.y - from.y) ** 2 +
      (e.location.z - from.z) ** 2;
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

// 4 слота брони по префиксу набора
function equipSet(player, prefix) {
  S.setArmorSlot(player, "Head", prefix + "_helmet");
  S.setArmorSlot(player, "Chest", prefix + "_chestplate");
  S.setArmorSlot(player, "Legs", prefix + "_leggings");
  S.setArmorSlot(player, "Feet", prefix + "_boots");
}

// Счётчик ударов до поломки костюма (GUI-путь = «ручное» надевание).
// Бонус из COUNTERS.mask применяется ТОЛЬКО при надевании маской -
// это делается в suit.js (onMaskUse), а не здесь.
function suitCounter(setKey) {
  const range = COUNTERS.manual[setKey];
  return randInt(range[0], range[1]);
}

// ---------- кнопка «Одеть костюм» ----------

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
  const setKey = cfg.set === "fredbear_second" ? "fredbear" : cfg.set;

  if (setKey === "bonnie" || setKey === "shattered") {
    S.setP(player, S.P.countOffHurt, suitCounter(setKey));

    const anchor = findNearest(S.IDS.bunny, loc, dim, MISC.spawnerRadius);
    if (anchor) {
      try {
        player.teleport(anchor.location, { facingLocation: anchor.location });
      } catch {
        /* ignore */
      }
    }
    killNear(S.IDS.bunny, player.location, dim, MISC.killRadius);

    const prefix = setKey === "bonnie" ? S.SETS.bonnie : S.SETS.shattered;
    equipSet(player, prefix);
    S.playSound(player, S.SOUNDS.takeon, 1, 1);
    S.setP(player, S.P.suitOn, true);
    S.setP(player, S.P.suitSet, prefix);
    return;
  }

  // fredbear / fredbear_second
  S.setP(player, S.P.hurtsFredbear, suitCounter(setKey));

  const anchor = findNearest(S.IDS.bear, loc, dim, MISC.spawnerRadius);
  const healthy = anchor !== null && healCheck(anchor) >= brokenThresholdHp(S.IDS.bear);
  if (anchor) {
    try {
      player.teleport(anchor.location, { facingLocation: anchor.location });
    } catch {
      /* ignore */
    }
  }
  killNear(S.IDS.bear, player.location, dim, MISC.killRadius);

  const prefix = healthy ? S.SETS.fredbear : S.SETS.bloody;
  equipSet(player, prefix);
  S.playSound(player, S.SOUNDS.takeon, 1, 1);
  S.setP(player, S.P.suitOn, true);
  S.setP(player, S.P.suitSet, prefix);
}

// ---------- кнопки пружин ----------

const SPRING_TOTAL = S.P.springs.length;

function clickSpring(player, index) {
  if (!S.getP(player, S.P.allSpringsReady, false)) {
    S.setP(player, S.P.springCount, S.getP(player, S.P.springCount, 0) + 1);
    S.setP(player, S.P.springs[index], true);
    if (S.getP(player, S.P.springCount, 0) === SPRING_TOTAL) {
      S.setP(player, S.P.allSpringsReady, true);
    }
  }
  // пружины 3 и 5 (индексы 2 и 4) могут «выпасть» при клике
  if (index === 2 || index === 4) {
    const chance = S.getP(player, S.P.chanceOfSpringOff, 0);
    if (chance > 0) {
      S.setP(player, S.P.chanceOfSpringOff, chance - 1);
      const pool = index === 2 ? [0, 1, 2] : [0, 1, 3, 5];
      const pick = pool[randInt(0, pool.length - 1)];
      S.setP(player, S.P.springs[pick], false);
      const count = S.getP(player, S.P.springCount, 0) - 1;
      S.setP(player, S.P.springCount, count);
      if (count === SPRING_TOTAL - 1) S.setP(player, S.P.allSpringsReady, false);
    }
  }
}

// ---------- открытие формы ----------

export async function open(player, key) {
  const cfg = GUI[key];
  if (!cfg) return;
  cfg.key = key;

  const form = new ActionFormData();
  form.title(cfg.title);

  const showError = S.getP(player, S.P.textIndicator, false);
  form.body(showError ? BODY_ERR : BODY_OK);

  // фоновый экран оригинала (метод image может отсутствовать в API)
  try {
    form.image({ type: "path", text: cfg.bg });
  } catch {
    /* ignore */
  }

  // index 0 = «Одеть костюм», далее - только невставленные пружины
  form.button(SUIT_LABEL);
  for (let i = 0; i < SPRING_TOTAL; i++) {
    if (!S.getP(player, S.P.springs[i], false)) {
      form.button(LABELS[i], SPRING_ICONS[i]);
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
  for (let i = 0; i < SPRING_TOTAL; i++) if (!S.getP(player, S.P.springs[i], false)) visible.push(i);
  const springIndex = visible[res.selection - 1];
  if (springIndex === undefined) return;

  clickSpring(player, springIndex);
  open(player, key);
}
