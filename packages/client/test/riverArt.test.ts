/** River Game's pictures: one that fails to arrive is asked for again. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchPicture } from '../src/riverArt';

class FakeImage {
  static made: FakeImage[] = [];
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  complete = false;
  naturalWidth = 0;
  src = '';
  constructor() {
    FakeImage.made.push(this);
  }
  fail() {
    this.complete = true;
    this.onerror?.();
  }
  arrive() {
    this.complete = true;
    this.naturalWidth = 160;
    this.onload?.();
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeImage.made = [];
});

describe('River Game pictures', () => {
  it('asks again for one that failed, waiting longer each time, until it arrives', () => {
    vi.stubGlobal('Image', FakeImage);
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    let arrived = 0;
    const pic = fetchPicture('/art/river/litter-3.png', () => arrived++);
    expect(pic.get()).toBeNull();
    expect(FakeImage.made).toHaveLength(1);
    expect(FakeImage.made[0].src).toBe('/art/river/litter-3.png');
    // It fails: nothing for a second, then it's asked for again.
    FakeImage.made[0].fail();
    now = 900;
    expect(pic.get()).toBeNull();
    expect(FakeImage.made).toHaveLength(1);
    now = 1000;
    expect(pic.get()).toBeNull();
    expect(FakeImage.made).toHaveLength(2);
    // Fails again: two seconds this time.
    FakeImage.made[1].fail();
    now = 2900;
    pic.get();
    expect(FakeImage.made).toHaveLength(2);
    now = 3000;
    pic.get();
    expect(FakeImage.made).toHaveLength(3);
    FakeImage.made[2].arrive();
    expect(pic.get()).toBe(FakeImage.made[2]);
    expect(arrived).toBe(1);
    // Kept: never asked for again.
    now = 100_000;
    pic.get();
    expect(FakeImage.made).toHaveLength(3);
  });
});
