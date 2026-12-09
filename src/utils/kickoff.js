// Kickoff text for a pick card, e.g. "12/19 - Sat 11:00 AM".
// Bowl games are spread across many days, so the date matters. Always shown
// in Central time (the league's time zone), whatever device is looking, and
// computed from the saved start date rather than a pre-built string.
export function kickoffLabel(startDate) {
  const d = new Date(startDate);
  if (Number.isNaN(d.getTime())) return '';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Chicago', weekday: 'short', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit',
    }).formatToParts(d).map((p) => [p.type, p.value]),
  );
  return `${parts.month}/${parts.day} - ${parts.weekday} ${parts.hour}:${parts.minute} ${parts.dayPeriod}`;
}
