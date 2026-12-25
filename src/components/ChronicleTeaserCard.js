import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ChevronRight } from 'lucide-react';
import SessionRepository from '../services/SessionRepository';
import CurrentEraService from '../services/CurrentEraService';
import { buildChronicle } from '../services/ChronicleService';
import './ChronicleTeaserCard.css';

const EXCERPT_LENGTH = 170;

// A quiet doorway into the book: shows the latest written chapter on Today so
// the story surface is visible without opening the Identity view. Renders
// nothing until there's at least one dated chapter to name.
export default function ChronicleTeaserCard({ library = [] }) {
  const chapter = useMemo(() => {
    try {
      const sessions = SessionRepository.getSessionHistory();
      const eraHistory = CurrentEraService.getCurrentEra()?.history || [];
      const chronicle = buildChronicle(sessions, library, { eraHistory });
      const chapters = chronicle?.chapters || [];
      return chapters.length > 0 ? chapters[chapters.length - 1] : null;
    } catch {
      return null;
    }
  }, [library]);

  if (!chapter) return null;

  const excerpt = (chapter.paragraphs?.[0] || '').replace(/\s+/g, ' ').trim();
  const trimmed = excerpt.length > EXCERPT_LENGTH ? `${excerpt.slice(0, EXCERPT_LENGTH).trimEnd()}…` : excerpt;

  return (
    <Link to="/?view=chronicle" className="chronicle-teaser" aria-label={`Open your chronicle — ${chapter.title}`}>
      <span className="chronicle-teaser-icon" aria-hidden="true">
        <BookOpen size={18} />
      </span>
      <span className="chronicle-teaser-body">
        <span className="chronicle-teaser-kicker">Your Chronicle</span>
        <strong className="chronicle-teaser-title">{chapter.title}</strong>
        <span className="chronicle-teaser-sub">
          {chapter.subtitle}
          {trimmed ? ` — ${trimmed}` : ''}
        </span>
      </span>
      <ChevronRight size={18} className="chronicle-teaser-arrow" aria-hidden="true" />
    </Link>
  );
}
