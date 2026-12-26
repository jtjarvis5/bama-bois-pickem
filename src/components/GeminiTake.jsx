import { useEffect, useState } from 'react';
import * as api from '../services/api';
import BotTag from './BotTag';
import { useWeekLabel } from '../utils/sportContext';

// Gemini's weekly trash-talk recap, written automatically once a week is final.
// Shows the latest one (or a given week, for the admin Recap tab). Renders nothing
// when there isn't one yet.
export default function GeminiTake({ token, leagueId, week = null, onLoaded }) {
  const label = useWeekLabel();
  const [take, setTake] = useState(null);

  useEffect(() => {
    let live = true;
    if (!token || !leagueId) return undefined;
    api.getGeminiTake(token, leagueId, week)
      .then((t) => { if (live) { setTake(t || null); onLoaded?.(t || null); } })
      .catch(() => { if (live) { setTake(null); onLoaded?.(null); } });
    return () => { live = false; };
  }, [token, leagueId, week]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!take?.body) return null;
  return (
    <div className="rounded-card border border-line bg-white p-4 shadow-sm mb-6" data-testid="gemini-take">
      <div className="text-xs font-semibold text-muted uppercase tracking-wide mb-2">
        Gemini's take <BotTag name="Gemini" /> · {label(take.week)}
      </div>
      <p className="whitespace-pre-wrap break-words text-sm text-ink">{take.body}</p>
    </div>
  );
}
