import React from 'react';

export type TableVfxKind =
  | 'bomb'
  | 'straight_flush'
  | 'four_jokers'
  | 'straight'
  | 'tube'
  | 'plate'
  | 'full_house'
  | 'jiefeng';

export interface TableVfxEvent {
  key: number;
  kind: TableVfxKind;
  title: string;
  subtitle?: string;
}

const SPARK_VECTORS_8 = [
  { tx: '88px', ty: '-44px', delay: '0ms' },
  { tx: '-88px', ty: '-48px', delay: '20ms' },
  { tx: '96px', ty: '36px', delay: '35ms' },
  { tx: '-94px', ty: '40px', delay: '15ms' },
  { tx: '34px', ty: '-92px', delay: '25ms' },
  { tx: '-38px', ty: '-88px', delay: '45ms' },
  { tx: '48px', ty: '84px', delay: '30ms' },
  { tx: '-50px', ty: '80px', delay: '10ms' },
];

const SPARK_VECTORS_12 = [
  ...SPARK_VECTORS_8,
  { tx: '126px', ty: '0px', delay: '40ms' },
  { tx: '-126px', ty: '-6px', delay: '50ms' },
  { tx: '0px', ty: '-112px', delay: '18ms' },
  { tx: '6px', ty: '106px', delay: '55ms' },
];

const CONFETTI_PIECES = Array.from({ length: 20 }, (_, i) => ({
  id: i,
  left: `${4 + ((i * 19) % 92)}%`,
  delay: `${(i * 170) % 2400}ms`,
  cx: `${(i % 2 === 0 ? 1 : -1) * (18 + (i * 7) % 34)}px`,
  color:
    i % 4 === 0
      ? 'bg-amber-300'
      : i % 4 === 1
      ? 'bg-rose-400'
      : i % 4 === 2
      ? 'bg-sky-300'
      : 'bg-emerald-300',
  size: i % 3 === 0 ? 'w-2.5 h-1.5' : 'w-2 h-2',
}));

export const TableEffectsOverlay: React.FC<{ event: TableVfxEvent | null }> = ({ event }) => {
  if (!event) return null;

  const isFourJokers = event.kind === 'four_jokers';
  const isStraightFlush = event.kind === 'straight_flush';
  const isBomb = event.kind === 'bomb';
  const isRibbon =
    event.kind === 'straight' ||
    event.kind === 'tube' ||
    event.kind === 'plate' ||
    event.kind === 'jiefeng';

  const sparks = isFourJokers ? SPARK_VECTORS_12 : SPARK_VECTORS_8;

  const ribbonGradient =
    event.kind === 'straight_flush'
      ? 'from-transparent via-amber-300/80 to-transparent'
      : event.kind === 'jiefeng'
      ? 'from-transparent via-emerald-300/75 to-transparent'
      : event.kind === 'plate'
      ? 'from-transparent via-orange-300/75 to-transparent'
      : 'from-transparent via-sky-300/75 to-transparent';

  const titleStyle = isFourJokers
    ? 'text-5xl sm:text-6xl bg-gradient-to-b from-yellow-100 via-amber-300 to-rose-500 bg-clip-text text-transparent drop-shadow-[0_6px_18px_rgba(185,28,28,0.95)]'
    : isStraightFlush
    ? 'text-4xl sm:text-5xl bg-gradient-to-b from-amber-100 via-yellow-300 to-emerald-400 bg-clip-text text-transparent drop-shadow-[0_5px_16px_rgba(6,78,59,0.9)]'
    : isBomb
    ? 'text-4xl sm:text-5xl bg-gradient-to-b from-yellow-100 via-amber-300 to-orange-500 bg-clip-text text-transparent drop-shadow-[0_4px_14px_rgba(180,30,0,0.95)]'
    : event.kind === 'jiefeng'
    ? 'text-3xl sm:text-4xl bg-gradient-to-b from-emerald-100 via-teal-200 to-amber-300 bg-clip-text text-transparent drop-shadow-[0_4px_12px_rgba(6,78,59,0.9)]'
    : 'text-3xl sm:text-4xl bg-gradient-to-b from-white via-amber-200 to-amber-400 bg-clip-text text-transparent drop-shadow-[0_4px_12px_rgba(15,23,42,0.9)]';

  return (
    <div
      key={event.key}
      className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none overflow-hidden"
    >
      {/* Sweep Light Ribbon for Straight / Tube / Plate / Straight Flush / Jiefeng */}
      {(isRibbon || isStraightFlush) && (
        <div
          className={`absolute w-[120%] h-20 sm:h-24 bg-gradient-to-r ${ribbonGradient} animate-ribbon-sweep`}
        />
      )}

      {/* Radial Blast & Expanding Shockwaves for Bombs / Straight Flush / Four Jokers */}
      {(isBomb || isStraightFlush || isFourJokers) && (
        <>
          <div
            className={`${
              isFourJokers ? 'w-64 h-64' : 'w-52 h-52'
            } rounded-full animate-fire-flash`}
            style={{
              background: isStraightFlush
                ? 'radial-gradient(circle, rgba(254,249,195,0.95) 0%, rgba(52,211,153,0.62) 45%, rgba(14,116,144,0) 75%)'
                : isFourJokers
                ? 'radial-gradient(circle, rgba(255,251,235,0.98) 0%, rgba(251,191,36,0.85) 35%, rgba(225,29,72,0.55) 62%, rgba(127,29,29,0) 80%)'
                : 'radial-gradient(circle, rgba(255,244,179,0.95) 0%, rgba(251,146,60,0.78) 45%, rgba(220,38,38,0) 75%)',
            }}
          />
          <div
            className={`absolute w-28 h-28 rounded-full border-2 ${
              isStraightFlush
                ? 'border-emerald-200/90'
                : isFourJokers
                ? 'border-amber-200'
                : 'border-orange-300/90'
            } animate-shockwave`}
          />
          {isFourJokers && (
            <div
              className="absolute w-32 h-32 rounded-full border-2 border-rose-300/85 animate-shockwave"
              style={{ animationDelay: '110ms' }}
            />
          )}
        </>
      )}

      {/* Subtle Ring for Full House */}
      {event.kind === 'full_house' && (
        <div className="absolute w-24 h-24 rounded-full border-2 border-amber-300/80 animate-shockwave" />
      )}

      {/* Flying Sparks */}
      {(isBomb || isStraightFlush || isFourJokers || event.kind === 'jiefeng') &&
        sparks.map((s, idx) => (
          <span
            key={idx}
            className={`absolute rounded-full animate-spark-fly ${
              isFourJokers
                ? idx % 2 === 0
                  ? 'w-2.5 h-2.5 bg-amber-200 shadow-[0_0_8px_#fde047]'
                  : 'w-2 h-2 bg-rose-300 shadow-[0_0_8px_#fb7185]'
                : isStraightFlush || event.kind === 'jiefeng'
                ? 'w-2 h-2 bg-emerald-200 shadow-[0_0_8px_#6ee7b7]'
                : 'w-2 h-2 bg-amber-300 shadow-[0_0_8px_#fb923c]'
            }`}
            style={
              {
                '--tx': s.tx,
                '--ty': s.ty,
                animationDelay: s.delay,
              } as React.CSSProperties
            }
          />
        ))}

      {/* Main Kinetic Title Crest */}
      <div className="absolute flex flex-col items-center justify-center text-center animate-combo-title">
        <div className={`font-display font-black tracking-widest leading-none ${titleStyle}`}>
          {event.title}
        </div>
        {event.subtitle && (
          <div className="mt-1.5 px-3 py-0.5 rounded-full bg-slate-950/70 border border-amber-300/40 text-[11px] sm:text-xs font-semibold text-amber-100 whitespace-nowrap shadow">
            {event.subtitle}
          </div>
        )}
      </div>
    </div>
  );
};

export const VictoryConfetti: React.FC = () => (
  <div className="absolute inset-0 pointer-events-none overflow-hidden z-0">
    {CONFETTI_PIECES.map((p) => (
      <span
        key={p.id}
        className={`absolute top-0 rounded-xs ${p.color} ${p.size} animate-confetti`}
        style={
          {
            left: p.left,
            animationDelay: p.delay,
            '--cx': p.cx,
          } as React.CSSProperties
        }
      />
    ))}
  </div>
);
