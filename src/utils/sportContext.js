import { createContext, useContext, useMemo } from 'react';
import { weekLabel } from './weekLabel';

// The sport of the league on screen, so week names are right everywhere (NFL week 16
// is "Week 16"; college week 16 is "Bowls 1"). App provides it.
export const SportContext = createContext('CFB');

export function useWeekLabel() {
  const sport = useContext(SportContext);
  return useMemo(() => (w) => weekLabel(w, sport), [sport]);
}
