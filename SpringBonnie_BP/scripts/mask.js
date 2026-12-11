// mask.js - оверлеи «вида из-под маски».
// В оригинале это 16 RenderGuiEvent-оверлеев, привязанных к MaskVievTimer.
// В Bedrock нет кастомных HUD-состояний -> используем actionbar как канал
// для JSON UI (см. RP/ui/springbonnie_hud.json).
import { world, system } from "@minecraft/server";
import * as S from "./state.js";

const NONE = "springbonnie.none";

// шлем -> набор
const HELMET_TO_SET = {};
for (const key of Object.keys(S.SETS)) HELMET_TO_SET[S.SETS[key] + "_helmet"] = key;

export function register() {
  system.runInterval(tick, 2);
}

function headId(player) {
  const a = S.getArmor(player);
  return a.Head || "minecraft:air";
}

function tickInner() {
  for (const p of world.getAllPlayers()) {
    if (!p.isValid) continue;
    const helmet = headId(p);
    const set = HELMET_TO_SET[helmet];
    if (!set) {
      send(p, NONE);
      continue;
    }

    const blink = S.getP(p, S.P.fxBlink, 0) > 0;
    const phase = S.getP(p, S.P.breathTimer, false);
    let timer = 1;

    if (set === "shattered" && S.getP(p, S.P.checkSpringCrack, false)) {
      timer = 5;
    } else if (set === "fredbear") {
      timer = blink ? 2 : 1;
    } else if (set === "bloody") {
      timer = 1;
    } else {
      // spring_bonnie / shattered / trap: 4 состояния по дыханию и морганию
      if (phase) timer = blink ? 4 : 3;
      else timer = blink ? 2 : 1;
    }

    S.setP(p, S.P.maskViewTimer, timer);
    send(p, code(set, timer));
  }
}

function code(set, timer) {
  switch (set) {
    case "bonnie":
      return `springbonnie.mask1.${timer}`;
    case "shattered":
      return `springbonnie.mask2.${timer}`;
    case "trap":
      return `springbonnie.mask3.${timer}`;
    case "fredbear":
      return `springbonnie.mask4.${timer}`;
    case "bloody":
      return "springbonnie.mask5.1";
    default:
      return NONE;
  }
}

function send(player, value) {
  if (player.__sbMask === value) return;
  player.__sbMask = value;
  try {
    player.onScreenDisplay.setActionBar(value);
  } catch {
    /* ignore */
  }
}

// Возвращает текущий кадр (для отладки и будущих механик)
export function currentFrame(player) {
  return player.__sbMask || NONE;
}


// Wrapper: an error in one tick must not stop the whole loop
function tick() {
  try {
    tickInner();
  } catch (e) {
    console.error("[SpringBonnie] tick error: " + e);
  }
}
