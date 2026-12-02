import { EvidenceError, type JsonValue, decodeUtf8, utf8 } from './errors.js';

function isPlainObject(v: unknown): v is Record<string, JsonValue> {
    return (
        typeof v === 'object' &&
        v !== null &&
        !Array.isArray(v) &&
        Object.getPrototypeOf(v) === Object.prototype
    );
}
function assertString(s: string): void {
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c >= 0xd800 && c <= 0xdbff) {
            const n = s.charCodeAt(i + 1);
            if (!(n >= 0xdc00 && n <= 0xdfff))
                throw new EvidenceError('invalid_json', 'lone surrogate');
            i++;
        } else if (c >= 0xdc00 && c <= 0xdfff)
            throw new EvidenceError('invalid_json', 'lone surrogate');
    }
}
function quote(s: string): string {
    assertString(s);
    let out = '"';
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        switch (c) {
            case 0x08:
                out += '\\b';
                break;
            case 0x09:
                out += '\\t';
                break;
            case 0x0a:
                out += '\\n';
                break;
            case 0x0c:
                out += '\\f';
                break;
            case 0x0d:
                out += '\\r';
                break;
            case 0x22:
                out += '\\"';
                break;
            case 0x5c:
                out += '\\\\';
                break;
            default:
                out += c <= 0x1f ? `\\u${c.toString(16).padStart(4, '0')}` : s[i];
        }
    }
    return out + '"';
}
function enc(v: JsonValue): string {
    if (v === null) return 'null';
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'string') return quote(v);
    if (typeof v === 'number') {
        if (!Number.isSafeInteger(v) || Object.is(v, -0))
            throw new EvidenceError('invalid_json', 'numbers must be safe integers');
        return String(v);
    }
    if (Array.isArray(v)) return `[${v.map((x) => enc(x)).join(',')}]`;
    if (!isPlainObject(v)) throw new EvidenceError('invalid_json', 'object must be plain');
    const keys = Object.keys(v).sort();
    return `{${keys.map((k) => `${quote(k)}:${enc(v[k]!)}`).join(',')}}`;
}
export function canonicalize(value: JsonValue): Uint8Array {
    return utf8.encode(enc(value));
}

class Parser {
    private i = 0;
    constructor(private readonly s: string) {}
    parse(): JsonValue {
        this.ws();
        const v = this.value();
        this.ws();
        if (this.i !== this.s.length) throw this.err('trailing data');
        return v;
    }
    private err(m: string): EvidenceError {
        return new EvidenceError('invalid_json', m, { offset: this.i });
    }
    private peek(): string {
        return this.s[this.i] ?? '';
    }
    private take(ch: string): void {
        if (this.s[this.i] !== ch) throw this.err(`expected ${ch}`);
        this.i++;
    }
    private ws(): void {
        while (/^[\t\n\r ]$/u.test(this.peek())) this.i++;
    }
    private value(): JsonValue {
        const ch = this.peek();
        if (ch === '"') return this.string();
        if (ch === '{') return this.object();
        if (ch === '[') return this.array();
        if (ch === 't' && this.s.slice(this.i, this.i + 4) === 'true') {
            this.i += 4;
            return true;
        }
        if (ch === 'f' && this.s.slice(this.i, this.i + 5) === 'false') {
            this.i += 5;
            return false;
        }
        if (ch === 'n' && this.s.slice(this.i, this.i + 4) === 'null') {
            this.i += 4;
            return null;
        }
        return this.number();
    }
    private string(): string {
        this.take('"');
        let out = '';
        while (true) {
            const ch = this.peek();
            if (!ch) throw this.err('unterminated string');
            const cp = ch.charCodeAt(0);
            if (cp <= 0x1f) throw this.err('raw control character');
            this.i++;
            if (ch === '"') {
                assertString(out);
                return out;
            }
            if (ch !== '\\') {
                out += ch;
                continue;
            }
            const e = this.peek();
            if (!e) throw this.err('unterminated escape');
            this.i++;
            if (e === '"' || e === '\\' || e === '/') out += e;
            else if (e === 'b') out += '\b';
            else if (e === 'f') out += '\f';
            else if (e === 'n') out += '\n';
            else if (e === 'r') out += '\r';
            else if (e === 't') out += '\t';
            else if (e === 'u') {
                const h = this.s.slice(this.i, this.i + 4);
                if (!/^[0-9a-fA-F]{4}$/u.test(h)) throw this.err('invalid unicode escape');
                this.i += 4;
                const u = Number.parseInt(h, 16);
                if (u >= 0xd800 && u <= 0xdbff) {
                    if (this.s.slice(this.i, this.i + 2) !== '\\u')
                        throw this.err('lone surrogate escape');
                    this.i += 2;
                    const h2 = this.s.slice(this.i, this.i + 4);
                    if (!/^[0-9a-fA-F]{4}$/u.test(h2)) throw this.err('invalid unicode escape');
                    this.i += 4;
                    const lo = Number.parseInt(h2, 16);
                    if (!(lo >= 0xdc00 && lo <= 0xdfff)) throw this.err('lone surrogate escape');
                    out += String.fromCharCode(u, lo);
                } else if (u >= 0xdc00 && u <= 0xdfff) throw this.err('lone surrogate escape');
                else out += String.fromCharCode(u);
            } else throw this.err('invalid escape');
        }
    }
    private number(): number {
        const start = this.i;
        if (this.peek() === '-') this.i++;
        if (!/[0-9]/u.test(this.peek())) throw this.err('invalid number');
        if (this.peek() === '0') {
            this.i++;
            if (/[0-9]/u.test(this.peek())) throw this.err('leading zero');
        } else while (/[0-9]/u.test(this.peek())) this.i++;
        if (this.peek() === '.' || this.peek() === 'e' || this.peek() === 'E')
            throw this.err('fractions and exponents are not allowed');
        const raw = this.s.slice(start, this.i);
        if (raw === '-0') throw this.err('negative zero');
        const n = Number(raw);
        if (!Number.isSafeInteger(n)) throw this.err('unsafe integer');
        return n;
    }
    private array(): JsonValue[] {
        this.take('[');
        this.ws();
        const a: JsonValue[] = [];
        if (this.peek() === ']') {
            this.i++;
            return a;
        }
        while (true) {
            this.ws();
            a.push(this.value());
            this.ws();
            if (this.peek() === ']') {
                this.i++;
                return a;
            }
            this.take(',');
            this.ws();
            if (this.peek() === ']') throw this.err('trailing comma');
        }
    }
    private object(): Record<string, JsonValue> {
        this.take('{');
        this.ws();
        const o: Record<string, JsonValue> = {};
        const seen = new Set<string>();
        if (this.peek() === '}') {
            this.i++;
            return o;
        }
        while (true) {
            this.ws();
            if (this.peek() !== '"') throw this.err('expected key');
            const k = this.string();
            if (seen.has(k)) throw this.err('duplicate key');
            seen.add(k);
            this.ws();
            this.take(':');
            this.ws();
            o[k] = this.value();
            this.ws();
            if (this.peek() === '}') {
                this.i++;
                return o;
            }
            this.take(',');
            this.ws();
            if (this.peek() === '}') throw this.err('trailing comma');
        }
    }
}

export function parseJson(bytes: Uint8Array): JsonValue {
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
        throw new EvidenceError('invalid_json', 'BOM is not allowed');
    return new Parser(decodeUtf8(bytes)).parse();
}
export function parseCanonical(bytes: Uint8Array): JsonValue {
    const v = parseJson(bytes);
    const c = canonicalize(v);
    if (c.length !== bytes.length || c.some((b, i) => b !== bytes[i]))
        throw new EvidenceError('invalid_json', 'not canonical');
    return v;
}
