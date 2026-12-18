'use strict';

// Spine 4.1 uses big-endian fixed sizes and little-endian base-128 varints.
class Reader {
    constructor(buffer) {
        this.buffer = buffer;
        this.offset = 0;
        this.strings = [null]; // Reference zero denotes an absent name.
    }

    take(size) {
        const start = this.offset;
        if (size > this.buffer.length - start) throw new Error('Unexpected end of skeleton');
        this.offset += size;
        return start;
    }

    byte() { return this.buffer[this.take(1)]; }
    short() { return this.buffer.readUInt16BE(this.take(2)); }
    int() { return this.buffer.readInt32BE(this.take(4)); }

    bool() {
        const value = this.byte();
        if (value > 1) throw new Error('Invalid boolean');
        return value === 1;
    }

    float() {
        const value = this.buffer.readFloatBE(this.take(4));
        if (!Number.isFinite(value)) throw new Error('Non-finite float');
        return value;
    }

    uint() {
        let value = 0;
        for (let shift = 0; shift <= 28; shift += 7) {
            const b = this.byte();
            if (shift === 28 && b > 15) throw new Error('Invalid varint');
            value |= (b & 127) << shift;
            if (b < 128) return value >>> 0;
        }
        throw new Error('Unterminated varint');
    }

    sint() {
        const code = this.uint();
        return (code >>> 1) ^ -(code & 1);
    }

    string() {
        const size = this.uint();
        if (!size) return null;
        const start = this.take(size - 1);
        return this.buffer.toString('utf8', start, this.offset);
    }

    ref() {
        const index = this.uint();
        if (index >= this.strings.length) throw new Error('Invalid string reference ' + index);
        return this.strings[index];
    }

    color(n = 4) {
        const start = this.take(n);
        return this.buffer.toString('hex', start, this.offset);
    }
}

function readHeader(r) {
    r.take(8); // The hash of the old export no longer describes the new file.
    const version = r.string();
    if (!/^4\.1\.\d+$/.test(version)) throw new Error('Expected Spine 4.1.x, got ' + version);
    const skeleton = {
        spine: '4.2.0', x: r.float(), y: r.float(), width: r.float(), height: r.float(),
    };
    const nonessential = r.bool();
    if (nonessential) {
        skeleton.fps = r.float();
        r.string(); // Original editor image and audio paths are local to the author.
        r.string();
    }
    const count = r.uint();
    for (let i = 0; i < count; i++) {
        const name = r.string();
        if (!name) throw new Error('Empty name in string table');
        r.strings.push(name);
    }
    return { version, nonessential, data: { skeleton } };
}

module.exports = { Reader, readHeader };
