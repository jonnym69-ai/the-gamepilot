import React, { useMemo } from 'react';
import { Award, BookOpen, Flame, Hourglass, Library, Moon, PackageOpen, Rocket } from 'lucide-react';
import SealService from '../services/SealService';
import './ProfileSeals.css';

const SEAL_META = {
  'first-edition': { label: 'First Edition', icon: Library },
  archaeologist: { label: 'Archaeologist', icon: Hourglass },
  'latest-clear': { label: 'Latest Chapter', icon: BookOpen },
  'backlog-rescuer': { label: 'Backlog Rescuer', icon: PackageOpen },
  'one-sitting-legend': { label: 'One-Sitting Legend', icon: Flame },
  'night-owl': { label: 'Night Owl', icon: Moon },
  'multi-launcher-nomad': { label: 'Multi-Launcher Nomad', icon: Rocket },
};

const MAX_VISIBLE = 5;

// Earned seals under the persona hero — museum artifacts, not badges you grind.
// The `title` receipt names the exact game/date/minutes that earned each one.
export default function ProfileSeals({ library = [] }) {
  const seals = useMemo(() => SealService.getSeals({ library }), [library]);
  if (!seals.length) return null;

  return (
    <div className="profile-seals" role="list" aria-label="Earned seals">
      {seals.slice(0, MAX_VISIBLE).map((seal) => {
        const meta = SEAL_META[seal.id] || { icon: Award };
        const Icon = meta.icon;
        return (
          <span key={seal.id} className="profile-seal" role="listitem" title={seal.receipt}>
            <span className="profile-seal-disc" aria-hidden="true">
              <Icon size={15} />
            </span>
            <span className="profile-seal-name">{seal.label || meta.label || seal.id}</span>
          </span>
        );
      })}
    </div>
  );
}
