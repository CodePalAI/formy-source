import { concatBytes } from './errors.js';
import { sha256 } from './crypto.js';

export const leafHash = (leaf: Uint8Array): Promise<Uint8Array> =>
    sha256(concatBytes([new Uint8Array([0]), leaf]));
export const nodeHash = (left: Uint8Array, right: Uint8Array): Promise<Uint8Array> =>
    sha256(concatBytes([new Uint8Array([1]), left, right]));
function split(n: number): number {
    let k = 1;
    while (k << 1 < n) k <<= 1;
    return k;
}
async function mth(hashedLeaves: Uint8Array[]): Promise<Uint8Array> {
    if (hashedLeaves.length === 0) return sha256(new Uint8Array());
    if (hashedLeaves.length === 1) return hashedLeaves[0]!;
    const k = split(hashedLeaves.length);
    return nodeHash(await mth(hashedLeaves.slice(0, k)), await mth(hashedLeaves.slice(k)));
}
export async function merkleRoot(leaves: Uint8Array[]): Promise<Uint8Array> {
    return mth(await Promise.all(leaves.map(leafHash)));
}
async function path(hashed: Uint8Array[], index: number): Promise<Uint8Array[]> {
    const n = hashed.length;
    if (n <= 1) return [];
    const k = split(n);
    if (index < k) return [...(await path(hashed.slice(0, k), index)), await mth(hashed.slice(k))];
    return [...(await path(hashed.slice(k), index - k)), await mth(hashed.slice(0, k))];
}
export async function inclusionProof(leaves: Uint8Array[], index: number): Promise<Uint8Array[]> {
    if (!Number.isInteger(index) || index < 0 || index >= leaves.length)
        throw new RangeError('leaf index out of range');
    return path(await Promise.all(leaves.map(leafHash)), index);
}
export async function verifyInclusion(
    leafBytes: Uint8Array,
    index: number,
    treeSize: number,
    auditPath: Uint8Array[],
    root: Uint8Array,
): Promise<boolean> {
    if (treeSize === 0 || index < 0 || index >= treeSize) return false;
    let fn = index,
        sn = treeSize - 1;
    let r = await leafHash(leafBytes);
    let p = 0;
    while (sn > 0) {
        if (fn % 2 === 1 || fn === sn) {
            if (!auditPath[p]) return false;
            r = await nodeHash(auditPath[p++]!, r);
            while (fn % 2 === 0 && fn !== 0) {
                fn = Math.floor(fn / 2);
                sn = Math.floor(sn / 2);
            }
        } else {
            if (!auditPath[p]) return false;
            r = await nodeHash(r, auditPath[p++]!);
        }
        fn = Math.floor(fn / 2);
        sn = Math.floor(sn / 2);
    }
    return p === auditPath.length && r.length === root.length && r.every((b, i) => b === root[i]);
}
