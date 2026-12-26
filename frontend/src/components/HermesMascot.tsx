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
const DEG = Math.PI / 180;

// Articulated joint pivots in 256x256 rig coordinate space
const PIVOT = {
  head: { x: 144, y: 49 },
  wandArm: { x: 129, y: 69 },
  leftArm: { x: 173, y: 69 },
  coatL: { x: 120, y: 136 },
  coatR: { x: 172, y: 138 },
  wandTipLocal: { x: 75, y: 146 },
} as const;

const RIG_URLS = {
  torso: "/sprites/rig/rig-torso.png",
  coatL: "/sprites/rig/rig-coat-l.png",
  coatR: "/sprites/rig/rig-coat-r.png",
  armLeft: "/sprites/rig/rig-arm-left.png",
  armWand: "/sprites/rig/rig-arm-wand.png",
  headIdle: "/sprites/rig/rig-head-idle.png",
  headBlink: "/sprites/rig/rig-head-blink.png",
  headTalk: "/sprites/rig/rig-head-talk.png",
  headHappy: "/sprites/rig/rig-head-happy.png",
  oops: "/sprites/fg-oops.png",
} as const;

type RigKey = keyof typeof RIG_URLS;
type HeadKey = "headIdle" | "headBlink" | "headTalk" | "headHappy";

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

const rigCache: Partial<Record<RigKey, HTMLImageElement>> = {};
let cacheLoaded = false;

function preloadRig(onLoad: () => void) {
  if (typeof window === "undefined") return;
  if (!cacheLoaded) {
    cacheLoaded = true;
    (Object.keys(RIG_URLS) as RigKey[]).forEach((k) => {
      const img = new Image();
      img.onload = onLoad;
      img.src = RIG_URLS[k];
      rigCache[k] = img;
    });
  }
}

function drawPart(
  ctx: CanvasRenderingContext2D,
  key: RigKey,
  pivotX: number,
  pivotY: number,
  angleDeg: number,
  floatY: number,
  extraY = 0,
  alpha = 1
) {
  const img = rigCache[key];
  if (!img || !img.complete || img.naturalWidth === 0 || alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(pivotX, pivotY + floatY + extraY);
  if (angleDeg !== 0) ctx.rotate(angleDeg * DEG);
  ctx.drawImage(img, -pivotX, -pivotY);
  ctx.restore();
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
    preloadRig(() => {});
    return () => {
      if (pokeTimerRef.current !== null) window.clearTimeout(pokeTimerRef.current);
      if (dwellTimerRef.current !== null) window.clearTimeout(dwellTimerRef.current);
    };
  }, []);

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
      burstCountRef.current += 10;
    }
  }, [effectiveMood]);

  // 60 FPS Live2D-style articulated spring rig + live wand-tip particle emitter
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;

    // Continuous spring-interpolated joint state
    let floatY = 0;
    let headAngle = 0;
    let wandArmAngle = 0;
    let leftArmAngle = 0;
    let coatLAngle = 0;
    let coatRAngle = 0;
    let oopsAlpha = 0;

    // Natural eye-blink scheduler
    let nextBlinkAt = 3.2 + Math.random() * 2.5;
    let blinkEndAt = -1;

    // Live wand-tip magic particles
    const particles: Particle[] = [];
    let spawnAcc = 0;

    const render = (now: number) => {
      rafId = window.requestAnimationFrame(render);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const t = (now - startTime) / 1000;
      const m = moodRef.current;

      // Mood target poses + organic breathing
      const isCast =
        m === "cast-obsidian" ||
        m === "cast-hindsight" ||
        m === "cast-sync" ||
        m === "working";
      const floatSpeed = isCast ? 2.4 : m === "sleepy" ? 1.15 : m === "streaming" ? 2.6 : 1.75;
      const floatAmp = isCast ? 6.0 : m === "sleepy" ? 2.5 : m === "streaming" ? 3.2 : 4.5;
      const targetFloatY = Math.sin(t * floatSpeed) * floatAmp;
      // 90° phase-lagged cloth sway feels genuinely weightless
      const clothLag = Math.cos(t * floatSpeed);

      let targetHead = Math.sin(t * 1.1) * 1.8;
      let targetWand = Math.sin(t * 1.45) * 2.5;
      let targetLeft = Math.cos(t * 1.3) * 2.0;
      let targetCoatL = -clothLag * 2.4 + Math.sin(t * 2.3) * 0.8;
      let targetCoatR = clothLag * 2.4 + Math.cos(t * 2.1) * 0.8;
      let targetOops = 0;

      if (m === "listening") {
        targetHead = 3.5 + Math.sin(t * 1.8) * 1.5;
        targetWand = 10 + Math.sin(t * 1.9) * 2.0;
        targetLeft = -6 + Math.sin(t * 1.6) * 1.5;
      } else if (m === "thinking" || m === "curious") {
        targetHead = 6.5 + Math.sin(t * 1.0) * 2.2;
        targetWand = 8 + Math.sin(t * 1.2) * 3.0;
        targetLeft = -24 + Math.sin(t * 1.1) * 2.5;
      } else if (m === "streaming") {
        targetHead = Math.sin(t * 4.4) * 3.4 + 1.5;
        targetWand = 24 + Math.sin(t * 3.8) * 6.5;
        targetLeft = -14 + Math.sin(t * 3.2 + 0.7) * 5.0;
      } else if (isCast) {
        targetHead = 2.0 + Math.sin(t * 2.0) * 1.8;
        targetWand = 44 + Math.sin(t * 3.2) * 5.5;
        targetLeft = -10 + Math.sin(t * 2.4) * 3.0;
        targetCoatL = -clothLag * 4.0 + Math.sin(t * 3.4) * 1.2;
        targetCoatR = clothLag * 4.0 + Math.cos(t * 3.1) * 1.2;
      } else if (m === "happy" || m === "celebrate") {
        targetHead = 3.0 + Math.sin(t * 5.0) * 2.5;
        targetWand = 34 + Math.sin(t * 5.6) * 6.0;
        targetLeft = -18 + Math.sin(t * 5.0) * 4.0;
      } else if (m === "surprised") {
        targetHead = -3.0;
        targetWand = 28;
        targetLeft = -14;
      } else if (m === "sleepy") {
        targetHead = -8.5 + Math.sin(t * 1.0) * 2.2;
        targetWand = -5 + Math.sin(t * 0.9) * 1.5;
        targetLeft = 2;
        targetCoatL = -clothLag * 1.8;
        targetCoatR = clothLag * 1.8;
      } else if (m === "oops") {
        targetOops = 1;
      }

      // Smooth exponential damping (infinite in-between frames!)
      floatY = lerpSmooth(floatY, targetFloatY, 5.5, dt);
      headAngle = lerpSmooth(headAngle, targetHead, 6.0, dt);
      wandArmAngle = lerpSmooth(wandArmAngle, targetWand, 5.0, dt);
      leftArmAngle = lerpSmooth(leftArmAngle, targetLeft, 5.0, dt);
      coatLAngle = lerpSmooth(coatLAngle, targetCoatL, 4.2, dt);
      coatRAngle = lerpSmooth(coatRAngle, targetCoatR, 4.2, dt);
      oopsAlpha = lerpSmooth(oopsAlpha, targetOops, 8.0, dt);

      // Periodic natural eye blink
      if (t >= nextBlinkAt && blinkEndAt < 0) {
        blinkEndAt = t + 0.14;
        nextBlinkAt = t + 3.6 + Math.random() * 2.8;
      }
      const isBlinking = blinkEndAt > 0 && t < blinkEndAt;
      if (blinkEndAt > 0 && t >= blinkEndAt) blinkEndAt = -1;

      let headKey: HeadKey = "headIdle";
      if (m === "sleepy" || isBlinking) {
        headKey = "headBlink";
      } else if (m === "happy" || m === "celebrate") {
        headKey = "headHappy";
      } else if (m === "streaming") {
        headKey = Math.sin(t * 14) > 0 ? "headTalk" : "headIdle";
      } else if (m === "surprised") {
        headKey = "headTalk";
      }

      // Compute live rotated wand-tip coordinates for exact particle emission
      const rad = wandArmAngle * DEG;
      const wx = PIVOT.wandTipLocal.x - PIVOT.wandArm.x;
      const wy = PIVOT.wandTipLocal.y - PIVOT.wandArm.y;
      const tipX = PIVOT.wandArm.x + wx * Math.cos(rad) - wy * Math.sin(rad);
      const tipY = PIVOT.wandArm.y + floatY + wx * Math.sin(rad) + wy * Math.cos(rad);

      // Emit mood-matched wand particles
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
        if (particles.length >= 42) return;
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

      // Draw frame with crisp 16-bit pixel sampling
      ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
      ctx.imageSmoothingEnabled = false;

      const rigAlpha = Math.max(0, 1 - oopsAlpha);
      if (rigAlpha > 0.01) {
        drawPart(ctx, "coatL", PIVOT.coatL.x, PIVOT.coatL.y, coatLAngle, floatY, 0, rigAlpha);
        drawPart(ctx, "coatR", PIVOT.coatR.x, PIVOT.coatR.y, coatRAngle, floatY, 0, rigAlpha);
        drawPart(ctx, "torso", 0, 0, 0, floatY, 0, rigAlpha);
        drawPart(ctx, "armLeft", PIVOT.leftArm.x, PIVOT.leftArm.y, leftArmAngle, floatY, 0, rigAlpha);
        drawPart(ctx, "armWand", PIVOT.wandArm.x, PIVOT.wandArm.y, wandArmAngle, floatY, 0, rigAlpha);
        drawPart(ctx, headKey, PIVOT.head.x, PIVOT.head.y, headAngle, floatY, 0, rigAlpha);

        // Live radial wand-tip magic glow
        const glowRadius = isCast ? 24 + Math.sin(t * 7) * 5 : m === "streaming" ? 16 + Math.sin(t * 6) * 3 : 11;
        const glowColor =
          m === "cast-obsidian"
            ? "rgba(192, 132, 252, 0.72)"
            : m === "cast-hindsight"
              ? "rgba(34, 211, 238, 0.7)"
              : m === "cast-sync"
                ? Math.sin(t * 4) > 0
                  ? "rgba(192, 132, 252, 0.7)"
                  : "rgba(34, 211, 238, 0.7)"
                : "rgba(251, 191, 36, 0.55)";

        const grad = ctx.createRadialGradient(tipX, tipY, 0, tipX, tipY, glowRadius);
        grad.addColorStop(0, glowColor);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.save();
        ctx.globalAlpha = rigAlpha;
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(tipX, tipY, glowRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (oopsAlpha > 0.01) {
        drawPart(ctx, "oops", 0, 0, 0, floatY * 0.5, 0, oopsAlpha);
      }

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
