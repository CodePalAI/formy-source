import { mkdir, rm } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { FileKeys, FileStore } from '../../src/adapters/local/file.js';

describe('file adapters', () => {
    it('persist store items and P-384 keys across instances', async () => {
        const dir = 'test/.file-adapter-state';
        await rm(dir, { recursive: true, force: true });
        await mkdir(dir, { recursive: true });
        const store = await FileStore.open(dir);
        await store.put({ pk: 'A', sk: 'B', value: 'one' });
        expect((await (await FileStore.open(dir)).get({ pk: 'A', sk: 'B' }))?.value).toBe('one');
        const keys1 = await FileKeys.open('test', ['manifest'], dir);
        const kid1 = (await keys1.publicBundle()).keys[0]?.kid;
        const keys2 = await FileKeys.open('test', ['manifest'], dir);
        expect((await keys2.publicBundle()).keys[0]?.kid).toBe(kid1);
        await rm(dir, { recursive: true, force: true });
    });
});
