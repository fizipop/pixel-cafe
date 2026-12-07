"use client";
import type { MartItem } from "@/shared/mart";

/** Tiny pixel-art icons for every Pixel Mart item (inline SVG, crisp edges). */
export function MartIcon({ item, size = 40 }: { item: MartItem; size?: number }) {
  return (
    <svg width={size} height={Math.round(size * 1.2)} viewBox="0 0 20 24" shapeRendering="crispEdges" role="img" aria-label={item} style={{ imageRendering: "pixelated" }}>
      {ART[item]}
    </svg>
  );
}

const O = "#0a0716";
const ART: Record<MartItem, React.ReactNode> = {
  // Beast Mode: a black can with three neon-green claw marks
  beast: <><rect x="4" y="2" width="12" height="20" fill={O} /><rect x="5" y="3" width="10" height="18" fill="#161616" /><rect x="5" y="3" width="10" height="2" fill="#9fb0a0" /><rect x="7" y="6" width="2" height="12" fill="#6dff2a" /><rect x="10" y="6" width="2" height="14" fill="#6dff2a" /><rect x="13" y="6" width="1" height="10" fill="#6dff2a" /></>,
  // Popstar: a black can with a gold star
  popstar: <><rect x="4" y="2" width="12" height="20" fill={O} /><rect x="5" y="3" width="10" height="18" fill="#1a1408" /><rect x="5" y="3" width="10" height="2" fill="#d9c8a0" /><polygon points="10,7 11.4,10.5 15,10.6 12,12.8 13.2,16.4 10,14.2 6.8,16.4 8,12.8 5,10.6 8.6,10.5" fill="#f2c36b" /></>,
  // Slopeyes honey biscuit sandwich: a flaky golden biscuit with a glistening honey drizzle
  biscuit: <><rect x="2" y="7" width="16" height="12" fill={O} /><rect x="3" y="6" width="14" height="4" fill="#e8a33a" /><rect x="3" y="10" width="14" height="3" fill="#b0561a" /><rect x="3" y="13" width="14" height="5" fill="#f2c36b" /><rect x="5" y="7" width="3" height="1" fill="#fff0b0" /><rect x="11" y="8" width="4" height="1" fill="#fff0b0" /><rect x="6" y="15" width="1" height="3" fill="#ffd36b" /></>,
  // Turbo Takis: a purple and red bag with a flame
  takis: <><rect x="3" y="3" width="14" height="19" fill={O} /><rect x="4" y="4" width="12" height="17" fill="#7a2fb0" /><rect x="4" y="2" width="12" height="3" fill="#d9304a" /><rect x="4" y="19" width="12" height="2" fill="#d9304a" /><polygon points="10,8 13,13 12,17 8,17 7,13" fill="#ff8a3a" /><polygon points="10,11 11.5,14 10.5,16 8.8,16 8.5,14" fill="#ffe080" /></>,
  // Brainfreeze slushie: a cup of blue raz with a straw
  slushie: <><rect x="12" y="1" width="2" height="8" fill="#ff5fa8" /><rect x="4" y="6" width="12" height="3" fill="#bfe8ff" /><rect x="5" y="9" width="10" height="13" fill={O} /><rect x="6" y="9" width="8" height="12" fill="#2fa8ff" /><rect x="7" y="10" width="2" height="9" fill="#9fe0ff" /><rect x="6" y="14" width="8" height="1" fill="#1d7ad0" /></>,
  // Prime Cookies n Cream Shake: a tall cup of cream with dark cookie crumbles, a dome lid and a straw
  cookieshake: <><rect x="12" y="1" width="2" height="6" fill="#ff5fa8" /><rect x="3" y="5" width="14" height="3" fill="#f4ece0" /><rect x="4" y="8" width="12" height="14" fill={O} /><rect x="5" y="8" width="10" height="13" fill="#f6efe2" /><rect x="6" y="10" width="2" height="2" fill="#3a2418" /><rect x="10" y="12" width="3" height="2" fill="#3a2418" /><rect x="7" y="15" width="2" height="2" fill="#3a2418" /><rect x="11" y="17" width="2" height="2" fill="#3a2418" /><rect x="5" y="19" width="10" height="2" fill="#2fa8ff" /></>,
  // Choco-Munch glazed honey bun: a shiny wrapped pastry
  honeybun: <><rect x="1" y="8" width="18" height="10" fill={O} /><rect x="2" y="9" width="16" height="8" fill="#e0b060" /><rect x="2" y="9" width="16" height="3" fill="#ffe6a0" /><rect x="4" y="13" width="3" height="3" fill="#7a3f1a" /><rect x="9" y="12" width="3" height="3" fill="#7a3f1a" /><rect x="14" y="13" width="2" height="2" fill="#7a3f1a" /><rect x="1" y="9" width="2" height="8" fill="#d9304a" /><rect x="17" y="9" width="2" height="8" fill="#d9304a" /></>,
  scratch: <><rect x="1" y="5" width="18" height="14" fill={O} /><rect x="2" y="6" width="16" height="12" fill="#f2c36b" /><rect x="3" y="7" width="14" height="3" fill="#d9304a" /><rect x="3" y="11" width="4" height="3" fill="#c8cdd4" /><rect x="8" y="11" width="4" height="3" fill="#c8cdd4" /><rect x="13" y="11" width="4" height="3" fill="#c8cdd4" /><rect x="3" y="15" width="14" height="2" fill="#8a5a10" /></>,
  confetti: <><polygon points="4,21 10,7 16,21" fill="#d9304a" /><rect x="6" y="18" width="8" height="2" fill="#f2c36b" /><rect x="3" y="3" width="2" height="2" fill="#58e1ff" /><rect x="9" y="1" width="2" height="2" fill="#f2c36b" /><rect x="14" y="4" width="2" height="2" fill="#7fe0a9" /><rect x="6" y="5" width="2" height="2" fill="#c06bff" /><rect x="12" y="7" width="2" height="2" fill="#ff5fa8" /></>,
  airhorn: <><rect x="2" y="9" width="5" height="7" fill="#c8cdd4" /><polygon points="7,9 18,4 18,21 7,16" fill="#d9304a" /><rect x="7" y="9" width="3" height="7" fill="#8a1a2a" /><rect x="3" y="16" width="3" height="5" fill={O} /></>,
  snowball: <><rect x="5" y="7" width="10" height="10" fill={O} /><rect x="4" y="9" width="12" height="6" fill={O} /><rect x="6" y="8" width="8" height="8" fill="#f4faff" /><rect x="5" y="10" width="10" height="4" fill="#f4faff" /><rect x="7" y="9" width="3" height="2" fill="#ffffff" /><rect x="11" y="13" width="3" height="2" fill="#bcd4f0" /></>,
  bag: <><rect x="3" y="5" width="14" height="17" fill={O} /><rect x="4" y="6" width="12" height="15" fill="#b08a5a" /><rect x="4" y="4" width="12" height="3" fill="#8a6a3e" /><rect x="5" y="7" width="2" height="13" fill="#c8a070" /><rect x="9" y="9" width="3" height="2" fill="#2a1a11" /><rect x="11" y="11" width="2" height="2" fill="#2a1a11" /><rect x="9" y="13" width="2" height="2" fill="#2a1a11" /><rect x="9" y="16" width="2" height="2" fill="#2a1a11" /></>,
};
