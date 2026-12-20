import { writeFileSync } from 'node:fs';
import { makePdf } from '../packages/shared/test/pdf.js';
import { SAMPLES } from './samples.js';

for (const { file, pages } of SAMPLES) {
  writeFileSync(
    new URL(`../samples/${file}`, import.meta.url),
    makePdf(pages.map((page) => page.split('\n'))),
  );
  console.log(`Wrote samples/${file}`);
}
