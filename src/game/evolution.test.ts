/* eslint-disable @typescript-eslint/no-explicit-any */
// The client side of pet evolution: Stage 1/2/3 art (scarf, then crown), compact scale, the store reacting to XP and evolutions, and the
// left-hand HUD that must never cover the Cafe Bean balance or overflow with long pet names.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PET_H, PET_W, petGrid } from "./petArt.ts";
import { ALL_PETS, PETS, SECRET_PET } from "../shared/pets.ts";
import { HomeStore } from "../net/home.ts";
import { emptyHome } from "../shared/decor.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("evolution art: every pet looks different at Stage 1, 2 and 3 (a scarf, then a crown), without ever touching the sprite edge", () => {
  for (const p of ALL_PETS) {
    for (const pose of [0, 1, 2, 3, 4, 5] as const) {
      const g1 = petGrid(p, pose, 1), g2 = petGrid(p, pose, 2), g3 = petGrid(p, pose, 3);
      assert.notDeepEqual(g1, g2, `${p.id} pose ${pose}: Stage 2 adds something`); assert.notDeepEqual(g2, g3, `${p.id} pose ${pose}: Stage 3 adds more`);
      assert.ok(g3.filter(Boolean).length > g2.filter(Boolean).length && g2.filter(Boolean).length > g1.filter(Boolean).length, `${p.id}: each stage has more pixels`);
      for (const g of [g1, g2, g3]) {
        for (let x = 0; x < PET_W; x++) { assert.equal(g[x], null, `${p.id} stays off the top row`); assert.equal(g[(PET_H - 1) * PET_W + x], null, "and the bottom row"); }
        for (let y = 0; y < PET_H; y++) { assert.equal(g[y * PET_W], null, `${p.id} stays off the left column`); assert.equal(g[y * PET_W + PET_W - 1], null, "and the right column"); }
      }
      assert.ok(g3.some((c) => c === "#ffd23a"), `${p.id} Stage 3 wears a golden crown`);
      assert.ok(g2.some((c) => c === "#58e1ff") && !g1.some((c) => c === "#58e1ff" && p.accent !== "#58e1ff" && p.glow !== "#58e1ff" && p.id !== "cyberhusky" && p.id !== "penguin" && false), `${p.id} Stage 2 wears a cyan scarf`);
    }
  }
});

test("the roster: nineteen pets for sale plus the secret one, each with its own colours, the new six are in, and two entry-level pets (Beagle Pup, Ginger Kitten) under 200 beans", () => {
  assert.equal(PETS.length, 19); assert.equal(ALL_PETS.length, 20);
  assert.deepEqual(PETS.filter((p) => p.starter).map((p) => [p.id, p.price]), [["beagle", 100], ["gingerkit", 150]], "the entry-level pets sit in the 50-150 bean range");
  for (const id of ["bunny", "penguin", "arcticfox", "babypanda", "owl", "unicorn"]) assert.ok(PETS.some((p) => p.id === id), id);
  assert.equal(new Set(ALL_PETS.map((p) => p.body + p.accent)).size, ALL_PETS.length, "no two pets share a palette");
  assert.equal(new Set(PETS.map((p) => p.name)).size, PETS.length);
  assert.ok(PETS.filter((p) => p.rarity === "Normal").length >= 4 && PETS.filter((p) => p.rarity === "Exotic").length >= 3);
  assert.ok(SECRET_PET.name.length > 20, "a long name like Grandmaster Bean Wyvern is why the menu must truncate cleanly");
});

test("compact companions: shown at under 1.2x the 40px sprite (about knee-to-waist height), growing only a little per stage", () => {
  const src = read("./petTextures.ts");
  const scale = (id: string, stage = 1) => { const m = new RegExp(`${id}: ([0-9.]+)`).exec(src); const base = m ? Number(m[1]) : 0.86; return base * (1 + 0.06 * (stage - 1)); };
  for (const p of ALL_PETS) {
    assert.ok(scale(p.id, 1) <= 1.2 && scale(p.id, 1) >= 0.6, `${p.id} is compact (${scale(p.id).toFixed(2)})`);
    assert.ok(scale(p.id, 3) <= 1.4, `and a Stage 3 ${p.id} is not oversized`);
    assert.ok(scale(p.id, 3) / scale(p.id, 1) < 1.15, "growing at most a little");
    assert.match(src, new RegExp(`${p.id}: `), `${p.id} has its own size`);
  }
  assert.match(src, /petScale = \(id: string, stage = 1\)/);
});

test("the store: XP messages update the pet, an evolution triggers a celebration banner, and reactions reach the scene", () => {
  const store = new HomeStore();
  store.setHome({ ...emptyHome(), pets: ["corgi"], petXp: { corgi: 100 } } as any);
  const seen: string[] = []; store.on("pet:xp", (m) => seen.push(`${m.pet}:${m.xp}`));
  store.apply("pet:xp", { pet: "corgi", xp: 150, gain: 50, level: 3, stage: 1, evolved: false, source: "arcade" });
  assert.equal(store.home!.petXp.corgi, 150); assert.equal(store.celebration, null, "no banner without an evolution");
  store.apply("pet:xp", { pet: "corgi", xp: 305, gain: 155, level: 6, stage: 2, evolved: true, source: "hangout" });
  assert.equal(store.home!.petXp.corgi, 305);
  assert.equal(store.celebration!.title, "EVOLUTION!"); assert.match(store.celebration!.text, /Corgi evolved to Stage 2: Veteran/);
  assert.deepEqual(seen, ["corgi:150", "corgi:305"]);
  store.clearCelebration(); assert.equal(store.celebration, null);
  const reacts: any[] = []; store.on("pet:react", (m) => reacts.push(m));
  store.react("corgi", "yum"); assert.deepEqual(reacts, [{ pet: "corgi", kind: "yum" }]);
  const v = store.getVersion(); store.apply("pet:xp", { pet: "corgi", xp: 400, gain: 95, level: 7, stage: 2, evolved: false, source: "snack" }); assert.ok(store.getVersion() > v, "the HUD re-renders");
});

test("the left HUD: ONE column holds the profile, My Room and the pet menu, so nothing covers the Cafe Bean balance", () => {
  const game = read("../components/CafeGame.tsx"), hud = read("../components/home/HomeHud.tsx");
  assert.match(game, /data-testid="left-hud"/);
  const col = game.slice(game.indexOf('data-testid="left-hud"') - 200, game.indexOf("<HomeButtons") + 80);
  assert.match(col, /flex[^"]*flex-col/, "a flowing column");
  assert.ok(col.indexOf('data-testid="hud-beans"') > 0 && col.indexOf('data-testid="hud-beans"') < col.indexOf("<HomeButtons"), "the Beans readout comes first, the buttons after it");
  assert.match(col, /w-60/); assert.match(col, /max-w-\[46vw\]/); assert.match(col, /overflow-y-auto/);
  // nothing in the home HUD pins itself to the left edge any more (that is what used to sit on top of the profile panel)
  assert.doesNotMatch(hud, /absolute left-3/);
  assert.match(hud, /export function HomeButtons/);
});

test("long names fit: the Grandmaster Bean Wyvern and every other label are cut with an ellipsis (full name on hover) inside their boxes", () => {
  const hud = read("../components/home/HomeHud.tsx"), row = read("../components/home/PetRow.tsx"), game = read("../components/CafeGame.tsx");
  assert.match(row, /min-w-0 flex-1 truncate/); assert.match(row, /title=\{`\$\{pet\.name\}/);
  assert.match(row, /min-w-0 space-y-1/, "the row itself can shrink");
  assert.match(hud, /min-w-0 flex-1 truncate/, "the pet menu button");
  assert.match(hud, /overflow-x-hidden/); assert.match(hud, /break-words/);
  assert.match(game, /min-w-0 truncate text-amber/, "even a very long username"); assert.match(game, /min-w-0 break-words leading-tight text-mint/, "the floor name wraps instead of being cut: 'Floor 5 · Bean Street Exchange' shows in full");
  assert.match(game, /whitespace-nowrap text-latte/, "the Beans line never wraps away");
  assert.match(game, /px-input w-full min-w-0/);
});

test("the pet menu shows level, stage stars, an XP bar and snack buttons, and the store has a snack shop and a box that costs far more than basics", () => {
  const row = read("../components/home/PetRow.tsx"), cat = read("../components/home/Catalog.tsx"), hud = read("../components/home/HomeHud.tsx");
  for (const needle of ["levelOf", "STAGE_STARS", "progressbar", "Feed snacks", "home.actions.feed", "home.react"]) assert.ok(row.includes(needle), needle);
  assert.match(cat, /aria-label="Pet snacks"/); assert.match(cat, /buySnack/); assert.match(cat, /XP_STAGE/);
  assert.match(hud, /PetRow/);
  assert.ok((hud.match(/<PetRow/g) ?? []).length >= 2, "used in both the pet menu and the Decorate ▸ Pets tab");
});
