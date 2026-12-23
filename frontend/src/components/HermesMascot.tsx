interface Props {
  size?: "sm" | "md" | "lg";
  mood?: "idle" | "thinking" | "streaming";
}

export function HermesMascot({ size = "lg", mood = "idle" }: Props) {
  const isLg = size === "lg";
  const px = size === "lg" ? 88 : size === "md" ? 40 : 32;
  const wrapClass = isLg
    ? "mascot-float select-none shrink-0 drop-shadow-[0_6px_18px_rgba(245,158,11,0.28)]"
    : `select-none shrink-0 inline-flex items-center justify-center rounded-xl bg-[#141222] border border-amber-500/30 p-0.5 shadow-[0_2px_10px_rgba(245,158,11,0.14)] ${
        mood === "thinking" ? "mascot-tilt" : mood === "streaming" ? "mascot-pulse" : ""
      }`;

  return (
    <span className={wrapClass} aria-hidden="true">
      <svg
        width={px}
        height={px}
        viewBox="0 0 96 96"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Ambient golden halo for large mascot */}
        {isLg && (
          <circle cx="48" cy="50" r="38" fill="url(#hermesGlow)" opacity="0.55" />
        )}

        {/* Left wing */}
        <path
          d="M27 49C18 44 12 37 11 29C17 31 23 35 28 40C20 39 14 41 11 45C16 46 21 48 26 51Z"
          fill="#F59E0B"
          stroke="#FDE68A"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        {/* Right wing */}
        <path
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
        <circle cx="48" cy="14" r="2.8" fill="#FEF08A" />

        {/* Cute rounded body/helmet */}
        <rect
          x="26"
          y="25"
          width="44"
          height="46"
          rx="20"
          fill="#1E1B2E"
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

        {/* Blinking eyes */}
        <g className={mood === "idle" ? "mascot-blink" : ""}>
          {mood === "thinking" ? (
            <>
              <circle cx="41" cy="48.5" r="3.2" fill="#FDE047" />
              <circle cx="55" cy="48.5" r="3.2" fill="#FDE047" />
              <circle cx="42" cy="47.2" r="1.1" fill="#FFFFFF" />
              <circle cx="56" cy="47.2" r="1.1" fill="#FFFFFF" />
            </>
          ) : mood === "streaming" ? (
            <>
              <path
                d="M37.5 49C39 46.2 43 46.2 44.5 49"
                stroke="#FDE047"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <path
                d="M51.5 49C53 46.2 57 46.2 58.5 49"
                stroke="#FDE047"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
            </>
          ) : (
            <>
              <ellipse cx="41" cy="48.5" rx="3.1" ry="3.8" fill="#FDE047" />
              <ellipse cx="55" cy="48.5" rx="3.1" ry="3.8" fill="#FDE047" />
              <circle cx="42.1" cy="47" r="1.1" fill="#FFFFFF" />
              <circle cx="56.1" cy="47" r="1.1" fill="#FFFFFF" />
            </>
          )}
        </g>

        {/* Little smile */}
        <path
          d="M44.5 63.5C46.5 65.5 49.5 65.5 51.5 63.5"
          stroke="#FCD34D"
          strokeWidth="2.2"
          strokeLinecap="round"
        />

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
            id="hermesGlow"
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
    </span>
  );
}
