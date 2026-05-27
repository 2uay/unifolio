import React from 'react';
import { useStarredStocks } from '@/lib/StarredStocksContext';
import StarIcon from './StarIcon';
import NoteIndicator from './NoteIndicator';
import { cn } from '@/lib/utils';

export default function TickerWithStar({
  ticker,
  className = '',
  starClassName = 'w-3.5 h-3.5',
  showEmptyOnHover = true,
  onStarClick,
  interactive = true
}) {
  const { isStar } = useStarredStocks();
  const isStarred = isStar(ticker);

  return (
    <div className={cn('inline-flex items-center gap-1 whitespace-nowrap', className)}>
      {/* whitespace-nowrap so tickers with embedded spaces like
          "LLY CDR" / "META CDR" / "BRK B" never wrap to a second line.
          Every Holdings row must be the same height regardless of ticker
          format — wrapping was making CDR rows visually taller than
          their neighbours. */}
      <span className="whitespace-nowrap">{ticker}</span>
      {interactive ? (
        <StarIcon
          isStarred={isStarred}
          onClick={onStarClick}
          className={starClassName}
          interactive
        />
      ) : (
        <StarIcon
          isStarred={isStarred}
          className={starClassName}
          interactive={false}
          showEmptyOnHover={showEmptyOnHover}
        />
      )}
      <NoteIndicator ticker={ticker} />
    </div>
  );
}