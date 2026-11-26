// The Pixel Sports World: four fictional leagues (basketball, soccer, gridiron football, hockey) with original clubs and
// full rosters. Every name here is made up. Rosters are generated deterministically from each club's id, so the server,
// the browser and the tests all agree on exactly the same players without shipping a giant table.
import { mulberry32 } from "./arcade.ts";

export type Sport = "basketball" | "soccer" | "football" | "hockey";
export const SPORTS: Sport[] = ["basketball", "soccer", "football", "hockey"];
export const SPORT_LABEL: Record<Sport, string> = { basketball: "Basketball", soccer: "Soccer", football: "Football", hockey: "Hockey" };
export const SPORT_ICON: Record<Sport, string> = { basketball: "🏀", soccer: "⚽", football: "🏈", hockey: "🏒" };

export type Player = {
  id: string; // `${teamId}-${num}`
  name: string;
  num: number;
  pos: string;
  rating: number; // 60..97
  star: boolean; // the club's marquee player
};

export type Team = {
  id: string;
  city: string;
  name: string;
  short: string; // 3 letters, for the scoreboard
  kit: string; // primary colour
  trim: string; // secondary colour
  off: number; // attack rating 70..92
  def: number; // defence rating 70..92
  roster: Player[];
};

export type League = { sport: Sport; name: string; short: string; teams: Team[] };

type TeamSeed = Omit<Team, "roster">;

const FIRST = [
  "Marcus", "Jalen", "Tobias", "Dario", "Kenji", "Rafael", "Elias", "Malik", "Soren", "Andre", "Mateo", "Callum", "Desmond", "Idris",
  "Luka", "Nico", "Omar", "Quentin", "Ronan", "Silas", "Theo", "Vance", "Wesley", "Xavier", "Yusuf", "Zane", "Adrian", "Bastian",
  "Cyrus", "Dominic", "Emeka", "Felix", "Gideon", "Hugo", "Ivan", "Jonah", "Kai", "Leon", "Milo", "Nate", "Otis", "Pablo", "Reid",
  "Santi", "Tariq", "Ulises", "Viktor", "Wade", "Yannick", "Bruno", "Caleb", "Darnell", "Enzo", "Finn", "Gavin", "Hassan", "Isaac",
  "Jace", "Kofi", "Lorenzo", "Mason", "Niall", "Orlando", "Pierce", "Rocco", "Stellan", "Tyrese", "Anders", "Bram", "Cormac",
  "Dmitri", "Elio", "Florian", "Grady", "Henrik", "Ilan", "Joaquin", "Kwame", "Lars", "Marlon", "Rhys", "Tomas", "Ezra", "Dante",
];
const PRE = ["Ash", "Black", "Brook", "Cold", "Dun", "East", "Fair", "Gold", "Hart", "Hollow", "Iron", "Kings", "Lock", "Marsh", "North", "Oak", "Pem", "Raven", "Stone", "Thorn", "Under", "Wind", "West", "Whit", "Elder", "Fen", "Gray", "High", "Moor", "Red"];
const SUF = ["wood", "well", "ford", "ley", "ton", "by", "ridge", "more", "worth", "field", "combe", "grove", "stead", "brook", "hall", "wick", "shaw", "croft", "dale", "mere"];
const WORLD = [
  "Okonkwo", "Oyelaran", "Achterberg", "Eskildsen", "Zelenko", "Kowalczyk", "Castellano", "Quintero", "Valcourt", "Marchetti",
  "Nakashima", "Petrakis", "Ostrowski", "Haddad", "Mensah", "Baptiste", "Delacroix", "Montero", "Sandoval", "Takeda", "Rasmussen",
  "Varga", "Lindahl", "Brennan", "Kavanagh", "Moreau", "Faure", "Abiodun", "Okoro", "Halvorsen", "Iversen", "Jardine", "Calloway",
  "Pemberton", "Abernathy", "Merriweather", "Ingersoll", "Fairbanks", "Barrowman", "Easterling", "Gallardo", "Esposito-Vale",
];

/** The positions each sport fields, in roster order (the first ones are the starters). */
export const POSITIONS: Record<Sport, string[]> = {
  basketball: ["PG", "SG", "SF", "PF", "C", "G", "F", "C"],
  soccer: ["GK", "LB", "CB", "CB", "RB", "CM", "CM", "AM", "LW", "ST", "RW"],
  football: ["QB", "RB", "WR", "WR", "TE", "K", "LB", "CB", "S", "DE", "DT"],
  hockey: ["C", "LW", "RW", "C", "LW", "RW", "D", "D", "D", "G"],
};

const LEAGUE_SEEDS: Record<Sport, { name: string; short: string; teams: TeamSeed[] }> = {
  basketball: {
    name: "Continental Basketball League", short: "CBL",
    teams: [
      { id: "met", city: "Metro", name: "Knights", short: "MET", kit: "#3a5bd9", trim: "#f2c36b", off: 88, def: 82 },
      { id: "bay", city: "Bayview", name: "Titans", short: "BAY", kit: "#0f8a7a", trim: "#f6f1e6", off: 84, def: 86 },
      { id: "irw", city: "Ironwood", name: "Wolves", short: "IRW", kit: "#6a6a7a", trim: "#d9304a", off: 81, def: 84 },
      { id: "hbr", city: "Harbor City", name: "Hawks", short: "HBR", kit: "#d9304a", trim: "#1a1a22", off: 86, def: 79 },
      { id: "dsv", city: "Desert Springs", name: "Vipers", short: "DSV", kit: "#e8a33a", trim: "#3a2a5a", off: 79, def: 80 },
      { id: "lks", city: "Lakeshore", name: "Storm", short: "LKS", kit: "#58a6e0", trim: "#0a2a4a", off: 83, def: 81 },
    ],
  },
  soccer: {
    name: "Premier Union League", short: "PUL",
    teams: [
      { id: "red", city: "Redline", name: "FC", short: "RFC", kit: "#d9304a", trim: "#fff6e0", off: 87, def: 83 },
      { id: "nsu", city: "Northstar", name: "United", short: "NSU", kit: "#1a3a8a", trim: "#f2c36b", off: 85, def: 86 },
      { id: "ksa", city: "Kingsport", name: "Athletic", short: "KSA", kit: "#f6f1e6", trim: "#1a1a22", off: 82, def: 84 },
      { id: "riv", city: "Riverside", name: "Rovers", short: "RIV", kit: "#3a8a4a", trim: "#f6f1e6", off: 80, def: 81 },
      { id: "ash", city: "Ashford", name: "City", short: "ASH", kit: "#7fc8f0", trim: "#1a2a4a", off: 84, def: 79 },
      { id: "pvs", city: "Port Valen", name: "SC", short: "PVS", kit: "#9b5de5", trim: "#f2c36b", off: 78, def: 82 },
    ],
  },
  football: {
    name: "Gridiron Football Federation", short: "GFF",
    teams: [
      { id: "gcm", city: "Granite City", name: "Miners", short: "GCM", kit: "#4a4a5a", trim: "#f2a93b", off: 86, def: 84 },
      { id: "csh", city: "Coastal", name: "Sharks", short: "CSH", kit: "#1a8ab0", trim: "#f6f1e6", off: 84, def: 80 },
      { id: "prt", city: "Prairie", name: "Thunder", short: "PRT", kit: "#e8c33a", trim: "#3a1a5a", off: 80, def: 86 },
      { id: "svr", city: "Steel Valley", name: "Rams", short: "SVR", kit: "#8a1a2a", trim: "#d0d0d8", off: 83, def: 83 },
      { id: "cap", city: "Capital", name: "Sentinels", short: "CAP", kit: "#1a2a6a", trim: "#d9304a", off: 88, def: 79 },
      { id: "rwl", city: "Redwood", name: "Lumberjacks", short: "RWL", kit: "#3a6a2a", trim: "#e8d8b0", off: 79, def: 82 },
    ],
  },
  hockey: {
    name: "Frontier Hockey League", short: "FHL",
    teams: [
      { id: "nfb", city: "Northfield", name: "Blizzard", short: "NFB", kit: "#58a6e0", trim: "#f6f1e6", off: 85, def: 85 },
      { id: "ihi", city: "Iron Harbor", name: "Icebreakers", short: "IHI", kit: "#1a1a22", trim: "#f2a93b", off: 87, def: 80 },
      { id: "trw", city: "Timber Ridge", name: "Wolverines", short: "TRW", kit: "#6a3a1a", trim: "#e8c33a", off: 81, def: 84 },
      { id: "clc", city: "Crystal Lake", name: "Comets", short: "CLC", kit: "#9b5de5", trim: "#9fe8f0", off: 83, def: 82 },
      { id: "hlh", city: "Highland", name: "Huskies", short: "HLH", kit: "#d9304a", trim: "#f6f1e6", off: 80, def: 83 },
      { id: "brb", city: "Black River", name: "Bandits", short: "BRB", kit: "#2a4a3a", trim: "#d0d0d8", off: 82, def: 79 },
    ],
  },
};

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A believable fictional surname: mostly two-part English-style names, with an international mix. */
function surname(r: () => number) {
  if (r() < 0.38) return WORLD[Math.floor(r() * WORLD.length)];
  return PRE[Math.floor(r() * PRE.length)] + SUF[Math.floor(r() * SUF.length)];
}

function buildRoster(sport: Sport, t: TeamSeed, used: Set<string>): Player[] {
  const r = mulberry32(hash(`${sport}:${t.id}`));
  const positions = POSITIONS[sport];
  const nums = new Set<number>();
  const starAt = sport === "basketball" ? Math.floor(r() * 3) : sport === "soccer" ? 9 : sport === "football" ? 0 : 0;
  return positions.map((pos, i) => {
    let name = "";
    for (let k = 0; k < 50 && (!name || used.has(name)); k++) name = `${FIRST[Math.floor(r() * FIRST.length)]} ${surname(r)}`;
    used.add(name);
    let num = 0;
    const max = sport === "basketball" ? 55 : sport === "soccer" ? 30 : sport === "football" ? 99 : 98;
    for (let k = 0; k < 100 && (!num || nums.has(num)); k++) num = 1 + Math.floor(r() * max);
    if (pos === "GK" && !nums.has(1)) num = 1;
    nums.add(num);
    const starter = i < (sport === "basketball" ? 5 : positions.length);
    const base = starter ? 76 : 70;
    const rating = Math.min(97, Math.round(base + r() * 12 + (i === starAt ? 10 : 0)));
    return { id: `${t.id}-${num}`, name, num, pos, rating, star: i === starAt };
  });
}

const USED_NAMES = new Set<string>(); // no two players anywhere in the sports world share a name
export const LEAGUES: Record<Sport, League> = Object.fromEntries(
  SPORTS.map((sport) => {
    const seed = LEAGUE_SEEDS[sport];
    const used = USED_NAMES;
    return [sport, { sport, name: seed.name, short: seed.short, teams: seed.teams.map((t) => ({ ...t, roster: buildRoster(sport, t, used) })) }];
  }),
) as Record<Sport, League>;

const TEAM_INDEX = new Map<string, Team>();
const PLAYER_INDEX = new Map<string, { player: Player; team: Team; sport: Sport }>();
for (const sport of SPORTS) for (const t of LEAGUES[sport].teams) {
  TEAM_INDEX.set(t.id, t);
  for (const p of t.roster) PLAYER_INDEX.set(p.id, { player: p, team: t, sport });
}
export const teamById = (id: string): Team | undefined => TEAM_INDEX.get(id);
export const playerById = (id: string) => PLAYER_INDEX.get(id);
export const teamName = (t: Team) => `${t.city} ${t.name}`;

/** The stat a player's recent form is tracked in (what the player card shows as "last 5"). */
export type StatKey = "pts" | "reb" | "ast" | "threes" | "goals" | "sot" | "tds" | "passYds" | "rushYds" | "recYds" | "ints" | "sog" | "saves" | "fgm";
export const STAT_LABEL: Record<StatKey, string> = {
  pts: "PTS", reb: "REB", ast: "AST", threes: "3PM", goals: "G", sot: "SOT", tds: "TD", passYds: "PASS YDS", rushYds: "RUSH YDS",
  recYds: "REC YDS", ints: "INT", sog: "SOG", saves: "SV", fgm: "FG",
};
export function formStat(sport: Sport, pos: string): StatKey {
  switch (sport) {
    case "basketball": return "pts";
    case "soccer": return pos === "GK" ? "saves" : "goals";
    case "football": return pos === "QB" ? "passYds" : pos === "RB" ? "rushYds" : pos === "WR" || pos === "TE" ? "recYds" : pos === "K" ? "fgm" : "ints";
    case "hockey": return pos === "G" ? "saves" : "goals";
  }
}
