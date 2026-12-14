"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import CharacterPreview from "./CharacterPreview";
import { GRID } from "@/lib/editor";
import {
  getActiveId, getUsername, loadCharacters, setActiveId, type SavedCharacter,
} from "@/lib/characters";
import { LofiPlayer } from "@/lib/lofi";
import { ArcadeMusic } from "@/lib/arcadeMusic";
import { RooftopMusic } from "@/lib/rooftopMusic";
import { FloorMusic, floorTrack, itemTrack } from "@/lib/floorMusic";
import { FLOOR_NAMES, type Floor } from "@/shared/floors";
import type { ArcadeGame } from "@/game/arcadeLayout";
import type { RooftopGame } from "@/game/rooftopLayout";
import ArcadeHost from "./arcade/ArcadeHost";
import RooftopHost from "./rooftop/RooftopHost";
import PartyHost from "./party/PartyHost";
import MartWindow from "./mart/MartWindow";
import HomeHud, { HomeButtons } from "./home/HomeHud";
import VialShop from "./vials/VialShop";
import BoxingHud from "./boxing/BoxingHud";
import PixelGamesHud from "./pixelgames/PixelGamesHud";
import { pgmOverlayActive } from "@/shared/pixelgames";
import { Hallucination, VialBadges, useVials } from "./vials/VialHud";
import Hotbar from "./mart/Hotbar";
import Scratch from "./mart/Scratch";
import { FlashBanners } from "./mart/FlashHud";
import { createLocalLive, type LocalLive } from "@/net/localLive";
import type { LiveStore } from "@/net/live";
import type { Aisle, ScratchCard } from "@/shared/mart";
import { VENUE_LABEL } from "@/shared/flash";
import type { PartyKind } from "@/shared/party/common";
import FloorPicker from "./FloorPicker";
import SpyGuide from "./SpyGuide";
import TrainArrival from "./TrainArrival";
import PocketPhone, { usePixelgramBadge } from "./phone/PocketPhone";
import { isPhoneKey } from "@/lib/pixelgramMedia";
import { lastRecoverAt, markRecovered, shouldRecover } from "@/lib/lifecycle";
import { takeArrival } from "@/lib/arrival";
import { GUIDES, guides, type GuideId } from "@/lib/guides";
import { firstGoals } from "@/lib/firstGoals";
import FirstGoals from "./FirstGoals";
import GoalLadder from "./GoalLadder";
import Terminal from "./exchange/Terminal";
import TraderCard from "./exchange/TraderCard";
import TipsterShop from "./exchange/TipsterShop";
import Gazette from "./exchange/Gazette";
import { MarketClock, NewsButton, NewsDrawer } from "./exchange/NewsWire";
import { exchangeFeed } from "@/net/exchangeFeed";
import type { ExView } from "@/shared/exchange";
import { Sfx, type SfxName } from "@/lib/sfx";
import { Announcer, moodOf, type AnnounceLine } from "@/lib/announcer";
import { sportsFeed } from "@/game/sportsFeed";
import { SPORT_LABEL } from "@/shared/sports";
import type { SbTicketView } from "@/shared/protocol";
import { moodName } from "@/lib/moods";
import { addBeans, loadProfile } from "@/lib/profile";
import { PLAYER_ID } from "@/game/constants";
import { WorldStore, loadWorldPrefs, newWorld, saveWorldPrefs } from "@/game/worldState";
import type { CafeHandle } from "@/game/createGame";
import RumourBoard from "./RumourBoard";
import PosterWall from "./PosterWall";
import DrinkMaker from "./DrinkMaker";
import JukeboxMenu from "./JukeboxMenu";
import TableGame from "./TableGame";
import Guestbook from "./Guestbook";
import ChatPanel from "./ChatPanel";
import OutfitBoard from "./OutfitBoard";
import TableStatus from "./TableStatus";
import { NetClient } from "@/net/client";
import { localGuestbook, localRumours, netGuestbook, netRumours } from "@/net/stores";

const AUDIO_KEY = "pixelcafe.audio.v1";

type Modal = null | "board" | "posters" | "order" | "jukebox" | "guestbook" | "game" | "outfits" | "floors";

function loadAudioPrefs(): { volume: number; muted: boolean; sfx: boolean; voice: boolean } {
  try {
    const p = JSON.parse(localStorage.getItem(AUDIO_KEY) ?? "null");
    if (p && typeof p.volume === "number" && typeof p.muted === "boolean") {
      return { volume: p.volume, muted: p.muted, sfx: p.sfx !== false, voice: p.voice !== false };
    }
  } catch { /* ignore */ }
  return { volume: 0.5, muted: false, sfx: true, voice: true };
}

/** "3 in cafe" while connected; says so when the server isn't there. */
function OnlineBadge({ net, connecting }: { net: NetClient | null; connecting: boolean }) {
  const count = useSyncExternalStore(
    net ? net.subscribe : noopSubscribe,
    () => (net ? (net.closed ? -1 : net.online) : 0),
    () => 0,
  );
  if (connecting) return <span className="text-latte" role="status">Connecting…</span>;
  if (!net || count < 0) {
    return <span className="text-ember" title="Run the server with: npm run dev:all" role="status">Solo · server offline</span>;
  }
  return <span className="text-mint" role="status" title="Players in the cafe right now">● {count} in cafe</span>;
}
const noopSubscribe = () => () => {};

export default function CafeGame() {
  const [loaded, setLoaded] = useState(false);
  const [chars, setChars] = useState<SavedCharacter[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [username, setUsername] = useState("");
  const [entered, setEntered] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false); // the Pocket Phone (Pixelgram lives inside it)
  const [arriving, setArriving] = useState(false); // the train-to-cafe cutscene is on screen (it plays once, right after the Character Studio)
  const arrivalRef = useRef<boolean | null>(null); // read-once flag (kept in a ref so React's dev double-mount can't lose it)
  const arrivingRef = useRef(false);
  const autoEnteredRef = useRef(false);
  const [volume, setVolume] = useState(0.5);
  const [muted, setMuted] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const [sfxOn, setSfxOn] = useState(true);
  const [voiceOn, setVoiceOn] = useState(true);
  const [beans, setBeans] = useState(0);
  // Shared cafe state (jukebox mood, weather, table game). Online, the server owns it (see src/net).
  const [world] = useState(() => new WorldStore(newWorld()));
  const wstate = useSyncExternalStore(world.subscribe, world.getState, world.getState);

  const [net, setNet] = useState<NetClient | null>(null); // null = solo (server offline)
  const [connecting, setConnecting] = useState(false);
  const [chatting, setChatting] = useState(false);
  const [arcade, setArcade] = useState<ArcadeGame | null>(null); // the Floor 2 game window that is open
  const [arcadeArg, setArcadeArg] = useState<string | null>(null); // which lane / machine opened it (the bowling alley uses this)
  const [rooftop, setRooftop] = useState<RooftopGame | null>(null); // the Floor 3 window that is open (roast, telescope, photo stand, wall)
  const [mart, setMart] = useState<Aisle | null>(null); // the Pixel Mart window (which aisle you opened it at)
  const [vialShop, setVialShop] = useState(false); // Dr. Sketchy's vial shop (the secret back room)
  const [boxSide, setBoxSide] = useState<0 | 1 | null>(null); // Floor 8: the ring corner you are standing in (you are a fighter), or null (you are watching)
  const [scratch, setScratch] = useState<ScratchCard | null>(null); // a scratch-off ticket being scratched
  const [local, setLocal] = useState<LocalLive | null>(null); // offline solo mode: the store and events run in the browser
  const [exchange, setExchange] = useState(false); // the Floor 7 Trading Terminal
  const [trader, setTrader] = useState<{ id: string; npc: string } | null>(null); // a live-trading NPC you are talking to
  const [gazette, setGazette] = useState<string | false>(false); // The Bean Street Gazette (a ticker symbol = open on that page, "" = the front page)
  const [tipster, setTipster] = useState(false); // the Leaked Tipster's shop (Floor 7 hallway)
  const [newsOpen, setNewsOpen] = useState(false); // the Bean Street Wire drawer (bottom-right News button)
  const [party, setParty] = useState<PartyKind | null>(null); // the Floor 4 party table window that is open
  const [toast, setToast] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<CafeHandle | null>(null);
  const netRef = useRef<NetClient | null>(null);
  const localRef = useRef<LocalLive | null>(null);
  const musicRef = useRef<LofiPlayer | null>(null);
  const sfxRef = useRef<Sfx | null>(null);
  const announcerRef = useRef<Announcer | null>(null);
  const arcadeMusicRef = useRef<ArcadeMusic | null>(null);
  const rooftopMusicRef = useRef<RooftopMusic | null>(null);
  const floorMusicRef = useRef<FloorMusic | null>(null);
  const initialRef = useRef<{ username: string; pixels: string[] } | null>(null);
  const closeModal = useCallback(() => setModal(null), []);
  const playSfx = useCallback((n: SfxName) => sfxRef.current?.play(n), []);
  const announce = useCallback((line: AnnounceLine) => announcerRef.current?.say(line), []);
  const flash = useCallback((text: string, ms = 4000) => {
    setToast(text);
    window.setTimeout(() => setToast((t) => (t === text ? null : t)), ms);
  }, []);
  /** A sportsbook ticket settled (wherever you are in the cafe): a toast, and the arena PA for a win. */
  const onTicketSettled = useCallback((t: SbTicketView) => {
    const legs = t.legs.length;
    if (t.status === "won") {
      announcerRef.current?.say(legs > 1 ? "PARLAY WINNER!" : t.payout >= t.stake * 8 ? "BIG PAYOUT!" : "WINNER!");
      flash(`🎟 ${legs > 1 ? `${legs}-leg parlay` : "Ticket"} won! +${t.payout} Cafe Beans`, 6000);
    } else if (t.status === "lost") {
      if (legs > 1 && t.legs.filter((l) => l.result === "lost").length === 1) announcerRef.current?.say("SO CLOSE!");
      flash(`🎟 ${legs > 1 ? "Parlay" : "Ticket"} lost: ${t.legs.find((l) => l.result === "lost")?.label ?? ""}`, 5000);
    } else if (t.status === "void") flash(`🎟 Ticket void: ${t.payout} Cafe Beans refunded`, 5000);
  }, [flash]);

  // Which floor you are on, your server-side Cafe Beans and the daily top-up notice all come from the NetClient.
  const floor: Floor = useSyncExternalStore(net ? net.subscribe : noopSubscribe, () => (net && !net.closed ? net.floor : 1), () => 1);
  const netBeans = useSyncExternalStore(net ? net.subscribe : noopSubscribe, () => (net && !net.closed ? net.shownBeans : -1), () => -1);
  const topup = useSyncExternalStore(net ? net.subscribe : noopSubscribe, () => (net && !net.closed ? net.topupNote : null), () => null);
  const pgBadge = usePixelgramBadge(net);
  const pgmLive = useSyncExternalStore(net ? net.subscribe : noopSubscribe, () => !!(net && !net.closed && pgmOverlayActive(net.pgm)), () => false); // a Pixel Games tournament has you in it
  const anyModal = pgmLive || phoneOpen || modal !== null || arcade !== null || rooftop !== null || party !== null || mart !== null || scratch !== null || vialShop || boxSide !== null || exchange || trader !== null || tipster || gazette !== false;
  const live: LiveStore | null = net && !net.closed ? net.live : local?.live ?? null;
  const vfx = useVials(live);
  useEffect(() => { musicRef.current?.setMuffled(vfx.muffle); sfxRef.current?.setMuffled(vfx.muffle); }, [vfx.muffle]); // the muffled lo-fi world

  useEffect(() => {
    if (!topup) return;
    queueMicrotask(() => setToast(`Daily starter top-up: +${topup.amount} Cafe Beans. Never stuck!`));
    const t = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(t);
  }, [topup]);

  // The sports lounge: the big screen's headline moments get an arena call, but only while you can see the screen
  // (or have the Sportsbook open), so the rest of the arcade isn't shouted at every few seconds.
  const floorRef = useRef<Floor>(1);
  const arcadeRef = useRef<ArcadeGame | null>(null);
  useEffect(() => { floorRef.current = floor; arcadeRef.current = arcade; }, [floor, arcade]);
  // The Arcade TV's own sound switch: it silences the broadcast announcer only (music, effects and the rest of the voice stay as they are).
  const [tvMuted, setTvMuted] = useState(() => { try { return localStorage.getItem("pixelcafe.tvMuted") === "1"; } catch { return false; } });
  const tvMutedRef = useRef(tvMuted);
  useEffect(() => { tvMutedRef.current = tvMuted; try { localStorage.setItem("pixelcafe.tvMuted", tvMuted ? "1" : "0"); } catch { /* ignore */ } if (tvMuted) announcerRef.current?.stop(); }, [tvMuted]);
  useEffect(() => sportsFeed.onCall((line) => {
    if (!tvMutedRef.current && floorRef.current === 2 && (sportsFeed.visible || arcadeRef.current === "sportsbook")) announcerRef.current?.say(line);
  }), []);

  // first goals: ticked off as you do them (chat, the Rumour Board, the elevator); the last one pops a little cheer
  useEffect(() => {
    const done = (id: Parameters<typeof firstGoals.complete>[0]) => { if (firstGoals.complete(id)) flash("🎉 First goals done! The whole cafe is yours."); };
    if (modal === "board") done("board");
    if (floor !== 1 && floor !== 6) done("ride");
    if (!net || net.closed) return;
    return net.on("chat", (m) => { if (m.from === net.selfId) done("say"); });
  }, [modal, floor, net, flash]);

  // Floor 2 windows only make sense on Floor 2 (and while connected)
  useEffect(() => {
    if (floor !== 2 && arcade !== null) queueMicrotask(() => setArcade(null));
  }, [floor, arcade]);

  // Floor 3 windows only make sense on Floor 3 (and while connected); the elevator picker is only for Floor 1-3 travel
  useEffect(() => {
    if (floor !== 3 && rooftop !== null) queueMicrotask(() => setRooftop(null));
  }, [floor, rooftop]);

  // Room-wide events: banners only (no audio) for the bean rain, Happy Hour and each new King of the Cafe.
  useEffect(() => {
    if (!live) return;
    const offs = [
      live.on("flash:rain", (r) => {
        if (r.phase === "countdown") {
          flash("🌧 Golden Bean Rain is coming to Floor 1!", 5000);
        } else if (r.phase === "go") flash("✨ GOLDEN BEAN RAIN! Grab the glowing beans on Floor 1 before they vanish!", 5000);
      }),
      live.on("flash:happy", (h) => { if (h) { flash(`⭐ HAPPY HOUR at ${VENUE_LABEL[h.venue]}! Your profit there pays double for 3 minutes.`, 6000); } }),
      live.on("flash:king", (k) => {
        if (!k.sock) return;
        flash(k.sock === live.selfId ? "👑 You are the KING OF THE CAFE!" : `👑 ${k.name} is the new King of the Cafe${k.prev ? `, overtaking ${k.prev}` : ""}!`, 6000);
      }),
    ];
    return () => { offs.forEach((f) => f()); };
  }, [live, flash]);

  // Bean Street Exchange: you only receive the live market (one tick a second) while on Floor 7; the News wire works everywhere.
  useEffect(() => {
    if (!net || net.closed) return;
    if (floor === 7) void net.ex<{ view: ExView }>("ex:join").then((r) => { if (r.ok) exchangeFeed.applyView(r.view); });
    else { void net.ex("ex:leave"); queueMicrotask(() => setExchange(false)); }
  }, [net, floor]);
  // bells, the circuit-breaker alarm and your stops / margin calls / expiring options
  useEffect(() => {
    const offA = exchangeFeed.onAlert((a) => {
      if (floorRef.current !== 7) return;
      if (a.kind === "bell-open") playSfx("bellOpen");
      else if (a.kind === "bell-close") playSfx("bellClose");
      else if (a.kind === "breaker" || a.kind === "rug") { playSfx("bellClose"); flash(`⏸ ${a.text}`, 4500); }
      else if (a.kind === "bull") playSfx("bullRise");
    });
    const offN = exchangeFeed.onNote((n) => { flash(n.kind === "tip" ? `🕶️ ${n.text}` : n.text, n.kind === "tip" ? 9000 : 6000); playSfx(n.kind === "tip" ? (n.hit ? "bullRise" : "lose") : n.beans > 0 ? "cashout" : "lose"); });
    return () => { offA(); offN(); };
  }, [playSfx, flash]);

  // Party windows only make sense on Floor 4
  useEffect(() => {
    if (floor !== 4 && party !== null) queueMicrotask(() => setParty(null));
  }, [floor, party]);

  // Load saved data (browser only).
  useEffect(() => {
    queueMicrotask(() => {
      const list = loadCharacters();
      const active = list.find((c) => c.id === getActiveId()) ?? list[0];
      setChars(list);
      arrivalRef.current ??= takeArrival(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true);
      if (arrivalRef.current && active) { arrivingRef.current = true; setArriving(true); }
      setSelectedId(active?.id ?? "");
      setUsername(getUsername());
      const prefs = loadAudioPrefs();
      setVolume(prefs.volume);
      setMuted(prefs.muted);
      setSfxOn(prefs.sfx);
      setVoiceOn(prefs.voice);
      setBeans(loadProfile().beans);
      const wp = loadWorldPrefs();
      world.load({ ...world.getState(), mood: wp.mood, weather: wp.weather });
      setLoaded(true);
    });
  }, [world]);

  // Start Phaser once the player has entered.
  useEffect(() => {
    if (!entered) return;
    let cancelled = false;
    let handle: CafeHandle | undefined;
    (async () => {
      try { await document.fonts?.load("16px VT323"); } catch { /* font is optional */ }
      const { createCafeGame } = await import("@/game/createGame");
      if (cancelled || !initialRef.current) return;
      // Join the shared cafe first. If the server isn't running we carry on solo.
      setConnecting(true);
      const connection = await NetClient.connect({ name: initialRef.current.username, pixels: initialRef.current.pixels, beans: loadProfile().beans });
      if (cancelled || !containerRef.current) { connection?.close(); return; }
      netRef.current = connection;
      if (connection) hadNetRef.current = true;
      setNet(connection);
      const localLive = connection ? null : createLocalLive(() => setBeans(loadProfile().beans)); // no server: the same store and events run offline
      localRef.current = localLive;
      setLocal(localLive);
      if (connection) {
        connection.on("sb:screen", (s) => sportsFeed.push(s)); // the lounge's big screen (shared channel)
        connection.on("sb:settled", (t) => onTicketSettled(t));
        connection.on("ex:tick", (t) => exchangeFeed.applyTick(t)); // Bean Street Exchange (Floor 7)
        connection.on("ex:news", (n) => exchangeFeed.applyNews(n));
        connection.on("ex:alert", (a) => exchangeFeed.alert(a));
        connection.on("ex:note", (n) => exchangeFeed.note(n));
        connection.on("ex:npcs", (s) => exchangeFeed.applyNpcs(s)); // the trader NPCs' books (a trade, a mood change)
        // fetch the market once so the News wire and the clock work on every floor, then stop the per-second ticks until you visit Floor 7
        void connection.ex<{ view: ExView }>("ex:join").then((r) => { if (r.ok) exchangeFeed.applyView(r.view); void connection.ex("ex:leave"); });
      }
      setConnecting(false);
      handle = createCafeGame(containerRef.current, {
        ...initialRef.current,
        world,
        net: connection,
        live: connection ? connection.live : localLive!.live,
        home: connection ? connection.home : null,
        livePos: localLive ? localLive.setPos : null,
        callbacks: {
          onOpenBoard: () => setModal("board"),
          onOpenPosters: () => setModal("posters"),
          onOpenOrder: () => setModal("order"),
          onOpenJukebox: () => setModal("jukebox"),
          onOpenGuestbook: () => setModal("guestbook"),
          onOpenGame: () => setModal("game"),
          onOpenOutfits: () => setModal("outfits"),
          onOpenArcade: (game, arg) => { setArcadeArg(arg ?? null); setArcade(game); },
          onOpenFloors: () => setModal("floors"),
          onOpenRooftop: (game) => setRooftop(game),
          onOpenParty: (kind) => setParty(kind),
          onOpenMart: (aisle) => setMart(aisle),
          onOpenVials: () => setVialShop(true),
          onOpenExchange: () => setExchange(true),
          onTalkTrader: (id, npc) => setTrader({ id, npc }),
          onOpenTipster: () => setTipster(true),
          onBoxCorner: (side) => { const n = netRef.current; if (!n || n.closed) return; void n.boxCall<{ side: 0 | 1 }>("box:corner", { side }).then((r) => { if (r.ok) setBoxSide(r.side); else flash(r.reason); }); },
          onOpenGazette: () => setGazette(""),
          onChannel: () => {
            const next = sportsFeed.nextChannel();
            const n = netRef.current;
            if (n && !n.closed) void n.call("sb:channel", { sport: next }).then((r) => { if (!r.ok) flash(r.reason); });
            else { sportsFeed.setLocalChannel(next); flash(`Now showing: ${SPORT_LABEL[next]}`); }
          },
          onSfx: (n) => sfxRef.current?.play(n),
          onBeans: (n, made) => { setBeans(addBeans(n, made).beans); netRef.current?.earn(n); },
        },
      });
      handleRef.current = handle;
    })();
    return () => {
      cancelled = true;
      handle?.destroy();
      handleRef.current = null;
      localRef.current?.stop();
      localRef.current = null;
      setLocal(null);
      netRef.current?.close();
      netRef.current = null;
      setNet(null);
    };
  }, [entered, world, flash, onTicketSettled]);

  // The spy can walk up to things in the world: tell the guide how to find them on screen.
  useEffect(() => { guides.setWorld((name) => handleRef.current?.guideTarget(name) ?? null, (name) => handleRef.current?.guideFocus(name)); return () => guides.setWorld(null); }, [net]);
  // The first time you arrive on each floor its guide plays (one flag per floor); Replay Tutorials brings the intro and this floor's guide back.
  const guideResets = useSyncExternalStore((fn) => guides.subscribe(fn), () => guides.resets, () => 0);
  useEffect(() => {
    if (!entered || !net || net.closed || anyModal || arriving) return; // ...nor on top of the arrival cutscene
    const t = window.setTimeout(() => {
      if (guideResets > 0) guides.request("intro", `intro.${username}`);
      const id = (`floor${floor}` as const);
      if (id in GUIDES) guides.request(id as GuideId, id, { queue: true, valid: () => floorRef.current === floor });
    }, 1800);
    return () => window.clearTimeout(t);
  }, [entered, floor, net, guideResets, username, anyModal, arriving]); // a floor tip never opens on top of a game window; it waits until you close it

  // Bowling holds the world camera still behind the lane so nothing drifts or flashes while a frame is being played.
  useEffect(() => {
    handleRef.current?.lockView(arcade === "bowling");
    return () => handleRef.current?.lockView(false);
  }, [arcade, net]);

  // P opens and closes the Pocket Phone (never while typing in chat or a form).
  useEffect(() => {
    if (!entered) return;
    const k = (e: KeyboardEvent) => { if (!arrivingRef.current && isPhoneKey({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, repeat: e.repeat, target: e.target as HTMLElement | null })) { e.preventDefault(); setPhoneOpen((o) => !o); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [entered]);
  const takeSnapshot = useCallback(() => handleRef.current?.snapshot() ?? Promise.resolve(null), []);

  // Back from the background (iOS freezes the page and drops the socket): if the connection died while away, rejoin by reloading. The server
  // keeps everything, and a reload never replays the arrival cutscene. At most once per 30 s so a server that is really down can't loop.
  const hadNetRef = useRef(false);
  useEffect(() => {
    const back = () => {
      if (!shouldRecover({ visible: !document.hidden, hadConnection: hadNetRef.current, closed: !!netRef.current?.closed, now: Date.now(), lastRecoverAt: lastRecoverAt() })) return;
      markRecovered(Date.now());
      window.location.reload();
    };
    document.addEventListener("visibilitychange", back); window.addEventListener("pageshow", back);
    return () => { document.removeEventListener("visibilitychange", back); window.removeEventListener("pageshow", back); };
  }, []);
  // Pause the game keyboard while a modal is open so typing never walks the character.
  useEffect(() => {
    handleRef.current?.setInputEnabled(!anyModal && !chatting && !arriving);
  }, [anyModal, chatting, arriving, net]);

  // Keep music + sound effects in sync with the controls, and remember them.
  useEffect(() => {
    musicRef.current?.setVolume(volume);
    musicRef.current?.setMuted(muted);
    sfxRef.current?.setVolume(volume);
    sfxRef.current?.setMuted(muted);
    sfxRef.current?.setEnabled(sfxOn);
    announcerRef.current?.setVolume(volume);
    announcerRef.current?.setMuted(muted); // the global mute silences the announcer too
    announcerRef.current?.setEnabled(voiceOn);
    arcadeMusicRef.current?.setVolume(volume);
    arcadeMusicRef.current?.setMuted(muted);
    rooftopMusicRef.current?.setVolume(volume);
    rooftopMusicRef.current?.setMuted(muted);
    floorMusicRef.current?.setVolume(volume);
    floorMusicRef.current?.setMuted(muted);
    if (!loaded) return;
    try { localStorage.setItem(AUDIO_KEY, JSON.stringify({ volume, muted, sfx: sfxOn, voice: voiceOn })); } catch { /* ignore */ }
  }, [volume, muted, sfxOn, voiceOn, loaded]);

  // closing a game window (or leaving Floor 2) cuts off whatever the announcer was saying
  useEffect(() => { if (arcade === null) announcerRef.current?.stop(); }, [arcade]);

  // Jukebox mood + window weather drive the music engine (and are remembered on this device).
  useEffect(() => {
    musicRef.current?.setMood(wstate.mood);
    musicRef.current?.setRain(wstate.weather === "rain");
    if (loaded && !world.isRemote) saveWorldPrefs(wstate); // online, the room's mood isn't "your" preference
  }, [wstate, wstate.mood, wstate.weather, entered, loaded, world]);

  // Upstairs, the cafe lofi gives way to each floor's own music: the Arcade's chiptune loop on Floor 2,
  // the Rooftop's piano, breeze and rain on Floor 3 (same volume + music toggle for all of them).
  useEffect(() => {
    musicRef.current?.setDucked(floor !== 1);
    arcadeMusicRef.current?.setActive(floor === 2 && arcade !== "beat"); // Beat Battle plays its own track
    rooftopMusicRef.current?.setActive(floor === 3);
  }, [floor, entered, arcade]);

  // Floor 8: you are only "in the ring" while the server says your name is in your corner (the bout ended, you were timed out, or you left the floor).
  useEffect(() => {
    if (boxSide === null) return;
    if (floor !== 8 || !net) { queueMicrotask(() => setBoxSide(null)); return; }
    return net.onBox((v) => setBoxSide((s) => (s !== null && v.names[s] === username ? s : null)));
  }, [boxSide, floor, net, username]);

  // Floors 4, 5, 7 and My Room get their own ambient loop; a music item switched on in a room (DJ booth, record player, soundbar) takes over.
  const homeVersion = useSyncExternalStore(net ? net.home.subscribe : noopSubscribe, () => (net && !net.closed ? net.home.version : 0), () => 0);
  useEffect(() => {
    const placed = net && !net.closed && floor === 6 ? net.home.room?.placed ?? [] : [];
    floorMusicRef.current?.setTrack((floor === 6 ? itemTrack(placed) : null) ?? floorTrack(floor));
  }, [floor, entered, net, homeVersion]);

  // Stop the audio if the player leaves the page.
  useEffect(() => () => { musicRef.current?.stop(); sfxRef.current?.stop(); announcerRef.current?.dispose(); arcadeMusicRef.current?.stop(); rooftopMusicRef.current?.stop(); floorMusicRef.current?.stop(); }, []);

  const selected = chars.find((c) => c.id === selectedId);

  // Rumours + guestbook: shared through the server when online, this device only when not.
  const rumourSource = useMemo(() => (net && !net.closed ? netRumours(net) : localRumours()), [net]);
  const bookSource = useMemo(() => (net && !net.closed ? netGuestbook(net) : localGuestbook(username)), [net, username]);

  const enter = () => {
    if (!selected) return;
    const name = getUsername(); // re-read on every join so a changed/new account name is never stale
    setUsername(name);
    initialRef.current = { username: name, pixels: selected.pixels };
    // Browsers only allow audio after a click, so we start it here.
    const music = (musicRef.current ??= new LofiPlayer());
    music.setVolume(volume);
    music.setMuted(muted);
    music.setMood(world.getState().mood);
    music.setRain(world.getState().weather === "rain");
    music.start();
    const sfx = (sfxRef.current ??= new Sfx());
    sfx.setVolume(volume);
    sfx.setMuted(muted);
    sfx.setEnabled(sfxOn);
    sfx.start();
    const ann = (announcerRef.current ??= new Announcer((cue) => sfxRef.current?.play(cue)));
    ann.setVolume(volume);
    ann.setMuted(muted);
    ann.setEnabled(voiceOn);
    ann.start();
    // the arcade crowd hears the announcer too: nearby NPCs cheer a jackpot or groan at a loss
    ann.subscribe((line) => handleRef.current?.crowdReact(moodOf(line)));
    const arc = (arcadeMusicRef.current ??= new ArcadeMusic());
    arc.setVolume(volume);
    arc.setMuted(muted);
    arc.start();
    const roof = (rooftopMusicRef.current ??= new RooftopMusic());
    roof.setVolume(volume);
    roof.setMuted(muted);
    roof.start();
    const fm = (floorMusicRef.current ??= new FloorMusic());
    fm.setVolume(volume);
    fm.setMuted(muted);
    fm.start();
    setActiveId(selected.id);
    setEntered(true);
    firstGoals.load(name);
    if (!arrivingRef.current) guides.request("intro", `intro.${name}`); // the spy walks a new player through the basics (once per name); after an arrival it waits for the cutscene
  };

  /** The train cutscene finished (or was skipped): now the spy intro (a new player's first time) and the floor tip may start. */
  const finishArrival = useCallback(() => {
    if (!arrivingRef.current) return;
    arrivingRef.current = false;
    setArriving(false);
    guides.request("intro", `intro.${getUsername()}`);
  }, []);

  const switchCharacter = (id: string) => {
    const c = chars.find((x) => x.id === id);
    if (!c) return;
    setSelectedId(id);
    setActiveId(id);
    handleRef.current?.setCharacter(c.pixels);
    (document.activeElement as HTMLElement | null)?.blur(); // so WASD keeps moving, not the dropdown
  };

  // Coming from the Character Studio: no "Enter the cafe" stop, walk straight in (the studio click already counts as the audio gesture).
  useEffect(() => {
    if (arriving && loaded && selected && !entered && !autoEnteredRef.current) { autoEnteredRef.current = true; enter(); }
  });

  const returning = guides.seen(`intro.${username}`);

  if (!loaded) return <div className="grid h-dvh place-items-center text-latte">Loading…</div>;

  // ---- nothing saved yet ----
  if (chars.length === 0) {
    return (
      <div className="grid h-dvh place-items-center p-4">
        <div className="px-panel max-w-md p-6 text-center">
          <h1 className="mb-4 font-pixel text-sm text-amber">Draw someone first</h1>
          <p className="mb-5">The cafe needs a character to walk around in. Draw one and save it, then come back.</p>
          <Link href="/create" className="px-btn inline-block">Open Character Studio</Link>
        </div>
      </div>
    );
  }

  // ---- on the way in from the studio: a dark beat, then the cutscene over the cafe ----
  if (arriving && !entered) return <div className="grid h-dvh place-items-center bg-[#1b1530] text-latte" role="status">All aboard…</div>;

  // ---- enter screen ----
  if (!entered) {
    return (
      <div className="grid h-dvh place-items-center p-4">
        <div className="px-panel w-full max-w-md p-6 text-center">
          <h1 className="mb-5 font-pixel text-sm text-amber">Pixel Cafe</h1>
          <div className="mx-auto mb-4 inline-block bg-bark p-3">
            {selected && <CharacterPreview pixels={selected.pixels} cols={GRID} scale={5} />}
          </div>
          <p className="text-latte">{returning ? "Welcome back! You'll walk in as" : "Welcome! You'll walk in as"}</p>
          <p className="mb-4 text-2xl">{username}</p>
          <label className="mb-5 block text-left">
            <span className="text-latte">Character</span>
            <select className="px-input mt-1" value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
              {chars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <button className="px-btn !px-6 !py-4 !text-sm" onClick={enter}>Enter the cafe</button>
          <p className="mt-4 text-latte">🎧 Sound on: lofi jazz and cafe ambience</p>
          <p className="mt-1 text-sm text-latte" data-testid="enter-hint">{returning ? "Need a refresher? Tap Tips in the corner, or Replay Tutorials in ⚙ Settings." : "Brand new? A little spy will show you around, and you can skip any tip."}</p>
          <p className="mt-2">
            <Link href="/create" className="text-amber underline">Edit characters</Link>
            {" · "}
            <Link href="/" className="text-amber underline">Home</Link>
          </p>
        </div>
      </div>
    );
  }

  // ---- in the cafe ----
  return (
    <div
      className="relative h-dvh w-full overflow-hidden bg-espresso"
      onClickCapture={(e) => {
        const el = (e.target as HTMLElement).closest("button");
        if (el && !el.closest("[data-nosfx]")) playSfx("click"); // soft click for every button
      }}
    >
      <div className={`absolute inset-0 ${vfx.dizzy && vfx.tilt ? "vial-t-both" : vfx.tilt ? "vial-t-tilt" : vfx.dizzy ? "vial-t-wobble" : ""}`}>
        <div ref={containerRef} className={`absolute inset-0 overflow-hidden ${vfx.pixel && vfx.kaleido ? "vial-f-neonkal" : vfx.pixel ? "vial-f-neon" : vfx.kaleido ? "vial-f-kaleido" : vfx.dizzy ? "vial-f-swirl" : ""}`} data-vials={Object.entries(vfx).filter(([, on]) => on).map(([k]) => k).join(" ")} />
      </div>
      {vfx.kaleido && <div className="vial-kaleido-overlay" aria-hidden />}
      {vfx.pixel && <div className="vial-scanlines" aria-hidden />}
      {vfx.mirage && <Hallucination />}

      {/* the whole left side is ONE column: the profile panel, then My Room and the pet menu underneath, so nothing can overlap the Cafe Bean readout */}
      <div className="absolute left-[max(0.75rem,env(safe-area-inset-left))] top-[max(0.75rem,env(safe-area-inset-top))] z-10 flex max-h-[calc(100%-1.5rem)] w-60 max-w-[46vw] flex-col max-lg:top-[calc(6.5rem+env(safe-area-inset-top))] max-lg:max-h-[calc(100%-11rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] gap-2 overflow-y-auto overflow-x-hidden" data-testid="left-hud">
      <div className="px-panel flex min-w-0 flex-col gap-2 p-3 text-lg">
        <span className="min-w-0 truncate text-amber" title={username}>{username}</span>
        <span className="min-w-0 break-words leading-tight text-mint" data-guide="floors" data-testid="floor-name" title={FLOOR_NAMES[floor]}>{FLOOR_NAMES[floor]}</span>
        {net && !net.closed && <MarketClock />}
        <span className="whitespace-nowrap text-latte" title="Fictional Cafe Beans: earn them making drinks, play with them on Floor 2">Beans: <b className="text-cream" data-testid="hud-beans">{netBeans >= 0 ? netBeans : beans}</b></span>
        <select
          className="px-input w-full min-w-0 !py-0.5 !text-lg"
          value={selectedId}
          onChange={(e) => switchCharacter(e.target.value)}
          aria-label="Switch character"
        >
          {chars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className="flex gap-2">
          <button className="px-btn secondary min-w-0 flex-1 !py-1" onClick={(e) => { setModal("outfits"); e.currentTarget.blur(); }} title="See outfits, vote for your favourite and check today's top three">
            👑 Outfits
          </button>
          <button className="px-btn secondary relative !px-2 !py-1" onClick={(e) => { setPhoneOpen((o) => !o); e.currentTarget.blur(); }} title="Pocket Phone (P)" aria-label={pgBadge ? "Phone, new posts" : "Phone"} aria-pressed={phoneOpen} data-testid="phone-button">
            📱
            {pgBadge && <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-[#05030c] bg-[#d9304a]" aria-hidden />}
          </button>
        </div>
        <TableStatus net={net} />
        <div className="flex gap-3">
          <Link href="/create" className="text-latte underline">Edit</Link>
          <Link href="/" className="text-latte underline">Leave</Link>
          <button className="text-amber underline" onClick={(e) => { guides.replay(floor === 6 ? "myroom" : (`floor${floor}` in GUIDES ? (`floor${floor}` as GuideId) : "intro")); e.currentTarget.blur(); }} title="Show the spy's tips for this floor again" data-testid="tips-button">Tips</button>
        </div>
      </div>
      {net && !net.closed && <HomeButtons net={net} flash={flash} sfx={playSfx} />}
      <FirstGoals />
      {net && !net.closed && <GoalLadder net={net} beans={netBeans >= 0 ? netBeans : beans} />}
      </div>

      <div className="px-panel absolute right-[max(0.75rem,env(safe-area-inset-right))] top-[max(0.75rem,env(safe-area-inset-top))] z-10 flex max-w-[calc(100vw-1.5rem-env(safe-area-inset-left)-env(safe-area-inset-right))] items-center gap-3 p-3 text-lg max-lg:left-[max(0.75rem,env(safe-area-inset-left))] max-lg:flex-wrap max-lg:justify-end max-lg:gap-1.5 max-lg:p-1.5 max-lg:text-base max-lg:[&_.px-btn]:!px-2 max-lg:[&_.px-btn]:!py-1 max-lg:[&_.px-btn]:!text-[0.6rem]" data-testid="right-hud">
        {floor === 2 && (
          <button
            className={`px-btn secondary ${tvMuted ? "" : "active"}`}
            onClick={(e) => { setTvMuted((m) => !m); e.currentTarget.blur(); }}
            aria-pressed={!tvMuted}
            title="Mute or unmute the Arcade TV commentary"
            data-testid="tv-mute" data-guide="tv-mute"
          >
            {tvMuted ? "📺 TV sound off" : "📺 TV sound on"}
          </button>
        )}
        <button
          className={`px-btn secondary ${muted ? "" : "active"}`}
          onClick={(e) => { setMuted((m) => !m); e.currentTarget.blur(); }}
          aria-pressed={!muted}
          title="Toggle music"
        >
          {muted ? "Music off" : "Music on"}
        </button>
        <input
          type="range" min={0} max={1} step={0.05}
          value={volume}
          onChange={(e) => { setVolume(Number(e.target.value)); if (muted) setMuted(false); e.currentTarget.blur(); }}
          className="w-24 accent-amber max-md:w-16"
          aria-label="Music volume"
        />
        <button
          className={`px-btn secondary ${sfxOn ? "active" : ""}`}
          onClick={(e) => { setSfxOn((v) => !v); e.currentTarget.blur(); }}
          aria-pressed={sfxOn}
          title="Toggle sound effects"
        >
          {sfxOn ? "SFX on" : "SFX off"}
        </button>
        <button
          className={`px-btn secondary ${voiceOn ? "active" : ""}`}
          onClick={(e) => { setVoiceOn((v) => !v); e.currentTarget.blur(); }}
          aria-pressed={voiceOn}
          title="Toggle the arena announcer voice (sound effects stay on the SFX switch)"
        >
          {voiceOn ? "Voice on" : "Voice off"}
        </button>
        <span className="hidden text-latte md:inline" title="Change it at the jukebox">♪ {moodName(wstate.mood)}</span>
        <OnlineBadge net={net} connecting={connecting} />
      </div>

      <div className="pointer-events-none absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 z-10 w-max min-w-[14rem] max-w-[min(46rem,calc(100vw-40rem))] -translate-x-1/2 bg-espresso/80 px-3 py-0.5 text-center text-base leading-tight text-latte max-md:hidden" data-testid="hint-bar">
        WASD move · E interact · G gift drink · 1-4 emotes
        {floor === 1 && " · E at the corkboard: read and pin Rumour Board notes · 👑 Outfits (top left): vote for a favourite"}
        {floor === 2 && " · E at a machine to play, sit at a table to join · E at the big screen to change the channel"}
        {floor === 3 && " · sit at the campfire (E) to roast · E at the telescope, photo stand or wall"}
        {floor === 7 && " · E at a trading desk opens the Trading Terminal · the pit reacts to the market"}
        {floor === 4 && " · sit at a party table (E) to play: NPCs join if you are solo · chat with the hosts"}
      </div>

      {toast && <div className="px-panel pointer-events-none absolute left-1/2 top-[6rem] z-20 -translate-x-1/2 px-4 py-2 text-xl text-mint" role="status">{toast}</div>}

      <ChatPanel net={net} disabled={anyModal} onTypingChange={setChatting} />

      {modal === "board" && <RumourBoard source={rumourSource} onClose={closeModal} />}
      {modal === "posters" && <PosterWall net={net && !net.closed ? net : null} onClose={closeModal} sfx={playSfx} />}
      {modal === "order" && (
        <DrinkMaker
          onClose={closeModal}
          sfx={playSfx}
          onServe={(drink, rating) => { handleRef.current?.serveDrink(drink, rating); setModal(null); }}
          onChat={() => { handleRef.current?.talkToBarista(); setModal(null); }}
        />
      )}
      {modal === "jukebox" && <JukeboxMenu world={world} onClose={closeModal} sfx={playSfx} />}
      {pgmLive && net && !net.closed && <PixelGamesHud net={net} />}
      {phoneOpen && !pgmLive && <PocketPhone net={net && !net.closed ? net : null} floor={floor} snapshot={takeSnapshot} flash={flash} onClose={() => setPhoneOpen(false)} />}
      <SpyGuide />
      {arriving && selected && <TrainArrival pixels={selected.pixels} onDone={finishArrival} />}
      {modal === "floors" && (
        <FloorPicker
          current={floor}
          onClose={closeModal}
          onPick={(f) => { setModal(null); handleRef.current?.travel(f); }}
        />
      )}
      {modal === "outfits" && <OutfitBoard net={net && !net.closed ? net : null} onClose={closeModal} sfx={playSfx} />}
      {modal === "guestbook" && <Guestbook username={username} source={bookSource} onClose={closeModal} sfx={playSfx} />}
      {arcade && net && !net.closed && (
        <ArcadeHost
          game={arcade}
          arg={arcadeArg}
          net={net}
          onClose={() => setArcade(null)}
          sfx={playSfx}
          announce={announce}
          onStand={() => { handleRef.current?.standUp(); setArcade(null); }}
        />
      )}
      {rooftop && net && !net.closed && (
        <RooftopHost
          game={rooftop}
          net={net}
          onClose={() => setRooftop(null)}
          sfx={playSfx}
          onOpen={(g) => setRooftop(g)}
        />
      )}
      {live && (
        <>
          <FlashBanners live={live} floor={floor} />
          <VialBadges live={live} flash={flash} sfx={playSfx} />
          <Hotbar live={live} enabled={!anyModal && !chatting} sfx={playSfx} toast={flash} onScratch={setScratch} />
        </>
      )}
      {net && !net.closed && <HomeHud net={net} flash={flash} sfx={playSfx} />}
      {mart && live && (
        <MartWindow live={live} home={net && !net.closed ? net.home : null} beans={netBeans >= 0 ? netBeans : beans} aisle={mart} onClose={() => setMart(null)} sfx={playSfx} onScratch={(c) => { setMart(null); setScratch(c); }} />
      )}
      {floor === 8 && net && !net.closed && <BoxingHud net={net} side={boxSide} name={username} sfx={playSfx} onLeave={() => { void net.boxCall("box:leave"); setBoxSide(null); }} />}
      {vialShop && live && <VialShop live={live} beans={netBeans >= 0 ? netBeans : beans} onClose={() => setVialShop(false)} sfx={playSfx} />}
      {scratch && (
        <div className="fixed inset-0 z-30 grid place-items-center bg-black/65 p-3" role="dialog" aria-modal="true" aria-label="Scratch-off ticket">
          <div className="px-panel w-full max-w-md p-4">
            <h2 className="mb-3 font-pixel text-xs text-amber">LUCKY BEAN SCRATCH-OFF</h2>
            <Scratch card={scratch} onScratch={() => playSfx("scratch")} onDone={() => { if (scratch.prize > 0) playSfx("jackpot"); setScratch(null); }} />
            <p className="mt-2 text-sm text-latte">Fictional Cafe Beans only. Your prize was already added to your balance.</p>
          </div>
        </div>
      )}
      {party && net && !net.closed && (
        <PartyHost kind={party} net={net} onClose={() => setParty(null)} onStand={() => { handleRef.current?.standUp(); setParty(null); }} sfx={playSfx} announce={announce} />
      )}
      {net && !net.closed && <NewsButton open={newsOpen} onToggle={() => setNewsOpen((v) => !v)} />}
      {newsOpen && net && !net.closed && <NewsDrawer onClose={() => setNewsOpen(false)} />}
      {trader && net && !net.closed && <TraderCard net={net} traderId={trader.id} onClose={() => setTrader(null)} onSay={(text) => handleRef.current?.npcSay(trader.npc, text)} />}
      {exchange && floor === 7 && net && !net.closed && <Terminal net={net} onClose={() => setExchange(false)} sfx={playSfx} onGazette={(sym) => setGazette(sym)} />}
      {gazette !== false && floor === 7 && net && !net.closed && <Gazette net={net} initialSym={gazette} onClose={() => setGazette(false)} sfx={playSfx} />}
      {tipster && floor === 7 && net && !net.closed && <TipsterShop net={net} onClose={() => setTipster(false)} sfx={playSfx} flash={flash} />}
      {modal === "game" && <TableGame world={world} me={net?.occupant ?? PLAYER_ID} nameOf={net ? (o) => net.nameOf(o) : undefined} onClose={closeModal} sfx={playSfx} />}
    </div>
  );
}
