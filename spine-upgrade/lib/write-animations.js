'use strict';

function writeIK(w, data, tracks) {
    const entries = Object.entries(tracks ?? {});
    w.uint(entries.length);
    for (const [name, frames] of entries) {
        w.index(data.ik, name);
        w.uint(frames.length);
        w.uint(frames.filter(frame => Array.isArray(frame.curve)).length * 2);
        // 4.2 encodes the preceding segment's interpolation in the next
        // frame's flags. Always write mix and softness explicitly (bits 0..2).
        let previousCurve;
        for (const frame of frames) {
            const curveFlag = previousCurve === 'stepped' ? 64 : previousCurve ? 128 : 0;
            w.byte(7 | (frame.bendPositive ? 8 : 0) | (frame.compress ? 16 : 0) |
                (frame.stretch ? 32 : 0) | curveFlag);
            w.float(frame.time);
            w.float(frame.mix);
            w.float(frame.softness);
            if (Array.isArray(previousCurve)) {
                for (const value of previousCurve) w.float(value);
            }
            previousCurve = frame.curve;
        }
    }
}

function writeEvents(w, data, events = []) {
    w.uint(events.length);
    for (const frame of events) {
        w.float(frame.time);
        w.uint(data.eventNames.indexOf(frame.name));
        w.sint(frame.int);
        w.float(frame.float);
        w.string(frame.string); // A null string now means the event's default.
        if (data.events[frame.name].audio) {
            w.float(frame.volume);
            w.float(frame.balance);
        }
    }
}

// This is a transcode of a parsed 4.1 file. Copy validated, layout-compatible
// sections verbatim so all timeline indices and curve coordinates survive.
module.exports = function writeAnimations(w, data) {
    w.uint(data.animationNames.length);
    for (const name of data.animationNames) {
        const animation = data.animations[name];
        w.string(name);
        w.bytes(animation.binary.countSlotsBones);
        writeIK(w, data, animation.ik);
        w.bytes(animation.binary.transformPath);
        w.uint(0); // Physics timelines first appear in 4.2.
        w.bytes(animation.binary.attachmentsDrawOrder);
        writeEvents(w, data, animation.events);
    }
};
