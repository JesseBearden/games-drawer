/**
 * River Game's litter: fifteen pieces, each drawn as itself (a cola can, a banana peel, a flip-flop…)
 * in its red, yellow or green. Each is drawn once into a small picture, with a matching shadow
 * picture, and the river stamps those every frame.
 *
 * The pictures are the user's felt art once cut (scripts/river-sprites.cjs, LITTER_PICTURES); the
 * shapes drawn here stand in until they've loaded, and wherever the art hasn't been cut.
 */

import { LITTER_PICTURES } from './riverSprites';

/** Each piece is drawn in a box this many river units across, centred on its middle. */
export const LITTER_BOX = 80;
/** Pixels per river unit in the stored pictures (sharp on a big screen). */
const SHARP = 2;

const RED = ['#d8432f', '#9d2a1c'];
const YELLOW = ['#f2bf2a', '#b8871a'];
const GREEN = ['#4f9a45', '#326a2c'];
const CREAM = '#fffaf0';
const INK = '#1b1b28';

type G = CanvasRenderingContext2D;

const namedColours = new Map<string, string>();
/** A colour from felt.css by its name (DESIGN.md: a colour is used by its name), read once. */
export function named(name: string): string {
  let c = namedColours.get(name);
  if (c === undefined) {
    c = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
    if (c) namedColours.set(name, c);
  }
  return c;
}

/** The one shadow colour (felt.css --shade) at a strength, for drawing on a canvas. */
export function shade(alpha: number): string {
  const rgb = named('shade').split(/\s+/).filter(Boolean);
  return rgb.length === 3 ? `rgba(${rgb.join(', ')}, ${alpha})` : `rgba(0, 0, 0, ${alpha})`;
}

/** Fill a path in a colour with a darker edge. */
function piece(g: G, [fill, edge]: string[], path: () => void, width = 2.5) {
  g.beginPath();
  path();
  g.fillStyle = fill;
  g.fill();
  g.strokeStyle = edge;
  g.lineWidth = width;
  g.lineJoin = 'round';
  g.stroke();
}

/** A rounded rectangle (our own: older iPads' browsers don't have roundRect). */
function rr(g: G, x: number, y: number, w: number, h: number, r: number) {
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function line(g: G, colour: string, width: number, path: () => void) {
  g.beginPath();
  path();
  g.strokeStyle = colour;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.stroke();
}

function dot(g: G, colour: string, x: number, y: number, r: number) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = colour;
  g.fill();
}

/** A shine near the top left of something round. */
function shine(g: G, x: number, y: number, rx: number, ry: number) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, -0.6, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255, 255, 255, 0.35)';
  g.fill();
}

/**
 * A big toy eye: white, a dark edge, a large pupil looking `look` (radians) and a highlight, so it
 * still reads at the river's small size.
 */
function eye(g: G, x: number, y: number, r: number, look = Math.PI) {
  dot(g, INK, x, y, r + 1.4);
  dot(g, '#ffffff', x, y, r);
  const px = x + Math.cos(look) * r * 0.32;
  const py = y + Math.sin(look) * r * 0.32;
  dot(g, INK, px, py, r * 0.58);
  dot(g, '#ffffff', px - r * 0.22, py - r * 0.24, r * 0.22);
}

// ------------------------------------------------------------------ cans

function canBody(g: G) {
  g.moveTo(-17, -22);
  g.ellipse(0, -22, 17, 6, 0, Math.PI, 0);
  g.lineTo(17, 24);
  g.ellipse(0, 24, 17, 6, 0, 0, Math.PI);
  g.closePath();
}

/** A soda can standing up, in its colour, with a metal lid. */
function can(g: G, colour: string[]) {
  piece(g, colour, () => canBody(g));
  piece(g, ['#dcdce2', '#9a9aa4'], () => g.ellipse(0, -22, 15, 5, 0, 0, Math.PI * 2), 2);
  piece(g, ['#b9b9c2', '#8a8a94'], () => g.ellipse(3, -23, 5, 2.2, 0, 0, Math.PI * 2), 1.5);
}

function cola(g: G) {
  can(g, RED);
  // A white ribbon swooping across.
  line(g, CREAM, 6, () => {
    g.moveTo(-16, 6);
    g.bezierCurveTo(-6, -6, 4, 14, 16, -2);
  });
  line(g, CREAM, 2.5, () => {
    g.moveTo(-16, 15);
    g.bezierCurveTo(-6, 5, 4, 20, 16, 8);
  });
}

function lemonade(g: G) {
  can(g, YELLOW);
  // A lemon slice on a white label.
  dot(g, CREAM, 0, 5, 11);
  dot(g, '#f7dc5a', 0, 5, 8.5);
  line(g, CREAM, 1.6, () => {
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      g.moveTo(0, 5);
      g.lineTo(Math.cos(a) * 8.5, 5 + Math.sin(a) * 8.5);
    }
  });
  g.beginPath();
  g.arc(0, 5, 11, 0, Math.PI * 2);
  g.strokeStyle = YELLOW[1];
  g.lineWidth = 1.5;
  g.stroke();
}

function gingerAle(g: G) {
  can(g, GREEN);
  // A cream band with gold lines, and bubbles.
  g.fillStyle = CREAM;
  g.fillRect(-16, -6, 32, 18);
  g.fillStyle = '#c8a24a';
  g.fillRect(-16, -9, 32, 3);
  g.fillRect(-16, 12, 32, 3);
  for (const [x, y, r] of [
    [-7, 6, 3],
    [1, 0, 2.2],
    [7, 6, 2.6],
    [-1, 8, 1.6],
  ])
    dot(g, GREEN[0], x, y, r);
}

// ------------------------------------------------------------------ produce

function appleCore(g: G) {
  // The bitten middle, pinched at the waist.
  piece(g, ['#f6e7c1', '#c9b07a'], () => {
    g.moveTo(-15, -16);
    g.quadraticCurveTo(-4, -4, -9, 4);
    g.quadraticCurveTo(-14, 12, -13, 18);
    g.lineTo(13, 18);
    g.quadraticCurveTo(14, 12, 9, 4);
    g.quadraticCurveTo(4, -4, 15, -16);
    g.closePath();
  });
  // Red skin left at the top and bottom.
  piece(g, RED, () => g.ellipse(0, -18, 17, 8, 0, 0, Math.PI * 2));
  piece(g, RED, () => g.ellipse(0, 21, 15, 7, 0, 0, Math.PI * 2));
  // The stalk and the seeds.
  line(g, '#6b4423', 3.5, () => {
    g.moveTo(0, -25);
    g.quadraticCurveTo(2, -32, 6, -34);
  });
  for (const [x, y] of [
    [-3, 0],
    [3, 3],
  ]) {
    g.beginPath();
    g.ellipse(x, y, 2, 3.4, 0.3, 0, Math.PI * 2);
    g.fillStyle = '#4a2a14';
    g.fill();
  }
  shine(g, -7, -20, 4, 2);
}

function bananaPeel(g: G) {
  // A peel lying open: flaps out from the stalk, the back ones darker.
  const flap = (dx: number, dy: number, bend: number) => () => {
    g.moveTo(-7, -12);
    g.quadraticCurveTo(-8 + dx * 0.4 - bend, -12 + dy * 0.5, dx - 7, dy);
    g.quadraticCurveTo(dx, dy + 10, dx + 7, dy);
    g.quadraticCurveTo(8 + dx * 0.4 + bend, -12 + dy * 0.5, 7, -12);
    g.closePath();
  };
  piece(g, ['#d9a521', YELLOW[1]], flap(-24, 6, 6));
  piece(g, ['#d9a521', YELLOW[1]], flap(24, 6, -6));
  piece(g, YELLOW, flap(-12, 24, 4));
  piece(g, YELLOW, flap(12, 24, -4));
  // The pale inside of the front flap, and a few brown spots.
  piece(g, ['#f8ecb0', '#d9b84a'], () => {
    g.moveTo(-4, -8);
    g.quadraticCurveTo(-5, 10, 0, 22);
    g.quadraticCurveTo(5, 10, 4, -8);
    g.closePath();
  }, 1.5);
  for (const [x, y] of [
    [-18, 6],
    [-10, 22],
    [17, 4],
    [12, 24],
  ])
    dot(g, '#8a5a1e', x, y, 1.8);
  // The stalk at the top.
  piece(g, ['#c79a24', '#7a5a14'], () => rr(g, -5, -26, 10, 16, 3), 2);
  dot(g, '#4a3410', 0, -26, 3);
}

function cabbage(g: G) {
  // A lumpy, lopsided head: wider at the bottom, its scallops all different sizes.
  const bumps = [1.0, 0.86, 1.08, 0.9, 1.12, 0.84, 1.04, 0.92, 1.1];
  piece(g, GREEN, () => {
    const n = bumps.length;
    const at = (i: number, r: number) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      // Squashed at the top, bulging toward the bottom.
      const bulge = 1 + 0.12 * Math.sin(a);
      return [Math.cos(a) * r * 25 * bulge, 2 + Math.sin(a) * r * 22];
    };
    for (let i = 0; i <= n; i++) {
      const [x, y] = at(i % n, 1);
      if (i === 0) g.moveTo(x, y);
      else {
        const [cx, cy] = at(i - 0.5, 1.28 * bumps[i % n]);
        g.quadraticCurveTo(cx, cy, x, y);
      }
    }
    g.closePath();
  });
  // One outer leaf curling off at the top right.
  piece(g, GREEN, () => {
    g.moveTo(8, -16);
    g.quadraticCurveTo(22, -34, 32, -24);
    g.quadraticCurveTo(26, -22, 24, -14);
    g.quadraticCurveTo(18, -12, 8, -16);
    g.closePath();
  }, 2);
  line(g, '#7fbf62', 1.8, () => {
    g.moveTo(10, -16);
    g.quadraticCurveTo(20, -24, 28, -24);
  });
  // The tight head inside, off centre and tipped, and the leaves' veins.
  piece(g, ['#8cc96a', GREEN[1]], () => g.ellipse(-2, 4, 15, 13, -0.35, 0, Math.PI * 2), 2);
  line(g, '#c8e6a8', 2.2, () => {
    g.moveTo(-10, -4);
    g.quadraticCurveTo(-2, 2, 6, -6);
    g.moveTo(-13, 8);
    g.quadraticCurveTo(-3, 12, 9, 6);
    g.moveTo(-2, 4);
    g.lineTo(-4, 16);
  });
  line(g, '#7fbf62', 2, () => {
    g.moveTo(-24, -4);
    g.quadraticCurveTo(-17, 4, -21, 16);
    g.moveTo(25, 0);
    g.quadraticCurveTo(18, 10, 22, 18);
  });
}

// ------------------------------------------------------------------ footwear

function sneaker(g: G) {
  // A low shoe, side on: heel at the left, toe at the right.
  piece(g, RED, () => {
    g.moveTo(-28, 12);
    g.lineTo(-28, -2);
    g.quadraticCurveTo(-27, -12, -20, -12);
    g.quadraticCurveTo(-12, -6, -6, -8);
    g.lineTo(0, -18);
    g.quadraticCurveTo(6, -18, 7, -12);
    g.quadraticCurveTo(22, -4, 28, 4);
    g.quadraticCurveTo(31, 10, 28, 12);
    g.closePath();
  });
  // The white sole, the toe cap and the laces.
  piece(g, [CREAM, '#c9bfae'], () => rr(g, -30, 10, 61, 9, 4), 2);
  piece(g, [CREAM, '#c9bfae'], () => {
    g.moveTo(18, 2);
    g.quadraticCurveTo(27, 2, 29, 10);
    g.lineTo(16, 10);
    g.closePath();
  }, 1.5);
  line(g, CREAM, 2.5, () => {
    for (let i = 0; i < 3; i++) {
      g.moveTo(-3 + i * 5, -12 + i * 2);
      g.lineTo(3 + i * 5, -8 + i * 2);
    }
  });
  dot(g, CREAM, -20, -2, 3);
}

function rainBoot(g: G) {
  // A tall boot: its leg and foot make an L.
  piece(g, YELLOW, () => {
    g.moveTo(-20, -28);
    g.lineTo(-2, -28);
    g.lineTo(-2, 2);
    g.quadraticCurveTo(20, 2, 26, 12);
    g.quadraticCurveTo(29, 22, 18, 22);
    g.lineTo(-20, 22);
    g.quadraticCurveTo(-24, 22, -24, 18);
    g.lineTo(-24, -24);
    g.quadraticCurveTo(-24, -28, -20, -28);
    g.closePath();
  });
  // A dark rubber sole, the band round the top, and the pull tab.
  piece(g, ['#4a3a2a', '#2e241a'], () => rr(g, -25, 20, 50, 8, 3), 2);
  piece(g, ['#d9a521', YELLOW[1]], () => rr(g, -25, -30, 24, 8, 3), 2);
  piece(g, ['#d9a521', YELLOW[1]], () => rr(g, -6, -36, 6, 9, 2), 1.5);
  shine(g, -16, -10, 3, 9);
}

function flipFlop(g: G) {
  // Side on like the other shoes (heel at the left, toe at the right): a thick sole you can see
  // the edge of, and the thong strap standing up from it in a V.
  // The underside: a thick, darker slab with tread.
  piece(g, ['#326a2c', '#1f4a1b'], () => {
    g.moveTo(-31, 10);
    g.quadraticCurveTo(-32, 22, -24, 22);
    g.lineTo(26, 22);
    g.quadraticCurveTo(33, 22, 33, 13);
    g.lineTo(31, 6);
    g.closePath();
  });
  line(g, '#4f9a45', 2, () => {
    for (let x = -22; x <= 24; x += 8) {
      g.moveTo(x, 17);
      g.lineTo(x + 3, 21);
    }
  });
  // The top of the sole, seen a little from above: foot-shaped, wider at the toes.
  piece(g, ['#72b85c', GREEN[1]], () => {
    g.moveTo(-30, 10);
    g.bezierCurveTo(-31, 2, -20, 0, -8, 2);
    g.bezierCurveTo(4, 3, 12, -2, 24, -1);
    g.bezierCurveTo(34, 0, 36, 10, 30, 12);
    g.bezierCurveTo(14, 15, -16, 15, -30, 10);
    g.closePath();
  });
  // Footprints worn into it: a heel, and toes at the front.
  g.fillStyle = '#4a8f40';
  g.beginPath();
  g.ellipse(-20, 7, 6, 3, 0, 0, Math.PI * 2);
  g.ellipse(10, 6, 9, 3.4, -0.08, 0, Math.PI * 2);
  g.fill();
  for (const [x, y, r] of [
    [22, 3, 2.4],
    [27, 4, 1.9],
    [30.5, 6.5, 1.5],
  ]) {
    g.beginPath();
    g.ellipse(x, y, r * 1.2, r, 0, 0, Math.PI * 2);
    g.fill();
  }
  // The thong: from the toe post up and back to both sides of the sole.
  line(g, '#1f4a1b', 9, () => {
    g.moveTo(-14, 9);
    g.quadraticCurveTo(-2, -22, 17, 3);
    g.moveTo(-6, 11);
    g.quadraticCurveTo(2, -14, 17, 3);
  });
  line(g, '#8cc96a', 5, () => {
    g.moveTo(-14, 9);
    g.quadraticCurveTo(-2, -22, 17, 3);
    g.moveTo(-6, 11);
    g.quadraticCurveTo(2, -14, 17, 3);
  });
  dot(g, '#1f4a1b', 17, 3, 3.6);
  dot(g, '#8cc96a', 17, 3, 2);
}

// ------------------------------------------------------------------ pool toys

function crabFloat(g: G) {
  // A blow-up crab to float on: a fat oval body with seams, two big claws up, legs out, and
  // big eyes on stalks.
  const claw = (side: number) => {
    // An arm, then a pincer opening upward.
    line(g, RED[1], 9, () => {
      g.moveTo(side * 16, 0);
      g.quadraticCurveTo(side * 26, -6, side * 24, -16);
    });
    line(g, RED[0], 5.5, () => {
      g.moveTo(side * 16, 0);
      g.quadraticCurveTo(side * 26, -6, side * 24, -16);
    });
    piece(g, RED, () => {
      g.moveTo(side * 18, -14);
      g.quadraticCurveTo(side * 14, -30, side * 24, -34);
      g.quadraticCurveTo(side * 23, -26, side * 26, -22);
      g.quadraticCurveTo(side * 30, -30, side * 34, -28);
      g.quadraticCurveTo(side * 35, -16, side * 26, -12);
      g.closePath();
    });
  };
  // Legs first, behind the body.
  for (const side of [-1, 1]) {
    for (const [y, out] of [
      [8, 34],
      [14, 31],
    ]) {
      line(g, RED[1], 6, () => {
        g.moveTo(side * 18, y);
        g.quadraticCurveTo(side * (out - 4), y - 2, side * out, y + 6);
      });
      line(g, RED[0], 3, () => {
        g.moveTo(side * 18, y);
        g.quadraticCurveTo(side * (out - 4), y - 2, side * out, y + 6);
      });
    }
  }
  claw(-1);
  claw(1);
  // The puffed-up body, with its seam and a valve.
  piece(g, RED, () => g.ellipse(0, 8, 24, 15, 0, 0, Math.PI * 2));
  line(g, '#b8361f', 1.8, () => g.ellipse(0, 9, 19, 10, 0, 0.15, Math.PI - 0.15));
  shine(g, -9, 2, 7, 3.4);
  piece(g, [CREAM, '#c9bfae'], () => rr(g, 15, 13, 5, 5, 1.5), 1.2);
  // Eyes on stalks, and a smile.
  line(g, RED[1], 4, () => {
    g.moveTo(-6, -4);
    g.lineTo(-8, -12);
    g.moveTo(6, -4);
    g.lineTo(8, -12);
  });
  eye(g, -8, -15, 6, Math.PI / 2);
  eye(g, 8, -15, 6, Math.PI / 2);
  line(g, '#7a1e12', 2, () => {
    g.moveTo(-5, 10);
    g.quadraticCurveTo(0, 14, 5, 10);
  });
}

function rubberDuck(g: G) {
  piece(g, YELLOW, () => {
    g.ellipse(3, 10, 26, 16, 0, 0, Math.PI * 2);
    g.moveTo(3, -14);
    g.arc(-10, -14, 13, 0, Math.PI * 2);
  });
  // The wing, the beak and an eye.
  line(g, YELLOW[1], 2.5, () => {
    g.moveTo(0, 6);
    g.quadraticCurveTo(12, 0, 22, 8);
    g.quadraticCurveTo(12, 14, 0, 6);
  });
  piece(g, ['#f2873e', '#b85a1c'], () => {
    g.moveTo(-21, -17);
    g.quadraticCurveTo(-34, -16, -34, -11);
    g.quadraticCurveTo(-30, -7, -21, -9);
    g.closePath();
  }, 1.5);
  eye(g, -12, -18, 5.4, Math.PI * 0.9);
  shine(g, -3, -22, 3, 2);
}

function alligator(g: G) {
  // A long squeaky toy, side on: tail at the left, snout at the right.
  piece(g, GREEN, () => {
    g.moveTo(-34, 4);
    g.quadraticCurveTo(-24, -6, -10, -6);
    g.quadraticCurveTo(-6, -11, -2, -6);
    g.quadraticCurveTo(2, -11, 6, -6);
    g.quadraticCurveTo(10, -14, 16, -8);
    g.lineTo(34, -6);
    g.quadraticCurveTo(37, -2, 34, 1);
    g.lineTo(16, 2);
    g.lineTo(34, 4);
    g.quadraticCurveTo(36, 8, 32, 9);
    g.lineTo(14, 10);
    g.quadraticCurveTo(0, 14, -14, 10);
    g.quadraticCurveTo(-26, 8, -34, 4);
    g.closePath();
  });
  // A pale belly, legs, teeth and an eye.
  piece(g, ['#b8dd8f', '#6fa856'], () => {
    g.moveTo(-20, 8);
    g.quadraticCurveTo(-2, 14, 14, 9);
    g.quadraticCurveTo(-2, 9, -20, 8);
    g.closePath();
  }, 1);
  for (const x of [-14, 6]) piece(g, GREEN, () => rr(g, x, 9, 7, 9, 3), 2);
  g.fillStyle = CREAM;
  for (const x of [20, 25, 30]) {
    g.beginPath();
    g.moveTo(x, 1);
    g.lineTo(x + 2, 4);
    g.lineTo(x + 4, 1);
    g.closePath();
    g.fill();
  }
  // A big eye on a bump over the head.
  piece(g, GREEN, () => g.arc(12, -12, 8.5, Math.PI * 0.95, Math.PI * 2.05), 2);
  eye(g, 12, -12, 6.4, 0);
}

// ------------------------------------------------------------------ balls

function dodgeBall(g: G) {
  piece(g, RED, () => g.arc(0, 0, 25, 0, Math.PI * 2));
  // Its pebbly rubber, a moulded seam, and a shine.
  for (let i = 0; i < 18; i++) {
    const a = i * 2.4;
    const r = 6 + ((i * 7) % 16);
    dot(g, '#b8361f', Math.cos(a) * r, Math.sin(a) * r, 1.6);
  }
  line(g, '#f08a6e', 2.5, () => g.ellipse(0, 0, 25, 9, 0, 0, Math.PI * 2));
  shine(g, -9, -11, 7, 4);
}

function tennisBall(g: G) {
  piece(g, YELLOW, () => g.arc(0, 0, 24, 0, Math.PI * 2));
  // The white curved seams.
  line(g, CREAM, 3.2, () => {
    g.arc(-33, 0, 28, -0.8, 0.8);
  });
  line(g, CREAM, 3.2, () => {
    g.arc(33, 0, 28, Math.PI - 0.8, Math.PI + 0.8);
  });
  shine(g, -8, -11, 5, 3);
}

function billiardBall(g: G) {
  // The green 6 ball: shiny, with its number in a white circle.
  piece(g, ['#2f8a3e', '#1f5e2a'], () => g.arc(0, 0, 25, 0, Math.PI * 2));
  dot(g, CREAM, 2, 2, 11);
  g.fillStyle = INK;
  g.font = '800 16px "Atkinson Hyperlegible Next", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('6', 2, 3);
  shine(g, -10, -12, 7, 4);
  dot(g, 'rgba(255, 255, 255, 0.8)', -12, -14, 2.4);
}

/** Every piece, by number: kind × 3 + colour (red, yellow, green). */
const DRAW: ((g: G) => void)[] = [
  cola,
  lemonade,
  gingerAle,
  appleCore,
  bananaPeel,
  cabbage,
  sneaker,
  rainBoot,
  flipFlop,
  crabFloat,
  rubberDuck,
  alligator,
  dodgeBall,
  tennisBall,
  billiardBall,
];

// ------------------------------------------------------------------ felt

/**
 * The felt look, laid over a drawn piece: the grain of a neutral grey felt sheet blended into its
 * colours, a bright line along its top edge where it catches the light, and its lower edge rolling
 * away into shade (as `--felt-top` does for the table's buttons).
 */
let grain: HTMLImageElement | null = null;
let grainReady = false;
/** Goes up when the felt grain arrives, so stored pictures (here and on the scoreboard) are redrawn. */
let version = 0;
export const litterArtVersion = () => version;

function loadGrain() {
  if (grain || typeof Image === 'undefined') return;
  grain = new Image();
  grain.onload = () => {
    grainReady = true;
    version++;
    clearPictures();
  };
  grain.src = '/art/felt/grain.webp';
}

/** A canvas the size of `src`, holding `src` moved by dx, dy. */
function shifted(src: HTMLCanvasElement, dx: number, dy: number) {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.getContext('2d')!.drawImage(src, dx, dy);
  return c;
}

/** The part of `src`'s shape that `other` doesn't cover, filled with `colour`. */
function band(src: HTMLCanvasElement, other: HTMLCanvasElement, colour: string) {
  const c = shifted(src, 0, 0);
  const g = c.getContext('2d')!;
  g.globalCompositeOperation = 'destination-out';
  g.drawImage(other, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = colour;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

/** Turn a drawn piece (on a transparent canvas) into felt, in place. `px`: canvas pixels per river unit. */
export function feltify(art: HTMLCanvasElement, px: number, edges = true) {
  const g = art.getContext('2d')!;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (grainReady && grain) {
    // The grain, cut to the piece's shape, then blended over it.
    const fibres = document.createElement('canvas');
    fibres.width = art.width;
    fibres.height = art.height;
    const f = fibres.getContext('2d')!;
    const pattern = f.createPattern(grain, 'repeat');
    if (pattern) {
      // About the size it is on the table's felt (a sheet pixel is half a screen pixel there).
      pattern.setTransform(new DOMMatrix().scale(px * 0.6));
      f.fillStyle = pattern;
      f.fillRect(0, 0, fibres.width, fibres.height);
      f.globalCompositeOperation = 'destination-in';
      f.drawImage(art, 0, 0);
      g.globalCompositeOperation = 'overlay';
      g.globalAlpha = 0.7;
      g.drawImage(fibres, 0, 0);
      g.globalAlpha = 1;
    }
  }
  if (!edges) {
    g.restore();
    return;
  }
  // Lit along the top, shaded along the bottom.
  const lit = band(art, shifted(art, 0, Math.round(px * 1.5)), 'rgba(255, 255, 255, 0.42)');
  const dark = band(art, shifted(art, 0, -Math.round(px * 2.5)), shade(0.28));
  g.globalCompositeOperation = 'source-atop';
  g.drawImage(lit, 0, 0);
  g.drawImage(dark, 0, 0);
  g.restore();
}

// ------------------------------------------------------------------ stored pictures


const pictures = new Map<number, { art: HTMLCanvasElement; shadow: HTMLCanvasElement }>();

/**
 * The felt pictures cut from the litter sheet (scripts/river-sprites.cjs), once there are any:
 * each replaces its drawn piece as soon as it arrives.
 */
const cutPictures = new Map<number, HTMLImageElement>();
function loadCutPictures() {
  if (!LITTER_PICTURES || cutPictures.size || typeof Image === 'undefined') return;
  for (let kind = 0; kind < DRAW.length; kind++) {
    const img = new Image();
    img.onload = () => {
      version++;
      clearPictures();
    };
    img.src = `/art/river/litter-${kind}.png`;
    cutPictures.set(kind, img);
  }
}

function picture(kind: number) {
  loadGrain();
  loadCutPictures();
  let p = pictures.get(kind);
  if (!p) {
    const size = LITTER_BOX * SHARP;
    const art = document.createElement('canvas');
    art.width = art.height = size;
    const g = art.getContext('2d')!;
    g.setTransform(SHARP, 0, 0, SHARP, size / 2, size / 2);
    const cut = cutPictures.get(kind);
    if (cut?.complete && cut.naturalWidth) {
      // Felt already: just the picture, filling the box as the sheet's cutter sized it.
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(cut, 0, 0, size, size);
    } else {
      DRAW[kind]?.(g);
      feltify(art, SHARP);
    }
    // Its shadow: the same outline, filled in the warm shade.
    const shadow = document.createElement('canvas');
    shadow.width = shadow.height = size;
    const s = shadow.getContext('2d')!;
    s.drawImage(art, 0, 0);
    s.globalCompositeOperation = 'source-in';
    s.fillStyle = shade(0.32);
    s.fillRect(0, 0, size, size);
    p = { art, shadow };
    pictures.set(kind, p);
  }
  return p;
}

/**
 * Draw a piece centred on 0,0 (river units), tipped by `tilt` as it bobs. Its shadow falls
 * straight down whatever the tilt (light comes from above).
 */
export function drawLitter(g: G, kind: number, tilt = 0) {
  const { art, shadow } = picture(kind);
  const h = LITTER_BOX / 2;
  g.save();
  g.rotate(-tilt);
  g.translate(0, 5);
  g.rotate(tilt);
  g.drawImage(shadow, -h, -h, LITTER_BOX, LITTER_BOX);
  g.restore();
  g.drawImage(art, -h, -h, LITTER_BOX, LITTER_BOX);
}

/** Forget the stored pictures (the game's screen closed). */
function clearPictures() {
  for (const p of pictures.values()) p.art.width = p.art.height = p.shadow.width = p.shadow.height = 0;
  pictures.clear();
}

export function freeLitterArt() {
  clearPictures();
}
