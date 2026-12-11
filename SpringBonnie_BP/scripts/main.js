// SpringBonnie - порт Forge-мода 1.20.1 на Minecraft Bedrock 26.60
// Точка входа Script API.
import { world } from "@minecraft/server";
import * as Entities from "./entities.js";
import * as Suit from "./suit.js";
import * as Mask from "./mask.js";
import * as Jaws from "./jaws.js";

Entities.register();
Suit.register();
Mask.register();
Jaws.register();

console.log("[SpringBonnie] scripts loaded");
