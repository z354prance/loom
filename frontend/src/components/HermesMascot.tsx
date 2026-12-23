import { useId, useState } from "react";

interface Props {
  size?: "sm" | "md" | "lg";
  mood?: "idle" | "thinking" | "streaming";
}

export function HermesMascot({ size = "lg", mood = "idle" }: Props) {
  const isLg = size === "lg";
  const isMd = size === "md";
  const px = isLg ? 92 : isMd ? 42 : 34;
  const rx = isLg ? 16 : isMd ? 12 : 8;
  const active = mood === "thinking" || mood === "streaming";
  const [hovered, setHovered] = useState(false);

  const rawId = useId();
  const glowId = `hermesGlow-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const isHappy = mood === "streaming" || (mood === "idle" && hovered);
  const wingLClass =
    mood === "streaming"
      ? "hermes-wing-l-fast"
      : mood === "thinking" || (mood === "idle" && hovered)
        ? "hermes-wing-l-soft"
        : "";
  const wingRClass =
    mood === "streaming"
      ? "hermes-wing-r-fast"
      : mood === "thinking" || (mood === "idle" && hovered)
        ? "hermes-wing-r-soft"
        : "";

  const wrapClass = isLg
    ? "relative inline-flex items-center justify-center mascot-float select-none shrink-0 drop-shadow-[0_6px_18px_rgba(245,158,11,0.28)]"
    : `relative inline-flex items-center justify-center rounded-xl bg-[#141222] border border-amber-500/30 hover:border-amber-400/70 hover:scale-105 transition-transform p-0.5 select-none shrink-0 ${
        active
          ? "shadow-[0_0_16px_rgba(245,158,11,0.28)]"
          : "shadow-[0_2px_10px_rgba(245,158,11,0.14)]"
      } ${mood === "thinking" ? "avatar-breathe" : mood === "streaming" ? "mascot-pulse" : ""}`;

  return (
    <span
      className={wrapClass}
      aria-hidden="true"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <svg
        width={px}
        height={px}
        viewBox="0 0 96 96"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Ambient golden halo for large mascot */}
        {isLg && (
          <circle cx="48" cy="50" r="38" fill={`url(#${glowId})`} opacity="0.55" />
        )}

        {/* Left wing */}
        <path
          className={wingLClass}
          d="M27 49C18 44 12 37 11 29C17 31 23 35 28 40C20 39 14 41 11 45C16 46 21 48 26 51Z"
          fill="#F59E0B"
          stroke="#FDE68A"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        {/* Right wing */}
        <path
          className={wingRClass}
          d="M69 49C78 44 84 37 85 29C79 31 73 35 68 40C76 39 82 41 85 45C80 46 75 48 70 51Z"
          fill="#F59E0B"
          stroke="#FDE68A"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />

        {/* Helmet crest */}
        <path
          d="M42 22C44 14 52 14 54 22"
          stroke="#FBBF24"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <circle
          cx="48"
          cy="14"
          r="2.8"
          fill="#FEF08A"
          className={active ? "hermes-orb-pulse" : ""}
        />

        {/* Cute rounded body/helmet */}
        <rect
          x="26"
          y="25"
          width="44"
          height="46"
          rx="20"
          fill="#181620"
          stroke="#F59E0B"
          strokeWidth="3"
        />

        {/* Helmet rim band */}
        <path
          d="M28 40H68"
          stroke="#F59E0B"
          strokeWidth="2.5"
          strokeOpacity="0.6"
        />

        {/* Expressive glowing visor */}
        <rect
          x="33"
          y="39"
          width="30"
          height="19"
          rx="9.5"
          fill="#0B0F1A"
          stroke="#FCD34D"
          strokeWidth="1.5"
          strokeOpacity="0.7"
        />

        {/* Warm cheek blush when happy or streaming */}
        {isHappy && (
          <>
            <ellipse cx="37.5" cy="53" rx="2.6" ry="1.4" fill="#F59E0B" opacity="0.45" />
            <ellipse cx="58.5" cy="53" rx="2.6" ry="1.4" fill="#F59E0B" opacity="0.45" />
          </>
        )}

        {/* Eyes */}
        {mood === "thinking" ? (
          <g className="mascot-blink">
            <ellipse cx="41" cy="48.5" rx="3.1" ry="3.8" fill="#FCD34D" />
            <ellipse cx="55" cy="48.5" rx="3.1" ry="3.8" fill="#FCD34D" />
            <circle cx="42.1" cy="47" r="1.1" fill="#FFFFFF" />
            <circle cx="56.1" cy="47" r="1.1" fill="#FFFFFF" />
          </g>
        ) : isHappy ? (
          <g>
            <path
              d="M37.5 49.5C39 46.2 43 46.2 44.5 49.5"
              stroke="#FDE047"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <path
              d="M51.5 49.5C53 46.2 57 46.2 58.5 49.5"
              stroke="#FDE047"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          </g>
        ) : (
          <g className="mascot-blink">
            <ellipse cx="41" cy="48.5" rx="3.1" ry="3.8" fill="#FDE047" />
            <ellipse cx="55" cy="48.5" rx="3.1" ry="3.8" fill="#FDE047" />
            <circle cx="42.1" cy="47" r="1.1" fill="#FFFFFF" />
            <circle cx="56.1" cy="47" r="1.1" fill="#FFFFFF" />
          </g>
        )}

        {/* Expressive mouth */}
        {mood === "thinking" ? (
          <path
            d="M45 64C46.8 64.9 49.2 64.9 51 64"
            stroke="#FCD34D"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        ) : mood === "streaming" ? (
          <g className="hermes-talk">
            <path
              d="M44 62.5C44.5 66.2 51.5 66.2 52 62.5Z"
              fill="#FDE047"
              stroke="#FCD34D"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          </g>
        ) : hovered ? (
          <path
            d="M43.2 62.8C45.5 66.2 50.5 66.2 52.8 62.8"
            stroke="#FDE047"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        ) : (
          <path
            d="M44.5 63.5C46.5 65.5 49.5 65.5 51.5 63.5"
            stroke="#FCD34D"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        )}

        {/* Tiny floating collar/cape scarf */}
        <path
          d="M37 72L48 77L59 72"
          stroke="#F59E0B"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        <defs>
          <radialGradient
            id={glowId}
            cx="0"
            cy="0"
            r="1"
            gradientUnits="userSpaceOnUse"
            gradientTransform="translate(48 50) rotate(90) scale(38)"
          >
            <stop stopColor="#F59E0B" stopOpacity="0.55" />
            <stop offset="1" stopColor="#F59E0B" stopOpacity="0" />
          </radialGradient>
        </defs>
      </svg>

      {active && !isLg && (
        <svg
          className="pointer-events-none absolute inset-0 w-full h-full"
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect
            x="1.5"
            y="1.5"
            width="61"
            height="61"
            rx={rx}
            stroke="#fbbf24"
            strokeWidth="2.2"
            strokeDasharray="36 188"
            strokeLinecap="round"
            className="avatar-orbit"
          />
        </svg>
      )}
    </span>
  );
}
