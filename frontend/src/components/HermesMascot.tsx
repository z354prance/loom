import { useId, useState } from "react";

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

export function HermesMascot({ size = "lg", mood = "idle", onClick, title }: Props) {
  const isLg = size === "lg";
  const isCompanion = size === "companion";
  const isPrompt = size === "prompt";
  const isMd = size === "md";
  const px = isLg ? 92 : isCompanion ? 64 : isPrompt ? 46 : isMd ? 42 : 34;
  const active =
    mood === "thinking" || mood === "working" || mood === "streaming";
  const [hovered, setHovered] = useState(false);

  const rawId = useId();
  const glowId = `hermesGlow-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  // Hovering an idle mascot makes it smile warmly at the user
  const face: MascotMood = mood === "idle" && hovered ? "happy" : mood;

  const bodyMotionClass =
    face === "streaming"
      ? "hermes-talk-bob"
      : face === "working"
        ? "hermes-work-nod"
        : face === "oops"
          ? "hermes-sigh"
          : "hermes-breathe";

  const wingLClass =
    face === "streaming" || face === "working" ? "hermes-wing-l-soft" : "";
  const wingRClass =
    face === "streaming" || face === "working" ? "hermes-wing-r-soft" : "";
  const wingLTransform =
    face === "happy"
      ? "rotate(3 27 46)"
      : face === "listening"
        ? "rotate(2 27 46)"
        : undefined;
  const wingRTransform =
    face === "happy"
      ? "rotate(-3 69 46)"
      : face === "listening"
        ? "rotate(-2 69 46)"
        : undefined;

  const wrapClass = isLg
    ? "relative inline-flex items-center justify-center mascot-float select-none shrink-0 drop-shadow-[0_6px_18px_rgba(245,158,11,0.28)]"
    : isCompanion || isPrompt
      ? `relative inline-flex items-center justify-center select-none shrink-0 transition-transform hover:scale-105 ${
          onClick ? "cursor-pointer active:scale-95" : "cursor-default"
        } ${
          active
            ? "drop-shadow-[0_4px_16px_rgba(245,158,11,0.38)]"
            : "drop-shadow-[0_4px_14px_rgba(245,158,11,0.22)]"
        }`
      : `relative inline-flex items-center justify-center rounded-xl bg-[#141222] border hover:border-amber-400/70 transition-colors p-0.5 select-none shrink-0 ${
          active
            ? "border-amber-400/55 shadow-[0_0_14px_rgba(245,158,11,0.22)]"
            : "border-amber-500/30 shadow-[0_2px_10px_rgba(245,158,11,0.14)]"
        }`;

  return (
    <span
      className={wrapClass}
      aria-hidden={onClick ? undefined : "true"}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      title={title}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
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
        {/* Ambient golden halo for large, companion & prompt mascot */}
        {(isLg || isCompanion || isPrompt) && (
          <circle
            cx="48"
            cy="50"
            r="38"
            fill={`url(#${glowId})`}
            opacity={isLg ? "0.55" : isCompanion ? "0.35" : "0.28"}
          />
        )}

        <g className={bodyMotionClass}>
          {/* Left wing */}
          <path
            className={wingLClass}
            transform={wingLTransform}
            d="M27 49C18 44 12 37 11 29C17 31 23 35 28 40C20 39 14 41 11 45C16 46 21 48 26 51Z"
            fill="#F59E0B"
            stroke="#FDE68A"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          {/* Right wing */}
          <path
            className={wingRClass}
            transform={wingRTransform}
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
          {(face === "thinking" || face === "working") && (
            <circle
              cx="48"
              cy="14"
              r="5.6"
              fill="#FDE047"
              className="hermes-orb-glow"
            />
          )}
          <circle
            cx="48"
            cy="14"
            r="2.8"
            fill="#FEF08A"
            className={face === "working" ? "hermes-orb-pulse" : ""}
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

          {/* Warm cheek blush for warm/joyful moods */}
          {(face === "streaming" || face === "happy") && (
            <>
              <ellipse cx="37.5" cy="53.2" rx="2.7" ry="1.4" fill="#F59E0B" opacity="0.48" />
              <ellipse cx="58.5" cy="53.2" rx="2.7" ry="1.4" fill="#F59E0B" opacity="0.48" />
            </>
          )}

          {/* Facial expressions inside visor */}
          {face === "listening" ? (
            <g>
              {/* Gently lifted attentive eyebrows */}
              <path
                d="M39 43.2Q42 41.6 45 43.0"
                stroke="#FDE68A"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <path
                d="M53 43.0Q56 41.6 59 43.2"
                stroke="#FDE68A"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              {/* Eyes attentively turned right toward the user's prompt */}
              <g className="mascot-blink">
                <ellipse cx="43" cy="48.8" rx="3.1" ry="3.7" fill="#FDE047" />
                <ellipse cx="57" cy="48.8" rx="3.1" ry="3.7" fill="#FDE047" />
                <circle cx="44" cy="47.4" r="1.1" fill="#FFFFFF" />
                <circle cx="58" cy="47.4" r="1.1" fill="#FFFFFF" />
              </g>
            </g>
          ) : face === "thinking" ? (
            <g className="hermes-ponder">
              {/* Asymmetric curious eyebrows: left flat/knitted, right arched */}
              <path
                d="M38.5 43.2L44 43.5"
                stroke="#FDE68A"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <path
                d="M52.5 42.6Q55.5 40.4 58.8 42.2"
                stroke="#FDE68A"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              {/* Eyes shifted thoughtfully up-right, slowly pondering */}
              <ellipse cx="43" cy="48.5" rx="2.9" ry="3.3" fill="#FDE047" />
              <ellipse cx="56.5" cy="48.2" rx="2.9" ry="3.3" fill="#FDE047" />
              <circle cx="44" cy="47.2" r="1.05" fill="#FFFFFF" />
              <circle cx="57.5" cy="46.9" r="1.05" fill="#FFFFFF" />
            </g>
          ) : face === "working" ? (
            <g>
              {/* Determined inward-sloped eyebrows */}
              <path
                d="M37.5 43.2L44.2 45.2"
                stroke="#FDE68A"
                strokeWidth="1.9"
                strokeLinecap="round"
              />
              <path
                d="M58.5 43.2L51.8 45.2"
                stroke="#FDE68A"
                strokeWidth="1.9"
                strokeLinecap="round"
              />
              {/* Slightly narrowed focused eyes */}
              <ellipse cx="41" cy="49.5" rx="3.2" ry="3.0" fill="#FDE047" />
              <ellipse cx="55" cy="49.5" rx="3.2" ry="3.0" fill="#FDE047" />
              <circle cx="42" cy="48.5" r="1.0" fill="#FFFFFF" />
              <circle cx="56" cy="48.5" r="1.0" fill="#FFFFFF" />
            </g>
          ) : face === "streaming" ? (
            <g>
              {/* Lifted friendly eyebrows */}
              <path
                d="M38 43.8Q41 41.8 44 43.8"
                stroke="#FDE68A"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <path
                d="M52 43.8Q55 41.8 58 43.8"
                stroke="#FDE68A"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              {/* Bright engaged wide eyes with gentle natural blink */}
              <g className="mascot-blink">
                <ellipse cx="41" cy="49.2" rx="3.2" ry="3.9" fill="#FDE047" />
                <ellipse cx="55" cy="49.2" rx="3.2" ry="3.9" fill="#FDE047" />
                <circle cx="42.1" cy="47.6" r="1.15" fill="#FFFFFF" />
                <circle cx="56.1" cy="47.6" r="1.15" fill="#FFFFFF" />
              </g>
            </g>
          ) : face === "happy" ? (
            <g>
              {/* Joyful curved smiling eyes */}
              <path
                d="M37.5 49.5C39 46.0 43 46.0 44.5 49.5"
                stroke="#FDE047"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <path
                d="M51.5 49.5C53 46.0 57 46.0 58.5 49.5"
                stroke="#FDE047"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              {/* Twinkling 4-point golden sparkle star */}
              <path
                className="hermes-sparkle"
                style={{ transformOrigin: "60px 43.5px" }}
                d="M60 40.5L60.9 42.6L63 43.5L60.9 44.4L60 46.5L59.1 44.4L57 43.5L59.1 42.6Z"
                fill="#FEF08A"
              />
            </g>
          ) : face === "oops" ? (
            <g>
              {/* Concerned eyebrows angled up toward center */}
              <path
                d="M37.6 44.8L43.8 42.4"
                stroke="#FDE68A"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
              <path
                d="M58.4 44.8L52.2 42.4"
                stroke="#FDE68A"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
              {/* Slightly asymmetric wide sympathetic eyes */}
              <circle cx="41" cy="49.5" r="3.4" fill="#FDE047" />
              <circle cx="55" cy="49.5" r="2.8" fill="#FDE047" />
              <circle cx="42.1" cy="48.2" r="1.25" fill="#FFFFFF" />
              <circle cx="55.9" cy="48.5" r="1.05" fill="#FFFFFF" />
            </g>
          ) : (
            <g className="mascot-blink">
              <ellipse cx="41" cy="48.5" rx="3.1" ry="3.8" fill="#FDE047" />
              <ellipse cx="55" cy="48.5" rx="3.1" ry="3.8" fill="#FDE047" />
              <circle cx="42.1" cy="47" r="1.1" fill="#FFFFFF" />
              <circle cx="56.1" cy="47" r="1.1" fill="#FFFFFF" />
            </g>
          )}

          {/* Distinct mouth per expression */}
          {face === "listening" ? (
            <path
              d="M44.5 63.4Q48.5 65.4 52 63.0"
              stroke="#FCD34D"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          ) : face === "thinking" ? (
            <path
              d="M44.5 64.5Q48.5 64.8 52 62.8"
              stroke="#FCD34D"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
          ) : face === "working" ? (
            <path
              d="M45 64Q49 65.5 52 62.8"
              stroke="#FCD34D"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          ) : face === "streaming" ? (
            <path
              d="M43.5 62.8Q48 66.8 52.5 62.8"
              stroke="#FDE047"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          ) : face === "happy" ? (
            <path
              d="M43 62.4C45.3 66.6 50.7 66.6 53 62.4"
              stroke="#FDE047"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          ) : face === "oops" ? (
            <path
              d="M44 64.2Q46 62.6 48 64.2T52 64.2"
              stroke="#FCD34D"
              strokeWidth="2.0"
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
        </g>

        {/* Staggered golden thought dots while thinking */}
        {face === "thinking" && (
          <g>
            <circle cx="64" cy="24" r="1.4" fill="#FDE047" className="hermes-thought-1" />
            <circle cx="69" cy="20" r="1.8" fill="#FDE047" className="hermes-thought-2" />
            <circle cx="75" cy="15.5" r="2.2" fill="#FEF08A" className="hermes-thought-3" />
          </g>
        )}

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
    </span>
  );
}
