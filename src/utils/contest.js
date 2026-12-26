import { formatPlaytimeHours } from './formatPlaytime';

// A champion's "contest" describes how hard-won the period was:
//   photo      — runner-up finished within ~12% (min 1h) of the winner
//   runaway    — winner lapped the field (3x+ the runner-up's minutes)
//   deadheat   — effectively tied
//   uncontested— no serious challenger at all
//   null       — a normal win, not worth narrating
const PHOTO_MARGIN_MIN_MINUTES = 60;
const PHOTO_MARGIN_RATIO = 0.12;
const RUNAWAY_RATIO = 3;
const RUNAWAY_MIN_MARGIN_MINUTES = 120;

/**
 * @param {object} args
 * @param {string} args.winnerName
 * @param {number} args.winnerMinutes
 * @param {string} [args.runnerUpName]
 * @param {number} [args.runnerUpMinutes]
 * @returns {{ kind: 'photo'|'runaway'|'deadheat'|'uncontested'|null, text: string } | null}
 */
export const describeContest = ({ winnerName, winnerMinutes, runnerUpName, runnerUpMinutes }) => {
  const winner = String(winnerName || '').trim();
  const minutes = Math.max(0, Number(winnerMinutes) || 0);
  if (!winner || minutes <= 0) return null;

  const challenger = String(runnerUpName || '').trim();
  const rivalMinutes = Math.max(0, Number(runnerUpMinutes) || 0);
  if (!challenger || rivalMinutes <= 0) {
    return { kind: 'uncontested', text: `${winner} ran unopposed — the only game on the record.` };
  }

  const margin = minutes - rivalMinutes;
  if (margin <= 0) {
    return {
      kind: 'deadheat',
      text: `${winner} and ${challenger} finished in a dead heat.`,
    };
  }
  if (margin <= Math.max(PHOTO_MARGIN_MIN_MINUTES, minutes * PHOTO_MARGIN_RATIO)) {
    return {
      kind: 'photo',
      text: `${winner} edged out ${challenger} by ${formatPlaytimeHours(margin)} — a photo finish.`,
      marginLabel: formatPlaytimeHours(margin),
    };
  }
  if (minutes >= rivalMinutes * RUNAWAY_RATIO && margin >= RUNAWAY_MIN_MARGIN_MINUTES) {
    return {
      kind: 'runaway',
      text: `${winner} ran away with it — ${formatPlaytimeHours(margin)} clear of ${challenger}.`,
      marginLabel: formatPlaytimeHours(margin),
    };
  }
  return null;
};

export const CONTEST_DRAMA_KINDS = new Set(['photo', 'runaway', 'deadheat']);
