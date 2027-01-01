/** What a page puts in front of the eye, read from the page itself. It runs in the browser, for glance.page.ts. */

/** One thing the eye lands on. */
export interface Seen {
  text: string;
  /** `button` is anything to tap, a row included, `control` a bar or a choice with its labels, `name` the large line that says what this is or how it went. `algorithm` is a line of turns, `chart` a drawing with its labels, `fact` a number with what it is. */
  kind: 'text' | 'name' | 'button' | 'control' | 'algorithm' | 'chart' | 'fact';
  /** The smallest writing in it, in px. */
  size: number;
  /** How many words it has, as they're read: "4.2 s" is one, and so is a bracket of turns. */
  words: number;
}

/** Controls that are one thing, however many parts they have: a line of turns, a row of steps, a choice of a few. */
const WHOLE = '.alg-line, .patterns, .turn-strip, .solve-scramble, .review-scramble, .step-names, .headline, .facts > div, .step-facts > div, .ring-times > *, svg, [role=radiogroup], [role=tablist], [role=group], [role=img]';
const TAPPED = 'button, a, label, [role=slider], [role=radio], [role=switch]';
const ALGORITHM = '.alg-line, .patterns, .turn-strip, .solve-scramble';
const FACT = '.facts > div, .step-facts > div, .ring-times > *, .review-scramble';
/** A trigger's name, small above its bracket, is part of the algorithm and not something else to read. */
const PART = '.pattern-name';

const style = (element: Element) => getComputedStyle(element);

function shown(element: Element): boolean {
  for (let one: Element | null = element; one; one = one.parentElement) {
    const { display, visibility, opacity } = style(one);
    if (display === 'none' || visibility === 'hidden' || Number(opacity) < 0.06 || one.classList.contains('sr') || one.hasAttribute('inert')) return false;
  }
  return true;
}

/** The thing a piece of text belongs to: a whole control, something to tap, or its paragraph. */
function unitOf(node: Text): Element {
  const parent = node.parentElement!;
  const whole = parent.closest(WHOLE);
  if (whole) return whole.closest(TAPPED) ?? whole;
  const tapped = parent.closest(TAPPED);
  if (tapped) return tapped;
  let block = parent;
  while (block.parentElement && style(block).display.startsWith('inline')) block = block.parentElement;
  return block;
}

/** "4.2 s" and "(R U R′ U′)" are each read as one. */
export const wordsIn = (text: string): number => text.replace(/\(.*?\)/g, 'x').replace(/(\d) (s|turns?|days?)\b/g, '$1$2').split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/** Where to look: the sheet that's open, or else the page. Tabs and what's only there with a pretend cube aren't part of it. */
export function inFront(): Element {
  const sheets = [...document.querySelectorAll('dialog.sheet[data-open=true] .sheet-panel')].filter(shown);
  return sheets.at(-1) ?? document.querySelector('.page-frame:not([inert])') ?? document.body;
}

/** Everything written in view, top to bottom. */
export function read(root: Element = inFront()): Seen[] {
  const units = new Map<Element, { parts: string[]; size: number; top: number }>();
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
    const text = node.textContent!.trim();
    if (!text || node.parentElement!.closest(PART) || !shown(node.parentElement!)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const boxes = [...range.getClientRects()].filter(({ width, height, bottom, top, right, left }) => width > 1 && height > 1 && bottom > 0 && top < innerHeight && right > 0 && left < innerWidth);
    if (!boxes.length) continue;
    const unit = unitOf(node);
    const size = parseFloat(style(node.parentElement!).fontSize);
    const one = units.get(unit) ?? { parts: [], size, top: boxes[0].top };
    one.parts.push(text);
    one.size = Math.min(one.size, size);
    one.top = Math.min(one.top, boxes[0].top);
    units.set(unit, one);
  }
  return [...units].sort(([, a], [, b]) => a.top - b.top).map(([unit, { parts, size }]) => {
    const text = parts.join(' ');
    const kind = unit.matches(ALGORITHM) || unit.querySelector(ALGORITHM) ? 'algorithm' : unit.matches('svg') || unit.querySelector('svg text') ? 'chart' : unit.matches(FACT) ? 'fact'
      : unit.matches(TAPPED) ? 'button' : unit.matches('.headline') ? 'name' : unit.matches(WHOLE) ? 'control' : 'text';
    return { text, kind, size: Math.round(size * 10) / 10, words: wordsIn(text) };
  });
}
