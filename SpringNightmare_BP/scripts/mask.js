// mask.js - кадры HUD «вида из-под маски».
// В оригинале это 16 RenderGuiEvent-оверлеев, привязанных к MaskVievTimer.
// В Bedrock нет кастомных HUD-состояний -> используем actionbar как канал
// для JSON UI (см. RP/ui/springnight_hud.json).
// Значения кадров берутся СТРОГО из S.HUD (state.js) и должны 1:1 совпадать
// с RP/ui/springnight_hud.json.
// Балансовых чисел здесь нет - только S.HUD/S.P, поэтому import balance.js не нужен.
import { world, system } from "@minecraft/server";
import * as S from "./state.js";

const TICK_INTERVAL = 2; // шаг тика HUD

// шлем -> набор
const HELMET_TO_SET = {};
for (const key of Object.keys(S.SETS)) HELMET_TO_SET[S.SETS[key] + "_helmet"] = key;

// смещение и длина блока кадров в S.HUD.frames:
// bonnie mask1.1-1.4, shattered mask2.1-2.5, trap mask3.1-3.4,
// fredbear mask4.1-4.2, bloody mask5.1
const FRAME_OFFSET = { bonnie: 0, shattered: 4, trap: 9, fredbear: 13, bloody: 15 };
const FRAME_COUNT = { bonnie: 4, shattered: 5, trap: 4, fredbear: 2, bloody: 1 };

// последний отправленный кадр (дедупликация)
const lastFrame = new Map();

export function register() {
  system.runInterval(tick, TICK_INTERVAL);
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
      send(p, S.HUD.none);
      continue;
    }

    const blink = S.getP(p, S.P.fxBlink, 0) > 0;
    const phase = S.getP(p, S.P.breathTimer, false);
    let timer = 1;

    if (set === "shattered" && S.getP(p, S.P.checkSpringCrack, false)) {
      // сломанный треснувший костюм - отдельный кадр
      timer = FRAME_COUNT.shattered;
    } else if (set === "fredbear") {
      timer = blink ? 2 : 1;
    } else if (set === "bloody") {
      timer = 1;
    } else {
      // spring_bonnie / shattered / trap: состояния по дыханию и морганию
      if (phase) timer = blink ? 4 : 3;
      else timer = blink ? 2 : 1;
    }

    const count = FRAME_COUNT[set] ?? 1;
    if (timer > count) timer = count;
    if (timer < 1) timer = 1;

    S.setP(p, S.P.maskViewTimer, timer);
    send(p, frameCode(set, timer));
  }
}

// номер кадра -> строка из S.HUD.frames (значения строго из state.js)
function frameCode(set, timer) {
  const offset = FRAME_OFFSET[set];
  if (offset === undefined) return S.HUD.none;
  const index = offset + timer - 1;
  const code = S.HUD.frames[index];
  return code || S.HUD.none;
}

function send(player, value) {
  if (lastFrame.get(player.id) === value) return;
  lastFrame.set(player.id, value);
  try {
    player.onScreenDisplay.setActionBar(value);
  } catch {
    /* ignore */
  }
}

// Возвращает текущий кадр (для отладки и будущих механик)
export function currentFrame(player) {
  return lastFrame.get(player.id) || S.HUD.none;
}

// Wrapper: an error in one tick must not stop the whole loop
function tick() {
  try {
    tickInner();
  } catch (e) {
    console.error("[SpringNightmare] mask tick error: " + e);
  }
}
