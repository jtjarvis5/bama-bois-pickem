// Kickoff text for a pick card: weekday, date and time, e.g. "Sat, Dec 19, 11:30 AM".
// Bowl weeks spread games across many days, so the date matters. Always shown
// in Central time (the league's time zone), whatever device is looking, and
// computed from the saved start date rather than a pre-built string.
export function kickoffLabel(startDate) {
  const d = new Date(startDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', {
    timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}
