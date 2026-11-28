import { formatTime } from './format';

const SHORT = ['', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];

/** Opening hours as lines, equal consecutive days merged: «Út–Pá 7:00–18:00», «So 7:00–12:00», «Ne a Po zavřeno». */
export function hoursLines(hours: { weekday: number; open: string; close: string }[]): string[] {
  const sorted = [...hours].sort((a, b) => a.weekday - b.weekday);
  const groups: { from: number; to: number; open: string; close: string }[] = [];
  for (const h of sorted) {
    const last = groups[groups.length - 1];
    if (last && last.to === h.weekday - 1 && last.open === h.open && last.close === h.close) last.to = h.weekday;
    else groups.push({ from: h.weekday, to: h.weekday, open: h.open, close: h.close });
  }
  const lines = groups.map((g) => `${SHORT[g.from]}${g.to !== g.from ? `–${SHORT[g.to]}` : ''} ${formatTime(g.open)}–${formatTime(g.close)}`);
  // Closed days in week order starting on Sunday, as the shop says it («Ne a Po»).
  const open = new Set(hours.map((h) => h.weekday));
  const closed = [7, 1, 2, 3, 4, 5, 6].filter((d) => !open.has(d)).map((d) => SHORT[d]);
  if (closed.length > 0 && closed.length < 7) {
    const names = closed.length === 1 ? closed[0] : `${closed.slice(0, -1).join(', ')} a ${closed[closed.length - 1]}`;
    lines.push(`${names} zavřeno`);
  }
  return lines;
}
