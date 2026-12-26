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
const CANVAS_SIZE = 256;
const COAT_START_Y = 144;
const FPS_STEP_MS = 1000 / 12; // 12 FPS crisp pixel-locked animation

const imageCache: Partial<Record<SpriteKey, HTMLImageElement>> = {};
let cacheInitialized = false;

function ensureImageCache(onLoad?: () => void) {
  if (typeof window === "undefined") return;
  if (!cacheInitialized) {
    cacheInitialized = true;
    (Object.keys(SPRITE_URLS) as SpriteKey[]).forEach((key) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => onLoad?.();
      img.src = SPRITE_URLS[key];
      imageCache[key] = img;
    });
  }
}

function drawRippledSprite(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  t: number,
  yOff: number,
  waveAmp: number,
  alpha: number
) {
  if (!img.complete || img.naturalWidth === 0 || alpha <= 0.01) return;
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = Math.min(1, Math.max(0, alpha));

  // Upper body/head/arms/wand: crisp and undistorted
  ctx.drawImage(
    img,
    0,
    0,
    CANVAS_SIZE,
    COAT_START_Y,
    0,
    yOff,
    CANVAS_SIZE,
    COAT_START_Y
  );

  // Lower billowing coat hems: 2px horizontal strips with pixel-snapped traveling wave
  const stripH = 2;
  const waveSpan = CANVAS_SIZE - COAT_START_Y;
  for (let sy = COAT_START_Y; sy < CANVAS_SIZE; sy += stripH) {
    const frac = (sy - COAT_START_Y) / waveSpan;
    const dx = Math.round(Math.sin(t * 2.6 - frac * 3.4) * frac * waveAmp);
    ctx.drawImage(
      img,
      0,
      sy,
      CANVAS_SIZE,
      stripH,
      dx,
      sy + yOff,
      CANVAS_SIZE,
      stripH
    );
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
  const [frameTick, setFrameTick] = useState(0);
  const [blinking, setBlinking] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pokeTimerRef = useRef<number | null>(null);
  const dwellTimerRef = useRef<number | null>(null);
  const lastMoodChangeRef = useRef<number>(Date.now());
  const frameTickRef = useRef<number>(0);

  // Smooth in-canvas cross-fade refs
  const activeLayerRef = useRef<SpriteKey>("idle1");
  const fromLayerRef = useRef<SpriteKey>("idle1");
  const toLayerRef = useRef<SpriteKey>("idle1");
  const blendRef = useRef<number>(1);
  const fadeDurRef = useRef<number>(0.24);
  const waveAmpRef = useRef<number>(2.2);
  const floatAmpRef = useRef<number>(3.5);
  const dirtyRef = useRef<boolean>(true);

  useEffect(() => {
    ensureImageCache(() => {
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

  // Hover only adds a subtle warm glow; clicking/poking triggers `happy`
  const effectiveMood: MascotMood =
    poked && settledMood === "idle" ? "happy" : settledMood;

  // Phase-locked frame-by-frame timers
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
      intervalMs = 1800;
    }

    if (intervalMs === null) return;
    const id = window.setInterval(() => {
      frameTickRef.current = (frameTickRef.current + 1) % 4;
      setFrameTick(frameTickRef.current);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [effectiveMood]);

  // Natural periodic eye blink (only while resting on idle1)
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

  // Push latest target layer & motion parameters to the 12 FPS canvas loop
  useEffect(() => {
    waveAmpRef.current = isCasting
      ? 3.0
      : effectiveMood === "sleepy" || effectiveMood === "oops"
        ? 1.2
        : 2.2;
    floatAmpRef.current = isCasting
      ? 4.5
      : effectiveMood === "streaming"
        ? 2.5
        : effectiveMood === "sleepy"
          ? 2.0
          : 3.5;

    if (activeLayer !== activeLayerRef.current) {
      fromLayerRef.current = toLayerRef.current;
      toLayerRef.current = activeLayer;
      activeLayerRef.current = activeLayer;
      blendRef.current = 0;
      fadeDurRef.current = blinking ? 0.08 : 0.24;
      dirtyRef.current = true;
    }
  }, [activeLayer, blinking, effectiveMood, isCasting]);

  // 12 FPS pixel-locked canvas renderer with continuous coat wave & smooth cross-fade
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let lastDraw = 0;
    const startTime = performance.now();

    const render = (now: number) => {
      rafId = window.requestAnimationFrame(render);
      if (!dirtyRef.current && now - lastDraw < FPS_STEP_MS) return;

      const dt = lastDraw === 0 ? 0.083 : Math.min(0.25, (now - lastDraw) / 1000);
      lastDraw = now;
      dirtyRef.current = false;

      if (blendRef.current < 1) {
        blendRef.current = Math.min(1, blendRef.current + dt / fadeDurRef.current);
      }

      const t = (now - startTime) / 1000;
      const yOff = Math.round(Math.sin(t * 1.8) * floatAmpRef.current);
      const waveAmp = waveAmpRef.current;
      const blend = blendRef.current;

      ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

      const fromImg = imageCache[fromLayerRef.current];
      const toImg = imageCache[toLayerRef.current];

      if (blend < 1 && fromImg && fromLayerRef.current !== toLayerRef.current) {
        drawRippledSprite(ctx, fromImg, t, yOff, waveAmp, 1 - blend);
      }
      if (toImg) {
        drawRippledSprite(ctx, toImg, t, yOff, waveAmp, blend);
      }
      ctx.globalAlpha = 1;
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const active =
    effectiveMood === "thinking" ||
    isCasting ||
    effectiveMood === "streaming";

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
              ? "drop-shadow-[0_4px_10px_rgba(147,51,234,0.18)] brightness-90"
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
        width={CANVAS_SIZE}
        height={CANVAS_SIZE}
        className="fg-sprite w-full h-full pointer-events-none"
      />
    </span>
  );
}
