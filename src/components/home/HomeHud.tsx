"use client";
import { guides } from "@/lib/guides";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { NetClient } from "@/net/client";
import type { SfxName } from "@/lib/sfx";
import { MAX_PETS_OUT, PETS, PET_BY_ID, SECRET_PET } from "@/shared/pets";
import PetRow from "./PetRow";
import { DECOR, DECOR_BY_ID, FLOORS_STYLE, MAX_GUESTS, MAX_WINGS, SCENERIES, WALLS, emptyHome, flipOf, tierOf, unplaced, wingPrice, wingSpots } from "@/shared/decor";

const TIER_COLOR = { Starter: "text-mint", Mid: "text-[#58e1ff]", Premium: "text-[#c06bff]", Exotic: "text-[#ffd23a]" } as const;

/** The home HUD: an incoming invite prompt, the Secret Pet banner, and (inside a room) the guest list, invite panel and the decorator. */
export default function HomeHud({ net, flash, sfx }: { net: NetClient; flash: (t: string, ms?: number) => void; sfx: (n: SfxName) => void }) {
  const home = net.home;
  useSyncExternalStore(home.subscribe, home.getVersion, () => 0);
  const [now, setNow] = useState(0);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 500); queueMicrotask(() => setNow(Date.now())); return () => window.clearInterval(t); }, []);
  useEffect(() => { if (home.ended) { flash(home.ended, 5000); home.clearEnded(); } });
  const room = home.room;
  const invite = home.invite && home.invite.until > now ? home.invite : null;

  const accept = async () => {
    if (!invite) return;
    const from = invite.from; home.dismissInvite();
    const r = await home.actions.enter(from);
    if (!r.ok) flash(r.reason ?? "Can't go in.");
  };
  return (
    <>
      {invite && (
        <div className="px-panel absolute left-1/2 top-28 z-20 flex -translate-x-1/2 items-center gap-3 px-4 py-2" role="alertdialog" aria-label="Room invite">
          <span className="text-xl text-cream">🏠 <b>{invite.name}</b> invited you to their room</span>
          <button className="px-btn !py-1" onClick={() => void accept()}>Accept</button>
          <button className="px-btn secondary !py-1" onClick={() => home.dismissInvite()}>Decline</button>
          <span className="text-sm text-latte">{Math.max(0, Math.ceil((invite.until - now) / 1000))}s</span>
        </div>
      )}
      {home.celebration && <SecretBanner title={home.celebration.title} text={home.celebration.text} onDone={() => home.clearCelebration()} />}
      {room && <RoomPanel net={net} flash={flash} sfx={sfx} />}
    </>
  );
}

/**
 * The My Room button and the pet menu. They live INSIDE the left column of the HUD (under the profile panel, in normal flow), so they
 * can never sit on top of the Cafe Bean readout, however tall the profile panel gets.
 */
export function HomeButtons({ net, flash, sfx }: { net: NetClient; flash: (t: string, ms?: number) => void; sfx: (n: SfxName) => void }) {
  const home = net.home;
  useSyncExternalStore(home.subscribe, home.getVersion, () => 0);
  const room = home.room;
  const toggle = async () => {
    const r = room ? await home.actions.leave() : await home.actions.enter();
    if (!r.ok) { flash(r.reason ?? "Can't do that."); sfx("lose"); } else sfx("interact");
  };
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="home-buttons" data-guide="myroom">
      <button className="px-btn w-full min-w-0 !py-1" onClick={() => void toggle()} aria-label={room ? "Leave your room" : "Go to My Room"}>{room ? "🚪 Leave room" : "🏠 My Room"}</button>
      <CompanionPicker net={net} flash={flash} sfx={sfx} />
    </div>
  );
}

/** The big banner when the Secret Pet unlocks. */
function SecretBanner({ title, text, onDone }: { title: string; text: string; onDone: () => void }) {
  useEffect(() => { const t = window.setTimeout(onDone, 7000); return () => window.clearTimeout(t); }, [onDone]);
  return (
    <div className="secret-banner absolute inset-x-0 top-16 z-30 border-y-4 border-[#ff5fe0] px-4 py-3 text-center shadow-[0_0_40px_#ff5fe0aa]" role="status" aria-live="polite" data-testid="secret-banner">
      <p className="font-pixel text-xs text-[#ffd23a] sm:text-sm">★ {title} ★</p>
      <p className="text-xl text-cream">{text}</p>
      <button className="px-btn secondary mt-1 !py-0" onClick={onDone}>Hooray</button>
    </div>
  );
}

/** Pick the pet that walks around the cafe with you (anywhere, not only at home). */
function CompanionPicker({ net, flash, sfx }: { net: NetClient; flash: (t: string, ms?: number) => void; sfx: (n: SfxName) => void }) {
  const home = net.home;
  const [open, setOpen] = useState(false);
  const mine = PETS.concat([SECRET_PET]).filter((p) => home.home?.pets?.includes(p.id));
  if (mine.length === 0 && !open) return null;
  const companion = home.home?.companion ?? null;
  const pick = async (id: string | null) => { const r = await home.actions.setCompanion(id); if (!r.ok) { flash(r.reason ?? "Can't do that."); sfx("lose"); } else { sfx("interact"); flash(id ? `${PET_BY_ID.get(id)?.name} is coming with you!` : "Your pet went home."); } };
  const current = companion ? PET_BY_ID.get(companion) : undefined;
  return (
    <div className="min-w-0">
      <button className="px-btn secondary flex w-full min-w-0 items-center gap-1 !py-1 text-left" aria-expanded={open} onClick={() => setOpen(!open)} title={current ? current.name : "Choose a pet to walk with you"}>
        <span aria-hidden>🐾</span><span className="min-w-0 flex-1 truncate">{current ? current.name : "Pet"}</span><span aria-hidden className="shrink-0 text-sm">{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div className="px-panel mt-1 max-h-[45vh] min-w-0 space-y-1 overflow-y-auto overflow-x-hidden p-2" role="dialog" aria-label="Companion pet">
          <p className="break-words text-sm text-latte">Bring a pet along: it follows you around the cafe, the arcade, the bowling alley and everywhere else.</p>
          {mine.map((p) => (
            <PetRow key={p.id} home={home} pet={p} flash={flash} sfx={sfx} active={companion === p.id}>
              <button className="px-btn secondary w-full min-w-0 !px-1 !py-0 text-sm" onClick={() => void pick(companion === p.id ? null : p.id)}>{companion === p.id ? "Send home" : "Bring along"}</button>
            </PetRow>
          ))}
        </div>
      )}
    </div>
  );
}

function RoomPanel({ net, flash, sfx }: { net: NetClient; flash: (t: string, ms?: number) => void; sfx: (n: SfxName) => void }) {
  const home = net.home, room = home.room!, dec = home.decorate;
  useEffect(() => { if (room.mine) guides.request("myroom"); }, [room.mine]);
  const [who, setWho] = useState<{ id: string; name: string; here: boolean }[] | null>(null);
  const [tab, setTab] = useState<"guests" | "invite" | "decor">(room.mine ? "decor" : "guests");
  const [dtab, setDtab] = useState<"inventory" | "surfaces" | "walls" | "scenery" | "pets">("inventory");
  const [q, setQ] = useState("");
  const h = home.home;
  const say = (r: { ok: boolean; reason?: string }, ok?: string) => { if (!r.ok) { flash(r.reason ?? "Can't do that."); sfx("lose"); } else if (ok) flash(ok); };
  const refreshWho = async () => { const r = await home.actions.who(); if (r.ok) setWho(r.players); };
  useEffect(() => { // the invite list stays fresh on its own: people come and go while you are decorating
    if (tab !== "invite") return;
    queueMicrotask(() => void refreshWho());
    const t = window.setInterval(() => void refreshWho(), 10_000);
    return () => window.clearInterval(t);
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void home.actions.refresh(); }, [home]);

  const inv = h ? DECOR.filter((d) => unplaced({ ...emptyHome(), owned: h.owned, placed: room.placed }, d.id) > 0) : [];
  const sel = dec.sel ? room.placed.find((p) => p.uid === dec.sel) : undefined;
  const selDef = sel ? DECOR_BY_ID.get(sel.id) : undefined;
  const ownedWalls = WALLS.filter((w) => w.price === 0 || h?.styles.includes(w.id)), ownedFloors = FLOORS_STYLE.filter((f) => f.price === 0 || h?.styles.includes(f.id)), ownedScenery = SCENERIES.filter((s) => s.price === 0 || h?.styles.includes(s.id));
  const flipBy = (bit: 1 | 2) => { if (dec.hold) home.setDecorate({ flip: (dec.flip ^ bit) as 0 | 1 | 2 | 3 }); else if (sel) void home.actions.move(sel.uid, sel.x, sel.y, (flipOf(sel) ^ bit) as 0 | 1 | 2 | 3, sel.wr).then((r) => say(r)); };
  const spots = wingSpots(room.wings), credits = h?.credits ?? 0, nextPrice = credits > 0 ? 0 : wingPrice(room.wings.length), chosen = dec.spot ? spots.find((s) => s.cx === dec.spot!.cx && s.cy === dec.spot!.cy) : undefined;

  return (
    <aside className="px-panel absolute right-3 top-24 z-10 flex max-h-[calc(100dvh-8rem)] max-lg:top-[7rem] max-lg:max-h-[calc(100dvh-8.5rem)] w-72 max-w-[calc(100vw-1.5rem)] flex-col gap-2 overflow-y-auto overflow-x-hidden p-3" aria-label="Room controls" data-guide="room-panel">
      <h2 className="font-pixel text-[0.6rem] text-amber">🏠 {room.mine ? "Your room" : `${room.ownerName}'s room`}</h2>
      <div className="flex flex-wrap gap-1" role="tablist">
        <button role="tab" aria-selected={tab === "guests"} className={`px-btn !px-2 !py-0 ${tab === "guests" ? "active" : "secondary"}`} onClick={() => setTab("guests")}>Guests ({room.guests.length}/{MAX_GUESTS})</button>
        {room.mine && <button role="tab" aria-selected={tab === "invite"} className={`px-btn !px-2 !py-0 ${tab === "invite" ? "active" : "secondary"}`} onClick={() => setTab("invite")}>Invite</button>}
        {room.mine && <button role="tab" aria-selected={tab === "decor"} className={`px-btn !px-2 !py-0 ${tab === "decor" ? "active" : "secondary"}`} onClick={() => setTab("decor")}>Decorate</button>}
      </div>

      {tab === "guests" && (
        <div>
          <p className="text-sm text-latte">{room.mine ? "Only you and the friends you invite can be here." : "You were invited. Make yourself at home: sit, change the channel, shoot some hoops."}</p>
          <ul className="my-1 space-y-1" aria-label="Guests">
            {room.guests.length === 0 && <li className="text-latte">{room.mine ? <>No guests yet. <button className="text-amber underline" onClick={() => setTab("invite")}>Invite a friend</button></> : "Nobody else is here yet."}</li>}
            {room.guests.map((g) => (
              <li key={g.id} className="flex items-center justify-between bg-espresso/70 px-2 py-0.5 text-cream">{g.name}
                {room.mine && <button className="px-btn secondary !px-2 !py-0" onClick={() => void home.actions.kick(g.id).then((r) => say(r, `${g.name} was asked to leave.`))}>Kick</button>}</li>
            ))}
          </ul>
          {room.mine && <button className="px-btn secondary w-full !py-1" onClick={() => void home.actions.close().then((r) => say(r, "Room closed: everyone else was sent out and invites cancelled."))}>Close room (kick everyone)</button>}
        </div>
      )}

      {tab === "invite" && room.mine && (
        <div>
          <p className="text-sm text-latte">Invite someone online. They get a prompt and have 2 minutes to accept. Nobody else can come in. The list refreshes by itself.</p>
          {room.invited.length > 0 && <p className="text-sm text-mint" data-testid="pending-invites">Waiting on: {room.invited.map((i) => i.name).join(", ")}</p>}
          <ul className="my-1 max-h-40 space-y-1 overflow-y-auto" aria-label="Online players">
            {who === null && <li className="text-latte">Looking for friends…</li>}
            {who?.length === 0 && <li className="text-latte">Nobody else is online.</li>}
            {who?.map((p) => {
              const invited = room.invited.some((i) => i.id === p.id);
              return (
                <li key={p.id} className="flex items-center justify-between bg-espresso/70 px-2 py-0.5 text-cream">{p.name}
                  {p.here ? <span className="text-sm text-mint">here</span>
                    : <button className="px-btn !px-2 !py-0" disabled={invited} onClick={() => void home.actions.invite(p.id).then((r) => { say(r, `Invited ${p.name}.`); void refreshWho(); })}>{invited ? "Invited" : "Invite"}</button>}
                </li>
              );
            })}
          </ul>
          <button className="px-btn secondary !py-0" onClick={() => void refreshWho()}>Refresh</button>
        </div>
      )}

      {tab === "decor" && room.mine && (
        <div className="space-y-2">
          <button data-guide="room-decorate" className={`px-btn w-full !py-1 ${dec.on ? "active" : ""}`} aria-pressed={dec.on} onClick={() => home.setDecorate({ on: !dec.on, hold: null, sel: null, blueprint: false, spot: null })}>{dec.on ? "✔ Decorate mode ON" : "Decorate mode"}</button>
          {dec.on ? (
            <>
              <p className="text-sm text-latte">Pick an item, then click the room to place it (green = OK, red = blocked). Click a placed item to select it, then Flip or Remove it (or drag to move). H flips it left-right, V top-bottom, Delete removes it to your storage.</p>
              <div className="flex gap-1" role="toolbar" aria-label="Flip">
                <button className="px-btn secondary flex-1 !px-1 !py-0 text-sm" disabled={!dec.hold && !sel} title="Flip horizontal (H)" aria-label="Flip horizontal" onClick={() => flipBy(1)}>↔ Flip H <kbd>H</kbd></button>
                <button className="px-btn secondary flex-1 !px-1 !py-0 text-sm" disabled={(!dec.hold && !sel) || selDef?.kind === "wall" || selDef?.kind === "top" || (!!dec.hold && (DECOR_BY_ID.get(dec.hold)?.kind === "wall" || DECOR_BY_ID.get(dec.hold)?.kind === "top"))} title="Flip vertical (V)" aria-label="Flip vertical" onClick={() => flipBy(2)}>↕ Flip V <kbd>V</kbd></button>
              </div>
              {dec.hold && <p className="text-cream">Placing <b>{DECOR_BY_ID.get(dec.hold)?.name}</b> <button className="px-btn secondary !px-2 !py-0" onClick={() => home.setDecorate({ hold: null })}>Cancel</button></p>}
              {sel && selDef && (
                <div className="bg-bark p-2">
                  <p className="text-cream">Selected: <b>{selDef.name}</b></p>
                  <div className="mt-1 flex gap-1">
                    <button className="px-btn secondary !px-2 !py-0" onClick={() => flipBy(1)}>↔ Flip</button>
                    <button className="px-btn danger !px-2 !py-0" onClick={() => { home.setDecorate({ sel: null }); void home.actions.stow(sel.uid).then((r) => say(r)); }}>🗑 Remove</button>
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-1" role="tablist" aria-label="Decorate sections">
                {([["inventory", "Inventory"], ["surfaces", "Surfaces"], ["walls", "Walls & Floors"], ["scenery", "Room & Scenery"], ["pets", "Pets"]] as const).map(([k, label]) => (
                  <button key={k} role="tab" aria-selected={dtab === k} className={`px-btn flex-1 !px-1 !py-0 text-sm ${dtab === k ? "active" : "secondary"}`} onClick={() => setDtab(k)}>{label}</button>
                ))}
              </div>
              {(dtab === "inventory" || dtab === "surfaces") && (() => {
                const needle = q.trim().toLowerCase();
                const list = inv.filter((d) => (dtab === "surfaces" ? d.surface || d.kind === "top" : true) && (!needle || d.name.toLowerCase().includes(needle) || d.cat.toLowerCase().includes(needle)));
                return (
                  <div className="space-y-1">
                    <input className="px-input w-full !py-0.5" type="search" placeholder="Search items…" aria-label="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
                    {dtab === "surfaces" && <p className="text-xs text-latte">Desks, tables and stands hold the small things: drop a console, lamp or trophy near one and it snaps flat onto the top, then moves and turns with it.</p>}
                    <ul className="max-h-48 space-y-1 overflow-y-auto" aria-label={dtab === "surfaces" ? "Surfaces and tabletop items" : "Inventory"}>
                      {list.length === 0 && <li className="text-latte">{inv.length === 0 ? "Nothing in storage. Buy decor at Yes Frills & Beyond (Floor 4)." : "Nothing matches."}</li>}
                      {list.map((d) => {
                        const tier = tierOf(d.price);
                        return (
                          <li key={d.id}><button className={`flex w-full items-center justify-between gap-2 px-2 py-0.5 text-left ${dec.hold === d.id ? "bg-amber text-espresso" : "bg-espresso/70 text-cream hover:bg-bark"}`} onClick={() => home.setDecorate({ hold: dec.hold === d.id ? null : d.id, sel: null, flip: 0, blueprint: false })}>
                            <span className="truncate">{d.name}</span>
                            <span className="flex shrink-0 items-center gap-1"><span className={`text-[0.65rem] ${TIER_COLOR[tier]}`} title={`${tier} rarity`}>◆ {tier}</span><span>×{unplaced({ ...emptyHome(), owned: h!.owned, placed: room.placed }, d.id)}</span></span></button></li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })()}
              {dtab === "pets" && (
                <div className="space-y-1">
                  <p className="text-xs text-latte">Let your pets out into the room ({room.pets.length}/{MAX_PETS_OUT}). Click one to pat it.</p>
                  <ul className="max-h-64 space-y-1 overflow-y-auto overflow-x-hidden" aria-label="Your pets">
                    {(h?.pets ?? []).length === 0 && <li className="text-latte">No pets yet. Adopt one at Yes Frills &amp; Beyond (Floor 4).</li>}
                    {PETS.concat([SECRET_PET]).filter((p) => h?.pets?.includes(p.id)).map((p) => {
                      const out = room.pets.includes(p.id);
                      return (
                        <li key={p.id} className="min-w-0">
                          <PetRow home={home} pet={p} flash={flash} sfx={sfx} active={out}>
                            <button className={`px-btn w-full min-w-0 !px-2 !py-0 ${out ? "secondary" : ""}`} onClick={() => void home.actions.setPet(p.id, !out).then((r) => say(r))}>{out ? "Put away" : "Let out"}</button>
                          </PetRow>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              {dtab === "walls" && (
                <div className="space-y-1">
                  <h3 className="font-pixel text-[0.55rem] text-amber">Wall</h3>
                  <div className="flex flex-wrap gap-1" aria-label="Wall paint">{ownedWalls.map((w) => <button key={w.id} title={w.name} aria-label={w.name} aria-pressed={room.wall === w.id} className={`h-7 w-7 border-2 ${room.wall === w.id ? "border-amber" : "border-bark"}`} style={{ background: w.color }} onClick={() => void home.actions.setStyle({ wall: w.id }).then((r) => say(r))} />)}</div>
                  <h3 className="font-pixel text-[0.55rem] text-amber">Floor</h3>
                  <div className="flex flex-wrap gap-1" aria-label="Flooring">{ownedFloors.map((f) => <button key={f.id} title={f.name} aria-label={f.name} aria-pressed={room.floor === f.id} className={`h-7 w-7 border-2 ${room.floor === f.id ? "border-amber" : "border-bark"}`} style={{ background: `linear-gradient(135deg, ${f.a} 50%, ${f.b} 50%)` }} onClick={() => void home.actions.setStyle({ floor: f.id }).then((r) => say(r))} />)}</div>
                  <p className="text-xs text-latte">More paint and flooring at Yes Frills &amp; Beyond.</p>
                </div>
              )}
              {dtab === "scenery" && (
                <div className="space-y-2">
                  <label className="block text-sm text-latte">Scenery
                    <select className="px-input ml-2 !w-auto !py-0" value={room.scenery} onChange={(e) => void home.actions.setStyle({ scenery: e.target.value }).then((r) => say(r))}>{ownedScenery.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
                  <p className="text-xs text-latte">Shows through any real window in your room.</p>
                <div className="bg-bark p-2">
                  <button className={`px-btn w-full !py-0.5 ${dec.blueprint ? "active" : "secondary"}`} aria-pressed={dec.blueprint} onClick={() => home.setDecorate({ blueprint: !dec.blueprint, spot: null, hold: null })}>{dec.blueprint ? "✔ Blueprint view" : "Blueprint: add a 9×9 wing"}</button>
                  <p className="mt-1 text-xs text-latte">{room.wings.length}/{MAX_WINGS} wings{credits > 0 ? ` · ${credits} ready to place` : ""}.</p>
                  {dec.blueprint && (
                    <div className="mt-1 space-y-1">
                      <p className="text-sm text-latte">Click a gold square in the room, or pick a side:</p>
                      <ul className="max-h-28 space-y-1 overflow-y-auto" aria-label="Wing spots">
                        {spots.length === 0 && <li className="text-latte">No more room to grow.</li>}
                        {spots.map((sp) => <li key={`${sp.cx},${sp.cy}`}><button className={`w-full px-2 py-0.5 text-left ${chosen === sp ? "bg-amber text-espresso" : "bg-espresso/70 text-cream hover:bg-bark"}`} onClick={() => home.setDecorate({ spot: { cx: sp.cx, cy: sp.cy } })}>{sp.side[0].toUpperCase() + sp.side.slice(1)} of the {sp.from[0] === 0 && sp.from[1] === 0 ? "left" : sp.from[0] === 1 && sp.from[1] === 0 ? "right" : "existing"} room</button></li>)}
                      </ul>
                      <button className="px-btn w-full !py-0.5" disabled={!chosen} onClick={() => { const sp = chosen!; void home.actions.expand(sp.cx, sp.cy).then((r) => { say(r, "New wing built!"); if (r.ok) { sfx("register"); home.setDecorate({ spot: null }); } }); }}>{chosen ? (nextPrice > 0 ? `Build wing · ${nextPrice.toLocaleString()} 🫘` : "Build wing (use your credit)") : "Pick a spot first"}</button>
                    </div>
                  )}
                </div>
                </div>
              )}
            </>
          ) : <p className="text-sm text-latte">Turn on Decorate mode to place, move, turn and store your Yes Frills &amp; Beyond items. Walk up to a TV, lamp, hoop or fridge and press E to use it.</p>}
        </div>
      )}
    </aside>
  );
}
