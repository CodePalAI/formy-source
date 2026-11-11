import { randomBytes } from 'node:crypto';
import { toHex } from '../core/encoding.js';
import type { Ids } from './ports.js';

export class UuidV7Ids implements Ids {
    private lastMs = 0;
    private sequence = 0;

    uuidv7(): string {
        const now = Date.now();
        if (now === this.lastMs) this.sequence = (this.sequence + 1) & 0x0fff;
        else {
            this.lastMs = now;
            this.sequence = 0;
        }
        const bytes = randomBytes(16);
        const ms = BigInt(now);
        for (let i = 5; i >= 0; i--) bytes[5 - i] = Number((ms >> BigInt(i * 8)) & 0xffn);
        bytes[6] = 0x70 | ((this.sequence >> 8) & 0x0f);
        bytes[7] = this.sequence & 0xff;
        bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f);
        const h = toHex(bytes);
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    }

    nonceHex(bytes = 32): string {
        return toHex(randomBytes(bytes));
    }
}

export class FixedClock {
    constructor(private current: Date) {}
    now(): Date {
        return new Date(this.current);
    }
    set(date: Date): void {
        this.current = new Date(date);
    }
}

export class SystemClock {
    now(): Date {
        return new Date();
    }
}
