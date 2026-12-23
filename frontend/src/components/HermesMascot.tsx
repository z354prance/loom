import { useEffect, useState } from "react";

interface Props {
  size?: "sm" | "md" | "lg";
  mood?: "idle" | "thinking" | "streaming";
}

type Expression = "open" | "happy" | "thinking" | "streaming";

const VISOR_SRCS: Record<Expression, string> = {
  open: "/hermes-visor-open.jpg",
  happy: "/hermes-visor-happy.jpg",
  thinking: "/hermes-visor-thinking.jpg",
  streaming: "/hermes-visor-streaming.jpg",
};

if (typeof window !== "undefined") {
  for (const src of Object.values(VISOR_SRCS)) {
    const img = new Image();
    img.src = src;
  }
}

export function HermesMascot({ size = "lg", mood = "idle" }: Props) {
  const isLg = size === "lg";
  const isMd = size === "md";
  const dimClass = isLg
    ? "w-[96px] h-[96px] rounded-2xl"
    : isMd
      ? "w-[42px] h-[42px] rounded-xl"
      : "w-[34px] h-[34px] rounded-lg";
  const rx = isLg ? 16 : isMd ? 12 : 8;
  const active = mood === "thinking" || mood === "streaming";

  const [hovered, setHovered] = useState(false);
  const [idleSmile, setIdleSmile] = useState(false);
  const [streamPulse, setStreamPulse] = useState(true);

  useEffect(() => {
    if (mood !== "idle" || !isLg) {
      setIdleSmile(false);
      return;
    }

    let smileTimeout: number | undefined;
    const interval = window.setInterval(() => {
      setIdleSmile(true);
      smileTimeout = window.setTimeout(() => {
        setIdleSmile(false);
      }, 1100);
    }, 4500);

    return () => {
      window.clearInterval(interval);
      if (smileTimeout !== undefined) window.clearTimeout(smileTimeout);
    };
  }, [mood, isLg]);

  useEffect(() => {
    if (mood !== "streaming") {
      setStreamPulse(true);
      return;
    }

    let activeTimer: number | undefined;
    let cancelled = false;

    const schedule = (showStreaming: boolean) => {
      if (cancelled) return;
      setStreamPulse(showStreaming);
      activeTimer = window.setTimeout(() => {
        schedule(!showStreaming);
      }, showStreaming ? 600 : 280);
    };

    schedule(true);

    return () => {
      cancelled = true;
      if (activeTimer !== undefined) window.clearTimeout(activeTimer);
    };
  }, [mood]);

  const expression: Expression =
    mood === "thinking"
      ? "thinking"
      : mood === "streaming"
        ? streamPulse
          ? "streaming"
          : "happy"
        : hovered || idleSmile
          ? "happy"
          : "open";

  const motionClass =
    mood === "thinking"
      ? "mascot-tilt"
      : isLg
        ? "avatar-breathe mascot-float"
        : "";

  const frameClass = isLg
    ? `relative inline-flex items-center justify-center overflow-hidden ${dimClass} bg-[#09090b] ${motionClass} select-none shrink-0`
    : `relative inline-flex items-center justify-center overflow-hidden ${dimClass} bg-[#09090b] border border-[var(--primary)]/35 hover:border-[var(--primary)]/70 hover:scale-105 transition-transform ${motionClass} select-none shrink-0 ${
        active
          ? "shadow-[0_0_16px_rgba(245,158,11,0.28)]"
          : "shadow-[0_2px_10px_rgba(245,158,11,0.12)]"
      }`;

  const imgMoodClass =
    mood === "thinking"
      ? "core-thinking"
      : mood === "streaming"
        ? "core-streaming"
        : "";

  const layerClass = (expr: Expression) =>
    `absolute inset-0 w-full h-full object-cover scale-[1.06] transition-opacity duration-150 ${imgMoodClass} ${
      expression === expr ? "opacity-100" : "opacity-0"
    }`;

  return (
    <span
      className={frameClass}
      aria-hidden="true"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <img
        src={VISOR_SRCS.open}
        alt="Hermes"
        draggable={false}
        className={layerClass("open")}
      />
      <img
        src={VISOR_SRCS.happy}
        alt=""
        draggable={false}
        className={layerClass("happy")}
      />
      {mood === "thinking" && (
        <img
          src={VISOR_SRCS.thinking}
          alt=""
          draggable={false}
          className={layerClass("thinking")}
        />
      )}
      {mood === "streaming" && (
        <img
          src={VISOR_SRCS.streaming}
          alt=""
          draggable={false}
          className={layerClass("streaming")}
        />
      )}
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
