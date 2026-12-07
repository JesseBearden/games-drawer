import type { DeviceKind } from '@tank/shared';

/**
 * Phone, tablet or computer, for the site's counts (the hello says; metrics.ts) and the problem
 * feed. Nothing else about the device is sent.
 *
 *   - An iPad says so, or (asking for computer pages, as it does by default) says it's a Mac: a
 *     Mac with a touch screen is an iPad (Macs have none), unless its screen's shorter side is
 *     under 600, as below: an iPhone set to ask for computer pages says it's a Mac too. An
 *     iPhone or iPod is a phone.
 *   - An Android browser says "Mobile" on a phone and leaves it out on a tablet.
 *   - Anything else whose main pointer is a finger (pointer: coarse) is a phone if its screen's
 *     shorter side is under 600 (as the site's own layouts decide), otherwise a tablet.
 *   - The rest, a laptop with a touch screen among them (its main pointer is the mouse or
 *     trackpad), is a computer.
 */
export function kindOf(o: { ua: string; touchPoints: number; coarse: boolean; shortSide: number }): DeviceKind {
  const ua = o.ua;
  const bySize = (): DeviceKind => (o.shortSide > 0 && o.shortSide < 600 ? 'phone' : 'tablet');
  if (/\biPad\b/.test(ua)) return 'tablet';
  if (/\biP(?:hone|od)\b/.test(ua)) return 'phone';
  if (/\bMacintosh\b/.test(ua) && o.touchPoints > 1) return bySize();
  if (/\bAndroid\b/.test(ua)) return /\bMobile\b/.test(ua) ? 'phone' : 'tablet';
  if (o.coarse) return bySize();
  return 'computer';
}

/** This device's kind. */
export function deviceKind(): DeviceKind {
  try {
    return kindOf({
      ua: navigator.userAgent,
      touchPoints: navigator.maxTouchPoints || 0,
      coarse: window.matchMedia('(pointer: coarse)').matches,
      shortSide: Math.min(screen.width, screen.height),
    });
  } catch {
    return 'computer';
  }
}
