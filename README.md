# Spring Bonnie — порт на Minecraft Bedrock

Порт Forge-мода **SpringBonnie Mod 1.20.1** (автор: Twelve._.YT) на **Minecraft Bedrock Edition 26.60** в виде аддона (behavior pack + resource pack + Script API).

Исходный JAR не содержит Java-исходников — логика восстановлена декомпиляцией (CFR) и переписана на JavaScript для `@minecraft/server`.

---

## Установка

1. Найдите папку `com.mojang`:
   - **Windows:** `%APPDATA%\Minecraft Bedrock\Users\Shared\games\com.mojang`
   - **Android (12+):** `Android/data/com.mojang.minecraftpe/files/games/com.mojang`
2. Скопируйте папки:
   - `SpringBonnie_BP` → `development_behavior_packs`
   - `SpringBonnie_RP` → `development_resource_packs`
   (для обычной установки — в `behavior_packs` / `resource_packs`)
3. Создайте мир → **Паки** → активируйте оба пака.
4. В настройках мира включите **«Скрипты» / Beta API**, если игра попросит (Script API).
5. Включите **лог содержимого** (`Settings → Creator → Content Log`), чтобы видеть ошибки JSON.

При использовании `development_*` папок содержимое перезагружается при выходе и входе в мир.

---

## Управление

| Действие | Как |
|---|---|
| Открыть мини-игру пружин | ПКМ по Spring Bonnie / Fred Bear (игрок рядом, **не приседает**) |
| Заставить аниматроника петь | ПКМ по нему **в приседе** |
| Одеть костюм маской | ПКМ предметом-маской (`spring_bonnie_armor` и т.п.) |
| **Снять костюм** | **Присед + ПКМ пустой рукой по блоку** (в оригинале — клавиша **G**) |
| Спавн призрака | ПКМ предметом `ghost_spawner` по блоку |

---

## Что перенесено

- **4 сущности**: Spring Bonnie (100 HP, без ИИ — стоит), Fred Bear (100 HP), Spring Trap (10 HP, урон 3, атака игроков/жителей), Ghost (10 HP, урон 2, огнеупорен, атакует только в полном костюме Bonnie)
- **29 предметов**: 5 наборов брони × 4 части, 3 маски, нож (урон +7, прочность 227), спавнер призрака, 4 спавн-яйца
- **Мини-игра из 6 пружин** с выпадением пружин у кнопок 3 и 5
- **Цепочка разрушения костюма**: `spring_bonnie → shattered → SpringTrap`, `fredbear → bloody`
- **Превращение в SpringTrap** после срабатывания пружинной ловушки
- **HUD-оверлеи масок** — 16 кадров (JSON UI)
- **Челюсти Fredbear**: укус, урон 2.0 раз в ~11 тиков, смерть в пасти → 48 HP и кровавая голова
- Звуки (11), частица призрака, анимации GeckoLib, локализация

## Отклонения от оригинала (вынужденные)

| Оригинал | Здесь |
|---|---|
| Клавиша **G** — снять костюм | Присед + ПКМ пустой рукой (в Bedrock нет кастомных биндов) |
| 8 кастомных эффектов | Data-driven эффектов в Bedrock нет → состояние в dynamic properties + ванильные эффекты (`slowness`, `resistance` и т.д.) |
| playerAnimator: анимации `fredbear`, `springlockdown` | Кастомные анимации игрока не поддерживаются → заменены визуальными эффектами; рассылка `animStorage` сохранена |
| GUI-экраны Forge (186×196, слоты отсутствуют) | `ActionFormData` — та же логика, другая раскладка |
| Проклятия `binding_curse` / `vanishing_curse` | Костюм удерживается скриптом (кусок возвращается в слот) |
| Вкладка креатива `spring_bonnie_items` | Кастомных вкладок в Bedrock нет → предметы в общем поиске креатива |
| Текстуры `springbonnrightleg.png` и др. отсутствуют в архиве | GUI `copyu` реализован по имеющимся ресурсам |
| Костюм рисуется по каждому куску брони | Attachable у **шлема** рисует весь костюм (кости крепятся по имени к костям игрока) |

## Известные места, требующие проверки в игре

Script API и JSON UI здесь нельзя выполнить — при первом запуске включите **Content Log** и сообщите об ошибках:

1. **HUD-оверлеи** — канал через `actionbar` + `hud_actionbar_text_factory` (`RP/ui/springbonnie_hud.json`). Если кадры не появляются, заменить на привязку `#hud_title_text_string`.
2. **`minecraft:damage_sensor`** — причины урона (`fly_into_wall`, `entity_explosion` и т.д.) проверяются по content log.
3. **`has_equipment`** в цели призрака.
4. **`playerInteractWithBlock`** для снятия костюма (пустая рука + присед).
5. Версия API в манифесте: `@minecraft/server 2.11.0` (выпущена с 26.60). Если скрипты не загрузятся на более новой версии игры — поднимите до `2.12.0`.
6. Прицельная точность анимаций `hiddeninsand` (39.9 с) и переходов `blend_transition`.

## Структура

```
SpringBonnie_BP/            поведение + скрипты
  entities/                 4 сущности
  items/                    29 предметов
  loot_tables/empty.json
  scripts/                  state, gui, entities, suit, mask, jaws, main
SpringBonnie_RP/            ресурсы
  entity/                   клиентские определения сущностей
  models/entity/            6 геометрий (идентификаторы разведены)
  animations/               6 файлов (префикс animation.*)
  animation_controllers/ render_controllers/  attachables/
  textures/                 118 текстур
  sounds/                   11 ogg + sound_definitions.json
  ui/                       16 HUD-оверлеев масок
  texts/en_US.lang          101 строка
```
