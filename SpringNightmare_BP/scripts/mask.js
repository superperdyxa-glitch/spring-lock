// mask.js - HUD-кадры «вида из-под маски».
// В Bedrock нет кастомных HUD-состояний -> actionbar как канал для JSON UI
// (RP/ui/springnight_hud.json), коды кадров строго из S.HUD.frames.
import { world, system } from "@minecraft/server";
import * as S from "./state.js";

// Базовый индекс кадра в S.HUD.frames для каждого набора:
// bonnie: 0..3 (mask1.1..1.4), shattered: 4..8 (mask2.1..2.5),
// trap: 9..12 (mask3.1..3.4), fredbear: 13..14 (mask4.1..4.2), bloody: 15 (mask5.1)
const FRAME_BASE = { bonnie: 0, shattered: 4, trap: 9, fredbear: 13, bloody: 15 };

// шлем -> имя набора (запасной вариант при частично надетом наборе)
const HELMETS = {};
for (const key of Object.keys(S.SETS)) HELMETS[S.SETS[key] + "_helmet"] = key;

export function register() {
  system.runInterval(tick, 2);
}

// Имя набора: полный набор (перебор S.SETS через S.fullSetIs), иначе по шлему
function detectSet(player) {
  for (const key of Object.keys(S.SETS)) {
    if (S.fullSetIs(player, S.SETS[key])) return key;
  }
  const a = S.getArmor(player);
  return HELMETS[a.Head || "minecraft:air"] || "";
}

function tickInner() {
  for (const p of world.getAllPlayers()) {
    if (!p.isValid) continue;

    const set = detectSet(p);
    if (!set || FRAME_BASE[set] === undefined) {
      send(p, S.HUD.none);
      continue;
    }

    const blink = S.getP(p, S.P.fxBlink, 0) > 0;
    const phase = S.getP(p, S.P.breathTimer, false);
    let timer; // номер кадра 1..5

    if (set === "shattered" && S.getP(p, S.P.checkSpringCrack, false)) {
      timer = 5; // сломанный костюм -> S.HUD.frames[8] (mask2.5)
    } else if (set === "fredbear") {
      timer = blink ? 2 : 1;
    } else if (set === "bloody") {
      timer = 1; // -> S.HUD.frames[15] (mask5.1)
    } else {
      // bonnie / shattered / trap: 4 состояния по дыханию и морганию
      timer = phase ? (blink ? 4 : 3) : (blink ? 2 : 1);
    }

    S.setP(p, S.P.maskViewTimer, timer);
    const index = FRAME_BASE[set] + (timer - 1);
    send(p, index >= 0 && index < S.HUD.frames.length ? S.HUD.frames[index] : S.HUD.none);
  }
}

// Отправка кода кадра с кэшем, чтобы не спамить actionbar
function send(player, value) {
  if (player.__snMask === value) return;
  player.__snMask = value;
  try {
    player.onScreenDisplay.setActionBar(value);
  } catch {
    /* ignore */
  }
}

// Wrapper: an error in one tick must not stop the whole loop
function tick() {
  try {
    tickInner();
  } catch (e) {
    console.error("[SpringNightmare] mask tick: " + e);
  }
}
