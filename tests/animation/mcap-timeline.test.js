import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectMcap, readMcapTopics, scanMcap } from '../../src/integrations/McapRecording.js';
import { adjacentSample, clipEnd, dragClip, exportTimeline, McapTimeline, setTimelineMapping, timelineSource } from '../../src/integrations/McapTimeline.js';
import { mcapFile } from '../fixtures/mcap.mjs';

import { McapTimeRuler, rulerLabel } from '../../src/integrations/McapTimeRuler.js';

const epoch = 1_800_000_000_000_000_000n;
async function source(topics) {
    const file = await mcapFile(topics);
    return timelineSource(file, await inspectMcap(file));
}
const jsonTrack = (topic, times, base = epoch) => ({ topic, messages: times.map(t => [base + BigInt(t), { name: ['axis'], position: [t] }]) });
async function mapTrack(source, track, target) {
    const id = track.channel.id;
    const data = await readMcapTopics(source.file, source.channels, new Map([[id, { positions: 'position', names: 'name', unit: 'native' }]]));
    setTimelineMapping(source, data, new Map([[id, new Map([['axis', target]])]]), { joints: new Map([[target, { type: 'revolute' }]]) });
}
async function messages(blob) {
    const result = [];
    await scanMcap(blob, record => { if (record.type === 'Message') result.push(record); });
    return result;
}

test('mixed files keep relative topic offsets, binary payloads, schemas, and independent channel IDs', async () => {
    const a = await source([jsonTrack('/arm', [0, 4, 8]), jsonTrack('/unselected', [1])]);
    const b = await source([jsonTrack('/unselected', [0], epoch + 9000n), { topic: '/sensor', encoding: 'custom',
        schema: { name: 'sample', encoding: 'custom', data: 'binary' },
        messages: [[epoch + 9002n, Uint8Array.of(0, 255)], [epoch + 9006n, Uint8Array.of(14)]] }]);
    const project = new McapTimeline();
    const arm = project.add(a, a.tracks[0]);
    project.add(b, b.tracks[1]);
    project.edit(arm, { in: 4, start: 1, speed: 2 });
    const out = await exportTimeline(project.clips);
    const channels = await inspectMcap(out);
    assert.deepEqual(channels.map(c => [c.topic, c.count]), [['/arm', 2], ['/sensor', 2]]);
    assert.equal(new TextDecoder().decode(channels[1].schemaRecord.data), 'binary');
    const records = await messages(out);
    assert.deepEqual(records.map(m => m.logTime - epoch), [1n, 2n, 3n, 6n]);
    assert.deepEqual(records.map(m => m.publishTime), records.map(m => m.logTime));
    assert.deepEqual([...records[1].data], [0, 255]);
    assert.deepEqual([...records[3].data], [14]);
});

test('split, delete and close the gap with a move; undo and redo recover the exact edit', async () => {
    const a = await source([jsonTrack('/joint_states', [0, 10, 20, 30, 40])]);
    const p = new McapTimeline();
    const left = p.add(a, a.tracks[0]);
    const middle = p.split(left, 10);
    const right = p.split(middle, 30);
    assert.equal((await messages(await exportTimeline(p.clips))).length, 5);
    p.remove(middle);
    p.edit(right, { start: 10, speed: 2 });
    assert.equal(p.duration, 15);
    const records = await messages(await exportTimeline(p.clips));
    assert.deepEqual(records.map(m => m.logTime - epoch), [0n, 10n, 15n]);
    assert.deepEqual(records.map(m => JSON.parse(new TextDecoder().decode(m.data)).position[0]), [0, 30, 40]);
    p.undo(); p.undo();
    assert.equal(p.clips.length, 3);
    p.redo(); p.redo();
    assert.equal(clipEnd(p.clips[1]), 15);
    assert.throws(() => p.edit(left, { speed: 0 }), /positive/);
    assert.throws(() => p.edit(left, { out: 45 }), /inside/);
    assert.throws(() => p.split(left, 10), /playhead inside/);
    p.edit(left, { in: 1, out: 2 });
    await assert.rejects(exportTimeline([p.clips[0]]), /no messages/);
});

test('scrubbing merges retained samples in timestamp order, supports gaps, ties and single-message clips', async () => {
    const a = await source([jsonTrack('/arm', [0, 10, 20]), jsonTrack('/rail', [5, 15])]);
    const b = await source([jsonTrack('/arm', [35])]);
    await mapTrack(a, a.tracks[0], 'arm'); await mapTrack(a, a.tracks[1], 'rail');
    await mapTrack(b, b.tracks[0], 'arm');
    const p = new McapTimeline();
    const arm = p.add(a, a.tracks[0]); p.add(a, a.tracks[1]);
    p.edit(arm, { in: 3, start: 2, speed: 2 });
    const point = p.add(b, b.tracks[0]);
    p.edit(point, { start: 11 });
    assert.deepEqual({ ...p.poseAt(0) }, {});
    assert.deepEqual({ ...p.poseAt(5) }, { rail: 5 });
    assert.deepEqual({ ...p.poseAt(6) }, { arm: 10, rail: 5 });
    assert.deepEqual({ ...p.poseAt(11) }, { arm: 35, rail: 5 });
    assert.deepEqual({ ...p.poseAt(15) }, { arm: 35, rail: 15 });
    assert.deepEqual({ ...p.poseAt(5) }, { rail: 5 });
    assert.deepEqual((await messages(await exportTimeline(p.clips))).map(m => m.logTime - epoch), [5n, 6n, 11n, 11n, 15n]);
});

test('retiming preserves channel metadata, sequence and publish delay, including simulation time zero', async () => {
    const s = await source([{ topic: '/telemetry', metadata: new Map([['frame', 'base']]),
        messages: [[0n, { stamp: 0 }, 0n, 5], [100n, { stamp: 98 }, 98n, 6]] }]);
    const p = new McapTimeline();
    const id = p.add(s, s.tracks[0]);
    p.edit(id, { speed: 2, start: 15 });
    const output = await exportTimeline(p.clips);
    const [channel] = await inspectMcap(output);
    assert.equal(channel.channelRecord.metadata.get('frame'), 'base');
    const records = await messages(output);
    assert.deepEqual(records.map(m => [m.logTime, m.publishTime, m.sequence]), [[15n, 15n, 5], [65n, 64n, 6]]);
    assert.deepEqual(records.map(m => JSON.parse(new TextDecoder().decode(m.data)).stamp), [0, 98]);
});

test('drag snaps the nearest reachable edge, including the trailing edge of a scaled clip', () => {
    const clip = { start: 100, in: 50, out: 250, speed: 2, track: { first: 10, last: 300 } };
    const end = clipEnd(clip);
    assert.deepEqual(dragClip(clip, null, 17, [120, end + 18], 5), { fields: { start: 118 }, guide: 218 });
    assert.deepEqual(dragClip(clip, null, -96, [0], 5), { fields: { start: 0 }, guide: 0 });
    assert.deepEqual(dragClip(clip, null, 11, [120], 5), { fields: { start: 111 }, guide: null });
    assert.deepEqual(dragClip(clip, null, 17, [], 5), { fields: { start: 117 }, guide: null });
    assert.deepEqual(dragClip(clip, 'in', -6, [91], 5), { fields: { start: 91, in: 32 }, guide: 91 });
    assert.deepEqual(dragClip(clip, 'out', 8, [210], 5), { fields: { out: 270 }, guide: 210 });
    assert.deepEqual(dragClip(clip, 'out', 33, [230], 5), { fields: { out: 300 }, guide: null });
    const point = { ...clip, out: 50 };
    assert.deepEqual(dragClip(point, null, 20, [122], 5), { fields: { start: 122 }, guide: 122 });
});

test('sample stepping follows retained messages after trimming and retiming unordered source timestamps', async () => {
    const s = await source([jsonTrack('/arm', [50, 10, 40, 20, 20, 21]), jsonTrack('/other', [0])]);
    const p = new McapTimeline(), id = p.add(s, s.tracks[0]);
    p.edit(id, { in: 20, out: 50, speed: 4, start: 100 });
    let clip = p.clips[0];
    assert.equal(adjacentSample(clip, 0, 1), 100);
    assert.equal(adjacentSample(clip, 100, 1), 105);
    assert.equal(adjacentSample(clip, 105, -1), 100);
    assert.equal(adjacentSample(clip, 100, -1), null);
    assert.equal(adjacentSample(clip, 105, 1), 108);
    p.edit(id, { out: 40 });
    clip = p.clips[0];
    assert.equal(adjacentSample(clip, 100, 1), null);
    assert.equal(adjacentSample(clip, 300, -1), 100);
});

test('timeline viewport preserves the pointer anchor and labels distinct nanoseconds on a long recording', () => {
    const view = new McapTimeRuler();
    view.resize(7200e9);
    const anchor = view.timeAt(.25);
    view.zoom(.125, anchor);
    assert.equal(view.timeAt(.25), anchor);
    view.pan(7200e9);
    assert.equal(view.timeAt(1), 7200e9);
    view.zoom(1e-10, view.timeAt(.5));
    assert.equal(view.span, 90);
    const step = view.tickStep(1000);
    const t = 3600e9 + 100;
    assert.notEqual(rulerLabel(t, step), rulerLabel(t + step, step));
    view.resize(50);
    assert.deepEqual([view.start, view.span, view.fit], [0, 50, true]);
});
