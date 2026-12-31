import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Camera, X } from 'lucide-react';
import SessionFrameCapture from '../services/SessionFrameCapture';
import StorageService from '../services/StorageService';
import './CaptureIntroCard.css';

const DISMISSED_KEY = 'captureIntroDismissedV1';

// One-time explainer for session captures: GamePilot keeps the last moments
// of every session on-device and files them as "your capture" frames on game
// pages, the spotlight and the activity strip. Only shows while the feature
// is enabled — opting out in Settings → Privacy hides it for good.
export default function CaptureIntroCard() {
  const [dismissed, setDismissed] = React.useState(() => StorageService.getString(DISMISSED_KEY));
  const [enabled] = React.useState(() => {
    try {
      return SessionFrameCapture.isEnabled();
    } catch {
      return false;
    }
  });

  if (!enabled || dismissed) return null;

  const handleDismiss = () => {
    StorageService.setString(DISMISSED_KEY, '1');
    setDismissed('1');
  };

  return (
    <aside className="capture-intro-card" aria-label="About session captures">
      <button
        type="button"
        className="capture-intro-dismiss"
        onClick={handleDismiss}
        aria-label="Dismiss capture intro"
      >
        <X size={14} aria-hidden="true" />
      </button>
      <p className="capture-intro-eyebrow">
        <Camera size={12} aria-hidden="true" /> Session captures
      </p>
      <h3 className="capture-intro-heading">GamePilot remembers where you left off</h3>
      <p className="capture-intro-teaser">
        While a game session runs, GamePilot quietly keeps the last moments on screen and files the distinct frames as
        captures when you quit. They show up on the game page, in the daily spotlight and in your activity — always on
        this PC, never uploaded. Turn it off anytime in Settings → Privacy.
      </p>
      <Link to="/?view=activity" className="capture-intro-cta">
        See recent captures <ArrowRight size={15} aria-hidden="true" />
      </Link>
    </aside>
  );
}
