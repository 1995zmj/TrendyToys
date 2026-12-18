'use strict';

// Run from the repo root: node spine-upgrade [input folder] [output folder]
const fs = require('node:fs');
const path = require('node:path');
const { Reader, readHeader } = require('./lib/reader');
const { Writer, finish } = require('./lib/writer');
const readRig = require('./lib/rig');
const readAnimations = require('./lib/animations');
const writeRig = require('./lib/write-rig');
const writeAnimations = require('./lib/write-animations');

const sourceRoot = path.join(__dirname, 'source-4.1');
const clientRoot = path.join(__dirname, '../client/assets/bundle/Char');

function convert(buffer) {
    const r = new Reader(buffer);
    try {
        const { version, data, nonessential } = readHeader(r);
        readRig(r, data, nonessential);
        data.animations = readAnimations(r, data);
        if (r.offset !== buffer.length) throw new Error('Unexpected trailing data');
        const w = new Writer(r.strings);
        writeRig(w, data);
        writeAnimations(w, data);
        return { version, data, binary: finish(w, data.skeleton) };
    } catch (error) {
        throw new Error(`Spine conversion failed at byte ${r.offset}: ${error.message}`, { cause: error });
    }
}

function atlasFiles(file, data) {
    const name = path.basename(file, '.skel') + '.atlas';
    const atlas = fs.readFileSync(path.join(path.dirname(file), name));
    const files = new Map([[name, atlas]]);
    const regions = new Set();
    for (const page of atlas.toString('utf8').trim().split(/(?:\r?\n[ \t]*){2,}/)) {
        const [image, ...lines] = page.trim().split(/\r?\n/).map(line => line.trim());
        if (!/^[^\\/:]+\.png$/i.test(image)) throw new Error('Expected a local PNG atlas page: ' + image);
        const png = fs.readFileSync(path.join(path.dirname(file), image));
        const size = lines.find(line => line.startsWith('size:'))?.slice(5).split(',').map(Number);
        if (png.length < 24 || png.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
            (size && (size[0] !== png.readUInt32BE(16) || size[1] !== png.readUInt32BE(20)))) {
            throw new Error('Invalid PNG or atlas size mismatch: ' + image);
        }
        files.set(image, png);
        for (const line of lines) if (!line.includes(':')) regions.add(line);
    }
    for (const skin of data.skins) {
        for (const attachments of Object.values(skin.attachments)) {
            for (const [key, item] of Object.entries(attachments)) {
                if (!['mesh', 'linkedmesh', 'region'].includes(item.type)) continue;
                const region = item.path || item.name || key;
                const seq = item.sequence;
                const count = seq ? seq.count : 1;
                if (count > regions.size || seq?.digits > 32) throw new Error('Invalid sequence: ' + region);
                for (let i = 0; i < count; i++) {
                    const id = seq ? region + String(seq.start + i).padStart(seq.digits, '0') : region;
                    if (!regions.has(id)) throw new Error('Missing atlas region: ' + id);
                }
            }
        }
    }
    return files;
}

function* skeletons(folder) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const file = path.join(folder, entry.name);
        if (entry.isDirectory()) yield* skeletons(file);
        if (entry.isFile() && entry.name.endsWith('.skel')) yield file;
    }
}

function convertFolder(source, destination) {
    function within(parent, child) {
        const relative = path.relative(parent, child);
        return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
    }
    if (within(source, destination) || within(destination, source)) {
        throw new Error('Choose a separate destination outside the source folder');
    }
    const results = [];
    for (const file of skeletons(source)) {
        const folder = path.resolve(destination, path.relative(source, path.dirname(file)));
        try {
            const { version, binary, data } = convert(fs.readFileSync(file));
            const files = atlasFiles(file, data);
            files.set(path.basename(file), binary);
            const pending = [];
            for (const [name, bytes] of files) {
                const output = path.join(folder, name);
                if (!fs.existsSync(output)) pending.push([output, bytes]);
                else if (!bytes.equals(fs.readFileSync(output))) throw new Error('Refusing to replace ' + output);
            }
            fs.mkdirSync(folder, { recursive: true });
            for (const [output, bytes] of pending) fs.writeFileSync(output, bytes, { flag: 'wx' });
            results.push({
                output: path.join(folder, path.basename(file)), from: version, to: data.skeleton.spine,
                bones: data.bones.length, slots: data.slots.length, animations: Object.keys(data.animations).length,
            });
        } catch (error) {
            throw new Error(file + ': ' + error.message, { cause: error });
        }
    }
    if (!results.length) throw new Error('No .skel files found in ' + source);
    return results;
}

if (require.main === module) {
    try {
        if (process.argv.length !== 2 && process.argv.length !== 4) {
            throw new Error('Usage: node spine-upgrade [sourceFolder outputFolder]');
        }
        const source = path.resolve(process.argv[2] || sourceRoot);
        const destination = path.resolve(process.argv[3] || clientRoot);
        for (const item of convertFolder(source, destination)) console.log(item);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}

module.exports = { convert, convertFolder, sourceRoot, clientRoot };
