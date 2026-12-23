import { useId } from "react";

interface Props {
  size?: "sm" | "md" | "lg";
  mood?: "idle" | "thinking" | "streaming";
}

export function HermesMascot({ size = "lg", mood = "idle" }: Props) {
  const uid = useId().replace(/:/g, "");
  const isLg = size === "lg";
  const px = size === "lg" ? 92 : size === "md" ? 42 : 34;

  const haloId = `hm-halo-${uid}`;
  const bodyId = `hm-body-${uid}`;
  const wingLId = `hm-wingL-${uid}`;
  const wingRId = `hm-wingR-${uid}`;
  const bellyId = `hm-belly-${uid}`;
  const goldId = `hm-gold-${uid}`;

  const wrapClass = isLg
    ? "mascot-float select-none shrink-0 drop-shadow-[0_10px_24px_rgba(245,158,11,0.28)]"
    : `select-none shrink-0 inline-flex items-center justify-center rounded-xl bg-[#111116] border border-[var(--primary)]/35 p-0.5 shadow-[0_3px_12px_rgba(245,158,11,0.14)] ${
        mood === "thinking" ? "mascot-tilt" : mood === "streaming" ? "mascot-pulse" : ""
      }`;

  return (
    <span className={wrapClass} aria-hidden="true">
      <svg
        width={px}
        height={px}
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <radialGradient id={haloId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.45" />
            <stop offset="70%" stopColor="#D97706" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={bodyId} cx="42%" cy="32%" r="68%">
            <stop offset="0%" stopColor="#2F2B3F" />
            <stop offset="58%" stopColor="#1B1926" />
            <stop offset="100%" stopColor="#100F17" />
          </radialGradient>
          <radialGradient id={bellyId} cx="50%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#2A2636" />
            <stop offset="100%" stopColor="#15131D" />
          </radialGradient>
          <linearGradient id={wingLId} x1="12" y1="30" x2="34" y2="70" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FEF08A" />
            <stop offset="48%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#B45309" />
          </linearGradient>
          <linearGradient id={wingRId} x1="88" y1="30" x2="66" y2="70" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FEF08A" />
            <stop offset="48%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#B45309" />
          </linearGradient>
          <linearGradient id={goldId} x1="50" y1="16" x2="50" y2="86" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="55%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#B45309" />
          </linearGradient>
        </defs>

        {/* Soft ambient halo for hero size */}
        {isLg && <circle cx="50" cy="52" r="44" fill={`url(#${haloId})`} />}

        {/* Layered golden left wing */}
        <g>
          <path
            d="M31 50C20 45 10 37 8 28C16 29 24 34 31 41Z"
            fill={`url(#${wingLId})`}
            stroke="#FEF3C7"
            strokeWidth="0.9"
            strokeOpacity="0.65"
            strokeLinejoin="round"
          />
          <path
            d="M29 56C19 52 11 46 10 39C17 41 24 45 30 50Z"
            fill={`url(#${wingLId})`}
            stroke="#FDE68A"
            strokeWidth="0.8"
            strokeOpacity="0.55"
            strokeLinejoin="round"
          />
          <path
            d="M28 62C20 60 14 56 13 50C19 52 24 55 29 58Z"
            fill="#D97706"
            stroke="#FCD34D"
            strokeWidth="0.7"
            strokeOpacity="0.45"
            strokeLinejoin="round"
          />
        </g>

        {/* Layered golden right wing */}
        <g>
          <path
            d="M69 50C80 45 90 37 92 28C84 29 76 34 69 41Z"
            fill={`url(#${wingRId})`}
            stroke="#FEF3C7"
            strokeWidth="0.9"
            strokeOpacity="0.65"
            strokeLinejoin="round"
          />
          <path
            d="M71 56C81 52 89 46 90 39C83 41 76 45 70 50Z"
            fill={`url(#${wingRId})`}
            stroke="#FDE68A"
            strokeWidth="0.8"
            strokeOpacity="0.55"
            strokeLinejoin="round"
          />
          <path
            d="M72 62C80 60 86 56 87 50C81 52 76 55 71 58Z"
            fill="#D97706"
            stroke="#FCD34D"
            strokeWidth="0.7"
            strokeOpacity="0.45"
            strokeLinejoin="round"
          />
        </g>

        {/* Plump tucked golden talons */}
        <path
          d="M40 80.5C38.5 83.5 40 85.8 42.5 85C43.5 86.2 45.8 85.5 45.8 83.2V80.5Z"
          fill="#F59E0B"
          stroke="#FDE68A"
          strokeWidth="0.7"
          strokeLinejoin="round"
        />
        <path
          d="M60 80.5C61.5 83.5 60 85.8 57.5 85C56.5 86.2 54.2 85.5 54.2 83.2V80.5Z"
          fill="#F59E0B"
          stroke="#FDE68A"
          strokeWidth="0.7"
          strokeLinejoin="round"
        />

        {/* Swept-back golden owl ear-tufts / Hermes brow feathers */}
        <path
          d="M35 30C30 23 26 18 28 15C33 17 39 22 43 27Z"
          fill={`url(#${goldId})`}
          stroke="#FEF3C7"
          strokeWidth="0.8"
          strokeLinejoin="round"
        />
        <path
          d="M65 30C70 23 74 18 72 15C67 17 61 22 57 27Z"
          fill={`url(#${goldId})`}
          stroke="#FEF3C7"
          strokeWidth="0.8"
          strokeLinejoin="round"
        />

        {/* Rounded owl body */}
        <path
          d="M50 22C66.5 22 76 34 76 53.5C76 70.5 65.5 82 50 82C34.5 82 24 70.5 24 53.5C24 34 33.5 22 50 22Z"
          fill={`url(#${bodyId})`}
          stroke={`url(#${goldId})`}
          strokeWidth="2.1"
        />

        {/* Subtle inner belly patch */}
        <ellipse cx="50" cy="64" rx="16.5" ry="13.5" fill={`url(#${bellyId})`} opacity="0.92" />

        {/* Chest feather chevron scallops */}
        <path
          d="M42 62C44 64.2 46 64.2 48 62M48 62C50 64.2 52 64.2 54 62M54 62C56 64.2 58 64.2 58 62"
          stroke="#F59E0B"
          strokeWidth="1.2"
          strokeOpacity="0.45"
          strokeLinecap="round"
        />
        <path
          d="M44.5 68C46.3 70 48.2 70 50 68C51.8 70 53.7 70 55.5 68"
          stroke="#FCD34D"
          strokeWidth="1.1"
          strokeOpacity="0.38"
          strokeLinecap="round"
        />

        {/* Crown brow V-accent */}
        <path
          d="M36 33L50 39.5L64 33"
          stroke="#FBBF24"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeOpacity="0.88"
        />
        <circle cx="50" cy="28" r="2" fill="#FEF08A" />

        {/* Soft facial mask framing eyes */}
        <path
          d="M31.5 46C31.5 39.5 36.8 35.5 43.2 35.5C46.3 35.5 48.6 37 50 39C51.4 37 53.7 35.5 56.8 35.5C63.2 35.5 68.5 39.5 68.5 46C68.5 52.8 63 57 56.5 57C53.2 57 51.3 55.5 50 53.5C48.7 55.5 46.8 57 43.5 57C37 57 31.5 52.8 31.5 46Z"
          fill="#0B0B10"
          stroke="#F59E0B"
          strokeWidth="1.1"
          strokeOpacity="0.55"
        />

        {/* Expressive glowing eyes */}
        <g className={mood === "idle" ? "mascot-blink" : ""}>
          {mood === "thinking" ? (
            <>
              <circle cx="41.5" cy="45.2" r="5" fill="#FDE047" />
              <circle cx="58.5" cy="45.2" r="5" fill="#FDE047" />
              <circle cx="42.3" cy="44.2" r="2.2" fill="#17141F" />
              <circle cx="59.3" cy="44.2" r="2.2" fill="#17141F" />
              <circle cx="40.2" cy="43.2" r="1.4" fill="#FFFFFF" />
              <circle cx="57.2" cy="43.2" r="1.4" fill="#FFFFFF" />
            </>
          ) : mood === "streaming" ? (
            <>
              <path
                d="M36.5 47.2C38.5 42.5 44.5 42.5 46.5 47.2"
                stroke="#FDE047"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d="M53.5 47.2C55.5 42.5 61.5 42.5 63.5 47.2"
                stroke="#FDE047"
                strokeWidth="3"
                strokeLinecap="round"
              />
            </>
          ) : (
            <>
              <ellipse cx="41.5" cy="46.2" rx="5.2" ry="5.6" fill="#FDE047" />
              <ellipse cx="58.5" cy="46.2" rx="5.2" ry="5.6" fill="#FDE047" />
              <circle cx="41.5" cy="46.6" r="2.4" fill="#16131D" />
              <circle cx="58.5" cy="46.6" r="2.4" fill="#16131D" />
              <circle cx="39.8" cy="44" r="1.6" fill="#FFFFFF" />
              <circle cx="56.8" cy="44" r="1.6" fill="#FFFFFF" />
              <circle cx="43" cy="48.2" r="0.8" fill="#FEF9C3" />
              <circle cx="60" cy="48.2" r="0.8" fill="#FEF9C3" />
            </>
          )}
        </g>

        {/* Crisp golden diamond beak */}
        <path
          d="M50 49.5L53.6 53.5L50 57.5L46.4 53.5Z"
          fill="#F59E0B"
          stroke="#FEF08A"
          strokeWidth="0.9"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
