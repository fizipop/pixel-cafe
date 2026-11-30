"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { HomeStore } from "@/net/home";
import type { SfxName } from "@/lib/sfx";
import { PETS, PET_RARITY_COLOR, SECRET_PET, SNACKS, SNACK_MAX, XP_STAGE } from "@/shared/pets";
import MysteryBox from "./MysteryBox";
import { DECOR, DECOR_CATS, FLOORS_STYLE, MAX_OWNED, MAX_WINGS, SCENERIES, WALLS, tierOf, wingPrice } from "@/shared/decor";

const ICON: Record<string, string> = {
  ps5: "🎮", xbox: "🎮", tv65: "📺", gamingdesk: "🖥️", miniarcade: "🕹️", ledstrip: "🌈", neon_pixel: "💡", neon_gg: "💡", neon_palm: "🌴", neon_bolt: "⚡", lamp: "🛋️", skyline: "🌆", penthouse: "🏙️",
  sectional: "🛋️", beanbag: "🫘", coffeetable: "☕", kingbed: "🛏️", loftbed: "🛏️", bookshelf: "📚", rug_checker: "🟥", rug_persian: "🟫", rug_grid: "🟪", monstera: "🪴", palm: "🌴",
  aquarium: "🐠", trophy: "🏆", hoop: "🏀", dj: "🎧", minifridge: "🧊", safe: "🔐",
  streamrig: "🎥", ultrawide: "🖥️", crtgc: "📺", soundbar: "🔊", hologram: "🌐", koipond: "🐟", espressobar: "☕", pooltable: "🎱", puttinggreen: "⛳", sneakerwall: "👟", laser: "🔦",
  lavalamp: "🫧", recordplayer: "💿", cloudceiling: "☁️", bearchair: "🧸", mural: "🎨",
  desk: "🪑", tvstand: "📺", monitor: "🖥️", minitrophy: "🏆", cactus: "🌵", poster: "🖼️", wallshelf: "📚",
  win_classic: "🪟", win_industrial: "🪟", win_gold: "🏛️", win_glass: "🪟", win_neon: "🌈", win_screen: "💻",
};
const TIER_COLOR = { Starter: "text-mint", Mid: "text-[#58e1ff]", Premium: "text-[#c06bff]", Exotic: "text-[#ffd23a]" } as const;

/** The Home, Electronics & Decor section of Yes Frills & Beyond: the big-ticket catalogue, wall paint and flooring. Cafe Beans only. */
export default function Catalog({ home, beans, sfx }: { home: HomeStore; beans: number; sfx: (n: SfxName) => void }) {
  useSyncExternalStore(home.subscribe, home.getVersion, () => 0);
  const [msg, setMsg] = useState<{ text: string; good: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void home.actions.refresh(); }, [home]);
  const owned = home.home?.owned ?? {}, styles = home.home?.styles ?? [];
  const run = async (p: Promise<{ ok: boolean; reason?: string }>, okText: string) => {
    setBusy(true); const r = await p; setBusy(false);
    if (r.ok) { sfx("register"); setMsg({ text: okText, good: true }); } else { sfx("lose"); setMsg({ text: r.reason ?? "Can't do that.", good: false }); }
  };
  return (
    <div className="space-y-4">
      <p className="text-latte">Buy decor here, then use <b className="text-cream">My Room</b> (top-left) to place it. Your room is private: only you, and friends you invite, can go in.</p>
      {DECOR_CATS.map((cat) => (
        <section key={cat} aria-label={cat}>
          <h3 className="mb-1 font-pixel text-[0.6rem] text-amber">{cat}</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {DECOR.filter((d) => d.cat === cat).map((d) => {
              const have = owned[d.id] ?? 0, tier = tierOf(d.price);
              return (
                <li key={d.id} className="flex gap-3 bg-espresso/70 p-3">
                  <div className="grid w-10 shrink-0 place-items-center text-3xl" aria-hidden>{ICON[d.id] ?? "📦"}</div>
                  <div className="flex-1">
                    <div className="flex items-baseline justify-between gap-2"><b className="text-cream">{d.name}</b><span className="text-amber">{d.price.toLocaleString()} 🫘</span></div>
                    <p className="text-sm text-latte">{d.blurb}</p>
                    <p className="text-sm"><span className={TIER_COLOR[tier]}>{tier}</span> <span className="text-latte">· {d.win ? "window (see-through)" : d.kind === "wall" ? "hangs on the wall" : d.kind === "rug" ? "carpet · goes under furniture" : d.kind === "top" ? "sits on a desk, table or shelf" : d.surface ? "floor · things sit on top" : "floor"} · {d.w}×{d.h}{d.seats ? ` · seats ${d.seats}` : ""}</span></p>
                    <div className="mt-1 flex items-center gap-2">
                      <button className="px-btn !px-3 !py-0.5" disabled={busy || beans < d.price || have >= MAX_OWNED} onClick={() => void run(home.actions.buy(d.id, 1), `Bought ${d.name}!`)}>Buy</button>
                      <span className="text-sm text-latte">you own <b className="text-cream">{have}</b>{have >= MAX_OWNED ? " (max)" : ""}</span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <MysteryBox home={home} beans={beans} sfx={sfx} />
      <section aria-label="Pets">
        <h3 className="mb-1 font-pixel text-[0.6rem] text-amber">Pets (everyday to exotic)</h3>
        <p className="mb-1 text-sm text-latte">Companions for your private room: they wander, nap, follow you around and love a pat. Each one levels up and evolves through three stages. Bought once with Cafe Beans (play currency only). Let them out from Decorate mode ▸ Pets.</p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {PETS.map((p) => {
            const mine = home.home?.pets?.includes(p.id) ?? false;
            return (
              <li key={p.id} className="flex gap-3 bg-espresso/70 p-3" style={{ borderLeft: `4px solid ${PET_RARITY_COLOR[p.rarity]}` }}>
                <div className="grid w-10 shrink-0 place-items-center" aria-hidden><span className="block h-6 w-6 rounded-sm" style={{ background: `linear-gradient(135deg, ${p.body} 55%, ${p.light} 55%)`, boxShadow: p.glow ? `0 0 10px ${p.glow}` : undefined }} /></div>
                <div className="flex-1">
                  <div className="flex items-baseline justify-between gap-2"><b className="text-cream">{p.name}</b><span className="text-amber">{p.price.toLocaleString()} 🫘</span></div>
                  <p className="text-sm text-latte">{p.blurb}</p>
                  <p className="text-sm"><span style={{ color: PET_RARITY_COLOR[p.rarity] }}>◆ {p.rarity}</span></p>
                  <div className="mt-1 flex items-center gap-2">
                    {mine ? <span className="text-sm text-mint">owned</span> : <button className="px-btn !px-3 !py-0.5" disabled={busy || beans < p.price} onClick={() => void run(home.actions.buyPet(p.id), `${p.name} is yours! Let it out from Decorate mode.`)}>Adopt</button>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        {(() => {
          const have = home.home?.pets ?? [], got = PETS.filter((p) => have.includes(p.id)).length, owned = have.includes(SECRET_PET.id);
          return (
            <div className="mt-2 flex gap-3 bg-espresso/70 p-3" style={{ borderLeft: `4px solid ${PET_RARITY_COLOR.Secret}` }} aria-label="Secret pet">
              <div className="grid w-10 shrink-0 place-items-center text-3xl" aria-hidden>{owned ? "🐉" : "❔"}</div>
              <div className="flex-1">
                <b className="text-cream">{owned ? SECRET_PET.name : "??? Secret Pet"}</b>
                <p className="text-sm text-latte">{owned ? SECRET_PET.blurb : "It can't be bought. Adopt every pet in the shop and it finds you."}</p>
                <p className="text-sm" style={{ color: PET_RARITY_COLOR.Secret }}>◆ Secret · {owned ? "unlocked" : `${got}/${PETS.length} adopted`}</p>
              </div>
            </div>
          );
        })()}
      </section>
      <section aria-label="Pet snacks">
        <h3 className="mb-1 font-pixel text-[0.6rem] text-amber">Pet snacks</h3>
        <p className="mb-1 text-sm text-latte">Toss one to your pet from the 🐾 menu for hearts and a little XP. Pets also earn XP when you win arcade rounds with them beside you, and just from keeping you company. They evolve at {XP_STAGE[1]} and {XP_STAGE[2]} XP.</p>
        <ul className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {SNACKS.map((s) => {
            const have = home.home?.snacks?.[s.id] ?? 0;
            return (
              <li key={s.id} className="flex min-w-0 flex-col gap-1 bg-espresso/70 p-2">
                <div className="flex items-center gap-2"><span className="text-2xl" aria-hidden>{s.emoji}</span><b className="min-w-0 truncate text-cream" title={s.name}>{s.name}</b></div>
                <p className="text-xs text-latte">{s.blurb}</p>
                <p className="text-sm text-amber">{s.price} 🫘 · +{s.xp} XP</p>
                <div className="mt-auto flex items-center gap-2">
                  <button className="px-btn !px-2 !py-0" disabled={busy || beans < s.price || have >= SNACK_MAX} onClick={() => void run(home.actions.buySnack(s.id, 1), `Bought a ${s.name}!`)}>Buy</button>
                  <span className="text-sm text-latte">carrying <b className="text-cream">{have}</b></span>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-label="Room wings">
        <h3 className="mb-1 font-pixel text-[0.6rem] text-amber">Room wings (9×9 additions)</h3>
        <div className="flex flex-wrap items-center gap-3 bg-espresso/70 p-3">
          <span className="text-3xl" aria-hidden>🏗️</span>
          <p className="min-w-48 flex-1 text-sm text-latte">Your room starts as 18×9. Add a 9×9 wing on any side: you choose where in Decorate mode ▸ Blueprint, and the shared wall opens into an archway. Everything you placed stays put. You have <b className="text-cream">{home.home?.wings.length ?? 0}</b> wing{(home.home?.wings.length ?? 0) === 1 ? "" : "s"} and <b className="text-cream">{home.home?.credits ?? 0}</b> ready to place (max {MAX_WINGS}).</p>
          {(() => { const n = (home.home?.wings.length ?? 0) + (home.home?.credits ?? 0); const full = n >= MAX_WINGS; const price = wingPrice(n); return <button className="px-btn !px-3 !py-0.5" disabled={busy || full || beans < price} onClick={() => void run(home.actions.buyWing(), "Wing bought! Place it from Decorate mode in your room.")}>{full ? "Max wings" : `Buy a wing · ${price.toLocaleString()} 🫘`}</button>; })()}
        </div>
      </section>
      <section aria-label="Outdoor scenery">
        <h3 className="mb-1 font-pixel text-[0.6rem] text-amber">Outdoor scenery (around your room and through your windows)</h3>
        <ul className="grid gap-2 sm:grid-cols-2">
          {SCENERIES.map((sc) => {
            const mine = sc.price === 0 || styles.includes(sc.id);
            return (
              <li key={sc.id} className="flex items-center gap-2 bg-espresso/70 p-2">
                <span className="flex-1"><b className="block text-sm text-cream">{sc.name}</b><span className="text-xs text-latte">{sc.blurb}</span></span>
                {mine ? <span className="text-sm text-mint">{sc.price === 0 ? "free" : "owned"}</span> : <button className="px-btn !px-2 !py-0" disabled={busy || beans < sc.price} onClick={() => void run(home.actions.buyStyle("scenery", sc.id), `Unlocked ${sc.name}.`)}>{sc.price} 🫘</button>}
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-label="Wall paint and wallpaper">
        <h3 className="mb-1 font-pixel text-[0.6rem] text-amber">Wall paint & wallpaper</h3>
        <ul className="grid gap-2 sm:grid-cols-3">
          {WALLS.map((w) => {
            const mine = w.price === 0 || styles.includes(w.id);
            return (
              <li key={w.id} className="flex items-center gap-2 bg-espresso/70 p-2">
                <span className="h-8 w-8 border-2 border-bark" style={{ background: w.color }} aria-hidden />
                <span className="flex-1 text-sm text-cream">{w.name}</span>
                {mine ? <span className="text-sm text-mint">{w.price === 0 ? "free" : "owned"}</span> : <button className="px-btn !px-2 !py-0" disabled={busy || beans < w.price} onClick={() => void run(home.actions.buyStyle("wall", w.id), `Unlocked ${w.name}.`)}>{w.price} 🫘</button>}
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-label="Flooring">
        <h3 className="mb-1 font-pixel text-[0.6rem] text-amber">Flooring</h3>
        <ul className="grid gap-2 sm:grid-cols-3">
          {FLOORS_STYLE.map((f) => {
            const mine = f.price === 0 || styles.includes(f.id);
            return (
              <li key={f.id} className="flex items-center gap-2 bg-espresso/70 p-2">
                <span className="h-8 w-8 border-2 border-bark" style={{ background: `linear-gradient(135deg, ${f.a} 50%, ${f.b} 50%)` }} aria-hidden />
                <span className="flex-1 text-sm text-cream">{f.name}</span>
                {mine ? <span className="text-sm text-mint">{f.price === 0 ? "free" : "owned"}</span> : <button className="px-btn !px-2 !py-0" disabled={busy || beans < f.price} onClick={() => void run(home.actions.buyStyle("floor", f.id), `Unlocked ${f.name}.`)}>{f.price} 🫘</button>}
              </li>
            );
          })}
        </ul>
      </section>
      <p className="min-h-7 text-xl" role="status">{msg && <span className={msg.good ? "text-mint" : "text-ember"}>{msg.text}</span>}</p>
    </div>
  );
}
