// Splits the phoenix logo into layers for the easter egg on the start page:
// the lily that stays behind, the body and the two wings that flap.
// Built in the browser from /Logo_Phoenix_Neu_Vector.svg, so no derived image is committed.

const SVG_NS = 'http://www.w3.org/2000/svg';
/** What the served logo must look like for the layers to fit (checked in test/phoenix-logo.test.ts). */
export const PHOENIX_LOGO = {
  viewBox: '0 0 1000 1053',
  shapes: 31,
  colors: ['#fedd00', '#7f6f00', '#bf0d3e'],
} as const;
const VIEW_BOX = PHOENIX_LOGO.viewBox;
const LILY_YELLOW = ['#fedd00', '#7f6f00'];
/** The lily in the logo's coordinates; yellow shapes centred in it belong to the lily. */
const LILY_BOX = { x1: 330, y1: 515, x2: 775, y2: 975 };
/** Shoulder joints the wings turn around. */
export const LEFT_SHOULDER = { x: 410, y: 430 };
export const RIGHT_SHOULDER = { x: 615, y: 440 };
/** Areas of the wings, the rest of the phoenix is the body. */
const LEFT_WING = '0,0 425,0 425,235 400,300 395,450 330,540 0,540';
const RIGHT_WING = '660,0 1000,0 1000,560 600,560 600,465 630,400 640,300 682,228';
/** Slightly larger, so no gap opens at the shoulder while a wing turns. */
const LEFT_WING_CLIP = '0,0 445,0 445,240 420,300 415,455 345,555 0,555';
const RIGHT_WING_CLIP = '655,0 1000,0 1000,575 585,575 585,465 615,400 625,300 678,222';
/** Bits of the tail around the lily stay hidden in flight. */
const TAIL_BITS_BOX = { x1: 330, y1: 515, x2: 900, y2: 975 };
const MAX_TAIL_BIT = 150;
/** Where the tail lay over the lily: filled with the tail's shape in yellow once it is gone. */
const TAIL_COLOR = '#bf0d3e';
const LILY_PATCH_AREA = '493,931 560,850 620,830 746,812 733,849 650,900 600,953 516,948';
/** The body behind the lily, continued along its lower edge down to the tail. */
const UNDERBODY = '533,527 470,573 400,617 350,646 305,686 280,660 380,560 470,518 520,498';
/** Below the new lower edge of the body: what is left of its cut at the lily is trimmed away. */
const BODY_TRIM = '533,527 560,590 560,660 330,660 350,646 400,617 470,573';
/** A short black line in the body that ended at the lily: painted over, so the body runs on smoothly. */
const BODY_LINE = 'M448 564 L431 594';
/** The gap above the left petal: the bits of the tail in it would hang loose below the body in flight. */
const GAP_BITS_BOX = { x1: 340, y1: 620, x2: 430, y2: 700 };
/** The thin strand of the tail that runs behind the lily, from the loop on the left to the feather on the right. */
const TAIL_STRAND = 'M300 828 C380 830 430 812 466 790 S600 700 752 666';
/** The lily is symmetric about this line; its right half is drawn as the mirror of the left one. */
const LILY_AXIS = 533;
/** Above this line the body was cut off at the lily; below it the tail lies over the lily. */
const BODY_CUT_BOTTOM = 700;
/** The gap between the two parts of the lily's foot. */
const LILY_SEAM = '572,903 583,903 583,948 572,948';

export interface PhoenixLayers {
  svg: SVGSVGElement;
  lily: SVGGElement;
  /** What the lily hid of the body and the tail: flies behind the lily. */
  underbody: SVGGElement;
  /** Bits of the tail in the gap above the left petal: stay with the lily and fade out. */
  gapBits: SVGGElement;
  phoenix: SVGGElement;
  leftWing: SVGGElement;
  rightWing: SVGGElement;
}

interface Shape {
  element: Element;
  subpaths: string[];
}

const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/iy;

/** Splits path data into subpaths that each start with an absolute moveto. */
function splitSubpaths(d: string, measure: SVGPathElement): string[] {
  const parts = d.split(/(?=[Mm])/).filter((p) => p.trim() !== '');
  const result: string[] = [];
  let prefix = '';
  for (const part of parts) {
    let absolute = part;
    if (part.startsWith('m')) {
      // A relative moveto starts from where the path so far ended, the first one from 0,0.
      let end = { x: 0, y: 0 };
      if (prefix !== '') {
        measure.setAttribute('d', prefix);
        end = measure.getPointAtLength(measure.getTotalLength());
      }
      const numbers: number[] = [];
      let pos = 1;
      for (let i = 0; i < 2; i++) {
        while (pos < part.length && /[\s,]/.test(part[pos])) pos++;
        NUMBER.lastIndex = pos;
        const match = NUMBER.exec(part);
        if (!match) throw new Error('Unerwartete Pfaddaten');
        numbers.push(Number(match[0]));
        pos = NUMBER.lastIndex;
      }
      const rest = part.slice(pos);
      const implicitLine = /^[\s,]*[+\-.\d]/.test(rest) ? 'l' : '';
      absolute = `M${end.x + numbers[0]} ${end.y + numbers[1]}${implicitLine}${rest}`;
    }
    result.push(absolute);
    prefix += part;
  }
  return result;
}

function createElement<K extends keyof SVGElementTagNameMap>(
  name: K,
  attributes: Record<string, string> = {}
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

/** Copies a shape with its inherited stroke settings, optionally only some subpaths. */
function copyShape(shape: Shape, subpaths?: string[]): Element {
  const copy = shape.element.cloneNode(true) as Element;
  if (shape.element.closest('g')) {
    copy.setAttribute('fill', 'none');
    copy.setAttribute('stroke-width', '2');
  }
  if (subpaths) copy.setAttribute('d', subpaths.join(''));
  return copy;
}

/** A line in the red of the phoenix with round ends. */
function redLine(d: string, width: number): SVGPathElement {
  return createElement('path', {
    d,
    fill: 'none',
    stroke: TAIL_COLOR,
    'stroke-width': String(width),
    'stroke-linecap': 'round',
  });
}

function isOutline(element: Element): boolean {
  return element.tagName === 'path' && !element.getAttribute('fill') && !element.closest('g');
}

function isLilyYellow(shape: Shape): boolean {
  const color = shape.element.getAttribute('fill') ?? shape.element.getAttribute('stroke') ?? '';
  return LILY_YELLOW.includes(color);
}

interface Area {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function inside(box: DOMRect, area: Area): boolean {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  return cx > area.x1 && cx < area.x2 && cy > area.y1 && cy < area.y2;
}

/** Black outline around everything in the group, as in the logo. */
function outlineFilter(id: string, radius: number): SVGFilterElement {
  const filter = createElement('filter', { id, x: '-5%', y: '-5%', width: '110%', height: '110%' });
  filter.append(
    createElement('feMorphology', {
      in: 'SourceAlpha',
      operator: 'dilate',
      radius: String(radius),
      result: 'thick',
    }),
    createElement('feFlood', { 'flood-color': '#000' }),
    createElement('feComposite', { in2: 'thick', operator: 'in', result: 'outline' }),
    createElement('feMerge')
  );
  const merge = filter.lastElementChild as SVGFEMergeElement;
  merge.append(
    createElement('feMergeNode', { in: 'outline' }),
    createElement('feMergeNode', { in: 'SourceGraphic' })
  );
  return filter;
}

/** Loads the logo and builds its layers; null if the logo no longer has the expected shape. */
export async function buildPhoenixLayers(src: string): Promise<PhoenixLayers | null> {
  const response = await fetch(src);
  if (!response.ok) return null;
  const source = new DOMParser().parseFromString(
    await response.text(),
    'image/svg+xml'
  ).documentElement;
  if (source.getAttribute('viewBox') !== VIEW_BOX) return null;
  const elements = [...source.querySelectorAll('path, circle')].filter(
    (e) => !e.closest('clipPath')
  );
  if (elements.length !== PHOENIX_LOGO.shapes) return null;

  const prefix = `phoenix-egg-${Math.random().toString(36).slice(2)}`;
  const svg = createElement('svg', { viewBox: VIEW_BOX, 'aria-hidden': 'true' });
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:visible';
  document.body.append(svg);
  try {
    return buildLayers(svg, elements, prefix);
  } finally {
    // Measuring needs the document; the caller puts the layers in place itself.
    svg.remove();
  }
}

function buildLayers(
  svg: SVGSVGElement,
  elements: Element[],
  prefix: string
): PhoenixLayers | null {
  const measure = createElement('path');
  svg.append(measure);

  const shapes: Shape[] = elements.map((element) => ({
    element,
    subpaths:
      element.tagName === 'path' ? splitSubpaths(element.getAttribute('d') ?? '', measure) : [],
  }));

  // Which subpaths of the yellow shapes belong to the lily.
  const lilyParts = new Map<Shape, string[]>();
  for (const shape of shapes) {
    if (!isLilyYellow(shape)) continue;
    const inLily = shape.subpaths.filter((d) => {
      measure.setAttribute('d', d);
      return inside(measure.getBBox(), LILY_BOX);
    });
    if (inLily.length > 0) lilyParts.set(shape, inLily);
  }
  // Small bits of the phoenix inside the lily: the tail where it shows through.
  const tailBits = new Map<Shape, string[]>();
  const boxes = new Map<string, DOMRect>();
  for (const shape of shapes) {
    if (isLilyYellow(shape) || isOutline(shape.element)) continue;
    const bits = shape.subpaths.filter((d) => {
      measure.setAttribute('d', d);
      const box = measure.getBBox();
      boxes.set(d, box);
      return inside(box, TAIL_BITS_BOX) && box.width < MAX_TAIL_BIT && box.height < MAX_TAIL_BIT;
    });
    if (bits.length > 0) tailBits.set(shape, bits);
  }
  measure.remove();
  if (lilyParts.size === 0) return null;

  const defs = createElement('defs');
  defs.append(outlineFilter(`${prefix}-outline`, 3), outlineFilter(`${prefix}-edge`, 3));
  const clip = (name: string, points: string): string => {
    const clipPath = createElement('clipPath', { id: `${prefix}-${name}` });
    clipPath.append(createElement('polygon', { points }));
    defs.append(clipPath);
    return `url(#${prefix}-${name})`;
  };
  const leftClip = clip('left', LEFT_WING_CLIP);
  const rightClip = clip('right', RIGHT_WING_CLIP);
  const bodyClipPath = createElement('clipPath', { id: `${prefix}-body` });
  bodyClipPath.append(
    createElement('path', {
      'clip-rule': 'evenodd',
      d: `M-50-50H1050V1100H-50Z ${[LEFT_WING, RIGHT_WING, BODY_TRIM].map((points) => `M${points.replaceAll(' ', 'L')}Z`).join(' ')}`,
    })
  );
  defs.append(bodyClipPath);

  // Lily: its yellow parts with a fresh outline, the right half mirrored from the left one,
  // which the tail did not cover.
  const lilyArt = createElement('g', { id: `${prefix}-lily` });
  for (const [shape, subpaths] of lilyParts) lilyArt.append(copyShape(shape, subpaths));
  const patch = createElement('g', {
    'clip-path': clip('patch', LILY_PATCH_AREA),
    fill: LILY_YELLOW[0],
    stroke: LILY_YELLOW[0],
    'stroke-width': '12',
  });
  for (const shape of shapes) {
    if (shape.element.getAttribute('fill') === TAIL_COLOR) {
      patch.append(createElement('path', { d: shape.subpaths.join('') }));
    }
  }
  lilyArt.append(patch, createElement('polygon', { points: LILY_SEAM, fill: LILY_YELLOW[0] }));
  defs.append(lilyArt);
  // A little past the axis, so both halves overlap and no seam shows.
  const leftHalf = clip('lilyhalf', `-50,-50 ${LILY_AXIS + 1},-50 ${LILY_AXIS + 1},1100 -50,1100`);
  const half = (): SVGGElement => {
    const group = createElement('g', { 'clip-path': leftHalf });
    group.append(createElement('use', { href: `#${prefix}-lily` }));
    return group;
  };
  const mirrored = createElement('g', { transform: `translate(${2 * LILY_AXIS} 0) scale(-1 1)` });
  mirrored.append(half());
  const lily = createElement('g', { filter: `url(#${prefix}-outline)` });
  lily.append(half(), mirrored);

  // Phoenix without the lily: its own outline behind the original drawing.
  const phoenixArt = createElement('g', { id: `${prefix}-art` });
  // Its outline is drawn anew, except where the body was cut off at the lily.
  const silhouette = createElement('g', {
    filter: `url(#${prefix}-edge)`,
    mask: `url(#${prefix}-nocut)`,
  });
  for (const shape of shapes) {
    const left = [...(lilyParts.get(shape) ?? []), ...(tailBits.get(shape) ?? [])];
    const rest = left.length > 0 ? shape.subpaths.filter((d) => !left.includes(d)) : undefined;
    if (rest && rest.length === 0) continue;
    const copy = copyShape(shape, rest);
    // The outline also runs around the lily, the fine edge lines along the cut of the body: hide them there.
    if (isOutline(shape.element)) copy.setAttribute('mask', `url(#${prefix}-nolily)`);
    else if (shape.element.closest('g')) copy.setAttribute('mask', `url(#${prefix}-nocut)`);
    phoenixArt.append(copy);
    if (!isOutline(shape.element) && !shape.element.closest('g'))
      silhouette.append(copyShape(shape, rest));
  }
  const hole = (parts: Map<Shape, string[]>, width: number): SVGGElement => {
    const group = createElement('g', {
      fill: '#000',
      stroke: '#000',
      'stroke-width': String(width),
    });
    for (const [shape, subpaths] of parts) {
      if (!shape.element.closest('g'))
        group.append(createElement('path', { d: subpaths.join('') }));
    }
    return group;
  };
  const mask = (name: string, bottom: number): SVGMaskElement => {
    const element = createElement('mask', {
      id: `${prefix}-${name}`,
      maskUnits: 'userSpaceOnUse',
      x: '-50',
      y: '-50',
      width: '1100',
      height: '1150',
    });
    const holes = createElement('svg', {
      x: '-50',
      y: '-50',
      width: '1100',
      height: String(bottom + 50),
      viewBox: `-50 -50 1100 ${bottom + 50}`,
    });
    holes.append(hole(lilyParts, 18), hole(tailBits, 26));
    element.append(
      createElement('rect', { x: '-50', y: '-50', width: '1100', height: '1150', fill: '#fff' }),
      holes
    );
    return element;
  };
  defs.append(mask('nolily', 1100), mask('nocut', BODY_CUT_BOTTOM));
  const art = createElement('g', { id: `${prefix}-whole` });
  const bodyLine = redLine(BODY_LINE, 12);
  bodyLine.setAttribute('mask', `url(#${prefix}-nocut)`);
  art.append(silhouette, phoenixArt, bodyLine);
  defs.append(art);
  svg.append(defs);

  const use = (clipPath: string): SVGGElement => {
    const group = createElement('g');
    const inner = createElement('g', { 'clip-path': clipPath });
    inner.append(createElement('use', { href: `#${prefix}-whole` }));
    group.append(inner);
    return group;
  };
  const leftWing = use(leftClip);
  const rightWing = use(rightClip);
  const body = use(`url(#${prefix}-body)`);
  const phoenix = createElement('g');
  phoenix.append(leftWing, rightWing, body);
  const underbody = createElement('g', { filter: `url(#${prefix}-edge)` });
  underbody.append(
    createElement('polygon', { points: UNDERBODY, fill: TAIL_COLOR }),
    redLine(TAIL_STRAND, 23)
  );
  const gapBits = createElement('g', { filter: `url(#${prefix}-edge)` });
  for (const [shape, subpaths] of tailBits) {
    // Only the shapes: their fine edge lines would cross the strand.
    if (shape.element.closest('g')) continue;
    for (const d of subpaths) {
      const box = boxes.get(d);
      (box && inside(box, GAP_BITS_BOX) ? gapBits : underbody).append(copyShape(shape, [d]));
    }
  }

  svg.append(underbody, lily, gapBits, phoenix);
  return { svg, lily, underbody, gapBits, phoenix, leftWing, rightWing };
}
