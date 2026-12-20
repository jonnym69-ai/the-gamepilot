import React, { useMemo } from 'react';
import { BookOpenText } from 'lucide-react';
import DiaryDigestService from '../services/DiaryDigestService';
import './DiaryDigest.css';

// The auto-diary: the app writes a short narrative entry per week and per
// month, highlighting what was actually good — biggest sessions, new games,
// personal bests. Fully local, derived from session history only.
export default function DiaryDigest() {
  const digests = useMemo(() => DiaryDigestService.getDigests(), []);

  if (!digests.length) return null;

  return (
    <section className="diary-digest" aria-label="Auto diary">
      <div className="diary-digest-head">
        <BookOpenText size={16} aria-hidden="true" />
        <h3 className="diary-digest-title">The auto diary</h3>
        <span className="diary-digest-sub">written as you play</span>
      </div>
      <div className="diary-digest-list">
        {digests.map((entry) => (
          <article key={entry.id} className="diary-digest-entry">
            <h4 className="diary-digest-period">{entry.label}</h4>
            {entry.sentences.map((sentence, index) => (
              <p key={index} className="diary-digest-line">
                {sentence}
              </p>
            ))}
          </article>
        ))}
      </div>
    </section>
  );
}
