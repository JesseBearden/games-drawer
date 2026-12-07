import { DEFAULT_CONFIG, HELI_TANK_OFFSET } from '@tank/shared';
import { describe, expect, it } from 'vitest';
import { Camera } from '../src/camera';
import { labelLift, MARK_HEIGHT } from '../src/renderer';

describe('riding in, your mark shows below the buttons along the top (user, 2026-12-07: never under Messages)', () => {
  // Whole battlefield on a short, wide computer screen: the control strip along the bottom, the
  // mic, Messages and the menu along the top, and a battlefield with hills up to 320.
  const strip = 80;
  const buttons = 52;
  const deepest = 950;
  const hills = 320;

  /** Where your level number shows (screen y) with your helicopter at heliY, with and without the mark kept clear. */
  function labelAt(w: number, h: number, heliY: number, keepClear: boolean) {
    const cam = new Camera(DEFAULT_CONFIG);
    const me = { x: 1700, y: heliY + HELI_TANK_OFFSET };
    const labelY = me.y - labelLift('carried');
    cam.mark = keepClear ? { y: labelY, px: buttons + MARK_HEIGHT } : null;
    cam.update(w, h, me, deepest, 16, strip, Math.min(hills, me.y));
    return { y: cam.toScreen({ x: me.x, y: labelY }).y, scale: cam.scale };
  }

  for (const heliY of [45, 85, 125]) {
    it(`a helicopter at ${heliY}: a little more sky, and the mark clears the buttons`, () => {
      // Without it the chevron would be under the buttons (or off the top of the screen).
      expect(labelAt(1366, 768, heliY, false).y).toBeLessThan(buttons + MARK_HEIGHT);
      expect(labelAt(1366, 768, heliY, true).y).toBeGreaterThanOrEqual(buttons + MARK_HEIGHT - 0.01);
    });
  }

  it('only when it needs it: a tall screen frames the battlefield just as before', () => {
    const plain = labelAt(1280, 1024, 45, false);
    const kept = labelAt(1280, 1024, 45, true);
    expect(plain.y).toBeGreaterThan(buttons + MARK_HEIGHT);
    expect(kept.scale).toBe(plain.scale);
  });
});
