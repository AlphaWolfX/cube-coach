import './List.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './Icon';
import { Speed, Spring, coast, reducedMotion, rubber } from './motion';
import { classes } from './reactive';

export interface RowProps {
  children: ComponentChildren;
  /** A drawing or picture in front, 24 to 56 wide. */
  before?: ComponentChildren;
  /** A quieter second line. */
  detail?: ComponentChildren;
  /** On the right: a number, or a control such as a Toggle. */
  after?: ComponentChildren;
  onPress?: () => void;
  /** Swiping left deletes it. Offer to undo it in a toast. */
  onDelete?: () => void;
  /** Leads to another page. */
  chevron?: boolean;
  danger?: boolean;
  label?: string;
}

const ACTION = 84;

/** One line of a List. */
export function Row({ children, before, detail, after, onPress, onDelete, chevron, danger, label }: RowProps) {
  const row = useRef<HTMLLIElement>(null);
  const face = useRef<HTMLDivElement>(null);
  const spring = useRef<Spring>(null);
  const swipedAt = useRef(-1_000);
  const [leaving, setLeaving] = useState(false);
  spring.current ??= new Spring(0, (x) => {
    if (!face.current) return;
    face.current.style.transform = x ? `translateX(${x}px)` : '';
    row.current!.style.setProperty('--open', `${Math.max(0, -x)}px`);
  });
  useEffect(() => () => spring.current!.stop(), []);

  const remove = () => {
    if (leaving) return;
    setLeaving(true);
    spring.current!.to(-row.current!.offsetWidth);
    setTimeout(() => onDelete!(), reducedMotion() ? 0 : 300);
  };

  const press = (down: PointerEvent) => {
    const element = face.current!;
    const move = spring.current!;
    if (!onDelete || leaving || (down.pointerType === 'mouse' && down.button)) return;
    const speed = new Speed();
    const start = move.value;
    let dragging = false;
    const drag = (event: PointerEvent) => {
      const by = event.clientX - down.clientX;
      if (!dragging) {
        // There's nothing to the left of a closed row.
        if (start ? Math.abs(by) < 8 : by > -8) return;
        dragging = true;
        element.setPointerCapture(event.pointerId);
      }
      const x = start + by;
      speed.add(x);
      move.set(x > 0 ? rubber(x) : x);
    };
    const end = (event: PointerEvent) => {
      element.removeEventListener('pointermove', drag);
      element.removeEventListener('pointerup', end);
      element.removeEventListener('pointercancel', end);
      if (!dragging) {
        // A tap on an open row only closes it.
        if (move.value) { swipedAt.current = event.timeStamp; move.to(0); }
        return;
      }
      swipedAt.current = event.timeStamp;
      const rest = coast(move.value, speed.now);
      if (rest < -element.offsetWidth * 0.6) remove();
      else move.to(rest < -ACTION / 2 ? -ACTION : 0, { velocity: speed.now });
    };
    element.addEventListener('pointermove', drag);
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
  };

  const content = (
    <>
      {before && <span class="row-before">{before}</span>}
      <span class="row-text"><span>{children}</span>{detail && <span class="small second">{detail}</span>}</span>
      {after && <span class="row-after">{after}</span>}
      {chevron && <span class="row-chevron"><Icon name="forward" size={18} /></span>}
    </>
  );
  const name = classes('row-face', danger && 'red');
  return (
    <li ref={row} class="row" data-leaving={leaving || undefined}>
      <div class="row-clip">
        <div ref={face} class="row-slide" onPointerDown={press}
          onClickCapture={(event) => { if (event.timeStamp - swipedAt.current < 100) event.stopPropagation(); }}>
          {onPress ? <button type="button" class={name} aria-label={label} onClick={onPress}>{content}</button>
            : <div class={name}>{content}</div>}
        </div>
        {onDelete && <button type="button" class="row-delete" onClick={remove}
          onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) spring.current!.to(-ACTION); }}
          onBlur={() => { if (!leaving) spring.current!.to(0); }}>Delete</button>}
      </div>
    </li>
  );
}

/** Rows with thin lines between them and no box around them. */
export function List({ children, label }: { children: ComponentChildren; label?: string }) {
  return <ul class="list" aria-label={label}>{children}</ul>;
}

export interface LongListProps<T> { items: readonly T[]; row: (item: T) => ComponentChildren; label?: string; batch?: number }

/** A list of thousands: draws more as the end comes near. */
export function LongList<T>({ items, row, label, batch = 40 }: LongListProps<T>) {
  const [count, setCount] = useState(batch);
  const end = useRef<HTMLDivElement>(null);
  const more = items.length > count;
  useEffect(() => {
    if (!more) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setCount((n) => n + batch); }, { rootMargin: '600px' });
    observer.observe(end.current!);
    return () => observer.disconnect();
  }, [more, count]);
  return (
    <>
      <List label={label}>{items.slice(0, count).map(row)}</List>
      {more && <div ref={end} />}
    </>
  );
}
