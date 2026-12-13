import React, { useCallback, useEffect, useState } from 'react';
import { DoorOpen } from 'lucide-react';
import FarewellService, { FAREWELLS_CHANGED_EVENT } from '../services/FarewellService';
import { formatPlaytime } from '../utils/formatPlaytime';
import './FarewellsSection.css';

const QUICK_NOTES = ['finished it', 'making space', 'fell off', 'replaying someday'];
const INITIAL_ROWS = 12;

const formatFarewellDate = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString();
};

/**
 * "Farewells" — games GamePilot confirmed were uninstalled. Records keep the
 * last-known stats snapshot; reinstalling clears the record automatically on
 * the next scan. Notes are optional ("finished it", "making space", ...).
 */
export default function FarewellsSection() {
  const [records, setRecords] = useState(() => FarewellService.list());
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState('');
  const [expanded, setExpanded] = useState(false);

  const refresh = useCallback(() => {
    setRecords(FarewellService.list());
  }, []);

  useEffect(() => {
    refresh();
    window.addEventListener(FAREWELLS_CHANGED_EVENT, refresh);
    window.addEventListener('gamepilot:scan-complete', refresh);
    return () => {
      window.removeEventListener(FAREWELLS_CHANGED_EVENT, refresh);
      window.removeEventListener('gamepilot:scan-complete', refresh);
    };
  }, [refresh]);

  if (records.length === 0) return null;

  const recordId = (record) => record.key || record.name;
  const visibleRecords = expanded ? records : records.slice(0, INITIAL_ROWS);
  const hiddenCount = records.length - visibleRecords.length;

  const startEditing = (record) => {
    setEditingId(recordId(record));
    setDraft(record.note || '');
  };

  const saveNote = (record) => {
    FarewellService.updateNote(recordId(record), draft);
    setEditingId(null);
    setDraft('');
  };

  return (
    <section className="farewells" aria-label="Games that were uninstalled">
      <div className="farewells-header">
        <div className="farewells-heading">
          <DoorOpen size={16} aria-hidden="true" />
          <h2>Farewells</h2>
          <span className="farewells-count">{records.length}</span>
        </div>
      </div>
      <p className="farewells-sub">
        Games confirmed uninstalled on this PC. Reinstall one and it returns to your library with its history intact.
      </p>

      <ul className="farewells-list">
        {visibleRecords.map((record) => {
          const game = record.game || {};
          const image = game.image || game.header_image || game.cover || null;
          const hours = Number(game.time_played) > 0 ? formatPlaytime(game.time_played) : null;
          const date = formatFarewellDate(record.uninstalledAt);
          const isEditing = editingId === recordId(record);
          return (
            <li key={recordId(record)} className="farewell-row">
              <span className="farewell-icon">
                {image ? (
                  <img src={image} alt="" loading="lazy" />
                ) : (
                  <span className="farewell-icon-fallback" aria-hidden="true">
                    {String(record.platform || record.name || '?')
                      .charAt(0)
                      .toUpperCase()}
                  </span>
                )}
              </span>
              <span className="farewell-info">
                <span className="farewell-name">{record.name}</span>
                <span className="farewell-meta">
                  {record.platform || 'Game'}
                  {date ? ` · uninstalled ${date}` : ''}
                  {hours ? ` · ${hours} played` : ''}
                </span>
                {isEditing ? (
                  <span className="farewell-note-editor">
                    <input
                      type="text"
                      value={draft}
                      maxLength={140}
                      placeholder="Why did it go? (optional)"
                      aria-label={`Farewell note for ${record.name}`}
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') saveNote(record);
                        if (event.key === 'Escape') {
                          setEditingId(null);
                          setDraft('');
                        }
                      }}
                    />
                    <span className="farewell-note-chips">
                      {QUICK_NOTES.map((chip) => (
                        <button key={chip} type="button" className="farewell-note-chip" onClick={() => setDraft(chip)}>
                          {chip}
                        </button>
                      ))}
                    </span>
                    <span className="farewell-note-actions">
                      <button type="button" onClick={() => saveNote(record)}>
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setDraft('');
                        }}
                      >
                        Cancel
                      </button>
                    </span>
                  </span>
                ) : (
                  <button
                    type="button"
                    className={`farewell-note${record.note ? ' has-note' : ''}`}
                    onClick={() => startEditing(record)}
                    title={record.note ? 'Edit note' : 'Add a note'}
                  >
                    {record.note ? `“${record.note}”` : '+ Add a note'}
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {hiddenCount > 0 && (
        <button type="button" className="farewells-more" onClick={() => setExpanded(true)}>
          Show {hiddenCount} more
        </button>
      )}
    </section>
  );
}
