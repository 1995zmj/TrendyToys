'use strict';

const { createHash } = require('node:crypto');

class Writer {
    constructor(strings = [null]) {
        this.buffer = Buffer.alloc(4096);
        this.offset = 0;
        this.refs = new Map();
        this.indices = new Map();
        // Timeline blocks shared by 4.1 and 4.2 retain their string IDs.
        this.strings = strings.slice(1);
        this.strings.forEach((name, i) => this.refs.set(name, i + 1));
    }

    reserve(size) {
        const start = this.offset;
        this.offset += size;
        if (this.offset > this.buffer.length) {
            const larger = Buffer.alloc(Math.max(2 * this.buffer.length, this.offset));
            this.buffer.copy(larger, 0, 0, start);
            this.buffer = larger;
        }
        return start;
    }

    bytes(buffer) {
        const start = this.reserve(buffer.length);
        this.buffer.set(buffer, start);
    }

    byte(value) {
        if (!Number.isInteger(value)) throw new Error('Invalid byte: ' + value);
        const start = this.reserve(1);
        this.buffer.writeUInt8(value, start);
    }

    bool(value) { this.byte(value ? 1 : 0); }

    float(value) {
        if (!Number.isFinite(value)) throw new Error('Invalid float: ' + value);
        const start = this.reserve(4);
        this.buffer.writeFloatBE(value, start);
    }

    uint(value) {
        if (value !== (value >>> 0)) throw new Error('Invalid unsigned integer: ' + value);
        while (value >= 128) {
            this.byte(128 | (value & 127));
            value >>>= 7;
        }
        this.byte(value);
    }

    sint(value) { this.uint(((value << 1) ^ (value >> 31)) >>> 0); }

    string(value) {
        if (value == null) return this.uint(0);
        const raw = Buffer.from(value, 'utf8');
        this.uint(raw.length + 1);
        this.bytes(raw);
    }

    color(hex) { this.bytes(Buffer.from(hex, 'hex')); }

    ref(name) {
        if (name == null) return this.uint(0);
        if (!this.refs.has(name)) this.refs.set(name, this.strings.push(name));
        this.uint(this.refs.get(name));
    }

    index(table, name) {
        if (!this.indices.has(table)) {
            const map = new Map(table.map((row, index) => [row.name, index]));
            if (map.size !== table.length) throw new Error('Duplicate names in index');
            this.indices.set(table, map);
        }
        const index = this.indices.get(table).get(name);
        if (index === undefined) throw new Error('Unknown name: ' + name);
        this.uint(index);
    }

    result() { return this.buffer.subarray(0, this.offset); }
}

// The binary string table precedes the sections that reference it, so write
// the body first and create the header once every reference is known.
function finish(body, skeleton) {
    const header = new Writer();
    header.string(skeleton.spine);
    for (const key of ['x', 'y', 'width', 'height']) header.float(skeleton[key]);
    header.float(100); // 4.2 default reference scale
    header.bool(false); // No editor-only metadata in the runtime file.
    header.uint(body.strings.length);
    for (const name of body.strings) header.string(name);
    const payload = Buffer.concat([header.result(), body.result()]);
    const hash = createHash('sha256').update(payload).digest().subarray(0, 8);
    return Buffer.concat([hash, payload]);
}

module.exports = { Writer, finish };
