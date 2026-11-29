import { inspectMcap, isPositionJoint, readMcapTopics } from './McapRecording.js';
import { McapMappingDialog, savedMcapRules } from './McapMappingDialog.js';
import { McapTimeline, NS, adjacentSample, clipEnd, dragClip, exportTimeline, setTimelineMapping, timelineSource } from './McapTimeline.js';
import { McapTimeRuler, rulerLabel } from './McapTimeRuler.js';
import './mcap-editor.css';

const seconds = ns => String(ns / NS);
const clock = ns => {
    const ms = Math.floor(ns / 1e6);
    return Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0') + '.' + String(ms % 1000).padStart(3, '0');
};
const hues = [205, 157, 277, 34, 185, 331];

export class McapEditor {
    constructor(panel) {
        this.panel = panel;
        this.app = panel.app;
        this.timeline = new McapTimeline();
        this.sources = [];
        this.time = 0;
        this.view = new McapTimeRuler();
        this.blocks = new Map();
        const root = document.createElement('section');
        root.className = 'mcap-editor';
        root.hidden = true;
        root.setAttribute('aria-labelledby', 'mcap-editor-title');
        root.innerHTML = `<header><h2 id="mcap-editor-title">MCAP timeline</h2>
            <button data-export class="motion-primary">Export MCAP</button><button data-done>Done</button></header>
          <div class="mce-workspace">
            <aside><div class="mce-source-heading"><h3>Sources</h3><button data-files>Add files…</button></div>
              <input type="file" accept=".mcap" multiple hidden data-picker>
              <p data-library-empty>Choose a recording to see its topics.</p>
              <div data-library hidden><label>Recording<select data-source></select></label>
                <label>Topic<select data-topic></select></label>
                <small data-topic-info></small><button data-add>Add clip</button>
                <button data-map>Map joints…</button></div>
            </aside>
            <div class="mce-arrangement"><div class="mce-transport">
              <button data-play aria-label="Play timeline">▶ Play</button>
              <label class="mce-playhead">Playhead (s)<input data-time type="number" min="0" step="any"></label><span data-length></span>
              <div class="mce-history"><label class="mce-snap" title="Snap to the playhead and clip edges. Hold Shift to drag freely.">
                <input type="checkbox" data-snap checked>Snap</label><button data-undo>Undo</button><button data-redo>Redo</button></div></div>
              <div class="mce-navigation">
                <div role="group" aria-label="Sample navigation"><span>Sample</span>
                  <button data-prev aria-label="Previous recorded sample" title="Previous recorded sample">‹</button>
                  <button data-next aria-label="Next recorded sample" title="Next recorded sample">›</button></div>
                <label class="mce-pan">Pan<input data-pan type="range" min="0" step="any" value="0" aria-label="Visible timeline start"></label>
                <div role="group" aria-label="Timeline zoom"><span>Zoom</span>
                  <button data-outward aria-label="Zoom out" title="Zoom out">−</button>
                  <button data-inward aria-label="Zoom in" title="Zoom in">+</button>
                  <button data-fit title="Fit the whole timeline">Fit</button></div></div>
              <div class="mce-scroll"><div class="mce-scale" data-scale>
                <div class="mce-ruler" data-seek role="slider" aria-label="Timeline playhead" aria-valuemin="0" tabindex="0"
                  title="Drag to seek · Ctrl/⌘ + wheel to zoom · Shift + wheel to pan · Arrow keys step samples">
                  <div class="mce-ticks" data-ticks></div><canvas data-marks height="6" aria-hidden="true"></canvas></div>
                <div data-lanes></div><div class="mce-head" data-head></div><div class="mce-guide" data-guide hidden aria-hidden="true"></div><output class="mce-drag-time" data-drag-time hidden></output></div>
                <p data-empty>Add a topic as a clip to start editing.</p></div>
            </div>
          </div>
          <footer data-inspector hidden><div class="mce-selection"><strong data-clip-name></strong><small data-range></small></div>
            <label>Start (s)<input data-start type="number" min="0" step="any"></label>
            <label>In (s)<input data-in type="number" min="0" step="any"></label>
            <label>Out (s)<input data-out type="number" min="0" step="any"></label>
            <label>Speed (×)<input data-speed type="number" min="0" step="any"></label>
            <div class="mce-cuts"><button data-split>Split at playhead</button><button data-remove>Remove</button></div></footer>
          <p data-feedback role="status"></p>`;
        document.body.append(root);
        this.root = root;
        this.viewportObserver = new ResizeObserver(() => {
            if (!this.visible) return;
            document.body.style.setProperty('--mcap-editor-height', root.offsetHeight + 'px');
            const width = this.get('scale').clientWidth;
            if (width !== this.rulerWidth) this.drawView();
        });
        this.get = name => root.querySelector('[data-' + name + ']');
        const get = this.get;
        get('done').onclick = () => this.close();
        get('files').onclick = () => get('picker').click();
        get('picker').onchange = () => {
            const files = [...get('picker').files];
            get('picker').value = '';
            this.addFiles(files);
        };
        get('source').onchange = () => { this.sourceIndex = get('source').selectedIndex; this.topicIndex = 0; this.render(); };
        get('topic').onchange = () => { this.topicIndex = get('topic').selectedIndex; this.render(); };
        get('add').onclick = () => this.addClip();
        get('map').onclick = () => this.mapJoints();
        get('play').onclick = () => this.togglePlayback();
        for (const [name, factor] of [['inward', 0.5], ['outward', 2]]) {
            get(name).onclick = () => {
                const fraction = this.view.fraction(this.time);
                this.zoom(factor, fraction >= 0 && fraction <= 1 ? this.time : this.view.timeAt(.5));
            };
        }
        get('fit').onclick = () => { this.view.fitAll(); this.drawView(); };
        get('pan').oninput = () => { this.view.pan(get('pan').valueAsNumber); this.drawView(); };
        get('scale').addEventListener('wheel', event => {
            if (!this.timeline.duration || this.operation || this.dragging) return;
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.rulerWidth : 1;
            if (event.ctrlKey || event.metaKey) {
                event.preventDefault();
                this.zoom(Math.exp(Math.max(-2, Math.min(2, event.deltaY * unit * .004))), this.pointerTime(event));
            } else if (!this.view.fit && (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY))) {
                event.preventDefault();
                this.view.pan(this.view.start + (event.deltaX || event.deltaY) * unit * this.view.span / this.rulerWidth);
                this.drawView();
            }
        }, { passive: false });
        const scrub = event => {
            this.seek(this.scrubTime(event));
        };
        get('seek').onpointerdown = event => {
            if (event.button !== 0 || !event.isPrimary || !this.timeline.duration || this.operation) return;
            this.pause();
            get('seek').setPointerCapture(event.pointerId);
            scrub(event);
        };
        get('seek').onpointermove = event => { if (get('seek').hasPointerCapture(event.pointerId)) scrub(event); };
        get('prev').onclick = () => this.stepSample(-1);
        get('next').onclick = () => this.stepSample(1);
        get('seek').onkeydown = event => {
            if (this.operation || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            if (event.key.startsWith('Arrow')) this.stepSample(event.key === 'ArrowLeft' ? -1 : 1);
            else { this.pause(); this.seek(event.key === 'Home' ? 0 : this.timeline.duration, true); }
        };
        get('time').onfocus = () => { this.pause(); this.drawTime(); };
        get('time').onchange = () => {
            const at = get('time').valueAsNumber;
            this.seek(Number.isFinite(at) ? Math.round(at * NS) : this.time, true);
        };
        get('time').onkeydown = event => { if (event.key === 'Enter') get('time').blur(); };
        get('split').onclick = () => this.modify(() => { this.selected = this.timeline.split(this.selected, this.time); });
        get('remove').onclick = () => this.modify(() => this.timeline.remove(this.selected));
        get('undo').onclick = () => this.modify(() => this.timeline.undo());
        get('redo').onclick = () => this.modify(() => this.timeline.redo());
        for (const field of ['start', 'in', 'out', 'speed']) {
            get(field).onchange = () => this.modify(() => {
                const value = get(field).valueAsNumber;
                this.timeline.edit(this.selected, { [field]: field === 'speed' ? value : Math.round(value * NS) });
            });
            get(field).onkeydown = event => { if (event.key === 'Enter') get(field).blur(); };
        }
        get('export').onclick = () => this.run('Writing MCAP…', async signal => {
            const blob = await exportTimeline(this.timeline.clips, signal);
            signal.throwIfAborted();
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = 'timeline.mcap';
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
            return 'Exported timeline.mcap';
        });
        root.onkeydown = event => {
            if (event.key === 'Escape') this.close();
            if (event.target.matches('input, select, button')) return;
            if (event.code === 'Space' && this.timeline.clips.length) { event.preventDefault(); this.togglePlayback(); }
        };
    }

    get source() { return this.sources[this.sourceIndex]; }
    get track() { return this.source?.tracks[this.topicIndex]; }
    get clip() { return this.timeline.clips.find(clip => clip.id === this.selected); }

    open(seed) {
        if (this.visible || this.panel.recordingActive) return;
        if (seed && this.lastSeed !== seed) {
            let source = this.sources.find(item => item.file === seed.file);
            const isNew = !source;
            if (isNew) source = timelineSource(seed.file, seed.channels);
            setTimelineMapping(source, seed.prepared, seed.targets, this.app.currentModel);
            if (isNew) {
                this.sources.push(source);
                for (const track of source.tracks) {
                    if (track.motion.size) this.selected = this.timeline.add(source, track);
                }
            }
            this.sourceIndex = this.sources.indexOf(source);
            this.topicIndex = Math.max(0, source.tracks.findIndex(track => track.motion.size));
            this.lastSeed = seed;
        }
        this.baseline = this.app.poseController.getPose();
        this.applied = {};
        this.panel.disconnect();
        this.panel.needsApply = false;
        this.panel.lock(true);
        if (this.app.animationWorkspace?.visible) this.app.animationWorkspace.close();
        this.panel.root.hidden = true;
        this.visible = true;
        this.root.hidden = false;
        document.body.classList.add('mcap-editor-open');
        this.viewportObserver.observe(this.root);
        this.viewportObserver.observe(this.get('scale'));
        this.get('feedback').textContent = '';
        this.render();
        this.get('files').focus();
    }

    close() {
        if (!this.visible) return;
        this.cancelDrag?.();
        this.operation?.abort();
        this.mappingDialog?.close();
        this.pause();
        this.restorePose();
        this.visible = false;
        this.root.hidden = true;
        this.viewportObserver.disconnect();
        document.body.classList.remove('mcap-editor-open');
        document.body.style.removeProperty('--mcap-editor-height');
        this.panel.lock(false);
        this.panel.root.hidden = false;
        this.panel.root.open = true;
        this.panel.setStatus(this.panel.recording.count ? 'Recording ready' : 'Idle');
        this.panel.get('timeline').focus();
    }

    modelChanged() {
        this.cancelDrag?.();
        this.operation?.abort();
        this.mappingDialog?.close();
        this.pause();
        this.baseline = this.app.poseController.getPose();
        this.applied = {};
        for (const source of this.sources) for (const track of source.tracks) track.motion.clear();
        this.lastSeed = null;
        if (this.visible) this.render();
    }

    async run(label, action) {
        if (this.operation) return;
        this.pause();
        const controller = new AbortController();
        this.operation = controller;
        this.get('feedback').textContent = label;
        this.render();
        try {
            this.work = Promise.resolve().then(() => action(controller.signal));
            const result = await this.work;
            if (!controller.signal.aborted) this.get('feedback').textContent = result || '';
        } catch (error) {
            if (!controller.signal.aborted) this.get('feedback').textContent = error.message;
        } finally {
            this.work = null;
            this.operation = null;
            if (this.visible) this.render();
        }
    }

    async addFiles(files, { addClips = false } = {}) {
        while (this.work) {
            const pending = this.operation;
            await this.work.catch(() => {});
            if (pending.signal.aborted || !this.visible) return;
        }
        await this.run('Reading topics…', async signal => {
            const sources = [], entries = [], issues = [];
            for (const file of files) {
                signal.throwIfAborted();
                this.get('feedback').textContent = 'Reading ' + file.name + '…';
                let source;
                try {
                    source = timelineSource(file, await inspectMcap(file, signal));
                } catch (error) {
                    signal.throwIfAborted();
                    issues.push(file.name + ' · ' + error.message);
                    continue;
                }
                sources.push(source);
                if (addClips) {
                    for (const track of source.tracks) {
                        const warning = await this.autoMapTrack(source, track, signal);
                        if (warning) issues.push(file.name + ' · ' + track.channel.topic + ' · ' + warning);
                        entries.push({ source, track });
                    }
                }
            }
            signal.throwIfAborted();
            if (sources.length) {
                this.sources.push(...sources);
                this.sourceIndex = this.sources.length - 1;
                this.topicIndex = 0;
                if (entries.length) this.selected = this.timeline.addTracks(entries);
            }
            const count = sources.length, clips = entries.length;
            const summary = count + (count === 1 ? ' recording added' : ' recordings added') +
                (clips ? ' · ' + clips + (clips === 1 ? ' clip' : ' clips') : '');
            return [summary, ...issues].join(' · ');
        });
    }

    async autoMapTrack(source, track, signal) {
        const model = this.app.currentModel, { channel } = track;
        if (!model || track.motion.size || channel.error) return;
        const saved = savedMcapRules(model)[channel.key];
        const positions = saved?.positions ?? ['position', 'points.0.positions'].find(field => channel.positions.includes(field));
        const names = saved?.names ?? ['name', 'joint_names'].find(field => channel.names.includes(field));
        if (!(names || saved) || !positions) return;
        try {
            const rule = { names, positions, unit: saved?.unit ?? 'native' };
            const prepared = await readMcapTopics(source.file, source.channels, new Map([[channel.id, rule]]), signal);
            const targets = new Map();
            for (const name of prepared.selected.get(channel.id).names) {
                const target = saved?.targets && Object.hasOwn(saved.targets, name) ? saved.targets[name] : name;
                const joint = model.joints.get(target);
                if (joint && isPositionJoint(joint)) targets.set(name, target);
            }
            if (targets.size) setTimelineMapping(source, prepared, new Map([[channel.id, targets]]), model);
        } catch (error) {
            signal.throwIfAborted();
            return 'Added without joint preview. ' + error.message;
        }
    }

    addClip() {
        const source = this.source, track = this.track;
        this.run('Adding clip…', async signal => {
            const message = await this.autoMapTrack(source, track, signal);
            signal.throwIfAborted();
            this.selected = this.timeline.add(source, track);
            return message;
        });
    }

    mapJoints() {
        const model = this.app.currentModel, source = this.source, channel = this.track.channel;
        this.pause();
        const dialog = new McapMappingDialog(source.file, model, ({ prepared, targets }) => {
            if (model !== this.app.currentModel) throw new Error('Reopen mapping for the loaded model.');
            setTimelineMapping(source, prepared, targets, model);
            this.render();
        }, this.app.fileHandler.currentModelFile?.name, { channels: source.channels, channel });
        this.mappingDialog = dialog;
        dialog.dialog.addEventListener('close', () => { if (this.mappingDialog === dialog) this.mappingDialog = null; }, { once: true });
        dialog.open();
    }

    modify(action) {
        this.pause();
        try { action(); this.get('feedback').textContent = ''; }
        catch (error) { this.get('feedback').textContent = error.message; }
        this.render();
    }

    pause() { this.playing = false; }

    togglePlayback() {
        if (this.playing) this.pause();
        else {
            if (this.time >= this.timeline.duration) this.seek(0);
            this.started = performance.now() - this.time / 1e6;
            this.playing = true;
        }
        this.drawTime();
    }

    update(now) {
        if (!this.playing) return;
        const at = Math.round((now - this.started) * 1e6);
        if (at >= this.timeline.duration) this.pause();
        this.seek(at, true);
    }

    apply(values) {
        if (Object.keys(values).length) this.app.poseController.applyPose(values, { source: 'live', ignoreLimits: true, applyConstraints: false });
    }

    restorePose() {
        const values = Object.create(null);
        for (const name of Object.keys(this.applied)) values[name] = this.baseline[name];
        this.apply(values);
        this.applied = {};
    }

    pointerTime(event) {
        const rect = this.get('scale').getBoundingClientRect();
        return this.view.timeAt((event.clientX - rect.left) / Math.max(1, rect.width));
    }

    scrubTime(event) {
        const time = this.pointerTime(event);
        if (!this.get('snap').checked || event.shiftKey || !this.clip) return time;
        const before = adjacentSample(this.clip, time + 1, -1);
        const after = adjacentSample(this.clip, time - 1, 1);
        const nearest = Math.abs(time - (before ?? -Infinity)) <= Math.abs(time - (after ?? Infinity)) ? before : after;
        return nearest !== null && Math.abs(nearest - time) <= 5 * this.view.span / this.rulerWidth ? nearest : time;
    }

    zoom(factor, anchor) {
        this.view.zoom(factor, anchor);
        this.drawView();
    }

    stepSample(direction) {
        const time = adjacentSample(this.clip, this.time, direction);
        if (time === null) return;
        this.pause();
        this.seek(time, true);
    }

    seek(time, reveal = false) {
        this.time = Math.min(this.timeline.duration, Math.max(0, time));
        const pose = this.timeline.poseAt(this.time);
        const changed = Object.create(null);
        for (const name of Object.keys(this.applied)) if (!Object.hasOwn(pose, name)) changed[name] = this.baseline[name];
        for (const [name, value] of Object.entries(pose)) if (this.applied[name] !== value) changed[name] = value;
        this.apply(changed);
        this.applied = pose;
        if (reveal && (this.view.fraction(this.time) < 0 || this.view.fraction(this.time) > 1)) {
            this.view.pan(this.time - this.view.span * (this.playing ? .1 : .5));
            this.drawView();
        } else this.drawTime();
    }

    drawTime() {
        const get = this.get, duration = this.timeline.duration;
        get('play').textContent = this.playing ? 'Ⅱ Pause' : '▶ Play';
        get('play').setAttribute('aria-label', this.playing ? 'Pause timeline' : 'Play timeline');
        get('time').value = seconds(this.time);
        get('length').textContent = '/ ' + clock(duration);
        get('prev').disabled = Boolean(this.operation) || adjacentSample(this.clip, this.time, -1) === null;
        get('next').disabled = Boolean(this.operation) || adjacentSample(this.clip, this.time, 1) === null;
        get('seek').setAttribute('aria-valuenow', seconds(this.time));
        get('seek').setAttribute('aria-valuemax', seconds(duration));
        get('seek').setAttribute('aria-valuetext', seconds(this.time) + ' seconds');
        const fraction = this.view.fraction(this.time);
        get('head').hidden = fraction < 0 || fraction > 1;
        get('head').style.left = Math.min(100, Math.max(0, 100 * fraction)) + '%';
        const clip = this.clip;
        get('split').disabled = Boolean(this.operation) || !clip || this.time <= clip.start || this.time >= clipEnd(clip);
    }

    render() {
        const get = this.get, source = this.source, track = this.track;
        const clips = this.timeline.clips, duration = this.timeline.duration, busy = Boolean(this.operation);
        get('source').replaceChildren(...this.sources.map(s => new Option(s.file.name)));
        get('source').selectedIndex = this.sourceIndex ?? -1;
        get('topic').replaceChildren(...(source?.tracks || []).map(t => new Option(t.channel.topic)));
        get('topic').selectedIndex = this.topicIndex ?? -1;
        get('library').hidden = !source;
        get('library-empty').hidden = Boolean(source);
        if (track) {
            const c = track.channel;
            const preview = track.motion.size ? track.motion.size + ' joints mapped' : 'No joints mapped';
            get('topic-info').textContent = [c.encoding, c.count.toLocaleString() + ' messages', preview].join(' · ');
            get('map').disabled = busy || !this.app.currentModel?.joints?.size || Boolean(c.error);
            get('map').title = c.error || (!this.app.currentModel ? 'Load a model to map joints' : 'Configure preview for this topic');
        }
        get('files').disabled = get('source').disabled = get('topic').disabled = get('add').disabled = busy;
        get('empty').hidden = Boolean(clips.length);
        get('undo').disabled = busy || !this.timeline.undoStack.length;
        get('redo').disabled = busy || !this.timeline.redoStack.length;
        get('export').disabled = busy || !clips.length;
        get('play').disabled = busy || !duration;
        get('time').disabled = busy || !duration;
        get('seek').setAttribute('aria-disabled', String(busy || !duration));
        this.view.resize(duration);
        if (!this.clip) this.selected = clips.at(-1)?.id;
        this.renderLanes();
        this.drawView();
        const clip = this.clip;
        get('inspector').hidden = !clip;
        if (clip) {
            get('clip-name').textContent = clip.track.channel.topic;
            get('range').textContent = 'Source ' + seconds(clip.track.first) + ' – ' + seconds(clip.track.last) + ' s';
            for (const field of ['start', 'in', 'out', 'speed']) {
                get(field).value = field === 'speed' ? clip.speed : seconds(clip[field]);
                get(field).disabled = busy;
            }
            get('remove').disabled = busy;
        }
        this.seek(this.time);
    }

    renderLanes() {
        this.get('guide').hidden = true;
        const lanes = this.get('lanes');
        lanes.replaceChildren();
        this.blocks.clear();
        const tracks = new Map();
        for (const clip of this.timeline.clips) {
            if (!tracks.has(clip.track)) tracks.set(clip.track, []);
            tracks.get(clip.track).push(clip);
        }
        for (const [track, clips] of tracks) {
            const rows = [];
            for (const clip of clips.slice().sort((a, b) => a.start - b.start)) {
                let row = rows.find(item => item.end <= clip.start);
                if (!row) {
                    const lane = document.createElement('div');
                    lane.className = 'mce-lane';
                    lanes.append(lane);
                    row = { lane };
                    rows.push(row);
                }
                row.end = clipEnd(clip);
                const block = document.createElement('button');
                block.className = 'mce-clip';
                block.dataset.clipId = clip.id;
                block.disabled = Boolean(this.operation);
                block.setAttribute('aria-pressed', String(clip.id === this.selected));
                block.style.setProperty('--clip-hue', hues[this.sources.indexOf(clip.source) % hues.length]);
                block.title = clip.source.file.name + ' · ' + track.channel.topic + ' · ' + clock(clip.start) + ' · ' + clip.speed + '×';
                const topic = document.createElement('strong'), file = document.createElement('small');
                topic.textContent = track.channel.topic;
                file.textContent = clip.source.file.name + (clip.speed === 1 ? '' : ' · ' + clip.speed + '×');
                block.append(topic, file);
                if (clip.track.first < clip.track.last) {
                    for (const edge of ['in', 'out']) {
                        const handle = document.createElement('span');
                        handle.dataset.edge = edge;
                        handle.title = edge === 'in' ? 'Drag to trim the beginning' : 'Drag to trim the end';
                        block.append(handle);
                    }
                }
                block.onclick = event => {
                    this.selected = clip.id;
                    this.pause();
                    if (event.detail) this.seek(Math.min(clipEnd(clip), Math.max(clip.start, this.scrubTime(event))));
                    this.render();
                    this.get('seek').focus({ preventScroll: true });
                };
                block.onpointerdown = event => this.drag(event, clip, block);
                this.blocks.set(clip, block);
                row.lane.append(block);
            }
        }
    }

    drawView() {
        const get = this.get, view = this.view;
        const width = this.rulerWidth = Math.max(1, get('scale').clientWidth);
        const step = view.tickStep(width), end = view.start + view.span;
        const first = Math.ceil(view.start / step) * step;
        const ticks = [];
        for (let time = first; time <= end; time += step) {
            const tick = document.createElement('span');
            tick.style.left = 100 * view.fraction(time) + '%';
            tick.textContent = rulerLabel(time, step);
            ticks.push(tick);
        }
        get('ticks').replaceChildren(...ticks);
        get('lanes').style.backgroundSize = (step / view.span * width) + 'px 100%';
        get('lanes').style.backgroundPositionX = (view.fraction(first) * width) + 'px';
        const pan = get('pan');
        pan.max = Math.max(0, view.duration - view.span);
        pan.value = view.start;
        pan.setAttribute('aria-valuetext', seconds(view.start) + ' seconds');
        pan.disabled = get('fit').disabled = get('outward').disabled = Boolean(this.operation) || view.fit;
        get('inward').disabled = Boolean(this.operation) || view.span <= 1;
        for (const [clip, block] of this.blocks) this.placeBlock(block, clip);
        // At most one mark per two screen pixels, even for very high-rate topics.
        const canvas = get('marks'), ctx = canvas.getContext('2d'), selected = this.clip;
        canvas.width = width;
        if (ctx) {
            ctx.fillStyle = getComputedStyle(canvas).color;
            const stride = Math.max(1, Math.ceil(2 * view.span / width));
            for (let t = adjacentSample(selected, view.start - 1, 1); t !== null && t <= end;
                t = adjacentSample(selected, t + stride - 1, 1)) {
                ctx.fillRect(Math.min(width - 1, Math.round(view.fraction(t) * width)), 0, 1, canvas.height);
            }
        }
        this.drawTime();
    }

    placeBlock(block, clip) {
        const start = this.view.fraction(clip.start), end = this.view.fraction(clipEnd(clip));
        block.hidden = end < 0 || start > 1;
        const left = Math.max(0, Math.min(1, start));
        block.style.left = 100 * left + '%';
        block.style.width = 100 * Math.max(0, Math.min(1, end) - left) + '%';
        const first = block.querySelector('[data-edge=in]'), last = block.querySelector('[data-edge=out]');
        if (first) first.hidden = start < 0;
        if (last) last.hidden = end > 1;
    }

    drag(event, clip, block) {
        if (event.button !== 0 || !event.isPrimary) return;
        this.pause();
        this.drawTime();
        const x = event.clientX, nsPerPixel = this.view.span / Math.max(1, block.parentElement.clientWidth);
        const anchors = new Set([this.time, 0]);
        for (const other of this.timeline.clips) {
            if (other.id === clip.id) continue;
            anchors.add(other.start);
            anchors.add(clipEnd(other));
        }
        const initialStart = this.view.start;
        this.dragging = true;
        block.setPointerCapture(event.pointerId);
        const edge = event.target.dataset.edge, guide = this.get('guide'), hint = this.get('drag-time');
        const rect = this.get('scale').getBoundingClientRect();
        let frame, previousFrame, pointer;
        let moved = false;
        const position = move => {
            const dx = move.clientX - x;
            if (!moved && Math.abs(dx) < 4) return;
            moved = true;
            const snap = this.get('snap').checked && !move.shiftKey;
            return dragClip(clip, edge, dx * nsPerPixel + (this.view.start - initialStart), snap ? anchors : [], 8 * nsPerPixel);
        };
        const preview = move => {
            const result = position(move);
            if (!result) return;
            const edited = { ...clip, ...result.fields };
            this.placeBlock(block, edited);
            hint.hidden = false;
            hint.textContent = (edge === 'out' ? 'End ' : 'Start ') + seconds(edge === 'out' ? clipEnd(edited) : edited.start) + ' s';
            hint.style.left = Math.max(0, Math.min(rect.width - hint.offsetWidth, move.clientX - rect.left + 8)) + 'px';
            hint.style.top = Math.max(0, block.parentElement.offsetTop - hint.offsetHeight) + 'px';
            guide.hidden = result.guide === null;
            if (!guide.hidden) guide.style.left = 100 * this.view.fraction(result.guide) + '%';
        };
        const autoPan = now => {
            frame = null;
            const margin = 24;
            const offset = pointer.clientX - Math.max(rect.left + margin, Math.min(rect.right - margin, pointer.clientX));
            if (!offset || this.view.fit) return;
            const old = this.view.start, elapsed = Math.max(0, Math.min(40, now - previousFrame));
            this.view.pan(old + Math.max(-1, Math.min(1, offset / margin)) * this.view.span * elapsed / 1000);
            previousFrame = now;
            this.drawView();
            preview(pointer);
            if (old !== this.view.start || elapsed === 0) frame = requestAnimationFrame(autoPan);
        };
        block.onpointermove = move => {
            if (move.pointerId !== event.pointerId) return;
            pointer = move;
            preview(move);
            if (moved && !this.view.fit && frame == null && (move.clientX < rect.left + 24 || move.clientX > rect.right - 24)) {
                previousFrame = performance.now();
                frame = requestAnimationFrame(autoPan);
            }
        };
        const finish = () => {
            cancelAnimationFrame(frame);
            this.dragging = false;
            guide.hidden = hint.hidden = true;
            this.cancelDrag = null;
            block.onpointermove = block.onpointerup = block.onpointercancel = block.onlostpointercapture = null;
        };
        this.cancelDrag = block.onpointercancel = block.onlostpointercapture = () => { finish(); this.render(); };
        block.onpointerup = up => {
            if (up.pointerId !== event.pointerId) return;
            const result = position(up);
            finish();
            if (!result) return;
            block.onclick = null;
            this.selected = clip.id;
            this.modify(() => {
                if (Object.entries(result.fields).some(([key, value]) => clip[key] !== value)) {
                    this.timeline.edit(clip.id, result.fields);
                }
            });
        };
    }
}
