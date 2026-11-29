// Keep the visible window in integer project nanoseconds, independent of clip edits.
export class McapTimeRuler {
    start = 0;
    span = 1;
    duration = 0;
    fit = true;

    resize(duration) {
        this.duration = duration;
        if (this.fit || this.span >= duration) this.fitAll();
        else this.pan(this.start);
    }

    fitAll() {
        this.fit = true;
        this.span = Math.max(1, this.duration);
        this.start = 0;
    }

    pan(start) {
        this.start = Math.max(0, Math.min(Math.round(start), this.duration - this.span));
    }

    zoom(factor, anchor) {
        const ratio = (anchor - this.start) / this.span;
        const next = Math.max(1, Math.round(this.span * factor));
        if (next >= this.duration) return this.fitAll();
        this.fit = false;
        this.span = next;
        this.pan(anchor - ratio * next);
    }

    fraction(time) { return (time - this.start) / this.span; }
    timeAt(fraction) { return this.start + Math.round(this.span * Math.max(0, Math.min(1, fraction))); }

    tickStep(width) {
        const minimum = Math.max(1, this.span * 92 / Math.max(1, width));
        if (minimum >= 10e9 && minimum <= 86400e9) {
            const seconds = [10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 21600, 43200, 86400];
            return seconds.find(step => step * 1e9 >= minimum) * 1e9;
        }
        const power = 10 ** Math.floor(Math.log10(minimum));
        return [1, 2, 5, 10].find(n => n * power >= minimum) * power;
    }
}

export function rulerLabel(time, step) {
    const totalSeconds = Math.floor(time / 1e9);
    const minutes = Math.floor(totalSeconds / 60);
    const digits = Math.min(9, Math.max(0, 9 - Math.floor(Math.log10(step))));
    const fraction = digits ? '.' + String(time % 1e9).padStart(9, '0').slice(0, digits) : '';
    return minutes + ':' + String(totalSeconds % 60).padStart(2, '0') + fraction;
}
