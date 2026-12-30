// balance.js - ЕДИНСТВЕННЫЙ источник чисел баланса нового мода.
// Все предметы, сущности и скрипты обязаны брать значения отсюда,
// чтобы баланс правился в одном файле, а не размазывался по коду.

export const SETS = {
  // рабочий костюм - лучший баланс защиты и долговечности
  bonnie: {
    id: "springnight:spring_bonnie",
    protection: { helmet: 3, chestplate: 7, leggings: 5, boots: 3 },
    durability: { helmet: 5000, chestplate: 7000, leggings: 6500, boots: 5500 },
    enchantable: 9,
    rarity: "common"
  },
  // треснувший - явно худшая защита, временный статус
  shattered: {
    id: "springnight:spring_bonnie_shattered",
    protection: { helmet: 1, chestplate: 4, leggings: 3, boots: 1 },
    durability: { helmet: 350, chestplate: 500, leggings: 450, boots: 400 },
    enchantable: 7,
    rarity: "common"
  },
  // награда за превращение - танк с побочкой
  trap: {
    id: "springnight:spring_trap_armor",
    protection: { helmet: 4, chestplate: 9, leggings: 7, boots: 4 },
    durability: { helmet: 2200, chestplate: 3200, leggings: 2900, boots: 2500 },
    enchantable: 12,
    rarity: "epic"
  },
  // тяжёлый - почти танк, но даёт постоянное замедление
  fredbear: {
    id: "springnight:spring_fread_bear",
    protection: { helmet: 4, chestplate: 8, leggings: 6, boots: 4 },
    durability: { helmet: 4000, chestplate: 6000, leggings: 5500, boots: 4500 },
    enchantable: 10,
    rarity: "rare"
  },
  // кровавый - средняя защита при малом ресурсе, но даёт Strength
  bloody: {
    id: "springnight:spring_fread_bear_bloody",
    protection: { helmet: 2, chestplate: 5, leggings: 4, boots: 2 },
    durability: { helmet: 800, chestplate: 1200, leggings: 1100, boots: 900 },
    enchantable: 8,
    rarity: "rare"
  }
};

// Сколько ударов выдерживает костюм до деградации (счётчик в suit.js)
export const COUNTERS = {
  manual: { bonnie: [6, 8], shattered: [2, 4], fredbear: [7, 9] }, // randInt(min, max)
  mask: { bonnie: 8, shattered: 4, fredbear: 10 },                 // фикс, бонус за ритуал
  setOnBreak: 1,          // счётчик после смены bonnie -> shattered
  durabilityPerHit: 6     // сколько прочности теряет каждый кусок bloody за удар
};

// Пружинная ловушка и превращения
export const SPRING_LOCK = {
  resistanceWindow: 600,   // тиков (30 с) окно до авто-превращения в trap
  breakAnimTicks: 80,      // длительность анимации слома (4 с)
  breakAnimThreshold: 65,  // на этом остатке проигрывается анимация слома
  trapChancePerHit: 0.25,  // 25% на удар после истечения окна - делает превращение редким
  ghostFreezeRadius: 6,    // блоков, в которых призраки получают контратаку слома
  ghostFreezeTicks: 60,
  // эффекты слома: игрок наказан, но остаётся управляемым
  effects: {
    jumpBoost: { ticks: 240, amplifier: 30 },   // 12 с
    weakness: { ticks: 300, amplifier: 2 },     // 15 с
    slowness: { ticks: 300, amplifier: 3 }      // 15 с
  }
};

// Дыхание и моргание под маской
export const BREATH = {
  cycleTicks: 70,       // период вдоха (было 90 - пугает чаще)
  blinkDelay: [1, 18],  // randInt, задержка до моргания
  blinkTicks: 10
};

// Сущности: медлительные, но живые
export const ENTITIES = {
  bunny: {
    health: 150, attack: 6, movement: 0.1, followRange: 20,
    meleeSpeed: 0.6, strollSpeed: 0.4, targetRadius: 12,
    nearRadius: 4, songRadius: 3.5, songTicks: 900,
    songChance: [2, 4], brokenThreshold: 0.5
  },
  bear: {
    health: 180, attack: 7, movement: 0.08, followRange: 24,
    meleeSpeed: 0.5, targetRadius: 12, songRadius: 3.5, songTicks: 900,
    songChance: [3, 6], brokenThreshold: 0.5,
    jawDamage: 1.5, jawInterval: 12, jawRadius: 0.3,
    // jawHp - порог, ниже которого челюсти разжимаются;
    // jawHpHold - HP после разжатия (должно быть > jawHp, иначе укус не начнётся);
    // brokenHp - ниже него текстура «сломанная»;
    // deathHp = jawHp + 1: иначе после убийства игрока Fredbear больше никогда не укусит
    jawHp: 88, jawHpHold: 89, brokenHp: 90, deathHp: 89
  },
  ghost: {
    health: 24, attack: 5, movement: 0.26, meleeSpeed: 0.9,
    strollSpeed: 0.6, targetRadius: 12, maxDist: 14,
    particleCount: 15
  },
  trap: {
    health: 45, attack: 7, movement: 0.28, meleeSpeed: 0.9,
    trackTarget: true
  }
};

// Нож = выход из челюстей (своя механика, в оригинале её не было).
// HP «хватки» задаётся в jaws.js как jawHp + gripStrikes * damage -
// столько ударов ножа нужно, чтобы разжать челюсти.
export const KNIFE_ESCAPE = {
  interval: 20,       // тиков между ударами ножа (1 с)
  damage: 8,          // урона по Fredbear за удар
  durabilityCost: 30, // прочности ножа за удар
  gripStrikes: 3,     // ударов до разжатия
  knockback: 1.5      // блоков отброса игрока
};

// HP хватки Fredbear в момент начала укуса (вычисляется из jawHp и KNIFE_ESCAPE)
export const JAW_GRIP_HP =
  ENTITIES.bear.jawHp + KNIFE_ESCAPE.gripStrikes * KNIFE_ESCAPE.damage;

// Прочее
export const MISC = {
  knife: { damage: 7, durability: 227, enchantable: 14 },
  spawnerRadius: 4,      // поиск якоря при надевании костюма
  killRadius: 1,         // удаление якоря
  suitTakeOffDelay: 10,  // тиков между звуками снятия
  animBroadcastRadius: 10.5
};

export function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
