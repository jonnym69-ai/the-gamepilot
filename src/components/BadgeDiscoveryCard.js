import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Medal, X } from 'lucide-react';
import BadgeService from '../services/BadgeService';
import StorageService from '../services/StorageService';
import './BadgeDiscoveryCard.css';

const DISMISSED_KEY = 'badgeDiscoveryDismissedV1';

// One-time "your imported history already earned badges" card. Shows after
// the first enrich pass backfills badges from store-reported hours; dismiss
// is permanent — badges keep accumulating quietly afterwards.
export default function BadgeDiscoveryCard({ library = [] }) {
  const [dismissed, setDismissed] = React.useState(() => StorageService.getString(DISMISSED_KEY));

  const summary = React.useMemo(() => {
    try {
      const names = [...new Set((library || []).map((game) => String(game?.name || '').trim()).filter(Boolean))];
      if (names.length === 0) return null;
      let total = 0;
      let gamesWithBadges = 0;
      let top = null;
      names.forEach((name) => {
        const badges = BadgeService.list(name);
        total += badges.length;
        if (badges.length === 0) return;
        gamesWithBadges += 1;
        const best = badges.reduce((a, b) => (b.threshold > a.threshold ? b : a), badges[0]);
        if (!top || best.threshold > top.threshold) top = { name, badge: best };
      });
      if (total === 0) return null;
      return { total, gamesWithBadges, top };
    } catch {
      return null;
    }
  }, [library]);

  if (!summary || dismissed) return null;

  const handleDismiss = () => {
    StorageService.setString(DISMISSED_KEY, '1');
    setDismissed('1');
  };

  const topLine = summary.top
    ? `${summary.top.name} already carries a ${summary.top.badge.threshold}${summary.top.badge.kind === 'hour' ? 'h' : ' launch'} badge`
    : null;

  return (
    <aside className="badge-discovery-card" aria-label="Badge discovery">
      <button
        type="button"
        className="badge-discovery-dismiss"
        onClick={handleDismiss}
        aria-label="Dismiss badge discovery"
      >
        <X size={14} aria-hidden="true" />
      </button>
      <p className="badge-discovery-eyebrow">
        <Medal size={12} aria-hidden="true" /> Milestone badges
      </p>
      <h3 className="badge-discovery-heading">Your history already earned {summary.total} badges</h3>
      <p className="badge-discovery-teaser">
        {topLine}
        {summary.gamesWithBadges > 1 ? ` — and ${summary.gamesWithBadges - 1} more games have badges too.` : '.'}
      </p>
      <Link to="/?view=identity" className="badge-discovery-cta">
        See your badges <ArrowRight size={15} aria-hidden="true" />
      </Link>
    </aside>
  );
}
