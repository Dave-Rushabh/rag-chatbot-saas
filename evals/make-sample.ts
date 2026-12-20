import { writeFileSync } from 'node:fs';
import { makePdf } from '../packages/shared/test/pdf.js';
import { HANDBOOK } from './handbook.js';

const path = new URL('../samples/blue-lantern-handbook.pdf', import.meta.url);
writeFileSync(path, makePdf(HANDBOOK.map((page) => page.split('\n'))));
console.log('Wrote samples/blue-lantern-handbook.pdf');
