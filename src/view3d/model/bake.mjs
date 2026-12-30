import { writeFileSync } from 'node:fs';
import { runnerImport } from 'vite';

const here = import.meta.dirname;
const { module } = await runnerImport(`${here}/bake.ts`);
const bytes = module.bakeAll();
writeFileSync(`${here}/pieces.bin`, bytes);
console.log(`pieces.bin: ${Math.round(bytes.length / 1024)} kB`);
