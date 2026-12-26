import { useEffect, useRef, useState } from "react";

export type MascotMood =
  | "idle"
  | "listening"
  | "thinking"
  | "working"
  | "streaming"
  | "happy"
  | "oops";

interface Props {
  size?: "sm" | "md" | "lg" | "companion" | "prompt";
  mood?: MascotMood;
  onClick?: () => void;
  title?: string;
}

const SPRITE_URLS = {
  idle: "/sprites/fg-idle.png",
  happy: "/sprites/fg-happy.png",
  oops: "/sprites/fg-oops.png",
} as const;

let spritesPreloaded = false;
function preloadSprites() {
  if (spritesPreloaded || typeof window === "undefined") return;
  spritesPreloaded = true;
  Object.values(SPRITE_URLS).forEach((src) => {
    const img = new Image();
    img.src = src;
  });
}

export function HermesMascot({ size = "lg", mood = "idle", onClick, title }: Props) {
  const isLg = size === "lg";
  const isCompanion = size === "companion";
  const isPrompt = size === "prompt";
  const isMd = size === "md";
  const px = isLg ? 116 : isCompanion ? 84 : isPrompt ? 56 : isMd ? 48 : 38;

  const [hovered, setHovered] = useState(false);
  const [poked, setPoked] = useState(false);
  const [loopFrame, setLoopFrame] = useState(false);
  const pokeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    preloadSprites();
    return () => {
      if (pokeTimerRef.current !== null) window.clearTimeout(pokeTimerRef.current);
    };
  }, []);

  // Classic 2-frame JRPG talking / casting loop during streaming & working
  useEffect(() => {
    if (mood !== "streaming" && mood !== "working") {
      setLoopFrame(false);
      return;
    }
    const intervalMs = mood === "streaming" ? 400 : 520;
    const id = window.setInterval(() => {
      setLoopFrame((f) => !f);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [mood]);

  const effectiveMood: MascotMood = poked
    ? "happy"
    : mood === "idle" && hovered
      ? "happy"
      : mood;

  const spriteSrc =
    effectiveMood === "happy"
      ? SPRITE_URLS.happy
      : effectiveMood === "oops"
        ? SPRITE_URLS.oops
        : (effectiveMood === "streaming" || effectiveMood === "working") && loopFrame
          ? SPRITE_URLS.happy
          : SPRITE_URLS.idle;

  const active =
    effectiveMood === "thinking" ||
    effectiveMood === "working" ||
    effectiveMood === "streaming";

  const motionClass =
    effectiveMood === "streaming"
      ? "fg-talk-step"
      : effectiveMood === "working"
        ? "fg-cast-step"
        : effectiveMood === "oops"
          ? "fg-sigh-step"
          : effectiveMood === "listening"
            ? "translate-x-[1px]"
            : effectiveMood === "happy"
              ? "fg-poke-pop"
              : "fg-idle-step";

  const glowClass =
    effectiveMood === "oops"
      ? "drop-shadow-[0_4px_12px_rgba(96,165,250,0.22)]"
      : active || effectiveMood === "happy" || hovered || poked
        ? "drop-shadow-[0_6px_18px_rgba(245,158,11,0.34)]"
        : "drop-shadow-[0_4px_14px_rgba(147,51,234,0.28)]";

  const wrapClass = isLg
    ? `relative inline-flex items-center justify-center select-none shrink-0 transition-transform duration-150 ${
        onClick ? "cursor-pointer active:scale-95" : "cursor-default"
      } ${glowClass}`
    : isCompanion || isPrompt
      ? `relative inline-flex items-center justify-center select-none shrink-0 transition-transform duration-150 hover:scale-105 ${
          onClick ? "cursor-pointer active:scale-95" : "cursor-default"
        } ${glowClass}`
      : `relative inline-flex items-center justify-center rounded-lg bg-[#080808] border hover:border-amber-400/70 transition-colors p-0.5 select-none shrink-0 ${
          active
            ? "border-amber-400/55 shadow-[0_0_12px_rgba(245,158,11,0.22)]"
            : "border-purple-500/35"
        }`;

  function handleClick() {
    setPoked(true);
    if (pokeTimerRef.current !== null) window.clearTimeout(pokeTimerRef.current);
    pokeTimerRef.current = window.setTimeout(() => setPoked(false), 1600);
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
      <img
        src={spriteSrc}
        alt="Fairy Godfather"
        width={px}
        height={px}
        draggable={false}
        className={`fg-sprite w-full h-full object-contain pointer-events-none ${motionClass}`}
      />

      {/* Crisp 16-bit pixel overlays for extra mood clarity */}
      {effectiveMood === "thinking" && (isLg || isCompanion) && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <rect x="44" y="16" width="3" height="3" fill="#FDE047" className="hermes-thought-1" />
          <rect x="48" y="11" width="4" height="4" fill="#FDE047" className="hermes-thought-2" />
          <rect x="53" y="5" width="5" height="5" fill="#FEF08A" className="hermes-thought-3" />
        </svg>
      )}

      {effectiveMood === "working" && (isLg || isCompanion) && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <rect x="20" y="9" width="2" height="2" fill="#FEF08A" className="fg-pixel-spark" />
          <rect x="26" y="13" width="2" height="2" fill="#F59E0B" className="fg-pixel-spark" style={{ animationDelay: "180ms" }} />
          <rect x="18" y="16" width="2" height="2" fill="#FDE047" className="fg-pixel-spark" style={{ animationDelay: "320ms" }} />
          <rect x="23" y="6" width="2" height="2" fill="#FBBF24" className="fg-pixel-spark" style={{ animationDelay: "460ms" }} />
        </svg>
      )}

      {effectiveMood === "listening" && (isLg || isCompanion) && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <rect x="48" y="14" width="2" height="2" fill="#FDE68A" className="fg-pixel-spark" />
        </svg>
      )}

      {effectiveMood === "happy" && (isLg || isCompanion) && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M47 7h2v2h2v2h-2v2h-2v-2h-2V9h2V7z"
            fill="#FEF08A"
            className="fg-pixel-spark"
          />
          <rect x="17" y="6" width="2" height="2" fill="#FDE047" className="fg-pixel-spark" style={{ animationDelay: "220ms" }} />
          <rect x="52" y="16" width="2" height="2" fill="#F59E0B" className="fg-pixel-spark" style={{ animationDelay: "380ms" }} />
        </svg>
      )}
    </span>
  );
}
