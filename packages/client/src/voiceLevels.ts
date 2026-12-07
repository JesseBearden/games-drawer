/**
 * How loud you've set each person at the table (the menu's sliders, user 2026-12-06), kept on this
 * device by their name, so the same person comes back at the same level at the next table or after
 * a reload. It never leaves the device: nothing here is sent. Only levels other than normal are
 * kept, for the 40 names set most recently.
 */
const KEY = 'tank.voiceLevels';
const MOST = 40;

/** (A name the way it's kept: "Uncle Bob" and "uncle bob " are one person.) */
const nameKey = (name: string) => name.trim().toLowerCase();

function load(): Record<string, number> {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return all && typeof all === 'object' && !Array.isArray(all) ? (all as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** The level this device keeps for someone by this name: 0 (off) to 1 (normal, if none is kept). */
export function savedVoiceLevel(name: string): number {
  const level = load()[nameKey(name)];
  return typeof level === 'number' && level >= 0 && level <= 1 ? level : 1;
}

/** Keeps a level for someone by this name (normal is kept as nothing at all). */
export function saveVoiceLevel(name: string, level: number) {
  const key = nameKey(name);
  if (!key) return;
  const all = load();
  // (Taken out and put back, so the newest is last and the oldest go first.)
  delete all[key];
  if (level < 1) all[key] = Math.round(Math.max(0, level) * 100) / 100;
  const names = Object.keys(all);
  for (const old of names.slice(0, Math.max(0, names.length - MOST))) delete all[old];
  try {
    if (Object.keys(all).length) localStorage.setItem(KEY, JSON.stringify(all));
    else localStorage.removeItem(KEY);
  } catch {
    /* private browsing: kept for this visit only */
  }
}
