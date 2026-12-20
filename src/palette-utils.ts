export function snoozePresets(now = new Date()): { label: string; at: number }[] {
  const later = new Date(now.getTime() + 3 * 3600_000);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  tomorrow.setHours(8, 0, 0, 0);
  const monday = new Date(now);
  monday.setDate(now.getDate() + ((8 - now.getDay()) % 7 || 7));
  monday.setHours(8, 0, 0, 0);
  return [
    { label: "Later today", at: later.getTime() },
    { label: "Tomorrow morning", at: tomorrow.getTime() },
    { label: "Next week", at: monday.getTime() },
  ];
}

export function fuzzy(text: string, q: string): number {
  if (text.includes(q)) return 100 - text.indexOf(q);
  let ti = 0;
  let score = 0;
  for (const ch of q) {
    const at = text.indexOf(ch, ti);
    if (at < 0) return 0;
    score += at === ti ? 2 : 1;
    ti = at + 1;
  }
  return score;
}
