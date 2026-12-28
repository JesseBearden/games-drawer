/**
 * How long a table stays open once everyone has left it (user, 2026-12-28: "5 minutes for every
 * game and 10 minutes for the solitaire games"; it was one minute). A phone that dies, or a tab
 * closed by mistake, has that long to come back to its seat. Here rather than on the server alone
 * because the home page goes by them too, for whether a table could still be open (client
 * rejoin.ts).
 */
export const EMPTY_TABLE_MS = 5 * 60_000;

/**
 * Solitaire, Spider, FreeCell and Pyramid: played on your own more than any other, with nobody
 * else at the table to keep it open. Also how long a deal waits for someone who left the table
 * while others play on.
 */
export const SOL_KEEP_LEFT_MS = 10 * 60_000;
