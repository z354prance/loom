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
  mood?: MascotMood;
  onClick?: () => void;
  onDoubleClick?: () => void;
  title?: string;
}

/**
 * Swap in additional bespoke pose sprites here whenever generated:
 *   listening: "/sprites/fg-listening.png",
 *   thinking:  "/sprites/fg-thinking.png",
 *   working:   "/sprites/fg-working.png",
 *   streaming: "/sprites/fg-streaming.png",
 *   sleepy:    "/sprites/fg-sleepy.png",
 */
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

type IdleEmote = "glint" | "note" | null;

export function HermesMascot({
  size = "lg",
  mood = "idle",
  onClick,
  onDoubleClick,
  title,
}: Props) {
  const isLg = size === "lg";
  const isCompanion = size === "companion";
  const isPrompt = size === "prompt";
  const isMd = size === "md";
  const px = isLg ? 168 : isCompanion ? 104 : isPrompt ? 64 : isMd ? 54 : 42;
  const showOverlays = isLg || isCompanion;

  const [hovered, setHovered] = useState(false);
  const [poked, setPoked] = useState(false);
  const [burstKey, setBurstKey] = useState(0);
  const [idleEmote, setIdleEmote] = useState<IdleEmote>(null);
  const pokeTimerRef = useRef<number | null>(null);
  const prevMoodRef = useRef<MascotMood>(mood);

  useEffect(() => {
    preloadSprites();
    return () => {
      if (pokeTimerRef.current !== null) window.clearTimeout(pokeTimerRef.current);
    };
  }, []);

  // Trigger a wand sparkle burst whenever entering celebrate
  useEffect(() => {
    if (mood === "celebrate" && prevMoodRef.current !== "celebrate") {
      setBurstKey((k) => k + 1);
    }
    prevMoodRef.current = mood;
  }, [mood]);

  // Spontaneous idle life: subtle wand glint or pixel music note every ~14s
  useEffect(() => {
    if (mood !== "idle" || hovered || poked || !showOverlays) {
      setIdleEmote(null);
      return;
    }
    let clearTimer: number | null = null;
    const id = window.setInterval(() => {
      setIdleEmote(Math.random() < 0.55 ? "glint" : "note");
      clearTimer = window.setTimeout(() => setIdleEmote(null), 1800);
    }, 14000);
    return () => {
      window.clearInterval(id);
      if (clearTimer !== null) window.clearTimeout(clearTimer);
    };
  }, [mood, hovered, poked, showOverlays]);

  const effectiveMood: MascotMood = poked && mood === "idle"
    ? "happy"
    : mood === "idle" && hovered
      ? "happy"
      : mood;

  const isCasting =
    effectiveMood === "working" ||
    effectiveMood === "cast-obsidian" ||
    effectiveMood === "cast-hindsight" ||
    effectiveMood === "cast-sync";

  const activeLayer: keyof typeof SPRITE_URLS =
    effectiveMood === "happy" || effectiveMood === "celebrate"
      ? "happy"
      : effectiveMood === "oops"
        ? "oops"
        : "idle";

  const auraColor =
    effectiveMood === "cast-obsidian"
      ? "rgba(168, 85, 247, 0.65)"
      : effectiveMood === "cast-hindsight"
        ? "rgba(34, 211, 238, 0.6)"
        : effectiveMood === "cast-sync"
          ? "rgba(192, 132, 252, 0.68)"
          : effectiveMood === "working" || effectiveMood === "streaming"
            ? "rgba(251, 191, 36, 0.5)"
            : null;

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
                : effectiveMood === "listening"
                  ? "translate-x-[1px]"
                  : effectiveMood === "happy"
                    ? "fg-poke-pop"
                    : "fg-idle-step";

  const glowClass =
    effectiveMood === "cast-obsidian"
      ? "drop-shadow-[0_6px_22px_rgba(168,85,247,0.52)]"
      : effectiveMood === "cast-hindsight"
        ? "drop-shadow-[0_6px_22px_rgba(34,211,238,0.48)]"
        : effectiveMood === "cast-sync"
          ? "drop-shadow-[0_6px_24px_rgba(192,132,252,0.52)]"
          : effectiveMood === "oops"
            ? "drop-shadow-[0_4px_12px_rgba(96,165,250,0.22)]"
            : effectiveMood === "sleepy"
              ? "drop-shadow-[0_4px_10px_rgba(147,51,234,0.18)]"
              : effectiveMood === "celebrate"
                ? "drop-shadow-[0_6px_22px_rgba(251,191,36,0.48)]"
                : active || effectiveMood === "happy" || effectiveMood === "surprised" || hovered || poked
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
    setBurstKey((k) => k + 1);
    if (mood === "idle") {
      setPoked(true);
      if (pokeTimerRef.current !== null) window.clearTimeout(pokeTimerRef.current);
      pokeTimerRef.current = window.setTimeout(() => setPoked(false), 1400);
    }
    onClick?.();
  }

  function handleDoubleClick() {
    setBurstKey((k) => k + 1);
    onDoubleClick?.();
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
      onDoubleClick={onDoubleClick ? handleDoubleClick : undefined}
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
      {/* Soft breathing wand-tip magic aura when casting or streaming */}
      {auraColor && showOverlays && (
        <span
          aria-hidden="true"
          className="fg-wand-aura absolute pointer-events-none rounded-full"
          style={{
            left: "20%",
            top: "14%",
            width: "26%",
            height: "26%",
            background: `radial-gradient(circle, ${auraColor} 0%, transparent 72%)`,
          }}
        />
      )}

      {/* Stacked sprite layers cross-fade smoothly so pose changes never snap */}
      <span className={`relative block w-full h-full pointer-events-none ${motionClass}`}>
        {(Object.keys(SPRITE_URLS) as Array<keyof typeof SPRITE_URLS>).map((key) => (
          <img
            key={key}
            src={SPRITE_URLS[key]}
            alt={key === activeLayer ? "Fairy Godfather" : ""}
            aria-hidden={key === activeLayer ? undefined : "true"}
            width={px}
            height={px}
            draggable={false}
            className={`fg-sprite absolute inset-0 w-full h-full object-contain transition-opacity duration-200 ease-out ${
              key === activeLayer ? "opacity-100" : "opacity-0"
            }`}
          />
        ))}
      </span>

      {/* Wand-tip pixel sparkle burst (on click, double-click, or celebrate) */}
      {burstKey > 0 && showOverlays && (
        <svg
          key={burstKey}
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <rect x="20" y="13" width="3" height="3" fill="#FEF08A" className="fg-burst-1" />
          <rect x="21" y="13" width="2" height="2" fill="#F59E0B" className="fg-burst-2" />
          <rect x="20" y="14" width="3" height="3" fill="#C084FC" className="fg-burst-3" />
          <rect x="21" y="14" width="2" height="2" fill="#FDE047" className="fg-burst-4" />
          <rect x="19" y="13" width="2" height="2" fill="#FBBF24" className="fg-burst-5" />
          <rect x="21" y="12" width="2" height="2" fill="#E9D5FF" className="fg-burst-6" />
        </svg>
      )}

      {/* Ambient idle life micro-emotes */}
      {effectiveMood === "idle" && idleEmote === "glint" && showOverlays && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M19 6h1v3h3v1h-3v3h-1v-3h-3V9h3V6z"
            fill="#FEF08A"
            className="fg-emote-pop"
          />
        </svg>
      )}

      {effectiveMood === "idle" && idleEmote === "note" && showOverlays && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <g className="fg-zzz-float">
            <rect x="49" y="10" width="2" height="6" fill="#FDE68A" />
            <rect x="49" y="8" width="5" height="2" fill="#FDE68A" />
            <rect x="53" y="9" width="2" height="5" fill="#FDE68A" />
            <rect x="47" y="14" width="3" height="2" fill="#F59E0B" />
            <rect x="51" y="13" width="3" height="2" fill="#F59E0B" />
          </g>
        </svg>
      )}

      {/* Mood-specific 16-bit pixel overlays */}
      {effectiveMood === "thinking" && showOverlays && (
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

      {effectiveMood === "working" && showOverlays && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <rect x="20" y="9" width="2" height="2" fill="#FEF08A" className="fg-pixel-spark" />
          <rect x="26" y="13" width="2" height="2" fill="#C084FC" className="fg-pixel-spark" style={{ animationDelay: "160ms" }} />
          <rect x="17" y="16" width="2" height="2" fill="#F59E0B" className="fg-pixel-spark" style={{ animationDelay: "300ms" }} />
          <rect x="23" y="5" width="2" height="2" fill="#FDE047" className="fg-pixel-spark" style={{ animationDelay: "440ms" }} />
          <rect x="14" y="11" width="2" height="2" fill="#E9D5FF" className="fg-pixel-spark" style={{ animationDelay: "580ms" }} />
        </svg>
      )}

      {/* Obsidian magic cast: royal violet crystal shard + rising amethyst runes */}
      {effectiveMood === "cast-obsidian" && showOverlays && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          {/* Floating 16-bit Obsidian crystal shard */}
          <g className="fg-rune-float">
            <rect x="49" y="4" width="3" height="2" fill="#F3E8FF" />
            <rect x="47" y="6" width="7" height="3" fill="#C084FC" />
            <rect x="46" y="9" width="9" height="4" fill="#A855F7" />
            <rect x="47" y="13" width="7" height="3" fill="#7E22CE" />
            <rect x="49" y="16" width="3" height="2" fill="#581C87" />
            <rect x="48" y="8" width="2" height="4" fill="#E9D5FF" />
          </g>
          {/* Wand-tip violet spell motes */}
          <rect x="20" y="14" width="2.5" height="2.5" fill="#E9D5FF" className="fg-spell-rise" />
          <rect x="25" y="11" width="2" height="2" fill="#C084FC" className="fg-spell-rise" style={{ animationDelay: "220ms" }} />
          <rect x="16" y="12" width="2.5" height="2.5" fill="#A855F7" className="fg-spell-rise" style={{ animationDelay: "440ms" }} />
          <rect x="22" y="8" width="2" height="2" fill="#F3E8FF" className="fg-spell-rise" style={{ animationDelay: "660ms" }} />
          <rect x="14" y="17" width="2" height="2" fill="#7E22CE" className="fg-spell-rise" style={{ animationDelay: "880ms" }} />
        </svg>
      )}

      {/* Hindsight magic cast: astral cyan memory orb + drifting cyan wisps */}
      {effectiveMood === "cast-hindsight" && showOverlays && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          {/* Floating 16-bit astral memory orb / eye */}
          <g className="fg-rune-float">
            <rect x="47" y="6" width="8" height="8" fill="#0E7490" />
            <rect x="45" y="8" width="12" height="4" fill="#22D3EE" />
            <rect x="48" y="5" width="6" height="10" fill="#22D3EE" />
            <rect x="49" y="8" width="4" height="4" fill="#ECFEFF" />
            <rect x="50" y="9" width="2" height="2" fill="#0891B2" />
          </g>
          {/* Wand-tip cyan memory wisps */}
          <rect x="20" y="14" width="2.5" height="2.5" fill="#ECFEFF" className="fg-spell-rise" />
          <rect x="25" y="11" width="2" height="2" fill="#67E8F9" className="fg-spell-rise" style={{ animationDelay: "220ms" }} />
          <rect x="16" y="12" width="2.5" height="2.5" fill="#22D3EE" className="fg-spell-rise" style={{ animationDelay: "440ms" }} />
          <rect x="22" y="8" width="2" height="2" fill="#A5F3FC" className="fg-spell-rise" style={{ animationDelay: "660ms" }} />
          <rect x="14" y="17" width="2" height="2" fill="#38BDF8" className="fg-spell-rise" style={{ animationDelay: "880ms" }} />
        </svg>
      )}

      {/* Dual-element sync cast: Obsidian violet + Hindsight cyan weave */}
      {effectiveMood === "cast-sync" && showOverlays && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          {/* Mini crystal (violet) + mini orb (cyan) */}
          <g className="fg-rune-float">
            <rect x="45" y="6" width="3" height="2" fill="#E9D5FF" />
            <rect x="44" y="8" width="5" height="4" fill="#A855F7" />
            <rect x="45" y="12" width="3" height="2" fill="#7E22CE" />
          </g>
          <g className="fg-rune-float" style={{ animationDelay: "450ms" }}>
            <rect x="52" y="7" width="6" height="6" fill="#22D3EE" />
            <rect x="54" y="9" width="2" height="2" fill="#ECFEFF" />
          </g>
          {/* Alternating violet & cyan spell motes from wand */}
          <rect x="20" y="14" width="2.5" height="2.5" fill="#C084FC" className="fg-spell-rise" />
          <rect x="25" y="12" width="2.5" height="2.5" fill="#22D3EE" className="fg-spell-rise" style={{ animationDelay: "180ms" }} />
          <rect x="16" y="13" width="2" height="2" fill="#E9D5FF" className="fg-spell-rise" style={{ animationDelay: "360ms" }} />
          <rect x="22" y="8" width="2" height="2" fill="#67E8F9" className="fg-spell-rise" style={{ animationDelay: "540ms" }} />
          <rect x="18" y="17" width="2" height="2" fill="#FEF08A" className="fg-spell-rise" style={{ animationDelay: "720ms" }} />
        </svg>
      )}

      {effectiveMood === "streaming" && showOverlays && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <rect x="46" y="14" width="2" height="2" fill="#FEF08A" className="fg-pixel-spark" />
          <rect x="50" y="11" width="2" height="2" fill="#F59E0B" className="fg-pixel-spark" style={{ animationDelay: "200ms" }} />
          <rect x="54" y="14" width="2" height="2" fill="#FDE047" className="fg-pixel-spark" style={{ animationDelay: "400ms" }} />
        </svg>
      )}

      {effectiveMood === "listening" && showOverlays && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <rect x="48" y="14" width="2" height="2" fill="#FDE68A" className="fg-pixel-spark" />
          <rect x="51" y="11" width="2" height="2" fill="#F59E0B" className="fg-pixel-spark" style={{ animationDelay: "300ms" }} />
        </svg>
      )}

      {effectiveMood === "happy" && showOverlays && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M47 8h1v1.5h1.5v1H48V12h-1v-1.5h-1.5v-1H47V8z"
            fill="#FEF08A"
            className="fg-pixel-spark"
          />
          <rect x="17" y="7" width="1.5" height="1.5" fill="#FDE047" className="fg-pixel-spark" style={{ animationDelay: "220ms" }} />
          <rect x="51" y="16" width="1.5" height="1.5" fill="#F59E0B" className="fg-pixel-spark" style={{ animationDelay: "380ms" }} />
        </svg>
      )}

      {effectiveMood === "celebrate" && showOverlays && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <path d="M47 6h1v1.5h1.5v1H48V10h-1V8.5h-1.5v-1H47V6z" fill="#FEF08A" className="fg-pixel-spark" />
          <path d="M13 11h1v1.5h1.5v1H14V15h-1v-1.5h-1.5v-1H13V11z" fill="#C084FC" className="fg-pixel-spark" style={{ animationDelay: "180ms" }} />
          <rect x="53" y="13" width="1.5" height="1.5" fill="#F59E0B" className="fg-pixel-spark" style={{ animationDelay: "280ms" }} />
          <rect x="26" y="4" width="1.5" height="1.5" fill="#FDE047" className="fg-pixel-spark" style={{ animationDelay: "380ms" }} />
          <rect x="16" y="21" width="1.5" height="1.5" fill="#E9D5FF" className="fg-pixel-spark" style={{ animationDelay: "460ms" }} />
          <rect x="50" y="21" width="1.5" height="1.5" fill="#FBBF24" className="fg-pixel-spark" style={{ animationDelay: "520ms" }} />
        </svg>
      )}

      {/* Pixel "!" alert emote bubble */}
      {effectiveMood === "surprised" && showOverlays && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <g className="fg-emote-pop">
            <rect x="44" y="3" width="13" height="14" fill="#080808" stroke="#FBBF24" strokeWidth="1.5" />
            <rect x="49" y="5" width="3" height="6" fill="#FEF08A" />
            <rect x="49" y="13" width="3" height="2" fill="#F59E0B" />
          </g>
        </svg>
      )}

      {/* Pixel "?" curious emote bubble */}
      {effectiveMood === "curious" && showOverlays && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <g className="fg-emote-pop">
            <rect x="44" y="3" width="13" height="14" fill="#080808" stroke="#F59E0B" strokeWidth="1.5" />
            <rect x="48" y="5" width="5" height="2" fill="#FEF08A" />
            <rect x="51" y="7" width="2" height="2" fill="#FEF08A" />
            <rect x="49" y="9" width="3" height="2" fill="#FEF08A" />
            <rect x="49" y="13" width="3" height="2" fill="#F59E0B" />
          </g>
        </svg>
      )}

      {/* Floating pixel "Z z" sleepy overlay */}
      {effectiveMood === "sleepy" && showOverlays && (
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          <g className="fg-zzz-float">
            <rect x="45" y="12" width="5" height="1.5" fill="#C4B5FD" />
            <rect x="47" y="13.5" width="2" height="1.5" fill="#C4B5FD" />
            <rect x="45" y="15" width="5" height="1.5" fill="#C4B5FD" />
          </g>
          <g className="fg-zzz-float" style={{ animationDelay: "900ms" }}>
            <rect x="51" y="5" width="7" height="2" fill="#E9D5FF" />
            <rect x="54" y="7" width="2" height="2" fill="#E9D5FF" />
            <rect x="52" y="9" width="2" height="1.5" fill="#E9D5FF" />
            <rect x="51" y="10.5" width="7" height="2" fill="#E9D5FF" />
          </g>
        </svg>
      )}
    </span>
  );
}
