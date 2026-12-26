import { useEffect, useRef, useState } from "react";

export type MascotMood =
  | "idle"
  | "listening"
  | "thinking"
  | "working"
  | "cast-obsidian"
  | "cast-hindsight"
  | "cast-sync"
  | "streaming"
  | "happy"
  | "celebrate"
  | "surprised"
  | "sleepy"
  | "curious"
  | "oops";

interface Props {
  size?: "sm" | "md" | "lg" | "companion" | "prompt";
  variant?: "full" | "chibi";
  mood?: MascotMood;
  onClick?: () => void;
  onDoubleClick?: () => void;
  title?: string;
}

const FRAME_SIZE = 256;

const STRIP_URLS = {
  idle: "/sprites/fg-strip-idle.png",
  talk: "/sprites/fg-strip-talk.png",
  thinking: "/sprites/fg-strip-thinking.png",
  sleepy: "/sprites/fg-strip-sleepy.png",
  obsidian: "/sprites/fg-strip-obsidian.png",
  hindsight: "/sprites/fg-strip-hindsight.png",
} as const;

const STILL_URLS = {
  happy: "/sprites/fg-happy.png",
  oops: "/sprites/fg-oops.png",
} as const;

type StripKey = keyof typeof STRIP_URLS;
type StillKey = keyof typeof STILL_URLS;
type AnimKey = StripKey | StillKey | "sync";

const URGENT_MOODS = new Set<MascotMood>(["happy", "celebrate", "oops", "surprised"]);
const MIN_MOOD_DWELL_MS = 900;

const stripCache: Partial<Record<StripKey, HTMLImageElement>> = {};
const stillCache: Partial<Record<StillKey, HTMLImageElement>> = {};
let cacheReady = false;

function preloadAll(onLoad: () => void) {
  if (typeof window === "undefined") return;
  if (!cacheReady) {
    cacheReady = true;
    (Object.keys(STRIP_URLS) as StripKey[]).forEach((k) => {
      const img = new Image();
      img.onload = onLoad;
      img.src = STRIP_URLS[k];
      stripCache[k] = img;
    });
    (Object.keys(STILL_URLS) as StillKey[]).forEach((k) => {
      const img = new Image();
      img.onload = onLoad;
      img.src = STILL_URLS[k];
      stillCache[k] = img;
    });
  }
}

function moodToAnim(mood: MascotMood): AnimKey {
  switch (mood) {
    case "happy":
    case "celebrate":
      return "happy";
    case "oops":
      return "oops";
    case "thinking":
    case "curious":
    case "working":
      return "thinking";
    case "sleepy":
      return "sleepy";
    case "streaming":
    case "surprised":
      return "talk";
    case "cast-obsidian":
      return "obsidian";
    case "cast-hindsight":
      return "hindsight";
    case "cast-sync":
      return "sync";
    default:
      return "idle";
  }
}

export function HermesMascot({
  size = "lg",
  variant = "full",
  mood = "idle",
  onClick,
  onDoubleClick,
  title,
}: Props) {
  void variant;
  const isLg = size === "lg";
  const isCompanion = size === "companion";
  const isPrompt = size === "prompt";
  const isMd = size === "md";
  const px = isLg ? 168 : isCompanion ? 104 : isPrompt ? 64 : isMd ? 54 : 42;

  const [hovered, setHovered] = useState(false);
  const [poked, setPoked] = useState(false);
  const [settledMood, setSettledMood] = useState<MascotMood>(mood);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pokeTimerRef = useRef<number | null>(null);
  const dwellTimerRef = useRef<number | null>(null);
  const lastMoodChangeRef = useRef<number>(Date.now());

  // Strip player state stored in refs for silky rAF-driven playback
  const targetAnimRef = useRef<AnimKey>(moodToAnim(mood));
  const curStripRef = useRef<StripKey>("idle");
  const curFrameRef = useRef<number>(0);
  const phaseRef = useRef<"loop" | "enter" | "exit">("loop");
  const exitToRef = useRef<AnimKey | null>(null);
  const syncToggleRef = useRef<number>(0);
  const dirtyRef = useRef<boolean>(true);

  useEffect(() => {
    preloadAll(() => {
      dirtyRef.current = true;
    });
    return () => {
      if (pokeTimerRef.current !== null) window.clearTimeout(pokeTimerRef.current);
      if (dwellTimerRef.current !== null) window.clearTimeout(dwellTimerRef.current);
    };
  }, []);

  // Mood hysteresis: immediate user reactions, 900ms dwell for streaming/tool phase shifts
  useEffect(() => {
    if (dwellTimerRef.current !== null) {
      window.clearTimeout(dwellTimerRef.current);
      dwellTimerRef.current = null;
    }
    if (mood === settledMood) return;

    const elapsed = Date.now() - lastMoodChangeRef.current;
    if (URGENT_MOODS.has(mood) || elapsed >= MIN_MOOD_DWELL_MS) {
      lastMoodChangeRef.current = Date.now();
      setSettledMood(mood);
    } else {
      const wait = MIN_MOOD_DWELL_MS - elapsed;
      dwellTimerRef.current = window.setTimeout(() => {
        dwellTimerRef.current = null;
        lastMoodChangeRef.current = Date.now();
        setSettledMood(mood);
      }, wait);
    }
  }, [mood, settledMood]);

  const effectiveMood: MascotMood =
    poked && settledMood === "idle" ? "happy" : settledMood;

  // Transition cleanly between sequential strips (enter 0->1, loop 2->5, exit 1->0)
  useEffect(() => {
    const nextAnim = moodToAnim(effectiveMood);
    const prevAnim = targetAnimRef.current;
    if (nextAnim === prevAnim) return;
    targetAnimRef.current = nextAnim;
    dirtyRef.current = true;

    const isEnterExit = (a: AnimKey) =>
      a === "obsidian" || a === "hindsight" || a === "thinking";

    if (isEnterExit(nextAnim)) {
      curStripRef.current = nextAnim as StripKey;
      curFrameRef.current = 0;
      phaseRef.current = "enter";
      exitToRef.current = null;
    } else if (isEnterExit(prevAnim) && (nextAnim === "idle" || nextAnim === "sleepy")) {
      // Gracefully reverse enter frames (1 -> 0) before settling into idle/sleepy
      curStripRef.current = prevAnim as StripKey;
      curFrameRef.current = 1;
      phaseRef.current = "exit";
      exitToRef.current = nextAnim;
    } else if (nextAnim === "sync") {
      curStripRef.current = "obsidian";
      curFrameRef.current = 2;
      phaseRef.current = "loop";
      syncToggleRef.current = 0;
      exitToRef.current = null;
    } else if (nextAnim === "idle" || nextAnim === "talk" || nextAnim === "sleepy") {
      curStripRef.current = nextAnim;
      curFrameRef.current = 0;
      phaseRef.current = "loop";
      exitToRef.current = null;
    } else {
      phaseRef.current = "loop";
      exitToRef.current = null;
    }
  }, [effectiveMood]);

  // Crisp 8–10 FPS pixel-locked sprite-strip player (ZERO warping!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let lastStep = 0;

    const drawCurrent = () => {
      const anim = targetAnimRef.current;
      ctx.clearRect(0, 0, FRAME_SIZE, FRAME_SIZE);
      ctx.imageSmoothingEnabled = false;

      if (
        phaseRef.current === "exit" ||
        anim === "idle" ||
        anim === "talk" ||
        anim === "thinking" ||
        anim === "sleepy" ||
        anim === "obsidian" ||
        anim === "hindsight" ||
        anim === "sync"
      ) {
        const strip = stripCache[curStripRef.current];
        if (strip && strip.complete && strip.naturalWidth > 0) {
          const sx = curFrameRef.current * FRAME_SIZE;
          ctx.drawImage(
            strip,
            sx,
            0,
            FRAME_SIZE,
            FRAME_SIZE,
            0,
            0,
            FRAME_SIZE,
            FRAME_SIZE
          );
        }
      } else {
        const still = stillCache[anim as StillKey];
        if (still && still.complete && still.naturalWidth > 0) {
          ctx.drawImage(still, 0, 0, FRAME_SIZE, FRAME_SIZE);
        }
      }
    };

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);

      const anim = targetAnimRef.current;
      const stepMs =
        phaseRef.current === "enter" || phaseRef.current === "exit"
          ? 110 // ~9 FPS arm-raise/lower transitions
          : anim === "obsidian" || anim === "hindsight" || anim === "sync"
            ? 125 // 8 FPS swirling magic loops
            : anim === "talk"
              ? 155 // ~6.5 FPS lively speaking cycle
              : anim === "thinking"
                ? 240 // ~4.2 FPS thoughtful pondering loop
                : anim === "sleepy"
                  ? 420 // ~2.4 FPS peaceful breathing doze
                  : anim === "idle"
                    ? 280 // calm ~3.6 FPS floating coat wave
                    : 300;

      if (!dirtyRef.current && now - lastStep < stepMs) return;

      if (now - lastStep >= stepMs) {
        lastStep = now;
        if (phaseRef.current === "enter") {
          if (curFrameRef.current < 2) {
            curFrameRef.current += 1;
          }
          if (curFrameRef.current >= 2) {
            phaseRef.current = "loop";
          }
        } else if (phaseRef.current === "exit") {
          if (curFrameRef.current > 0) {
            curFrameRef.current -= 1;
          } else {
            phaseRef.current = "loop";
            const dest = exitToRef.current;
            exitToRef.current = null;
            if (dest === "idle" || dest === "talk" || dest === "sleepy") {
              curStripRef.current = dest;
              curFrameRef.current = 0;
            }
          }
        } else if (anim === "obsidian" || anim === "hindsight" || anim === "thinking") {
          // Loop frames 2 -> 3 -> 4 -> 5
          curFrameRef.current =
            curFrameRef.current >= 5 || curFrameRef.current < 2
              ? 2
              : curFrameRef.current + 1;
        } else if (anim === "sync") {
          if (curFrameRef.current >= 5 || curFrameRef.current < 2) {
            syncToggleRef.current = 1 - syncToggleRef.current;
            curStripRef.current = syncToggleRef.current === 0 ? "obsidian" : "hindsight";
            curFrameRef.current = 2;
          } else {
            curFrameRef.current += 1;
          }
        } else if (anim === "idle" || anim === "talk" || anim === "sleepy") {
          curFrameRef.current = (curFrameRef.current + 1) % 6;
        }
      }

      dirtyRef.current = false;
      drawCurrent();
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const isCasting =
    effectiveMood === "working" ||
    effectiveMood === "cast-obsidian" ||
    effectiveMood === "cast-hindsight" ||
    effectiveMood === "cast-sync";

  const active =
    effectiveMood === "thinking" ||
    isCasting ||
    effectiveMood === "streaming";

  const motionClass =
    effectiveMood === "streaming"
      ? "fg-talk-step"
      : isCasting
        ? "fg-cast-step"
        : effectiveMood === "celebrate"
          ? "fg-celebrate-hop"
          : effectiveMood === "surprised"
            ? "fg-startle-hop"
            : effectiveMood === "sleepy"
              ? "fg-sleep-breathe brightness-90"
              : effectiveMood === "oops"
                ? "fg-sigh-step"
                : effectiveMood === "happy"
                  ? "fg-poke-pop"
                  : "fg-idle-step";

  const glowClass =
    effectiveMood === "cast-obsidian"
      ? "drop-shadow-[0_4px_18px_rgba(168,85,247,0.48)]"
      : effectiveMood === "cast-hindsight"
        ? "drop-shadow-[0_4px_18px_rgba(34,211,238,0.45)]"
        : effectiveMood === "cast-sync"
          ? "drop-shadow-[0_4px_20px_rgba(192,132,252,0.5)]"
          : effectiveMood === "oops"
            ? "drop-shadow-[0_4px_12px_rgba(96,165,250,0.22)]"
            : effectiveMood === "sleepy"
              ? "drop-shadow-[0_4px_10px_rgba(147,51,234,0.18)]"
              : effectiveMood === "celebrate"
                ? "drop-shadow-[0_5px_20px_rgba(251,191,36,0.42)]"
                : active || effectiveMood === "happy" || effectiveMood === "surprised" || hovered || poked
                  ? "drop-shadow-[0_5px_16px_rgba(245,158,11,0.3)]"
                  : "drop-shadow-[0_4px_14px_rgba(147,51,234,0.24)]";

  const wrapClass =
    isLg || isMd || isCompanion || isPrompt
      ? `relative inline-flex items-center justify-center select-none shrink-0 transition-[transform,filter] duration-300 ease-out ${
          onClick ? "cursor-pointer active:scale-95" : "cursor-default"
        } ${glowClass}`
      : `relative inline-flex items-center justify-center rounded-lg bg-[#080808] border hover:border-amber-400/70 transition-colors p-0.5 select-none shrink-0 ${
          active
            ? "border-amber-400/55 shadow-[0_0_12px_rgba(245,158,11,0.22)]"
            : "border-purple-500/35"
        }`;

  function handleClick() {
    if (settledMood === "idle") {
      setPoked(true);
      if (pokeTimerRef.current !== null) window.clearTimeout(pokeTimerRef.current);
      pokeTimerRef.current = window.setTimeout(() => setPoked(false), 1400);
    }
    onClick?.();
  }

  return (
    <span
      className={wrapClass}
      style={{ width: px, height: px }}
      aria-label={onClick ? "Fairy Godfather" : undefined}
      aria-hidden={onClick ? undefined : "true"}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      title={title}
      onClick={onClick ? handleClick : undefined}
      onDoubleClick={onDoubleClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handleClick();
              }
            }
          : undefined
      }
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <canvas
        ref={canvasRef}
        width={FRAME_SIZE}
        height={FRAME_SIZE}
        className={`fg-sprite w-full h-full pointer-events-none ${motionClass}`}
      />
    </span>
  );
}
