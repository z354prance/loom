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

const SPRITE_URLS = {
  idle1: "/sprites/fg-idle-1.png",
  idle2: "/sprites/fg-idle-2.png",
  blink: "/sprites/fg-idle-blink.png",
  talk1: "/sprites/fg-talk-1.png",
  talk2: "/sprites/fg-talk-2.png",
  thinking: "/sprites/fg-thinking.png",
  obsidian1: "/sprites/fg-obsidian-1.png",
  obsidian2: "/sprites/fg-obsidian-2.png",
  hindsight1: "/sprites/fg-hindsight-1.png",
  hindsight2: "/sprites/fg-hindsight-2.png",
  happy: "/sprites/fg-happy.png",
  oops: "/sprites/fg-oops.png",
} as const;

type SpriteKey = keyof typeof SPRITE_URLS;

const URGENT_MOODS = new Set<MascotMood>(["happy", "celebrate", "oops", "surprised"]);
const MIN_MOOD_DWELL_MS = 900;

let spritesPreloaded = false;
function preloadSprites() {
  if (spritesPreloaded || typeof window === "undefined") return;
  spritesPreloaded = true;
  Object.values(SPRITE_URLS).forEach((src) => {
    const img = new Image();
    img.src = src;
  });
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
  const [frameTick, setFrameTick] = useState(0);
  const [blinking, setBlinking] = useState(false);
  const pokeTimerRef = useRef<number | null>(null);
  const dwellTimerRef = useRef<number | null>(null);
  const lastMoodChangeRef = useRef<number>(Date.now());
  const frameTickRef = useRef<number>(0);

  useEffect(() => {
    preloadSprites();
    return () => {
      if (pokeTimerRef.current !== null) window.clearTimeout(pokeTimerRef.current);
      if (dwellTimerRef.current !== null) window.clearTimeout(dwellTimerRef.current);
    };
  }, []);

  // Mood hysteresis: user-triggered reactions happen immediately,
  // while streaming/tool phase shifts respect a minimum 900ms dwell time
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

  // Hover only adds a subtle warm glow; clicking/poking triggers `happy`
  const effectiveMood: MascotMood =
    poked && settledMood === "idle" ? "happy" : settledMood;

  // Phase-locked, calm frame-by-frame timers (no cross-pose strobing)
  useEffect(() => {
    setFrameTick(0);
    frameTickRef.current = 0;

    let intervalMs: number | null = null;
    if (effectiveMood === "streaming") {
      intervalMs = 420;
    } else if (
      effectiveMood === "cast-obsidian" ||
      effectiveMood === "cast-hindsight"
    ) {
      intervalMs = 600;
    } else if (effectiveMood === "cast-sync") {
      intervalMs = 1400;
    } else if (effectiveMood === "idle" || effectiveMood === "listening") {
      // Exact half-period of the 3.6s vertical hover animation
      intervalMs = 1800;
    }

    if (intervalMs === null) return;
    const id = window.setInterval(() => {
      frameTickRef.current = (frameTickRef.current + 1) % 4;
      setFrameTick(frameTickRef.current);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [effectiveMood]);

  // Natural periodic eye blink (only while resting on idle1, never clashing with coat motion)
  useEffect(() => {
    if (effectiveMood !== "idle" && effectiveMood !== "listening") {
      setBlinking(false);
      return;
    }
    let alive = true;
    let blinkTimeout: number | undefined;
    let unblinkTimeout: number | undefined;

    const scheduleBlink = () => {
      const wait = 4200 + Math.random() * 2300;
      blinkTimeout = window.setTimeout(() => {
        if (!alive) return;
        if (frameTickRef.current % 2 !== 0) {
          scheduleBlink();
          return;
        }
        setBlinking(true);
        unblinkTimeout = window.setTimeout(() => {
          if (!alive) return;
          setBlinking(false);
          scheduleBlink();
        }, 140);
      }, wait);
    };

    scheduleBlink();
    return () => {
      alive = false;
      if (blinkTimeout !== undefined) window.clearTimeout(blinkTimeout);
      if (unblinkTimeout !== undefined) window.clearTimeout(unblinkTimeout);
    };
  }, [effectiveMood]);

  const isCasting =
    effectiveMood === "working" ||
    effectiveMood === "cast-obsidian" ||
    effectiveMood === "cast-hindsight" ||
    effectiveMood === "cast-sync";

  let activeLayer: SpriteKey;
  if (effectiveMood === "happy" || effectiveMood === "celebrate") {
    activeLayer = "happy";
  } else if (effectiveMood === "oops") {
    activeLayer = "oops";
  } else if (
    effectiveMood === "thinking" ||
    effectiveMood === "curious" ||
    effectiveMood === "working"
  ) {
    // General tools stay calmly on thinking (no obsidian<->talk strobing)
    activeLayer = "thinking";
  } else if (effectiveMood === "sleepy") {
    activeLayer = "blink";
  } else if (effectiveMood === "streaming") {
    activeLayer = frameTick % 2 === 0 ? "talk1" : "talk2";
  } else if (effectiveMood === "cast-obsidian") {
    activeLayer = frameTick % 2 === 0 ? "obsidian1" : "obsidian2";
  } else if (effectiveMood === "cast-hindsight") {
    activeLayer = frameTick % 2 === 0 ? "hindsight1" : "hindsight2";
  } else if (effectiveMood === "cast-sync") {
    activeLayer = frameTick % 2 === 0 ? "obsidian1" : "hindsight1";
  } else if (effectiveMood === "surprised") {
    activeLayer = "talk1";
  } else {
    activeLayer = blinking ? "blink" : frameTick % 2 === 0 ? "idle1" : "idle2";
  }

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

  // Tuned cross-fade speeds: crisp blinks, gentle coat billow, smooth mood fades
  const fadeClass = blinking
    ? "transition-opacity duration-75 ease-out"
    : effectiveMood === "idle" || effectiveMood === "listening" || effectiveMood === "cast-sync"
      ? "transition-opacity duration-500 ease-in-out"
      : effectiveMood === "streaming"
        ? "transition-opacity duration-150 ease-in-out"
        : "transition-opacity duration-300 ease-in-out";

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
      {/* Stacked preloaded sprite layers for silky zero-flicker animation */}
      <span className={`relative block w-full h-full pointer-events-none ${motionClass}`}>
        {(Object.keys(SPRITE_URLS) as SpriteKey[]).map((key) => (
          <img
            key={key}
            src={SPRITE_URLS[key]}
            alt={key === activeLayer ? "Fairy Godfather" : ""}
            aria-hidden={key === activeLayer ? undefined : "true"}
            width={px}
            height={px}
            draggable={false}
            className={`fg-sprite absolute inset-0 w-full h-full object-contain ${fadeClass} ${
              key === activeLayer ? "opacity-100" : "opacity-0"
            }`}
          />
        ))}
      </span>
    </span>
  );
}
