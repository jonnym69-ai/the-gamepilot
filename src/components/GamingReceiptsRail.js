import React, { useMemo, useRef, useState, useCallback, useEffect } from 'react';
import { ChevronLeft, ChevronRight, Trophy } from 'lucide-react';
import GamingReceiptsService from '../services/GamingReceiptsService';
import { getGameArtworkPlaceholder } from '../services/GameArtworkService';
import './GamingReceiptsRail.css';

// Horizontal rail of "receipt" cards — undeniable stats from session history,
// each on the game's cover art. Manual scroll/arrow navigation only; nothing
// auto-rotates.
export default function GamingReceiptsRail() {
  const receipts = useMemo(() => GamingReceiptsService.getReceipts(), []);
  const trackRef = useRef(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const updateEdges = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setEdges({
      start: el.scrollLeft <= 4,
      end: el.scrollLeft >= max - 4,
    });
  }, []);

  useEffect(() => {
    updateEdges();
    window.addEventListener('resize', updateEdges);
    return () => window.removeEventListener('resize', updateEdges);
  }, [updateEdges, receipts.length]);

  if (!receipts.length) return null;

  const scrollByCard = (direction) => {
    const el = trackRef.current;
    if (!el) return;
    const card = el.querySelector('.gaming-receipt-card');
    const step = card ? card.offsetWidth + 12 : el.clientWidth * 0.8;
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  return (
    <div className="gaming-receipts">
      <div className="gaming-receipts-head">
        <Trophy size={14} aria-hidden="true" />
        <h4>Receipts</h4>
        <div className="gaming-receipts-nav">
          <button
            type="button"
            className="gaming-receipts-arrow"
            onClick={() => scrollByCard(-1)}
            disabled={edges.start}
            aria-label="Previous receipts"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="gaming-receipts-arrow"
            onClick={() => scrollByCard(1)}
            disabled={edges.end}
            aria-label="Next receipts"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <div
        className="gaming-receipts-track"
        ref={trackRef}
        onScroll={updateEdges}
        role="list"
        aria-label="Gaming receipts"
      >
        {receipts.map((receipt) => {
          const art =
            receipt.art || getGameArtworkPlaceholder({ game: { name: receipt.gameName }, surface: 'portrait' });
          return (
            <article
              key={receipt.id}
              className="gaming-receipt-card"
              role="listitem"
              style={{ backgroundImage: `url("${art}")` }}
            >
              <div className="gaming-receipt-shade" aria-hidden="true" />
              <div className="gaming-receipt-body">
                <strong className="gaming-receipt-stat">{receipt.stat}</strong>
                <span className="gaming-receipt-label">{receipt.label}</span>
                {(receipt.gameName || receipt.dateLabel) && (
                  <span className="gaming-receipt-meta">
                    {[receipt.gameName, receipt.dateLabel].filter(Boolean).join(' · ')}
                  </span>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
