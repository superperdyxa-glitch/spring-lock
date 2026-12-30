// main.js - точка входа Script API нового мода «Пружинный Кошмар».
// manifest.json ссылается на scripts/main.js.
import * as Entities from "./entities.js";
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
