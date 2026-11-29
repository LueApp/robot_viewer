import { McapWriter } from '@mcap/core';
import { bindMcapJoints, scanMcap } from './McapRecording.js';

export const NS = 1_000_000_000;
const maxTimestamp = (1n << 64n) - 1n;

export function timelineSource(file, channels) {
    const populated = channels.filter(channel => channel.count);
    if (!populated.length) throw new Error('This recording contains no messages.');
    const origin = populated.reduce((time, c) => c.first < time ? c.first : time, populated[0].first);
    const tracks = populated.map(channel => {
        const first = Number(channel.first - origin), last = Number(channel.last - origin);
        if (!Number.isSafeInteger(last)) throw new Error('The recording exceeds the supported timeline span of 104 days.');
        return { channel, first, last, motion: new Map() };
    });
    return { file, origin, channels, tracks };
}

export function setTimelineMapping(source, prepared, targets, model) {
    const bindings = bindMcapJoints(prepared.selected, targets, model);
    const motion = new Map([...bindings.keys()].map(id => [id, new Map()]));
    for (const { id, time, entries } of prepared.events) {
        const series = motion.get(id);
        for (const [name, value] of entries) {
            const binding = bindings.get(id).get(name);
            if (!binding) continue;
            if (!series.has(binding.target)) series.set(binding.target, []);
            series.get(binding.target).push({ time: Number(time - source.origin), value: value * binding.factor });
        }
    }
    for (const track of source.tracks) {
        if (motion.has(track.channel.id)) track.motion = motion.get(track.channel.id);
    }
}

export const clipEnd = clip => clip.start + Math.round((clip.out - clip.in) / clip.speed);
const contains = (clip, time) => time >= clip.in && (time < clip.out || (time === clip.out && time === clip.track.last));
const projectTime = (clip, time) => clip.start + Math.round((time - clip.in) / clip.speed);

// Return the neighboring distinct project timestamp inside a clip's retained source range.
export function adjacentSample(clip, time, direction) {
    if (!clip) return null;
    const { times } = clip.track.channel;
    let low = 0, high = times.length;
    while (low < high) {
        const mid = Math.floor((low + high) / 2), t = times[mid];
        const before = direction > 0
            ? t < clip.in || projectTime(clip, t) <= time
            : (t < clip.out || (t === clip.out && t === clip.track.last)) && projectTime(clip, t) < time;
        if (before) low = mid + 1;
        else high = mid;
    }
    const sample = times[direction > 0 ? low : low - 1];
    return contains(clip, sample) ? projectTime(clip, sample) : null;
}

// All drag math uses project nanoseconds. Trim handles convert back to integer source timestamps.
function dragFields(clip, edge, delta) {
    if (!edge) return { start: Math.max(0, clip.start + Math.round(delta)) };
    const minSpan = Math.max(1, Math.ceil(clip.speed / 2));
    if (edge === 'in') {
        const earliest = Math.max(clip.track.first, clip.in - Math.floor(clip.start * clip.speed));
        const cut = Math.max(earliest, Math.min(clip.out - minSpan, clip.in + Math.round(delta * clip.speed)));
        return { in: cut, start: clip.start + Math.round((cut - clip.in) / clip.speed) };
    }
    return { out: Math.max(clip.in + minSpan, Math.min(clip.track.last, clip.out + Math.round(delta * clip.speed))) };
}

export function dragClip(clip, edge, delta, anchors, tolerance) {
    let fields = dragFields(clip, edge, delta), guide = null, nearest = Infinity;
    const end = clipEnd(clip);
    const boundaries = edge ? [edge] : ['in', 'out'];
    for (const target of anchors) {
        for (const boundary of boundaries) {
            const offset = target - (boundary === 'in' ? clip.start : end);
            const distance = Math.abs(offset - delta);
            if (distance > tolerance || distance >= nearest) continue;
            const candidate = dragFields(clip, edge, offset);
            const edited = { ...clip, ...candidate };
            const actual = boundary === 'in' ? edited.start : clipEnd(edited);
            // A slowed clip's trim edge may fall between adjacent source nanoseconds.
            const rounding = edge ? Math.min(tolerance, Math.ceil(0.5 / clip.speed)) : 0;
            if (Math.abs(actual - target) > rounding) continue;
            fields = candidate;
            guide = target;
            nearest = distance;
        }
    }
    return { fields, guide };
}

function validateClip(clip) {
    if (![clip.start, clip.in, clip.out].every(Number.isSafeInteger) || clip.start < 0 ||
        clip.in < clip.track.first || clip.out > clip.track.last || clip.out < clip.in ||
        (clip.in === clip.out && clip.track.first !== clip.track.last)) {
        throw new Error('Keep In and Out inside the source range, with In before Out and Start at or after zero.');
    }
    if (!Number.isFinite(clip.speed) || clip.speed <= 0 || !Number.isSafeInteger(clipEnd(clip)) ||
        (clip.out > clip.in && clipEnd(clip) <= clip.start)) {
        throw new Error('Choose a positive speed with a timeline span between one nanosecond and 104 days.');
    }
    return clip;
}

export class McapTimeline {
    constructor() {
        this.clips = [];
        this.undoStack = [];
        this.redoStack = [];
        this.nextId = 1;
    }

    get duration() { return this.clips.reduce((end, clip) => Math.max(end, clipEnd(clip)), 0); }

    change(clips) {
        this.undoStack.push(this.clips);
        if (this.undoStack.length > 100) this.undoStack.shift();
        this.redoStack = [];
        this.clips = clips;
    }

    undo() {
        if (!this.undoStack.length) return;
        this.redoStack.push(this.clips);
        this.clips = this.undoStack.pop();
    }

    redo() {
        if (!this.redoStack.length) return;
        this.undoStack.push(this.clips);
        this.clips = this.redoStack.pop();
    }

    add(source, track) {
        return this.addTracks([{ source, track }]);
    }

    addTracks(entries) {
        const clips = entries.map(({ source, track }) => validateClip({
            id: this.nextId++, source, track, start: track.first, in: track.first, out: track.last, speed: 1,
        }));
        if (clips.length) this.change([...this.clips, ...clips]);
        return clips.at(-1)?.id;
    }

    edit(id, fields) {
        this.change(this.clips.map(clip => clip.id === id ? validateClip({ ...clip, ...fields }) : clip));
    }

    remove(id) { this.change(this.clips.filter(clip => clip.id !== id)); }

    split(id, at) {
        const index = this.clips.findIndex(clip => clip.id === id);
        const clip = this.clips[index];
        if (!clip || at <= clip.start || at >= clipEnd(clip)) throw new Error('Move the playhead inside the selected clip to split it.');
        const cut = clip.in + Math.round((at - clip.start) * clip.speed);
        const left = validateClip({ ...clip, out: cut });
        const right = validateClip({ ...clip, id: this.nextId++, in: cut, start: clipEnd(left) });
        this.change([...this.clips.slice(0, index), left, right, ...this.clips.slice(index + 1)]);
        return right.id;
    }

    // Use only retained messages. A gap holds the last value, including when seeking backwards.
    poseAt(time) {
        const values = Object.create(null), latest = new Map();
        for (const clip of this.clips) {
            if (clip.start > time) continue;
            for (const [name, samples] of clip.track.motion) {
                let low = 0, high = samples.length;
                while (low < high) {
                    const mid = Math.floor((low + high) / 2);
                    const t = samples[mid].time;
                    if ((t < clip.out || (t === clip.out && t === clip.track.last)) && projectTime(clip, t) <= time) low = mid + 1;
                    else high = mid;
                }
                const sample = samples[low - 1];
                if (!sample || !contains(clip, sample.time)) continue;
                const at = projectTime(clip, sample.time);
                if (at < (latest.get(name) ?? -1)) continue;
                latest.set(name, at);
                values[name] = sample.value;
            }
        }
        return values;
    }
}

export async function exportTimeline(clips, signal) {
    if (!clips.length) throw new Error('Add a topic to the timeline before exporting.');
    const bySource = new Map();
    for (const [order, clip] of clips.entries()) {
        if (!bySource.has(clip.source)) bySource.set(clip.source, new Map());
        const channels = bySource.get(clip.source);
        const id = clip.track.channel.id;
        if (!channels.has(id)) channels.set(id, []);
        channels.get(id).push({ clip, order });
    }
    const sources = [...bySource.keys()];
    const epoch = sources.reduce((min, source) => source.origin < min ? source.origin : min, sources[0].origin);
    const profiles = new Set(sources.map(source => source.tracks[0].channel.profile));
    const parts = [], messages = [];
    let size = 0n;
    const writer = new McapWriter({ writable: {
        position: () => size,
        write: async bytes => { parts.push(new Blob([bytes])); size += BigInt(bytes.length); },
    } });
    await writer.start({ profile: profiles.size === 1 ? [...profiles][0] : '', library: 'robot-viewer' });
    for (const [source, channels] of bySource) {
        const ids = new Map(), schemaIds = new Map();
        for (const [id, selections] of channels) {
            const { schemaRecord, channelRecord } = selections[0].clip.track.channel;
            if (schemaRecord && !schemaIds.has(schemaRecord.id)) schemaIds.set(schemaRecord.id, await writer.registerSchema(schemaRecord));
            ids.set(id, await writer.registerChannel({ ...channelRecord, schemaId: schemaIds.get(channelRecord.schemaId) ?? 0 }));
        }
        await scanMcap(source.file, record => {
            if (record.type !== 'Message') return;
            const selections = channels.get(record.channelId);
            if (!selections) return;
            const relative = Number(record.logTime - source.origin);
            for (const { clip, order } of selections) {
                if (!contains(clip, relative)) continue;
                const logTime = epoch + BigInt(projectTime(clip, relative));
                const delay = record.publishTime - record.logTime;
                const scaledDelay = clip.speed === 1 ? delay : BigInt(Math.round(Number(delay) / clip.speed));
                const publishTime = record.publishTime === 0n && delay !== 0n ? 0n : logTime + scaledDelay;
                if (logTime > maxTimestamp || publishTime < 0n || publishTime > maxTimestamp) {
                    throw new Error('The edited MCAP timestamps exceed the unsigned 64-bit range.');
                }
                messages.push({ channelId: ids.get(record.channelId), sequence: record.sequence, data: record.data, logTime, publishTime, order });
            }
        }, signal);
    }
    if (!messages.length) throw new Error('The selected clip ranges contain no messages.');
    messages.sort((a, b) => a.logTime < b.logTime ? -1 : a.logTime > b.logTime ? 1 : a.order - b.order);
    for (const message of messages) {
        signal?.throwIfAborted();
        await writer.addMessage(message);
    }
    await writer.end();
    return new Blob(parts, { type: 'application/octet-stream' });
}
