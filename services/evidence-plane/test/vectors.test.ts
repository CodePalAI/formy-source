import { describe, expect, it } from 'vitest';
import { execa } from './util.js';

describe('golden vectors', () => {
    it('I-1 committed vectors check deterministically', async () => {
        const r = await execa('npm', ['run', 'vectors:check']);
        expect(r.code).toBe(0);
    });
});
