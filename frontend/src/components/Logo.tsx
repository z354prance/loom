/** Loom #2 Dual-Thread Node Logo */
export function LoomLogo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
      <path d="M4 17C8 17 10 7 15 7h5" className="text-[var(--primary)]" />
      <path d="M4 7h5c5 0 7 10 11 10" className="text-[var(--foreground)] opacity-90" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" className="text-[var(--primary)]" />
    </svg>
  );
}
