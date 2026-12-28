// SpringNightmare - порт Forge-мода на Minecraft Bedrock.
// Точка входа Script API.
import { world } from "@minecraft/server";
import * as Entities from "./entities.js";
import * as GUI from "./gui.js";
import * as Suit from "./suit.js";
import * as Mask from "./mask.js";
import * as Jaws from "./jaws.js";
import * as Extra from "./extra.js";

Entities.register();
Suit.register();
Mask.register();
Jaws.register();
Extra.register();

console.log("[SpringNightmare] scripts loaded");
