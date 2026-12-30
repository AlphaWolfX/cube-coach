import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const BRITISH = /practis|colour|centre|grey|favour|behaviour|neighbour|towards|anticlockwise|analyse|metres|learnt|cancell|(?:organ|recogn|memor|optim|real|minim|final|summar)is(?:e|ing|ation)/i;

/** What can be read in a file of code: texts of more than one word, single words with a capital, and what stands between tags. */
function textsOf(code: string): string[] {
  const bare = code.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$|\s\/\/ .*$/gm, '').replace(/\b(?:class|kind|d)=(?:"[^"]*"|\{`[^`]*`\})/g, '')
    .replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, (part) => (part.match(/'[^']*'/g) ?? ['…']).join(' ').replaceAll("'", '’'));
  return [...bare.matchAll(/'((?:[^'\\\n]|\\.)*)'|"([^"\n]*)"|`([^`]*)`|>([^<>{}=;]+)</g)].map((found) => found.slice(1).find((text) => text !== undefined)!)
    .filter((text) => /[a-z’,] \S/.test(text) || /^[A-Z][a-z]+$/.test(text.trim()));
}

describe('the texts', () => {
  it('are spelled the American way', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name) && !/^(?:lab|view3d)\b/.test(name));
    const texts = files.flatMap((name) => textsOf(readFileSync(`src/${name}`, 'utf8')).map((text) => `${name}: ${text.trim()}`));
    expect(texts.length).toBeGreaterThan(300);
    expect(texts.filter((text) => BRITISH.test(text.slice(text.indexOf(':'))) && !/class|: (?:[a-z-]+ )*centre\b/.test(text))).toEqual([]);
  });
});
