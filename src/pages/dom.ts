export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const show = (id: string, text: string | number): void => {
  const element = $(id);
  if (element.textContent !== String(text)) element.textContent = String(text);
};

export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K, text = '', className = '', ...children: Node[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  element.append(...children);
  return element;
}

export function button(text: string, onClick: () => void, pressed?: boolean): HTMLButtonElement {
  const element = make('button', text);
  element.type = 'button';
  if (pressed !== undefined) element.setAttribute('aria-pressed', String(pressed));
  element.addEventListener('click', onClick);
  return element;
}

export const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;
