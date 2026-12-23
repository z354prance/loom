interface Props {
  size?: "sm" | "md" | "lg";
  mood?: "idle" | "thinking" | "streaming";
}

export function HermesMascot({ size = "lg", mood = "idle" }: Props) {
  const sizeClass =
    size === "lg"
      ? "w-[92px] h-[92px] rounded-2xl border border-[var(--primary)]/40 shadow-[0_10px_28px_rgba(245,158,11,0.25)] mascot-float"
      : size === "md"
      ? `w-[42px] h-[42px] rounded-xl border border-[var(--primary)]/35 shadow-[0_3px_12px_rgba(245,158,11,0.16)] ${
          mood === "thinking" ? "mascot-tilt" : mood === "streaming" ? "mascot-pulse" : ""
        }`
      : "w-[34px] h-[34px] rounded-lg border border-[var(--primary)]/35";

  return (
    <img
      src="/hermes-mascot.jpg"
      alt="Hermes Mascot"
      draggable={false}
      className={`${sizeClass} object-cover select-none shrink-0 bg-[#111116]`}
    />
  );
}
