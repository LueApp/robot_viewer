import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { inspectMcap, scanMcap } from '../../src/integrations/McapRecording.js';
import { encoderTopic, mcapFile } from '../fixtures/mcap.mjs';

export async function checkMcapReplay({ call, evaluate, until, temporary }) {
    const file = await mcapFile([encoderTopic]);
    const filename = path.join(temporary, 'bench-capture-with-a-long-recording-filename-encoder.mcap');
    await fs.writeFile(filename, new Uint8Array(await file.arrayBuffer()));
    await call('Page.setInterceptFileChooserDialog', { enabled: true });
    await evaluate('app.liveStatePanel.root.open = true');
    assert.equal(await evaluate('document.getElementById("motion-live").hidden'), true);
    await evaluate('document.getElementById("motion-live-tab").click()');
    assert.equal(await evaluate('document.getElementById("motion-playback").hidden'), true);
    assert.equal(await evaluate('app.liveStatePanel.get("record").disabled'), true);
    await evaluate('document.getElementById("motion-playback-tab").click(); app.liveStatePanel.get("import").click()');
    const { root } = await call('DOM.getDocument');
    const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector: '.live-state-panel input[accept*=".mcap"]' });
    assert.ok(nodeId);
    await call('DOM.setFileInputFiles', { nodeId, files: [filename] });
    await until(() => evaluate('Boolean(document.querySelector(".mcap-mapping .mcap-topic"))'), 'MCAP topic rules');
    await evaluate(`(() => {
        const dialog = document.querySelector('.mcap-mapping');
        dialog.querySelector('.mcap-topic input').click();
        const [positions, names] = dialog.querySelectorAll('input[list]');
        positions.value = 'feedback.degrees'; names.value = 'feedback.labels';
        dialog.querySelector('select').value = 'deg';
        dialog.querySelector('[data-next]').click();
    })()`);
    await until(() => evaluate('Boolean(document.querySelector(".mcap-joint select"))'), 'MCAP joint mappings');
    assert.match(await evaluate('document.querySelector(".mcap-joint").textContent'), /shaft/);
    assert.equal(await evaluate('document.querySelector(".mcap-mapping [data-next]").disabled'), true);
    await evaluate(`document.querySelector('.mcap-joint select').value = 'motor_joint';
        document.querySelector('.mcap-joint select').dispatchEvent(new Event('change'));
        document.querySelector('.mcap-mapping [data-next]').click();`);
    assert.equal(await evaluate('app.liveStatePanel.recording.count'), 2);
    assert.equal(await evaluate('app.liveStatePanel.get("name").textContent'), path.basename(filename));
    assert.equal(await evaluate('(() => { const body = document.querySelector(".motion-body"); return body.scrollWidth <= body.clientWidth; })()'), true);
    assert.equal(await evaluate('app.liveStatePanel.get("segment-label").hidden'), true);
    await evaluate('app.liveStatePanel.get("replay").click()');
    await until(() => evaluate('app.liveStatePanel.get("status").textContent === "Replay complete"'), 'MCAP replay completion');
    assert.equal(await evaluate('app.currentModel.threeObject.joints.motor_joint.angle'), Math.PI / 4);

    // Reconfigure from the original MCAP. Canceling must preserve the active recording.
    await evaluate('app.liveStatePanel.get("remap").click()');
    await until(() => evaluate('Boolean(document.querySelector(".mcap-mapping input[list]"))'), 'reopen MCAP rules');
    assert.equal(await evaluate('document.querySelector(".mcap-mapping input[list]").value'), 'feedback.degrees');
    await evaluate('document.querySelector(".mcap-mapping [data-next]").click()');
    await until(() => evaluate('Boolean(document.querySelector(".mcap-joint select"))'), 'saved MCAP joint mapping');
    assert.equal(await evaluate('document.querySelector(".mcap-joint select").value'), 'motor_joint');
    await evaluate('document.querySelector(".mcap-mapping [data-unmapped]").click()');
    assert.equal(await evaluate('document.querySelector(".mcap-mapping [data-filter-empty]").hidden'), false);
    await evaluate(`document.querySelector('.mcap-mapping [data-unmapped]').click();
        document.querySelector('.mcap-joint select').value = '';
        document.querySelector('.mcap-joint select').dispatchEvent(new Event('change'));
        document.querySelector('.mcap-mapping [data-next]').click();`);
    assert.match(await evaluate('document.querySelector(".mcap-mapping [data-feedback]").textContent'), /Map at least one/);
    await evaluate(`document.querySelector('.mcap-mapping [data-cancel]').click();
        app.liveStatePanel.get('local').click(); app.liveStatePanel.root.open = false;`);
    assert.equal(await evaluate('app.liveStatePanel.recording.count'), 2);
    console.log('PASS: MCAP file picker, topic and joint mappings, URDF replay, saved rules and cancellation');
    await checkTimeline({ call, evaluate, until, temporary, firstFile: filename });
    await checkLongTimeline({ call, evaluate, until, temporary });
}

async function checkTimeline({ call, evaluate, until, temporary, firstFile }) {
    const second = await mcapFile([{ topic: '/second', messages: [0, 1, 2].map(i =>
        [5_000_000_000n + BigInt(i) * 100_000_000n, { name: ['motor_joint'], position: [(i + 1) / 5] }]) },
    { topic: '/sensor', encoding: 'binary', messages: [[5_150_000_000n, Uint8Array.of(254, 7)]] }]);
    const filename = path.join(temporary, 'second.mcap');
    await fs.writeFile(filename, new Uint8Array(await second.arrayBuffer()));
    await evaluate('app.liveStatePanel.root.open = true; app.liveStatePanel.get("timeline").click()');
    await until(() => evaluate('!!document.querySelector(".mcap-editor:not([hidden]) .mce-clip")'), 'timeline seeded from imported MCAP');
    const ui = expr => evaluate('(() => {const e = app.liveStatePanel.editor, g = e.get; ' + expr + '})()');
    const set = (name, value) => ui(`g('${name}').value='${value}'; g('${name}').dispatchEvent(new Event('change'));`);
    await set('speed', 2);
    const drag = async (selector, dx, modifiers = 0) => {
        const { x, y } = await ui(`const r=e.root.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}`);
        await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
        await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + dx, y, button: 'left', buttons: 1, modifiers });
        const guide = await ui('return !g("guide").hidden');
        await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + dx, y, button: 'left', clickCount: 1, modifiers });
        assert.equal(await ui('return g("guide").hidden'), true);
        return guide;
    };
    await drag('.mce-clip [data-edge=out]', -40);
    assert.ok(await ui('return e.clip.out < e.clip.track.last'));
    await ui('g("undo").click()');
    await drag('.mce-clip', 40);
    assert.ok(await ui('return e.clip.start > 0'));
    await ui('g("undo").click()');
    await set('time', .05);
    await ui('g("split").click()');
    assert.equal(await ui('return e.timeline.clips.length'), 2);
    await set('start', .1);
    await ui('g("remove").click(); g("undo").click(); g("redo").click(); g("undo").click()');
    assert.equal(await ui('return e.timeline.clips.length'), 2);
    await set('time', .175);
    assert.equal(await evaluate('app.currentModel.threeObject.joints.motor_joint.angle'), Math.PI / 4);

    const { root } = await call('DOM.getDocument');
    const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector: '.mcap-editor [data-picker]' });
    await call('DOM.setFileInputFiles', { nodeId, files: [filename] });
    await until(() => ui('return !e.operation && g("source").options.length === 2'), 'second file in source library');
    await ui('g("add").click()');
    await until(() => ui('return !e.operation && e.timeline.clips.length === 3'), 'second joint track');
    await set('in', .1); await set('start', .2); await set('speed', 2);
    await ui('g("map").click()');
    await until(() => evaluate('!!document.querySelector(".mcap-mapping .mcap-topic")'), 'editor topic rules');
    await evaluate('document.querySelector(".mcap-mapping [data-next]").click()');
    await until(() => evaluate('!!document.querySelector(".mcap-joint select")'), 'editor joint mapping');
    await evaluate('document.querySelector(".mcap-mapping [data-next]").click()');
    await ui('g("topic").selectedIndex=1; g("topic").dispatchEvent(new Event("change")); g("add").click()');
    await until(() => ui('return !e.operation && e.timeline.clips.length === 4'), 'binary sensor clip');
    assert.equal(await ui('return g("map").disabled'), true);
    await set('time', .225);
    const px = await ui('return g("lanes").clientWidth / e.timeline.duration');
    const trackId = await ui('return e.timeline.clips[2].id');
    const trackButton = '.mce-clip[data-clip-id="' + trackId + '"]';
    const dx = -25_000_000 * px + 3;
    assert.equal(await drag(trackButton, dx), true);
    assert.equal(await ui('return e.clip.start'), 175_000_000);
    await ui('g("undo").click()');
    assert.equal(await drag(trackButton, dx, 8), false);
    assert.notEqual(await ui('return e.clip.start'), 175_000_000);
    await ui('g("undo").click()');
    assert.equal(await drag(trackButton + ' [data-edge=out]', dx), true);
    assert.equal(await ui('return e.clip.out'), 150_000_000);
    await ui('g("undo").click(); g("snap").click()');
    assert.equal(await drag(trackButton, dx), false);
    await ui('g("undo").click(); g("snap").click()');
    await set('time', .2);
    assert.equal(await evaluate('app.currentModel.threeObject.joints.motor_joint.angle'), .4);
    await ui('g("play").click()');
    await until(() => ui('return !e.playing && e.time === 250000000'), 'composed URDF preview');
    assert.equal(await evaluate('app.currentModel.threeObject.joints.motor_joint.angle'), .6);

    await call('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: temporary });
    await ui('g("export").click()');
    const downloaded = path.join(temporary, 'timeline.mcap');
    await until(() => fs.stat(downloaded).then(() => true, () => false), 'edited MCAP download');
    const output = new Blob([await fs.readFile(downloaded)]);
    assert.deepEqual(Object.fromEntries((await inspectMcap(output)).map(c => [c.topic, c.count])), { '/encoders': 2, '/second': 2, '/sensor': 1 });
    const times = [];
    await scanMcap(output, r => { if (r.type === 'Message') times.push(Number(r.logTime - 1_000_000_000n)); });
    assert.deepEqual(times, [0, 150000000, 175000000, 200000000, 250000000]);
    await call('Page.setDownloadBehavior', { behavior: 'default' });
    await ui('g("done").click()');
    assert.equal(await evaluate('app.poseController.liveLocked'), false);
    assert.equal(await evaluate('app.currentModel.threeObject.joints.motor_joint.angle'), Math.PI / 4);
    await evaluate('app.liveStatePanel.get("timeline").click()');
    await until(() => ui('return e.visible'), 'resume timeline');
    assert.equal(await ui('return e.timeline.clips.length'), 4);
    await ui('g("done").click(); app.liveStatePanel.root.open = false');
    const broken = path.join(temporary, 'broken.mcap');
    await fs.writeFile(broken, 'invalid capture');
    const data = { items: [], files: [firstFile, broken, filename], dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'drop']) {
        await call('Input.dispatchDragEvent', { type, x: 600, y: 280, data });
    }
    await until(() => ui('return e.visible && !e.operation && e.sources.length === 4'), 'multi-file drop adds both valid recordings');
    assert.deepEqual(await ui('return e.timeline.clips.slice(4).map(c=>[c.source.file.name,c.track.channel.topic,c.track.motion.size])'),
        [[path.basename(firstFile), '/encoders', 1], ['second.mcap', '/second', 1], ['second.mcap', '/sensor', 0]]);
    assert.match(await ui('return g("feedback").textContent'), /2 recordings added · 3 clips.*broken.mcap/);
    await ui('g("undo").click()');
    assert.equal(await ui('return e.timeline.clips.length'), 4);
    await ui('g("done").click(); app.liveStatePanel.root.open = false');
    console.log('PASS: native multi-file drop imports every populated topic, reports a bad file, and supports one-step undo; clip moves and trims snap with a guide and Shift bypass');
    console.log('PASS: timeline cuts, speed, undo, multi-file topic mapping, scrubbing, URDF playback and MCAP download');
}

async function checkLongTimeline({ call, evaluate, until, temporary }) {
    const hour = 3_600_000_000_000n;
    const track = (topic, times) => ({ topic, messages: times.map((t, i) => [t, { name: ['motor_joint'], position: [i / 10] }]) });
    const target = Number(hour + 123456789n);
    const file = await mcapFile([
        track('/long', [0n, hour, hour + 123456789n, hour + 124700000n, 2n * hour]),
        track('/short', [hour + 113000000n, hour + 117000000n]),
    ]);
    const filename = path.join(temporary, 'two-hours.mcap');
    await fs.writeFile(filename, new Uint8Array(await file.arrayBuffer()));
    await evaluate('app.liveStatePanel.root.open=true; app.liveStatePanel.get("timeline").click()');
    const ui = expr => evaluate('(() => {const e=app.liveStatePanel.editor, g=e.get; ' + expr + '})()');
    await until(() => ui('return e.visible'), 'open timeline for zoom test');
    for (const type of ['dragEnter', 'dragOver', 'drop']) {
        await call('Input.dispatchDragEvent', { type, x: 600, y: 280, data: { items: [], files: [filename], dragOperationsMask: 1 } });
    }
    await until(() => ui('return !e.operation && e.timeline.duration===7200e9'), 'two-hour timeline');
    await ui('e.root.querySelector(".mce-clip[title*=\'/long\']").click(); g("time").value=3600.12;g("time").dispatchEvent(new Event("change"));');
    await ui('for(let i=0;i<16;i++) g("inward").click()');
    assert.ok(await ui('return e.view.span<120000000 && e.view.start>3599e9'));
    const at = time => ui(`const r=g("seek").getBoundingClientRect();return {x:r.x+r.width*e.view.fraction(${time}),y:r.y+r.height/2}`);
    const point = await at(target);
    const click = async (x, y) => {
        await call('Input.dispatchMouseEvent', {type:'mousePressed', x, y, button:'left', clickCount:1});
        await call('Input.dispatchMouseEvent', {type:'mouseReleased', x, y, button:'left', clickCount:1});
    };
    await click(point.x + 2, point.y);
    assert.equal(await ui('return e.time'), target);
    await ui('g("next").click()');
    assert.equal(await ui('return e.time'), Number(hour + 124700000n));
    await ui('g("prev").click()');
    assert.equal(await ui('return e.time'), target);
    const drag = await ui(`const b=e.root.querySelector(".mce-clip[title*='/short']"); b.scrollIntoView({block:"nearest"}); const r=b.getBoundingClientRect();
        return {x:r.x+r.width/2,y:r.y+r.height/2,dx:(${target}-(3600e9+113e6))*g("lanes").clientWidth/e.view.span+2}`);
    await call('Input.dispatchMouseEvent', {type:'mousePressed', x:drag.x,y:drag.y, button:'left', clickCount:1});
    await call('Input.dispatchMouseEvent', {type:'mouseMoved', x:drag.x+drag.dx,y:drag.y, button:'left', buttons:1});
    await until(() => ui('return !g("drag-time").hidden'), 'zoomed clip drag preview');
    assert.equal(await ui('return !g("guide").hidden'), true);
    await call('Input.dispatchMouseEvent', {type:'mouseReleased', x:drag.x+drag.dx,y:drag.y, button:'left', clickCount:1});
    assert.equal(await ui('return e.clip.start'), target);
    await ui('g("seek").scrollIntoView({block:"nearest"})');
    const wheel = await at(target);
    const originalSpan = await ui('return e.view.span');
    await call('Input.dispatchMouseEvent', {type:'mouseWheel', x:wheel.x,y:wheel.y, deltaY:-100,deltaX:0,modifiers:2});
    await until(() => ui('return e.view.span<' + originalSpan), 'pointer anchored zoom');
    assert.ok(Math.abs((await at(target)).x - wheel.x) < 1);
    await ui('g("pan").value=100e9;g("pan").dispatchEvent(new Event("input"))');
    assert.equal(await ui('return e.view.start===100e9 && g("head").hidden'), true);
    await ui('g("fit").click()');
    assert.deepEqual(await ui('return [e.view.start,e.view.span,e.time,e.clip.start,e.clip.speed]'), [0,7200e9,target,target,1]);
    await ui('g("done").click(); app.liveStatePanel.root.open=false');
    console.log('PASS: two-hour MCAP zoom, sample-accurate ruler seeking and stepping, clip placement, pointer zoom, pan and fit');
}
