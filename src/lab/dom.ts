export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const show = (id: string, text: string | number): void => {
  const element = $(id);
  if (element.textContent !== String(text)) element.textContent = String(text);
};
