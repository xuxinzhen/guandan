import React from 'react';
import { Card, Suit, formatRankLabel } from '../shared/types.ts';
import { isWildcard } from '../shared/guandanRules.ts';

const CARD_BACK_IMAGE = '/src/assets/images/guandan_card_back_1797678506196.jpg';

const SUIT_SYMBOL: Record<Suit, string> = {
  spades: '♠',
  hearts: '♥',
  clubs: '♣',
  diamonds: '♦',
  joker: '★',
};

export type CardSize = 'xs' | 'sm' | 'stack_sm' | 'stack_md' | 'stack_lg';

interface PlayingCardProps {
  card: Card;
  levelRank: number;
  selected?: boolean;
  disabled?: boolean;
  highlighted?: boolean;
  size?: CardSize;
  /** When true (vertical stack columns like 边锋掼蛋), places Rank + Suit side-by-side along the top strip so every stacked card is 100% readable! */
  verticalHeader?: boolean;
  onClick?: () => void;
  onPointerDown?: (e: React.PointerEvent) => void;
  onPointerEnter?: (e: React.PointerEvent) => void;
  className?: string;
}

const SIZE_CLASSES: Record<
  CardSize,
  { box: string; rank: string; suit: string; center: string }
> = {
  xs: {
    box: 'w-9 h-[50px] rounded',
    rank: 'text-[11px] leading-none',
    suit: 'text-[10px] leading-none',
    center: 'text-base',
  },
  sm: {
    box: 'w-11 h-[62px] sm:w-12 sm:h-[68px] rounded-md',
    rank: 'text-xs leading-none',
    suit: 'text-[11px] leading-none',
    center: 'text-xl',
  },
  stack_sm: {
    // Phone landscape / compact vertical columns: wide & ultra-clear top bar
    box: 'w-[48px] h-[66px] rounded-md',
    rank: 'text-[15px] leading-none',
    suit: 'text-[13px] leading-none',
    center: 'text-2xl',
  },
  stack_md: {
    // Large phone / portrait vertical columns
    box: 'w-[56px] h-[78px] rounded-md',
    rank: 'text-[17px] leading-none',
    suit: 'text-[15px] leading-none',
    center: 'text-3xl',
  },
  stack_lg: {
    // Tablet & Desktop vertical columns
    box: 'w-[66px] h-[94px] rounded-lg',
    rank: 'text-[20px] leading-none',
    suit: 'text-[17px] leading-none',
    center: 'text-4xl',
  },
};

export const PlayingCard: React.FC<PlayingCardProps> = ({
  card,
  levelRank,
  selected = false,
  disabled = false,
  highlighted = false,
  size = 'stack_md',
  verticalHeader = false,
  onClick,
  onPointerDown,
  onPointerEnter,
  className = '',
}) => {
  const wild = isWildcard(card, levelRank);
  const isLevel = card.suit !== 'joker' && card.rank === levelRank;
  const isRed =
    card.suit === 'hearts' || card.suit === 'diamonds' || (card.suit === 'joker' && card.rank === 16);
  const isJoker = card.suit === 'joker';
  const sz = SIZE_CLASSES[size];

  const textColor = isRed ? 'text-[#D61F1F]' : 'text-[#18181B]';
  const rankText = isJoker ? (card.rank === 16 ? '大王' : '小王') : formatRankLabel(card.rank);
  const suitSym = SUIT_SYMBOL[card.suit];

  return (
    <div
      data-card-id={card.id}
      role={onClick || onPointerDown ? 'button' : undefined}
      tabIndex={onClick || onPointerDown ? 0 : undefined}
      aria-pressed={selected}
      aria-label={`${isJoker ? rankText : `${card.suit} ${rankText}`}${wild ? ' 逢人配' : ''}`}
      onClick={disabled ? undefined : onClick}
      onPointerDown={disabled ? undefined : onPointerDown}
      onPointerEnter={disabled ? undefined : onPointerEnter}
      onKeyDown={(e) => {
        if (!disabled && onClick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick();
        }
      }}
      className={[
        'relative select-none shrink-0 transition-all duration-120 ease-out overflow-hidden',
        selected ? 'bg-[#DCEBFF]' : 'bg-[#FFFFFF]',
        sz.box,
        selected
          ? 'ring-2 ring-amber-400 border border-sky-500 shadow-[0_0_12px_rgba(251,191,36,0.65)] -translate-y-1 z-30'
          : wild
          ? 'ring-2 ring-amber-400 border border-amber-500 shadow-[0_3px_10px_rgba(245,158,11,0.4)]'
          : isLevel
          ? 'border border-amber-400/90 shadow-[0_2px_7px_rgba(0,0,0,0.38)]'
          : 'border border-slate-300 shadow-[0_2px_7px_rgba(0,0,0,0.34)]',
        highlighted && !selected ? 'ring-2 ring-emerald-400 bg-emerald-50' : '',
        disabled ? 'opacity-45 cursor-not-allowed' : onClick || onPointerDown ? 'cursor-pointer' : '',
        className,
      ].join(' ')}
    >
      {/* Top Strip: In vertical stacks (like 边锋掼蛋), Rank & Suit sit horizontally side-by-side at the very top! */}
      {verticalHeader ? (
        <div className={`w-full px-1.5 pt-1 flex items-center justify-between font-bold ${textColor} pointer-events-none`}>
          {isJoker ? (
            <div className="w-full flex items-center justify-between text-[11px] font-display font-black">
              <span>{card.rank === 16 ? '大王' : '小王'}</span>
              <span className="text-[10px]">{card.rank === 16 ? '♛' : '♕'}</span>
            </div>
          ) : (
            <>
              <span className={`${sz.rank} font-mono-num tracking-tighter font-extrabold`}>{rankText}</span>
              <span className={`${sz.suit} font-bold`}>{suitSym}</span>
            </>
          )}
        </div>
      ) : (
        <div className={`absolute top-1 left-1 flex flex-col items-center font-bold ${textColor} pointer-events-none`}>
          {isJoker ? (
            <div className="flex flex-col items-center leading-[1.02] text-[10px] font-display font-black">
              <span>{card.rank === 16 ? '大' : '小'}</span>
              <span>王</span>
            </div>
          ) : (
            <>
              <span className={`${sz.rank} font-mono-num tracking-tighter font-extrabold`}>{rankText}</span>
              <span className={`${sz.suit}`}>{suitSym}</span>
            </>
          )}
        </div>
      )}

      {/* Wildcard (逢人配) golden badge */}
      {wild && (
        <div
          className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-gradient-to-b from-amber-400 to-orange-500 text-[#1b1206] text-[9px] font-extrabold leading-none shadow-sm pointer-events-none"
          title="逢人配（百搭牌）"
        >
          配
        </div>
      )}

      {/* Center Large Suit / Joker Emblem (visible on the bottom-most card of each column and played cards) */}
      <div
        className={`w-full flex items-center justify-center pointer-events-none ${textColor} ${
          verticalHeader ? 'h-[calc(100%-22px)]' : 'h-full'
        }`}
      >
        {isJoker ? (
          <div className="flex flex-col items-center justify-center">
            <span className={`${size === 'xs' ? 'text-sm' : size === 'sm' ? 'text-base' : 'text-2xl'} font-display font-black`}>
              {card.rank === 16 ? '♛' : '♕'}
            </span>
          </div>
        ) : (
          <span className={`${sz.center} leading-none ${wild ? 'drop-shadow-[0_0_5px_rgba(245,158,11,0.55)]' : 'opacity-90'}`}>
            {suitSym}
          </span>
        )}
      </div>

      {/* Selected subtle blue-gold tint indicator overlay */}
      {selected && (
        <div className="absolute inset-0 bg-sky-500/12 pointer-events-none" />
      )}
    </div>
  );
};

interface CardBackProps {
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

export const CardBack: React.FC<CardBackProps> = ({ size = 'sm', className = '' }) => {
  const sizeClass =
    size === 'xs' ? 'w-5 h-7 rounded-xs' : size === 'sm' ? 'w-8 h-11 rounded' : 'w-12 h-16 rounded-md';

  return (
    <div
      className={[
        'relative overflow-hidden border border-[#f5ebd6]/80 shadow-sm bg-gradient-to-br from-[#7c1218] via-[#5c0d12] to-[#3c070a] shrink-0',
        sizeClass,
        className,
      ].join(' ')}
    >
      <img
        src={CARD_BACK_IMAGE}
        alt="牌背"
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover"
        onError={(e) => {
          (e.currentTarget as HTMLImageElement).style.display = 'none';
        }}
      />
    </div>
  );
};
