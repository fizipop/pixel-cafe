"use client";
import { useState } from "react";
import { QUERY_MAX, QUICK_SEARCHES, googleUrl, searchKnowledge } from "@/lib/phoneApps";

const LOGO = [["G", "#4285f4"], ["o", "#ea4335"], ["o", "#fbbc05"], ["g", "#4285f4"], ["l", "#34a853"], ["e", "#ea4335"]] as const;
/** The classic colourful wordmark in pixel letters. */
export function GoogleLogo({ size = "text-3xl" }: { size?: string }) {
  return <span className={`font-pixel ${size} tracking-wide`} aria-label="Google">{LOGO.map(([ch, c], i) => <span key={i} style={{ color: c, textShadow: "2px 2px 0 #05030c" }}>{ch}</span>)}</span>;
}

/**
 * The phone's Google. google.com refuses to load inside a frame, so there is no embedded page to break: instant Pixel Cafe answers appear
 * right here (no network), and "Open on Google" launches the real search in a new tab.
 */
export default function GoogleApp() {
  const [text, setText] = useState("");
  const [asked, setAsked] = useState("");
  const results = searchKnowledge(asked);
  const ask = (q: string) => { setText(q); setAsked(q.trim()); };
  return (
    <div className="flex h-full flex-col bg-white text-[#202124]" data-testid="google-app">
      <div className="flex flex-col items-center gap-2 border-b-2 border-[#05030c] bg-[#f8f9fa] px-3 pb-3 pt-3">
        <GoogleLogo />
        <form className="flex w-full gap-1" role="search" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
          <input className="min-w-0 flex-1 border-2 border-[#202124] bg-white px-2 py-1 text-lg text-[#202124] outline-none focus:border-[#4285f4]" value={text} maxLength={QUERY_MAX} onChange={(e) => setText(e.target.value)} placeholder="Search Pixel Cafe…" aria-label="Search" data-testid="google-input" />
          <button className="border-2 border-[#202124] bg-[#4285f4] px-3 text-lg text-white" aria-label="Search" data-testid="google-go">🔍</button>
        </form>
        <div className="flex flex-wrap justify-center gap-1" aria-label="Quick searches">
          {QUICK_SEARCHES.map((q) => <button key={q} className="border-2 border-[#202124] bg-white px-2 py-0.5 text-base hover:bg-[#fbbc05]" onClick={() => ask(q)}>{q}</button>)}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3" data-testid="google-results">
        {!asked && <p className="text-center text-base text-[#5f6368]">Pick a quick search or type a question. Answers about Pixel Cafe show up instantly.</p>}
        {asked && results.length === 0 && <p className="text-center text-base text-[#5f6368]" data-testid="google-none">No instant answer for “{asked}”. Try the real Google below.</p>}
        {results.slice(0, 4).map((c) => (
          <article key={c.id} className="mb-3 border-2 border-[#202124] bg-[#f8f9fa] p-2 shadow-[3px_3px_0_#202124]" data-testid="google-card">
            <h3 className="text-xl leading-tight"><span aria-hidden>{c.icon}</span> {c.title}</h3>
            <ul className="mt-1 list-disc pl-5 text-base leading-tight">{c.lines.map((l, i) => <li key={i} className="mb-0.5">{l}</li>)}</ul>
          </article>
        ))}
        {asked && (
          <a className="mt-1 block border-2 border-[#202124] bg-[#34a853] px-3 py-1 text-center text-lg text-white" href={googleUrl(asked)} target="_blank" rel="noopener noreferrer" data-testid="google-open">Open on Google ↗</a>
        )}
        {!asked && <a className="mt-3 block text-center text-base text-[#1a73e8] underline" href={googleUrl("")} target="_blank" rel="noopener noreferrer">Open Google ↗</a>}
        <p className="mt-3 text-center text-xs text-[#5f6368]">“Open on Google” leaves the game in a new tab. Don’t share personal details there.</p>
      </div>
    </div>
  );
}
