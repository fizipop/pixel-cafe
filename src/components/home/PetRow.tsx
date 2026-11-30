"use client";
import type { ReactNode } from "react";
import type { HomeStore } from "@/net/home";
import type { SfxName } from "@/lib/sfx";
import { PET_RARITY_COLOR, SNACKS, STAGE_COLOR, STAGE_STARS, STAGE_TITLE, levelOf, stageOf, stageProgress, type PetDef } from "@/shared/pets";

/**
 * One pet in a menu: its name (cut with an ellipsis if long, the full name on hover), its evolution stage and level, an XP bar,
 * the snacks you can toss it, and whatever action buttons the menu wants (children). Everything stays inside its container.
 */
export default function PetRow({ home, pet, flash, sfx, active, children }: { home: HomeStore; pet: PetDef; flash: (t: string, ms?: number) => void; sfx: (n: SfxName) => void; active?: boolean; children?: ReactNode }) {
  const h = home.home;
  const xp = h?.petXp?.[pet.id] ?? 0, stage = stageOf(xp), prog = stageProgress(xp);
  const snacks = SNACKS.filter((s) => (h?.snacks?.[s.id] ?? 0) > 0);
  const feed = async (id: string) => {
    const r = await home.actions.feed(pet.id, id);
    if (!r.ok) { flash(r.reason); sfx("lose"); return; }
    sfx("bonus"); home.react(pet.id, "yum");
    flash(`${pet.name} loved it! +${r.xp.gain} XP`);
  };
  return (
    <div className={`min-w-0 space-y-1 px-2 py-1 ${active ? "bg-amber/20 outline outline-2 outline-amber" : "bg-espresso/70"}`} data-testid={`pet-row-${pet.id}`}>
      <div className="flex min-w-0 items-center gap-1" title={`${pet.name} · ${STAGE_TITLE[stage]} (stage ${stage})`}>
        <span className="shrink-0" style={{ color: PET_RARITY_COLOR[pet.rarity] }} aria-hidden>◆</span>
        <span className="min-w-0 flex-1 truncate text-cream">{pet.name}</span>
        <span className="shrink-0 text-sm" style={{ color: STAGE_COLOR[stage] }} aria-label={`Stage ${stage}`}>{STAGE_STARS[stage]}</span>
      </div>
      <div className="flex min-w-0 items-center gap-2 text-xs text-latte">
        <span className="shrink-0">Lv {levelOf(xp)}</span>
        <div className="h-2 min-w-0 flex-1 border border-bark bg-espresso" role="progressbar" aria-label="XP to the next stage" aria-valuenow={prog ? prog.have : 1} aria-valuemax={prog ? prog.need : 1}>
          <div className="h-full" style={{ width: `${prog ? Math.round((prog.have / prog.need) * 100) : 100}%`, background: STAGE_COLOR[stage] }} />
        </div>
        <span className="shrink-0">{prog ? `${prog.have}/${prog.need}` : "MAX"}</span>
      </div>
      {snacks.length > 0 && (
        <div className="flex flex-wrap gap-1" aria-label="Feed snacks">
          {snacks.map((s) => <button key={s.id} className="px-btn secondary !px-1.5 !py-0 text-sm" title={`Toss a ${s.name} (+${s.xp} XP)`} onClick={() => void feed(s.id)}>{s.emoji}×{h?.snacks?.[s.id]}</button>)}
        </div>
      )}
      {children}
    </div>
  );
}
