/**
 * KnowVault — "Vigil" scene art (v2). Replaces pixel-sprites.tsx.
 *
 * The Vigil look depends on ONE atmospheric backdrop per screen; the UI on top stays quiet.
 * These SVG components are the code fallback. For production, prefer a painted / AI-generated
 * background image (arcade of a sunken library, candlelight, mist) and keep <Wraith/> + veils on top.
 *
 *   <div className="relative kv-ground overflow-hidden">
 *     <Backdrop variant="archive" />
 *     <div className="kv-veil-sides" />
 *     ...UI
 *   </div>
 *
 * Deterministic: a seeded PRNG generates shelves/bokeh, so SSR and client markup match.
 * Decorative: everything is aria-hidden except <Wraith label="…">.
 */
import { memo, useId, useMemo } from 'react';

/* ---------- seeded PRNG (mulberry32) ---------- */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T,>(r: () => number, xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
const between = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

const BOOKS = ['#383b42', '#403b36', '#33363c', '#433d37', '#2f3237'] as const;

type Variant = 'archive' | 'trial';
const PRESET: Record<
  Variant,
  { dim: number; wraith: boolean; wraithY: number; wraithScale: number }
> = {
  archive: { dim: 1, wraith: true, wraithY: 0, wraithScale: 1 }, // dashboard: full scene
  trial: { dim: 0.8, wraith: true, wraithY: -110, wraithScale: 0.62 }, // focus: scene recedes, wraith far away
};

type BackdropProps = {
  variant?: Variant;
  /** Pause drift/breathe (calm mode). Reduced-motion users get this automatically via CSS. */
  still?: boolean;
  seed?: number;
  className?: string;
};

/** Sunken-library arcade: blurred arches + shelves, a light shaft, mist, warm bokeh, optional Wraith. */
export const Backdrop = memo(function Backdrop({
  variant = 'archive',
  still = false,
  seed = 33,
  className,
}: BackdropProps) {
  const id = useId().replace(/:/g, '');
  const p = PRESET[variant];
  const art = useMemo(() => {
    const r = rng(seed);
    const arches: JSX.Element[] = [];
    for (let i = 0; i < 7; i++) {
      const x = 120 + i * 200;
      arches.push(
        <path
          key={`a${i}`}
          d={`M${x - 70} 900 L${x - 70} 360 Q${x - 70} 220 ${x} 170 Q${x + 70} 220 ${x + 70} 360 L${x + 70} 900 Z`}
          fill="#2a2e34"
        />,
      );
      for (let row = 0; row < 6; row++) {
        const y = 400 + row * 78;
        let xx = x - 62;
        while (xx < x + 60) {
          const w = between(r, 5, 11);
          const h = between(r, 36, 62);
          arches.push(
            <rect
              key={`b${i}-${row}-${xx}`}
              x={xx}
              y={y + 70 - h}
              width={w}
              height={h}
              fill={pick(r, BOOKS)}
            />,
          );
          xx += w + 1;
        }
        arches.push(
          <rect key={`s${i}-${row}`} x={x - 66} y={y + 70} width={132} height={4} fill="#18191c" />,
        );
      }
    }
    const bokeh = Array.from({ length: 24 }, (_, i) => (
      <circle
        key={`k${i}`}
        cx={r() < 0.5 ? between(r, 40, 330) : between(r, 1000, 1420)}
        cy={between(r, 560, 880)}
        r={between(r, 4, 16)}
        fill="var(--kv-flame)"
        opacity={(0.1 + r() * 0.3).toFixed(2)}
      />
    ));
    return { arches, bokeh };
  }, [seed]);

  return (
    <svg
      aria-hidden="true"
      className={className}
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMid slice"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
    >
      <defs>
        <linearGradient id={`${id}sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1c1f24" />
          <stop offset=".6" stopColor="#22262b" />
          <stop offset="1" stopColor="#15171a" />
        </linearGradient>
        <filter id={`${id}far`}>
          <feGaussianBlur stdDeviation={5 + (1 - p.dim) * 6} />
        </filter>
        <filter id={`${id}bok`}>
          <feGaussianBlur stdDeviation="3" />
        </filter>
        <filter id={`${id}shaft`}>
          <feGaussianBlur stdDeviation="28" />
        </filter>
        <linearGradient id={`${id}light`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#dfe8ef" stopOpacity=".22" />
          <stop offset="1" stopColor="#dfe8ef" stopOpacity="0" />
        </linearGradient>
        <filter id={`${id}fog`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.004 0.018" numOctaves={3} seed={2} />
          <feColorMatrix values="0 0 0 0 .7  0 0 0 0 .76  0 0 0 0 .8  0 0 0 .45 -.05" />
        </filter>
        <radialGradient id={`${id}fogm`} cx=".5" cy="1" r=".75">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <mask id={`${id}fmask`}>
          <rect width="1440" height="900" fill={`url(#${id}fogm)`} />
        </mask>
      </defs>
      <rect width="1440" height="900" fill={`url(#${id}sky)`} />
      <g filter={`url(#${id}far)`} opacity={0.95 * p.dim}>
        {art.arches}
      </g>
      <polygon
        points="980,0 1180,0 900,900 560,900"
        fill={`url(#${id}light)`}
        filter={`url(#${id}shaft)`}
        opacity={p.dim}
      />
      <g filter={`url(#${id}far)`} opacity={0.9 * p.dim}>
        {Array.from({ length: 8 }, (_, i) => (
          <rect key={`c${i}`} x={20 + i * 200} y={80} width={34} height={820} fill="#16181b" />
        ))}
      </g>
      {p.wraith && (
        <g
          transform={`translate(${720 - 720 * p.wraithScale} ${p.wraithY}) scale(${p.wraithScale})`}
        >
          <WraithShape still={still} uid={id} />
        </g>
      )}
      <rect
        width="1440"
        height="900"
        filter={`url(#${id}fog)`}
        mask={`url(#${id}fmask)`}
        opacity={p.dim}
      />
      <g filter={`url(#${id}bok)`} opacity={p.dim}>
        {art.bokeh}
      </g>
    </svg>
  );
});

/** The Hydration Wraith — a hooded drift of water-mist. Use inside an <svg viewBox="0 0 1440 900"> or via <Wraith/>. */
function WraithShape({ still, uid }: { still: boolean; uid: string }) {
  const drift = still ? undefined : 'kv-drift';
  const breathe = still ? undefined : 'kv-breathe';
  return (
    <>
      <defs>
        <linearGradient id={`${uid}robe`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c3dbe5" stopOpacity=".3" />
          <stop offset=".6" stopColor="#7fa3b3" stopOpacity=".1" />
          <stop offset="1" stopColor="#7fa3b3" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${uid}eye`}>
          <stop offset="0" stopColor="#e6fbff" stopOpacity=".9" />
          <stop offset="1" stopColor="#7fd0f0" stopOpacity="0" />
        </radialGradient>
        <filter id={`${uid}wisp`} x="-30%" y="-20%" width="160%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.012 0.03" numOctaves={3} seed={5} />
          <feDisplacementMap in="SourceGraphic" scale="26" />
          <feGaussianBlur stdDeviation="1.5" />
        </filter>
      </defs>
      <g className={drift} filter={`url(#${uid}wisp)`}>
        <path
          d="M720 170 C672 170 650 214 650 252 C622 270 604 312 600 372 C596 450 606 520 598 600 L630 580 L650 612 L676 584 L700 618 L724 588 L748 620 L772 586 L798 614 L822 582 L846 604 C838 520 848 450 844 372 C840 312 822 270 794 252 C794 214 772 170 720 170 Z"
          fill={`url(#${uid}robe)`}
        />
      </g>
      <g className={drift}>
        <path
          d="M720 196 C690 196 682 228 684 254 C700 268 740 268 756 254 C758 228 750 196 720 196 Z"
          fill="#050607"
          opacity=".7"
        />
        <ellipse className={breathe} cx="707" cy="236" rx="14" ry="8" fill={`url(#${uid}eye)`} />
        <ellipse className={breathe} cx="733" cy="236" rx="14" ry="8" fill={`url(#${uid}eye)`} />
      </g>
    </>
  );
}

/** Standalone Wraith (e.g. a small boss portrait). Give it a label when it carries meaning. */
export const Wraith = memo(function Wraith({
  size = 240,
  label,
  still = false,
}: {
  size?: number;
  label?: string;
  still?: boolean;
}) {
  const id = useId().replace(/:/g, '');
  const a11y = label
    ? { role: 'img' as const, 'aria-label': label }
    : { 'aria-hidden': true as const };
  return (
    <svg {...a11y} width={size} height={size * 1.15} viewBox="580 150 280 480">
      <WraithShape still={still} uid={id} />
    </svg>
  );
});

/** Hoot as an engraved line mark — brand glyph and NPC portrait. */
export function OwlMark({ size = 34, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 34 34"
      fill="none"
      stroke={color}
      strokeWidth={1.2}
    >
      <path d="M10 12 L13 8 L15 11.5 M24 12 L21 8 L19 11.5" />
      <path d="M9 14 C9 9.5 25 9.5 25 14 L25 21 C25 26 20 28 17 28 C14 28 9 26 9 21 Z" />
      <circle cx="13.3" cy="16.2" r="2.6" />
      <circle cx="20.7" cy="16.2" r="2.6" />
      <circle cx="13.3" cy="16.2" r=".9" fill={color} stroke="none" />
      <circle cx="20.7" cy="16.2" r=".9" fill={color} stroke="none" />
      <path d="M16 19.5 L17 21.5 L18 19.5" />
    </svg>
  );
}

/** Small candle used beside "Vigil XI". */
export function CandleFlame({ still = false }: { still?: boolean }) {
  return (
    <svg aria-hidden="true" width={10} height={16} viewBox="0 0 10 16">
      <path
        className={still ? undefined : 'kv-flame'}
        d="M5 1 C7.5 4.5 8 7 5 11 C2 7 2.5 4.5 5 1 Z"
        fill="var(--kv-flame)"
      />
      <rect x="3.5" y="11" width="3" height="5" fill="#d8d2c4" />
    </svg>
  );
}
