import { mountRaceSprites } from './race-track-sprites.js';

const playbackMs = 22000;
const releaseDelayMs = 180;
const gateSwingMs = 450;
const cameras = ['auto', 'side', 'front', 'finish'];

function progress(runner, time) {
  const t = Math.max(0, Math.min(1, time / runner.finishMs));
  return t + Math.sin(Math.PI * t) * runner.pace + Math.sin(2 * Math.PI * t) * runner.surge;
}

export class RaceTrack {
  constructor(canvas, onOrder) {
    this.canvas = canvas;
    this.onOrder = onOrder;
    this.horses = [];
    this.camera = 'auto';
    this.time = 0;
    this.playback = 0;
    this.resizeObserver = new ResizeObserver(() => {
      this.view?.resize();
      this.draw();
    });
    this.resizeObserver.observe(canvas.parentElement);
    this.ready = this.openView();
  }

  async openView(canvasOnly = false) {
    try {
      const view = await mountRaceSprites(this.canvas, canvasOnly);
      this.view = view;
      this.canvas.dataset.renderer = 'pixi-' + view.backend;
      this.canvas.addEventListener('webglcontextlost', event => {
        event.preventDefault();
        this.ready = this.reopenCanvas();
      }, { once: true });
      this.draw();
    } catch (error) {
      if (!canvasOnly) {
        await this.reopenCanvas();
        return;
      }
      this.canvas.dataset.renderer = 'unavailable';
      console.warn('No se pudo iniciar la pista animada.', error);
    }
  }

  async reopenCanvas() {
    this.view?.destroy();
    this.view = null;
    const replacement = this.canvas.cloneNode(false);
    replacement.removeAttribute('style');
    delete replacement.dataset.renderer;
    this.canvas.replaceWith(replacement);
    this.canvas = replacement;
    await this.openView(true);
  }

  setCard(card) {
    this.stop();
    this.horses = card.horses;
    this.result = null;
    this.photo = null;
    this.gateOpening = null;
    this.time = 0;
    this.draw();
  }

  choose(id) {
    this.selected = id;
    this.draw();
  }

  prepareStart() {
    this.gateOpening = 0;
    this.time = 0;
    this.draw();
    return this.ready;
  }

  setCamera(mode) {
    this.camera = cameras.includes(mode) ? mode : 'auto';
    this.draw();
  }

  async play(result, { reduced = false, onProgress } = {}) {
    this.stop();
    const request = this.playback;
    this.result = result;
    this.horses = result.card.horses;
    this.selected = result.selected;
    this.runners = new Map(result.runners.map(runner => [runner.id, runner]));
    this.ranks = new Map(result.order.map((id, rank) => [id, rank]));
    this.firstCrossing = this.runners.get(result.order[0]).finishMs;
    this.duration = this.runners.get(result.order.at(-1)).finishMs;
    this.photo = null;
    this.time = 0;
    const delay = !reduced && this.gateOpening === 0 ? releaseDelayMs : 0;
    if (!delay) this.gateOpening = null;
    await this.ready;
    if (request !== this.playback) return;
    if (reduced) {
      this.time = this.duration;
      this.draw();
      onProgress?.(1);
      return;
    }
    const start = performance.now();
    return new Promise(resolve => {
      this.resolve = resolve;
      const tick = now => {
        const wallTime = now - start;
        const elapsed = Math.min(1, Math.max(0, wallTime - delay) / playbackMs);
        if (delay) this.gateOpening = Math.min(1, wallTime / gateSwingMs);
        this.time = this.duration * elapsed;
        this.draw();
        onProgress?.(elapsed);
        if (elapsed < 1 && request === this.playback) this.frame = requestAnimationFrame(tick);
        else this.stop();
      };
      this.frame = requestAnimationFrame(tick);
    });
  }

  stop() {
    this.playback++;
    cancelAnimationFrame(this.frame);
    this.resolve?.();
    this.resolve = null;
  }

  finish() {
    this.stop();
    this.photo = null;
    this.gateOpening = null;
    if (this.result) this.time = this.duration;
    this.draw();
  }

  photoFrame(time, id) {
    this.photo = { id };
    this.time = time;
    this.draw();
  }

  draw() {
    const phase = this.result ? this.time / this.duration : 0;
    let shot = this.camera;
    if (this.photo) shot = 'photo';
    else if (this.gateOpening != null && phase < .045) shot = 'start';
    else if (shot === 'auto') {
      if (phase < .16) shot = 'start';
      else if (phase < .43) shot = 'side';
      else if (phase < .62) shot = 'front';
      else if (phase < .86) shot = 'side';
      else shot = 'finish';
    }
    const entries = this.horses.map((horse, lane) => {
      const runner = this.result && this.runners.get(horse.id);
      const p = runner ? progress(runner, this.time) : 0;
      const finishMs = runner?.finishMs ?? 0;
      const arrived = runner && this.time >= finishMs;
      const after = arrived ? (this.time - finishMs) * 160 / this.duration : 0;
      return { horse, lane, p, finishMs, arrived, distance: p * 160 + after };
    });
    const ranking = [...entries].sort((a, b) => (
      a.arrived && b.arrived ? this.ranks.get(a.horse.id) - this.ranks.get(b.horse.id) : b.p - a.p
    ));
    if (!this.photo) this.onOrder?.(ranking.map(entry => entry.horse.id));
    this.canvas.dataset.shot = shot;
    if (shot === 'start' && this.gateOpening != null && phase < .12) {
      this.canvas.dataset.gates = this.gateOpening === 0 ? 'closed' : this.gateOpening < 1 ? 'opening' : 'open';
    } else delete this.canvas.dataset.gates;
    this.canvas.dataset.horses = String(entries.length);
    this.view?.draw({
      entries, shot, phase, time: this.time, firstCrossing: this.firstCrossing, gateOpening: this.gateOpening,
      leader: ranking[0]?.distance ?? 0, selected: this.photo ? this.photo.id : this.selected,
    });
  }
}
