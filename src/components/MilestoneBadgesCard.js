import React from 'react';
import { Link } from 'react-router-dom';
import { Medal } from 'lucide-react';
import BadgeService from '../services/BadgeService';
import './MilestoneBadgesCard.css';

const MAX_GAMES = 8;
const MAX_CHIPS_PER_GAME = 6;

const badgeLabel = (badge) => (badge.kind === 'hour' ? `${badge.threshold}h` : `${badge.threshold} launches`);

const formatDate = (value) => {
  const ms = Date.parse(value || '');
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

// The badge collection surface — BadgeDiscoveryCard's "See your badges" CTA
// lands on the identity view, so the earned set needs a home here. Groups the
// store by game, ranked by badge count, capped for scanability.
export default function MilestoneBadgesCard() {
  const summary = React.useMemo(() => {
    try {
      const events = BadgeService.getAllEarned({ limit: 1000 });
      if (events.length === 0) return null;
      const byGame = new Map();
      events.forEach((event) => {
        const name = String(event.gameName || '').trim();
        if (!name) return;
        if (!byGame.has(name)) byGame.set(name, []);
        byGame.get(name).push(event);
      });
      const games = [...byGame.entries()]
        .map(([name, badges]) => {
          const sorted = [...badges].sort((a, b) => Date.parse(a.earnedAt || 0) - Date.parse(b.earnedAt || 0));
          return {
            name,
            badges: sorted,
            latestAt: sorted[sorted.length - 1]?.earnedAt || null,
          };
        })
        .sort((a, b) => b.badges.length - a.badges.length || b.name.localeCompare(a.name));
      return { total: events.length, games };
    } catch {
      return null;
    }
  }, []);

  if (!summary) {
    return (
      <div className="result-card identity-card milestone-badges-card">
        <div className="identity-title-row">
          <h3 className="result-title">Milestone Badges</h3>
        </div>
        <p className="identity-description">
          Games earn medals for launches and hours as you play — imported Steam hours count too, so your history may
          already have a shelf waiting.
        </p>
      </div>
    );
  }

  const visible = summary.games.slice(0, MAX_GAMES);
  const hiddenGames = summary.games.length - visible.length;

  return (
    <div className="result-card identity-card milestone-badges-card">
      <div className="identity-title-row">
        <h3 className="result-title">Milestone Badges</h3>
        <span className="identity-confidence-badge is-growing">
          <Medal size={11} aria-hidden="true" /> {summary.total} earned
        </span>
      </div>
      <p className="identity-description">
        {summary.total} badges across {summary.games.length} game
        {summary.games.length === 1 ? '' : 's'} — launches and hours, counted from your real history.
      </p>
      <ol className="milestone-badges-list">
        {visible.map((game) => {
          const shown = game.badges.slice(-MAX_CHIPS_PER_GAME);
          const hidden = game.badges.length - shown.length;
          return (
            <li key={game.name} className="milestone-badges-row">
              <div className="milestone-badges-game">
                <Link
                  className="milestone-badges-name"
                  to={`/library?game=${encodeURIComponent(game.name)}`}
                  title={`Open ${game.name} in your library`}
                >
                  {game.name}
                </Link>
                {game.latestAt && <span className="milestone-badges-date">latest {formatDate(game.latestAt)}</span>}
              </div>
              <div className="milestone-badges-chips">
                {hidden > 0 && <span className="milestone-badge-chip milestone-badge-more">+{hidden}</span>}
                {shown.map((badge) => (
                  <span
                    key={`${badge.kind}:${badge.threshold}`}
                    className="milestone-badge-chip"
                    title={badge.earnedAt ? `Earned ${formatDate(badge.earnedAt)}` : undefined}
                  >
                    <Medal size={10} aria-hidden="true" />
                    {badgeLabel(badge)}
                  </span>
                ))}
              </div>
            </li>
          );
        })}
      </ol>
      {hiddenGames > 0 && <p className="milestone-badges-more">+{hiddenGames} more games with badges</p>}
    </div>
  );
}
