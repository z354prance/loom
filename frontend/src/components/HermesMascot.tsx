import { useId, useState } from "react";

interface Props {
  size?: "sm" | "md" | "lg";
  mood?: "idle" | "thinking" | "streaming";
}

export function HermesMascot({ size = "lg", mood = "idle" }: Props) {
  const uid = useId().replace(/:/g, "");
  const [hovered, setHovered] = useState(false);

  const px = size === "lg" ? 84 : size === "md" ? 40 : 32;
  const screenId = `ha-scr-${uid}`;
  const glowId = `ha-glow-${uid}`;
  const wingId = `ha-wing-${uid}`;

  const wrapClass =
    size === "lg"
      ? "inline-flex items-center justify-center rounded-2xl bg-[#0c0c11] avatar-breathe select-none shrink-0"
      : `inline-flex items-center justify-center rounded-xl bg-[#0c0c11] border border-[var(--primary)]/30 select-none shrink-0 ${
          mood === "idle" ? "" : "shadow-[0_0_14px_rgba(245,158,11,0.22)]"
        }`;

  const effectiveMood = hovered && mood === "idle" ? "happy" : mood;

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
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <radialGradient id={screenId} cx="50%" cy="38%" r="65%">
            <stop offset="0%" stopColor="#1b1812" />
            <stop offset="100%" stopColor="#09090c" />
          </radialGradient>
          <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={wingId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fde68a" />
            <stop offset="100%" stopColor="#d97706" />
          </linearGradient>
        </defs>

        {/* Obsidian glass visor */}
        <rect x="4" y="8" width="56" height="48" rx="16" fill={`url(#${screenId})`} />

        {/* Soft ambient screen glow */}
        <ellipse cx="32" cy="31" rx="22" ry="15" fill={`url(#${glowId})`} />

        {/* Subtle miniature Hermes wing accents integrated into top bezel corners */}
        <path
          d="M11 10.5C7 8.5 4.5 6 4 3.5C7.2 4.5 10.2 6.3 13 8.8Z"
          fill={`url(#${wingId})`}
          opacity="0.9"
        />
        <path
          d="M53 10.5C57 8.5 59.5 6 60 3.5C56.8 4.5 53.8 6.3 51 8.8Z"
          fill={`url(#${wingId})`}
          opacity="0.9"
        />

        {/* Subtle glass scanline sheen */}
        <path d="M12 16H52" stroke="#f2f0ea" strokeOpacity="0.06" strokeWidth="1" strokeLinecap="round" />
        <path d="M10 49H54" stroke="#f59e0b" strokeOpacity="0.08" strokeWidth="1" strokeLinecap="round" />

        {/* Hairline gold bezel */}
        <rect
          x="4"
          y="8"
          width="56"
          height="48"
          rx="16"
          stroke="#f59e0b"
          strokeOpacity="0.28"
          strokeWidth="1.25"
        />

        {/* Animated orbital rim highlight when thinking or streaming */}
        {(mood === "thinking" || mood === "streaming") && (
          <rect
            x="4"
            y="8"
            width="56"
            height="48"
            rx="16"
            stroke="#fbbf24"
            strokeWidth="1.6"
            strokeDasharray="34 142"
            strokeLinecap="round"
            className="avatar-orbit"
          />
        )}

        {/* Digital LED Face Expressions */}
        {effectiveMood === "thinking" ? (
          <g className="avatar-scan">
            <rect x="19" y="26.5" width="9" height="5.5" rx="2.75" fill="#fde68a" />
            <rect x="36" y="26.5" width="9" height="5.5" rx="2.75" fill="#fde68a" />
            <circle cx="28" cy="40" r="1.4" fill="#f59e0b" opacity="0.65" />
            <circle cx="32" cy="40" r="1.4" fill="#fbbf24" opacity="0.9" />
            <circle cx="36" cy="40" r="1.4" fill="#f59e0b" opacity="0.65" />
          </g>
        ) : effectiveMood === "streaming" ? (
          <g>
            <path
              d="M18.5 29.5C20.5 24.5 26 24.5 28 29.5"
              stroke="#fde68a"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <path
              d="M36 29.5C38 24.5 43.5 24.5 45.5 29.5"
              stroke="#fde68a"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            {/* Animated digital voice/equalizer bars */}
            <rect x="25.5" y="38.5" width="2.8" height="7" rx="1.4" fill="#fbbf24" className="avatar-wave-1" />
            <rect x="30.6" y="37" width="2.8" height="10" rx="1.4" fill="#fde68a" className="avatar-wave-2" />
            <rect x="35.7" y="38.5" width="2.8" height="7" rx="1.4" fill="#fbbf24" className="avatar-wave-3" />
          </g>
        ) : effectiveMood === "happy" ? (
          <g>
            <path
              d="M18.5 30C20.5 25 26 25 28 30"
              stroke="#fde68a"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <path
              d="M36 30C38 25 43.5 25 45.5 30"
              stroke="#fde68a"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <path
              d="M27.5 39.5C29.8 42.2 34.2 42.2 36.5 39.5"
              stroke="#f59e0b"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </g>
        ) : (
          <g>
            <g className="avatar-blink">
              <rect x="19.5" y="23.5" width="7.5" height="12" rx="3.75" fill="#fde68a" />
              <rect x="37" y="23.5" width="7.5" height="12" rx="3.75" fill="#fde68a" />
            </g>
            <circle cx="32" cy="41.5" r="1.5" fill="#f59e0b" opacity="0.7" />
          </g>
        )}
      </svg>
    </span>
  );
}
