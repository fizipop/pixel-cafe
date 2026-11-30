// Rapid-Fire Trivia Showdown: eight four-option questions across gaming, sports, pop culture, science and general
// knowledge. Everyone answers at once; a correct answer scores more the faster it comes. Highest score wins.
import { between, shuffle, type EngineInit, type PartyEngine } from "./common.ts";

export type TriviaCat = "gaming" | "sports" | "pop" | "science" | "general";
export const TRIVIA_CATS: Record<TriviaCat, string> = { gaming: "Gaming", sports: "Sports", pop: "Pop Culture", science: "Science", general: "General Knowledge" };
export type TriviaQ = { cat: TriviaCat; q: string; right: string; wrong: [string, string, string] };
const Q = (cat: TriviaCat, q: string, right: string, ...wrong: [string, string, string]): TriviaQ => ({ cat, q, right, wrong });

export const TRIVIA_QUESTIONS: TriviaQ[] = [
  Q("gaming", "Which princess does Mario usually rescue?", "Peach", "Zelda", "Daisy", "Samus"),
  Q("gaming", "In Minecraft, which green mob explodes when it gets close to you?", "Creeper", "Zombie", "Skeleton", "Enderman"),
  Q("gaming", "Which company created the PlayStation?", "Sony", "Sega", "Nintendo", "Microsoft"),
  Q("gaming", "How many square blocks make up every Tetris piece?", "Four", "Three", "Five", "Six"),
  Q("gaming", "What is the hero of The Legend of Zelda called?", "Link", "Zelda", "Ganon", "Navi"),
  Q("gaming", "Which game is famous for its battle royale island and the 'Victory Royale'?", "Fortnite", "Halo", "Doom", "Portal"),
  Q("gaming", "Which arcade hero eats dots in a maze while ghosts chase him?", "Pac-Man", "Sonic", "Kirby", "Q*bert"),
  Q("gaming", "Sonic the Hedgehog was created by which company?", "Sega", "Capcom", "Atari", "Konami"),
  Q("gaming", "In Among Us, what are the saboteurs called?", "Impostors", "Spies", "Rogues", "Moles"),
  Q("gaming", "What type of Pokémon is Pikachu?", "Electric", "Fire", "Water", "Grass"),
  Q("gaming", "In Mario Kart, who does the blue shell go after?", "The player in first place", "The player in last place", "The nearest player", "A random player"),
  Q("gaming", "In Portal, which AI character taunts you throughout the game?", "GLaDOS", "HAL", "SHODAN", "Cortana"),
  Q("sports", "How many players from one team are on the pitch in a soccer match?", "11", "9", "10", "12"),
  Q("sports", "How many points is a touchdown worth in American football, before the extra point?", "6", "3", "7", "4"),
  Q("sports", "In which country is the Wimbledon tennis tournament held?", "United Kingdom", "France", "United States", "Australia"),
  Q("sports", "How many rings are on the Olympic flag?", "5", "4", "6", "7"),
  Q("sports", "What is a perfect score in ten-pin bowling?", "300", "200", "250", "350"),
  Q("sports", "In tennis, what is a score of zero called?", "Love", "Nil", "Duck", "Zip"),
  Q("sports", "Which sport is played with a shuttlecock?", "Badminton", "Squash", "Tennis", "Table tennis"),
  Q("sports", "How many players from one team are on the court in volleyball?", "6", "5", "7", "8"),
  Q("sports", "What colour jersey does the leader of the Tour de France wear?", "Yellow", "Green", "Red", "Pink"),
  Q("sports", "Which country won the 2018 FIFA World Cup?", "France", "Croatia", "Brazil", "Germany"),
  Q("sports", "Roughly how long is a marathon?", "42.2 km", "21.1 km", "30 km", "50 km"),
  Q("sports", "In golf, what is one stroke under par on a hole called?", "Birdie", "Eagle", "Bogey", "Albatross"),
  Q("pop", "Which school of magic does Harry Potter attend?", "Hogwarts", "Beauxbatons", "Durmstrang", "Ilvermorny"),
  Q("pop", "Which actor plays Iron Man in the Marvel Cinematic Universe?", "Robert Downey Jr.", "Chris Evans", "Chris Hemsworth", "Mark Ruffalo"),
  Q("pop", "What is the toy cowboy in Toy Story called?", "Woody", "Buzz", "Rex", "Slinky"),
  Q("pop", "Which band sang 'Bohemian Rhapsody'?", "Queen", "The Beatles", "Led Zeppelin", "ABBA"),
  Q("pop", "What is the snowman called in Frozen?", "Olaf", "Sven", "Kristoff", "Hans"),
  Q("pop", "What is the name of Batman's butler?", "Alfred", "Jarvis", "Lurch", "Giles"),
  Q("pop", "Which TV show features a dark dimension called the Upside Down?", "Stranger Things", "The Mandalorian", "Wednesday", "Black Mirror"),
  Q("pop", "Which singer is nicknamed the 'Queen of Pop'?", "Madonna", "Adele", "Beyoncé", "Rihanna"),
  Q("pop", "What is the clownfish dad called in Finding Nemo?", "Marlin", "Dory", "Gill", "Bruce"),
  Q("pop", "Which film has the famous line 'I'll be back'?", "The Terminator", "Die Hard", "Rocky", "Predator"),
  Q("pop", "What colour is the Hulk?", "Green", "Red", "Blue", "Grey"),
  Q("pop", "Which cartoon sponge lives in a pineapple under the sea?", "SpongeBob SquarePants", "Patrick Star", "Squidward", "Mr. Krabs"),
  Q("science", "Which planet is known as the Red Planet?", "Mars", "Venus", "Mercury", "Jupiter"),
  Q("science", "Which gas do plants take in from the air for photosynthesis?", "Carbon dioxide", "Oxygen", "Nitrogen", "Helium"),
  Q("science", "What is the chemical formula for water?", "H2O", "CO2", "O2", "NaCl"),
  Q("science", "How many bones does an adult human body have?", "206", "150", "256", "300"),
  Q("science", "What is the closest star to Earth?", "The Sun", "Proxima Centauri", "Sirius", "Polaris"),
  Q("science", "What is the hardest natural substance?", "Diamond", "Quartz", "Steel", "Granite"),
  Q("science", "Which planet is famous for its bright rings?", "Saturn", "Mars", "Neptune", "Mercury"),
  Q("science", "Which force keeps your feet on the ground?", "Gravity", "Magnetism", "Friction", "Inertia"),
  Q("science", "What is the centre of an atom called?", "Nucleus", "Electron", "Orbit", "Membrane"),
  Q("science", "Which blood cells carry oxygen around the body?", "Red blood cells", "White blood cells", "Platelets", "Plasma cells"),
  Q("science", "What is the largest planet in our solar system?", "Jupiter", "Saturn", "Earth", "Neptune"),
  Q("science", "At sea level, at what temperature does water boil?", "100 °C", "90 °C", "110 °C", "212 °C"),
  Q("general", "What is the capital of Japan?", "Tokyo", "Kyoto", "Osaka", "Seoul"),
  Q("general", "How many days are there in a leap year?", "366", "365", "364", "367"),
  Q("general", "Which is the largest ocean on Earth?", "Pacific", "Atlantic", "Indian", "Arctic"),
  Q("general", "What is the largest mammal in the world?", "Blue whale", "African elephant", "Giraffe", "Great white shark"),
  Q("general", "How many continents are there?", "7", "5", "6", "8"),
  Q("general", "Which language has the most native speakers?", "Mandarin Chinese", "English", "Spanish", "Hindi"),
  Q("general", "What do bees make?", "Honey", "Silk", "Wax paper", "Nectar jam"),
  Q("general", "What is the capital of Australia?", "Canberra", "Sydney", "Melbourne", "Perth"),
  Q("general", "How many sides does a hexagon have?", "6", "5", "7", "8"),
  Q("general", "Which fruit is the main ingredient of guacamole?", "Avocado", "Lime", "Tomato", "Banana"),
  Q("general", "In which country is the Great Pyramid of Giza?", "Egypt", "Mexico", "Peru", "Sudan"),
  Q("general", "What is the tallest mountain above sea level?", "Mount Everest", "K2", "Kilimanjaro", "Mont Blanc"),
];

export const TRIVIA = { questions: 8, answerMs: 12_000, revealMs: 3_800, base: 500, speedBonus: 500 };

/** Score for a correct answer given `leftMs` of `answerMs` remaining: 500 plus up to 500 for speed. */
export const triviaPoints = (leftMs: number, answerMs = TRIVIA.answerMs) =>
  TRIVIA.base + Math.round(TRIVIA.speedBonus * Math.max(0, Math.min(1, leftMs / answerMs)));

type Ask = { q: TriviaQ; options: string[]; correct: number };

export type TriviaView = {
  game: "trivia";
  phase: "ask" | "reveal" | "over";
  n: number; total: number;
  cat: string; q: string; options: string[];
  deadline: number | null; answerMs: number; now: number;
  answered: boolean[]; scores: number[];
  mine: number; // the option you locked in (-1 = none yet)
  reveal: { correct: number; picks: number[]; gains: number[] } | null;
};

export class TriviaEngine implements PartyEngine {
  over = false;
  private n: number;
  private bot: boolean[];
  private rng: () => number;
  private asks: Ask[];
  private idx = 0;
  private phase: "ask" | "reveal" = "ask";
  private deadline: number;
  private picks: number[];
  private gains: number[];
  private scores: number[];
  private botPlan: { at: number; pick: number }[] = [];
  private skill: number[];

  constructor(init: EngineInit) {
    this.n = init.names.length;
    this.bot = [...init.bot];
    this.rng = init.rng;
    // a spread of categories: shuffle each category, then deal round-robin
    const cats = shuffle(Object.keys(TRIVIA_CATS) as TriviaCat[], this.rng);
    const byCat = cats.map((c) => shuffle(TRIVIA_QUESTIONS.filter((q) => q.cat === c), this.rng));
    const qs: TriviaQ[] = [];
    for (let k = 0; qs.length < TRIVIA.questions; k++) qs.push(byCat[k % byCat.length][Math.floor(k / byCat.length)]);
    this.asks = qs.map((q) => { const options = shuffle([q.right, ...q.wrong], this.rng); return { q, options, correct: options.indexOf(q.right) }; });
    this.scores = new Array(this.n).fill(0);
    this.picks = new Array(this.n).fill(-1);
    this.gains = new Array(this.n).fill(0);
    this.skill = init.names.map(() => between(init.rng, 0.55, 0.88));
    this.deadline = init.now + TRIVIA.answerMs;
    this.planBots(init.now);
  }

  private planBots(now: number) {
    const a = this.asks[this.idx];
    this.botPlan = this.bot.map((isBot, i) => {
      if (!isBot) return { at: Infinity, pick: -1 };
      const right = this.rng() < this.skill[i];
      const wrongs = [0, 1, 2, 3].filter((k) => k !== a.correct);
      return { at: now + between(this.rng, 1800, 9000), pick: right ? a.correct : wrongs[Math.floor(this.rng() * wrongs.length)] };
    });
  }

  winners(): number[] {
    if (!this.over) return [];
    const best = Math.max(...this.scores);
    return this.scores.map((s, i) => (s === best ? i : -1)).filter((i) => i >= 0);
  }

  private answer(i: number, pick: number, now: number) {
    this.picks[i] = pick;
    if (pick === this.asks[this.idx].correct) this.gains[i] = triviaPoints(this.deadline - now);
  }

  act(i: number, a: unknown, now: number): string | null {
    if (this.over) return "The quiz is over.";
    if (this.phase !== "ask") return "Wait for the next question.";
    if (this.picks[i] >= 0) return "You already locked in an answer.";
    const pick = typeof a === "object" && a ? (a as { pick?: unknown }).pick : a;
    if (typeof pick !== "number" || !Number.isInteger(pick) || pick < 0 || pick > 3) return "Pick one of the four answers.";
    this.answer(i, pick, now);
    if (this.picks.every((p) => p >= 0)) this.reveal(now);
    return null;
  }

  private reveal(now: number) {
    this.phase = "reveal";
    this.deadline = now + TRIVIA.revealMs;
    this.scores = this.scores.map((s, i) => s + this.gains[i]);
  }

  tick(now: number): boolean {
    if (this.over) return false;
    if (this.phase === "ask") {
      let changed = false;
      this.botPlan.forEach((p, i) => { if (this.bot[i] && this.picks[i] < 0 && now >= p.at) { this.answer(i, p.pick, p.at); changed = true; } });
      if (this.picks.every((p) => p >= 0) || now >= this.deadline) { this.reveal(now); return true; }
      return changed;
    }
    if (now < this.deadline) return false;
    if (++this.idx >= this.asks.length) { this.over = true; return true; }
    this.phase = "ask";
    this.picks.fill(-1); this.gains.fill(0);
    this.deadline = now + TRIVIA.answerMs;
    this.planBots(now);
    return true;
  }

  takeOver(i: number, now: number) {
    this.bot[i] = true;
    this.skill[i] = 0.6;
    if (this.phase === "ask" && this.picks[i] < 0) {
      const a = this.asks[this.idx];
      this.botPlan[i] = { at: now + between(this.rng, 2000, 7000), pick: this.rng() < 0.6 ? a.correct : Math.floor(this.rng() * 4) };
    }
  }

  view(i: number, now: number): TriviaView {
    const a = this.asks[Math.min(this.idx, this.asks.length - 1)];
    const showing = this.phase === "reveal" || this.over;
    return {
      game: "trivia", phase: this.over ? "over" : this.phase, n: this.idx + 1, total: this.asks.length,
      cat: TRIVIA_CATS[a.q.cat], q: a.q.q, options: a.options,
      deadline: this.over ? null : this.deadline, answerMs: this.phase === "ask" ? TRIVIA.answerMs : TRIVIA.revealMs, now,
      answered: this.picks.map((p) => p >= 0), scores: [...this.scores], mine: this.picks[i] ?? -1,
      reveal: showing ? { correct: a.correct, picks: [...this.picks], gains: [...this.gains] } : null,
    };
  }
}
