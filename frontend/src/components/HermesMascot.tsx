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

const CANVAS_SIZE = 256;

const SPRITE_URLS = {
  idle: "/sprites/fg-idle-1.png",
  blink: "/sprites/fg-idle-blink.png",
  talk1: "/sprites/fg-talk-1.png",
  talk2: "/sprites/fg-talk-2.png",
  thinking: "/sprites/fg-thinking.png",
  obsidian: "/sprites/fg-obsidian-1.png",
  hindsight: "/sprites/fg-hindsight-1.png",
  happy: "/sprites/fg-happy.png",
  oops: "/sprites/fg-oops.png",
} as const;

type SpriteKey = keyof typeof SPRITE_URLS;

// Exact wand-tip coordinates in 256x256 space for each whole pose
const WAND_TIP: Record<SpriteKey, { x: number; y: number }> = {
  idle: { x: 75, y: 146 },
  blink: { x: 75, y: 146 },
  talk1: { x: 57, y: 74 },
  talk2: { x: 57, y: 74 },
  thinking: { x: 60, y: 148 },
  obsidian: { x: 42, y: 62 },
  hindsight: { x: 56, y: 52 },
  happy: { x: 61, y: 44 },
  oops: { x: 77, y: 68 },
};

const URGENT_MOODS = new Set<MascotMood>(["happy", "celebrate", "oops", "surprised"]);
const MIN_MOOD_DWELL_MS = 700;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  orbit: number;
}

const spriteCache: Partial<Record<SpriteKey, HTMLImageElement>> = {};
let cacheLoaded = false;

function preloadSprites() {
  if (typeof window === "undefined" || cacheLoaded) return;
  cacheLoaded = true;
  (Object.keys(SPRITE_URLS) as SpriteKey[]).forEach((k) => {
    const img = new Image();
    img.src = SPRITE_URLS[k];
    spriteCache[k] = img;
  });
}

function lerpSmooth(cur: number, target: number, speed: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-speed * dt));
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
  const moodRef = useRef<MascotMood>(mood);
  const burstCountRef = useRef<number>(0);

  useEffect(() => {
    preloadSprites();
    return () => {
      if (pokeTimerRef.current !== null) window.clearTimeout(pokeTimerRef.current);
      if (dwellTimerRef.current !== null) window.clearTimeout(dwellTimerRef.current);
    };
  }, []);

  // Calm mood hysteresis: instant clicks/reactions, 700ms dwell on stream/tool phase changes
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

  useEffect(() => {
    moodRef.current = effectiveMood;
    if (effectiveMood === "happy" || effectiveMood === "celebrate") {
      burstCountRef.current += 12;
    }
  }, [effectiveMood]);

  // 60 FPS whole-sprite renderer: zero cutouts/seams, silky cross-fades, live wand magic
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;

    let fromKey: SpriteKey = "idle";
    let toKey: SpriteKey = "idle";
    let blend = 1;
    let fadeDur = 0.28;

    let tipX = WAND_TIP.idle.x;
    let tipY = WAND_TIP.idle.y;

    let nextBlinkAt = 3.4 + Math.random() * 2.6;
    let blinkEndAt = -1;
    let lastTalkFlip = 0;
    let talkFrame = false;
    let lastSyncFlip = 0;
    let syncFrame = false;

    const particles: Particle[] = [];
    let spawnAcc = 0;

    const render = (now: number) => {
      rafId = window.requestAnimationFrame(render);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const t = (now - startTime) / 1000;
      const m = moodRef.current;

      const isCast =
        m === "cast-obsidian" ||
        m === "cast-hindsight" ||
        m === "cast-sync" ||
        m === "working";

      // Periodic natural eye blink while idle / listening
      if (t >= nextBlinkAt && blinkEndAt < 0) {
        blinkEndAt = t + 0.135;
        nextBlinkAt = t + 3.6 + Math.random() * 2.6;
      }
      const isBlinking = blinkEndAt > 0 && t < blinkEndAt;
      if (blinkEndAt > 0 && t >= blinkEndAt) blinkEndAt = -1;

      if (m === "streaming" && now - lastTalkFlip > 360) {
        lastTalkFlip = now;
        talkFrame = !talkFrame;
      }
      if (m === "cast-sync" && now - lastSyncFlip > 1600) {
        lastSyncFlip = now;
        syncFrame = !syncFrame;
      }

      let desiredKey: SpriteKey = "idle";
      if (m === "happy" || m === "celebrate") {
        desiredKey = "happy";
      } else if (m === "oops") {
        desiredKey = "oops";
      } else if (m === "thinking" || m === "curious" || m === "working") {
        desiredKey = "thinking";
      } else if (m === "sleepy") {
        desiredKey = "blink";
      } else if (m === "streaming") {
        desiredKey = talkFrame ? "talk2" : "talk1";
      } else if (m === "surprised") {
        desiredKey = "talk1";
      } else if (m === "cast-obsidian") {
        desiredKey = "obsidian";
      } else if (m === "cast-hindsight") {
        desiredKey = "hindsight";
      } else if (m === "cast-sync") {
        desiredKey = syncFrame ? "hindsight" : "obsidian";
      } else {
        desiredKey = isBlinking ? "blink" : "idle";
      }

      if (desiredKey !== toKey) {
        const blinkSwap =
          (desiredKey === "blink" && toKey === "idle") ||
          (desiredKey === "idle" && toKey === "blink");
        const talkSwap =
          (desiredKey === "talk1" || desiredKey === "talk2") &&
          (toKey === "talk1" || toKey === "talk2");
        fromKey = toKey;
        toKey = desiredKey;
        // Instant crisp swap for blinks & talk frames (zero alpha-dip flicker)
        if (blinkSwap || talkSwap) {
          blend = 1;
        } else {
          blend = 0;
          fadeDur = 0.24;
        }
      }

      if (blend < 1) {
        blend = Math.min(1, blend + dt / fadeDur);
      }

      // Smoothly glide the live wand-tip particle emitter between pose coordinates
      const targetTip = WAND_TIP[toKey];
      tipX = lerpSmooth(tipX, targetTip.x, 7.5, dt);
      tipY = lerpSmooth(tipY, targetTip.y, 7.5, dt);

      const spawnRate = isCast ? 24 : m === "happy" || m === "celebrate" ? 18 : m === "streaming" ? 12 : 4.5;
      spawnAcc += dt * spawnRate;

      const palette =
        m === "cast-obsidian"
          ? ["#c084fc", "#a855f7", "#e9d5ff", "#f3e8ff"]
          : m === "cast-hindsight"
            ? ["#22d3ee", "#67e8f9", "#a5f3fc", "#ecfeff"]
            : m === "cast-sync"
              ? ["#c084fc", "#22d3ee", "#f3e8ff", "#67e8f9"]
              : m === "oops"
                ? ["#94a3b8", "#cbd5e1"]
                : ["#fde047", "#f59e0b", "#fef08a"];

      const spawnParticle = (burst = false) => {
        if (particles.length >= 44) return;
        const a = Math.random() * Math.PI * 2;
        const spd = burst ? 26 + Math.random() * 44 : isCast ? 14 + Math.random() * 24 : 7 + Math.random() * 14;
        particles.push({
          x: tipX + (Math.random() - 0.5) * 4,
          y: tipY + (Math.random() - 0.5) * 4,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - (m === "oops" ? 16 : 10),
          life: 0,
          maxLife: burst ? 0.55 + Math.random() * 0.35 : 0.65 + Math.random() * 0.55,
          size: isCast || burst ? 2.4 + Math.random() * 1.8 : 1.6 + Math.random() * 1.2,
          color: palette[Math.floor(Math.random() * palette.length)],
          orbit: isCast ? (Math.random() < 0.5 ? 1 : -1) * (1.8 + Math.random() * 2.2) : 0,
        });
      };

      while (spawnAcc >= 1) {
        spawnAcc -= 1;
        spawnParticle(false);
      }
      while (burstCountRef.current > 0) {
        burstCountRef.current -= 1;
        spawnParticle(true);
      }

      // Draw crisp whole sprites fixed at (0,0) — GPU class handles smooth float (zero row shimmer)
      ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
      ctx.imageSmoothingEnabled = false;

      const fromImg = spriteCache[fromKey];
      const toImg = spriteCache[toKey];

      if (blend < 1 && fromImg?.complete && fromImg.naturalWidth > 0 && fromKey !== toKey) {
        // Equal-energy fade keeps combined opacity ~1.0 so cross-fades never dim/flash
        ctx.globalAlpha = Math.max(0, 1 - blend * blend);
        ctx.drawImage(fromImg, 0, 0);
      }
      if (toImg?.complete && toImg.naturalWidth > 0) {
        ctx.globalAlpha = blend < 1 ? Math.sqrt(blend) : 1;
        ctx.drawImage(toImg, 0, 0);
      }
      ctx.globalAlpha = 1;

      // Soft breathing radial wand-tip magic glow
      const glowRadius = isCast ? 24 + Math.sin(t * 7) * 5 : m === "streaming" ? 16 + Math.sin(t * 6) * 3 : 11;
      const glowColor =
        m === "cast-obsidian"
          ? "rgba(192, 132, 252, 0.7)"
          : m === "cast-hindsight"
            ? "rgba(34, 211, 238, 0.68)"
            : m === "cast-sync"
              ? Math.sin(t * 4) > 0
                ? "rgba(192, 132, 252, 0.68)"
                : "rgba(34, 211, 238, 0.68)"
              : m === "oops"
                ? "rgba(148, 163, 184, 0.25)"
                : "rgba(251, 191, 36, 0.5)";

      const grad = ctx.createRadialGradient(tipX, tipY, 0, tipX, tipY, glowRadius);
      grad.addColorStop(0, glowColor);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(tipX, tipY, glowRadius, 0, Math.PI * 2);
      ctx.fill();

      // Update & draw 60 FPS magic particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        if (p.orbit !== 0) {
          const dx = p.x - tipX;
          const dy = p.y - tipY;
          p.vx += -dy * p.orbit * dt;
          p.vy += dx * p.orbit * dt;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const lifeRatio = 1 - p.life / p.maxLife;
        ctx.save();
        ctx.globalAlpha = lifeRatio * lifeRatio * 0.92;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * lifeRatio), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };

    rafId = window.requestAnimationFrame(render);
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

  const glowClass =
    effectiveMood === "cast-obsidian"
      ? "drop-shadow-[0_4px_18px_rgba(168,85,247,0.45)]"
      : effectiveMood === "cast-hindsight"
        ? "drop-shadow-[0_4px_18px_rgba(34,211,238,0.42)]"
        : effectiveMood === "cast-sync"
          ? "drop-shadow-[0_4px_20px_rgba(192,132,252,0.48)]"
          : effectiveMood === "oops"
            ? "drop-shadow-[0_4px_12px_rgba(96,165,250,0.22)]"
            : effectiveMood === "sleepy"
              ? "drop-shadow-[0_4px_10px_rgba(147,51,234,0.18)] brightness-90"
              : effectiveMood === "celebrate"
                ? "drop-shadow-[0_5px_20px_rgba(251,191,36,0.42)]"
                : active || effectiveMood === "happy" || effectiveMood === "surprised" || hovered || poked
                  ? "drop-shadow-[0_5px_16px_rgba(245,158,11,0.28)]"
                  : "drop-shadow-[0_4px_14px_rgba(147,51,234,0.22)]";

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
    burstCountRef.current += 14;
    if (settledMood === "idle") {
      setPoked(true);
      if (pokeTimerRef.current !== null) window.clearTimeout(pokeTimerRef.current);
      pokeTimerRef.current = window.setTimeout(() => setPoked(false), 1400);
    }
    onClick?.();
  }

  const motionClass =
    effectiveMood === "streaming"
      ? "fg-talk-step"
      : isCasting
        ? "fg-cast-step"
        : effectiveMood === "sleepy"
          ? "fg-sleep-breathe"
          : effectiveMood === "oops"
            ? "fg-sigh-step"
            : "fg-idle-step";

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
        className={`fg-sprite w-full h-full pointer-events-none ${motionClass}`}
      />
    </span>
  );
}
