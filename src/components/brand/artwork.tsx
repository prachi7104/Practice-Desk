import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 36 36" className={cn("size-9 shrink-0", className)}>
      <rect width="36" height="36" rx="10" fill="var(--pd-navy)" />
      <path d="M10 9.5h16v17H10z M14 18.5l4 4 6-9" fill="none" stroke="var(--pd-accent)" strokeWidth="2" />
    </svg>
  );
}

export function Wordmark({ mark = false, className }: { mark?: boolean; className?: string }) {
  return <span className={cn("inline-flex min-w-0 items-center gap-3 font-display text-[1.48rem] font-bold leading-none whitespace-nowrap", className)}>
    {mark && <BrandMark />}practice desk.
  </span>;
}

function Squares({ x, y, size, stepX, stepY, rotation, count, angle, rounding, stroke, opacity }: {
  x: number; y: number; size: number; stepX: number; stepY: number; rotation: [number, number];
  count: number; angle: number; rounding: number; stroke: string; opacity: number;
}) {
  return Array.from({ length: count }, (_, index) => (
    <rect key={index} x={x + index * stepX} y={y + index * stepY} width={size} height={size} rx={rounding}
      fill="none" stroke={stroke} strokeOpacity={opacity} transform={`rotate(${index * angle} ${rotation[0]} ${rotation[1]})`} />
  ));
}

export function LayeredSquares({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="609 61 96 104" className={className}>
      <Squares x={615} y={68} size={62} stepX={5} stepY={2} rotation={[650, 103]} count={6} angle={12}
        rounding={15} stroke="var(--pd-graphic)" opacity={0.45} />
    </svg>
  );
}

export function AuthArtwork({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="69 149 226 240" className={className}>
      <Squares x={89} y={166} size={160} stepX={5} stepY={3} rotation={[180, 250]} count={10} angle={9}
        rounding={25} stroke="var(--pd-accent)" opacity={0.35} />
      <circle cx="184" cy="254" r="38" fill="var(--pd-accent)" />
      <path d="M168 253l12 12 21-24" fill="none" stroke="var(--pd-navy)" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

export function DocumentArtwork({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="434 72 276 271" className={className}>
      <circle cx="574" cy="207" r="132" fill="var(--pd-soft-blue)" />
      <Squares x={487} y={126} size={155} stepX={8} stepY={4} rotation={[574, 207]} count={6} angle={12}
        rounding={30} stroke="var(--pd-graphic)" opacity={0.33} />
      <rect x="455" y="103" width="124" height="163" rx="10" fill="var(--pd-secondary-blue)" transform="rotate(-12 517 184)" />
      <rect x="495" y="113" width="124" height="163" rx="10" fill="var(--pd-white)" transform="rotate(8 557 194)" />
      <text x="512" y="142" fill="var(--pd-text)" fontSize="13" fontWeight="700">INVOICE</text>
      {[156, 173, 190, 207, 224].map((y, index) => (
        <rect key={y} x="510" y={y} width={index === 4 ? 63 : 80} height="4" rx="2" fill="var(--pd-border)" />
      ))}
      <circle cx="629" cy="251" r="39" fill="var(--pd-navy)" />
      <path d="M613 251l12 12 21-24" fill="none" stroke="var(--pd-accent)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
