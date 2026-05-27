import React, { useEffect, useState } from 'react';
import { Newspaper, ExternalLink, Loader2 } from 'lucide-react';
import { fetchNewsForTicker } from '@/lib/stockNews';
import { cn } from '@/lib/utils';

const SENTIMENT_COLORS = {
  positive: 'text-emerald-400',
  negative: 'text-red-400',
  neutral: 'text-muted-foreground',
};

function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const h = Math.floor(diff / 3600000);
  if (h < 1) {
    const m = Math.floor(diff / 60000);
    return m <= 1 ? 'Just now' : `${m}m ago`;
  }
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export default function StockNews({ ticker }) {
  const [news, setNews] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchNewsForTicker(ticker, 8).then(items => {
      if (cancelled) return;
      setNews(items);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [ticker]);

  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
        <Newspaper className="w-3 h-3" /> News
        {loading && <Loader2 className="w-2.5 h-2.5 animate-spin text-primary/60" />}
      </p>

      {loading ? (
        <div className="space-y-2.5">
          {[0, 1, 2].map(i => (
            <div key={i} className="space-y-1.5">
              <div className="h-3 rounded bg-secondary/40 animate-pulse" />
              <div className="h-2 rounded bg-secondary/20 animate-pulse w-2/3" />
            </div>
          ))}
        </div>
      ) : news.length === 0 ? (
        <p className="text-xs text-muted-foreground/60 italic">No recent news available.</p>
      ) : (
        <div className="space-y-2.5">
          {news.map(item => {
            const isExternal = item.url && item.url !== '#';
            const Wrapper = isExternal ? 'a' : 'div';
            const wrapperProps = isExternal
              ? { href: item.url, target: '_blank', rel: 'noopener noreferrer' }
              : {};
            return (
              <Wrapper key={item.id} {...wrapperProps} className="block group">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium leading-snug text-foreground group-hover:text-primary transition-colors cursor-pointer flex-1">
                    {item.headline}
                  </p>
                  {isExternal && (
                    <ExternalLink className="w-3 h-3 text-muted-foreground/40 flex-shrink-0 mt-0.5 group-hover:text-primary transition-colors" />
                  )}
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <span className="text-[10px] text-muted-foreground/60">{item.source}</span>
                  <span className="text-muted-foreground/30">·</span>
                  <span className="text-[10px] text-muted-foreground/60">{timeAgo(item.published_at)}</span>
                  {item.sentiment && (
                    <>
                      <span className="text-muted-foreground/30">·</span>
                      <span className={cn('text-[10px] capitalize', SENTIMENT_COLORS[item.sentiment])}>
                        {item.sentiment}
                      </span>
                    </>
                  )}
                </div>
                {item.summary && (
                  <p className="text-[10px] text-muted-foreground/60 mt-1 leading-relaxed line-clamp-2">
                    {item.summary}
                  </p>
                )}
              </Wrapper>
            );
          })}
        </div>
      )}
    </div>
  );
}
