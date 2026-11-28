// Easter egg of the start page: the phoenix leaves its lily, flies once across the page
// with beating wings and lands on the lily again.
import { buildPhoenixLayers, LEFT_SHOULDER, RIGHT_SHOULDER, type PhoenixLayers } from './phoenixLayers';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LOGO_WIDTH = 1000;
const LOGO_HEIGHT = 1053;

/** Phases in milliseconds. */
const TAKE_OFF = 700;
const FLY_OUT = 2200;
const FLY_IN = 2000;
const LANDING = 700;
const TOTAL = TAKE_OFF + FLY_OUT + FLY_IN + LANDING;
const FADE = 300;

/** Wing beats per second and their angle in degrees. */
const BEATS = 3.2;
const WING_ANGLE = 24;

interface Pose {
  /** Offset from the place on the lily, in px. */
  x: number;
  y: number;
  scale: number;
  tilt: number;
  /** 0 = wings at rest, 1 = full beat. */
  flap: number;
}

const ease = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));

function pose(time: number, home: DOMRect): Pose {
  const width = window.innerWidth;
  const outX = width - home.left + home.width * 0.2;
  const inX = -home.left - home.width * 1.2;
  if (time < TAKE_OFF) {
    const t = ease(time / TAKE_OFF);
    return { x: 20 * t, y: -home.height * 0.35 * t, scale: 1 - 0.15 * t, tilt: 6 * t, flap: clamp01(time / 200) };
  }
  if (time < TAKE_OFF + FLY_OUT) {
    const t = (time - TAKE_OFF) / FLY_OUT;
    return {
      x: 20 + (outX - 20) * t * t,
      y: -home.height * (0.35 + 0.35 * Math.sin(t * Math.PI * 0.8)) + Math.sin(t * Math.PI * 3) * 12,
      scale: 0.85 - 0.25 * t,
      tilt: 6 + 8 * t,
      flap: 1,
    };
  }
  if (time < TAKE_OFF + FLY_OUT + FLY_IN) {
    const t = (time - TAKE_OFF - FLY_OUT) / FLY_IN;
    const glide = 1 - t * (2 - t);
    return {
      x: inX * glide,
      y: -home.height * 0.5 * glide - home.height * 0.15 * (1 - glide) + Math.sin(t * Math.PI * 2) * 10,
      scale: 0.7 + 0.2 * t,
      tilt: 10 - 6 * t,
      flap: 1,
    };
  }
  const t = ease(clamp01((time - TAKE_OFF - FLY_OUT - FLY_IN) / LANDING));
  return {
    x: 0,
    y: -home.height * 0.15 * (1 - t),
    scale: 0.9 + 0.1 * t,
    tilt: 4 * (1 - t),
    flap: 1 - clamp01((time - TOTAL + 200) / 200),
  };
}

/** Where the logo is drawn inside the image (object-fit: contain). */
function logoBox(image: HTMLImageElement): { x: number; y: number; scale: number; rect: DOMRect } {
  const rect = image.getBoundingClientRect();
  const scale = Math.min(rect.width / LOGO_WIDTH, rect.height / LOGO_HEIGHT);
  return {
    x: rect.left + (rect.width - LOGO_WIDTH * scale) / 2,
    y: rect.top + (rect.height - LOGO_HEIGHT * scale) / 2,
    scale,
    rect,
  };
}

/** Lets the phoenix fly; resolves when it is back on the lily. */
export async function flyPhoenix(image: HTMLImageElement): Promise<void> {
  const layers = await buildPhoenixLayers(image.currentSrc || image.src);
  if (!layers) return;
  const { svg, lily, tailBits, underbody, phoenix } = layers;

  // The overlay covers the window and uses its pixels; the layers are placed in it.
  svg.removeAttribute("viewBox");
  Object.assign(svg.style, {
    position: 'fixed',
    inset: '0',
    width: '100vw',
    height: '100vh',
    overflow: 'visible',
    pointerEvents: 'none',
    zIndex: '1000',
  });
  const ground = document.createElementNS(SVG_NS, 'g');
  ground.append(lily, tailBits);
  // The part the lily hid flies along behind the lily, the rest in front of it.
  const hiddenFlight = document.createElementNS(SVG_NS, 'g');
  const hiddenBody = document.createElementNS(SVG_NS, 'g');
  hiddenBody.append(underbody);
  hiddenFlight.append(hiddenBody);
  const flight = document.createElementNS(SVG_NS, 'g');
  const body = document.createElementNS(SVG_NS, 'g');
  body.append(phoenix);
  flight.append(body);
  svg.append(hiddenFlight, ground, flight);
  document.body.append(svg);
  image.style.visibility = 'hidden';
  try {
    await animate(image, layers, ground, [flight, hiddenFlight], [body, hiddenBody]);
  } finally {
    image.style.visibility = '';
    svg.remove();
  }
}

function animate(
  image: HTMLImageElement,
  { tailBits, underbody, leftWing, rightWing }: PhoenixLayers,
  ground: SVGGElement,
  flights: SVGGElement[],
  bodies: SVGGElement[],
): Promise<void> {
  const centerX = LOGO_WIDTH / 2;
  const centerY = LOGO_HEIGHT * 0.4;
  return new Promise<void>((resolve, reject) => {
    let start: number | null = null;
    const frame = (now: number): void => {
      try {
        draw(now);
      } catch (error) {
        reject(error);
      }
    };
    const draw = (now: number): void => {
      start ??= now;
      const time = Math.min(now - start, TOTAL);
      const box = logoBox(image);
      const place = `translate(${box.x} ${box.y}) scale(${box.scale})`;
      ground.setAttribute('transform', place);
      // On the lily the bits of the tail show through it, in the air the legs and the belly.
      const onLily = time < TOTAL / 2 ? 1 - clamp01(time / FADE) : clamp01((time - TOTAL + FADE) / FADE);
      tailBits.style.opacity = String(onLily);
      underbody.style.opacity = String(1 - onLily);

      const p = pose(time, box.rect);
      const beat = Math.sin((time / 1000) * BEATS * 2 * Math.PI);
      const angle = WING_ANGLE * beat * p.flap;
      const bob = -beat * 10 * p.flap;
      for (const flight of flights) flight.setAttribute('transform', `translate(${p.x} ${p.y}) ${place}`);
      for (const body of bodies) {
        body.setAttribute(
          'transform',
          `translate(0 ${bob}) rotate(${p.tilt} ${centerX} ${centerY}) translate(${centerX} ${centerY}) scale(${p.scale}) translate(${-centerX} ${-centerY})`,
        );
      }
      leftWing.setAttribute('transform', `rotate(${-angle} ${LEFT_SHOULDER.x} ${LEFT_SHOULDER.y})`);
      rightWing.setAttribute('transform', `rotate(${angle} ${RIGHT_SHOULDER.x} ${RIGHT_SHOULDER.y})`);

      if (time < TOTAL) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
}
