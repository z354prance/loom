interface Props {
  size?: "sm" | "md" | "lg";
  mood?: "idle" | "thinking" | "streaming";
}

export function HermesMascot({ size = "lg", mood = "idle" }: Props) {
  const isLg = size === "lg";
  const isMd = size === "md";
  const dimClass = isLg ? "w-[92px] h-[92px] rounded-2xl" : isMd ? "w-[42px] h-[42px] rounded-xl" : "w-[34px] h-[34px] rounded-lg";
  const rx = isLg ? 16 : isMd ? 12 : 8;
  const active = mood === "thinking" || mood === "streaming";

  const frameClass = isLg
    ? `relative inline-flex items-center justify-center ${dimClass} bg-[#09090b] avatar-breathe mascot-float select-none shrink-0`
    : `relative inline-flex items-center justify-center ${dimClass} bg-[#09090b] border border-[var(--primary)]/35 hover:border-[var(--primary)]/70 hover:scale-105 transition-transform select-none shrink-0 ${
        active ? "shadow-[0_0_16px_rgba(245,158,11,0.28)]" : "shadow-[0_2px_10px_rgba(245,158,11,0.12)]"
      }`;

  const imgMoodClass =
    mood === "thinking" ? "core-thinking" : mood === "streaming" ? "core-streaming" : "";

  return (
    <span className={frameClass} aria-hidden="true">
      <img
        src="/hermes-avatar.jpg"
        alt="Hermes"
        draggable={false}
        className={`w-full h-full object-cover ${dimClass} ${imgMoodClass}`}
      />
      {active && (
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
            strokeWidth={isLg ? "1.6" : "2.4"}
            strokeDasharray="36 188"
            strokeLinecap="round"
            className="avatar-orbit"
          />
        </svg>
      )}
    </span>
  );
}
