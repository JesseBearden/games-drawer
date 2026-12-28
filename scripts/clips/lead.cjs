const fs = require('node:fs');
const path = require('node:path');

/** Where Game Choice starts a clip you switch to (CLIP_LEAD in lobby.ts), in seconds. */
function clipLead() {
  const src = fs.readFileSync(path.resolve(__dirname, '../../packages/client/src/lobby.ts'), 'utf8');
  const m = /export const CLIP_LEAD = ([\d.]+);/.exec(src);
  if (!m) throw new Error('CLIP_LEAD is no longer in packages/client/src/lobby.ts: point clipLead() in scripts/clips/lead.cjs at it.');
  return Number(m[1]);
}

// (On its own, so its test doesn't load the browser and the picture tools lib.cjs needs.)
module.exports = { clipLead };
