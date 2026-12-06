import { formatInteger } from './math.js';

const SVG = 'http://www.w3.org/2000/svg';
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** Exact world positions and bounded, relative pixel coordinates are separate. */
export class NumberLine {
  constructor(viewport, stones, frog) {
    this.viewport = viewport;
    this.stones = stones;
    this.frog = frog;
    this.pose = frog.querySelector('.frog-pose');
    this.nodes = new Map();
    this.trails = [];
    this.guide = viewport.querySelector('#jump-guide');
    this.trailLayer = viewport.querySelector('#jump-trails');
    this.facing = 1;
    this.observer = new ResizeObserver(() => this.render());
    this.observer.observe(viewport);
    this.place(0n);
  }

  get spacing() { return parseFloat(getComputedStyle(this.viewport).getPropertyValue('--stone-gap')); }
  get safeHalfWidth() {
    const stoneWidth = parseFloat(getComputedStyle(this.viewport).getPropertyValue('--stone-width'));
    const margin = Math.max(this.frog.clientWidth / 2 + 12, stoneWidth / 2 + 8);
    return Math.max(.45, (this.viewport.clientWidth / 2 - margin) / this.spacing);
  }

  clearTrails() {
    this.trails = [];
    this.trailLayer.replaceChildren();
    this.guide.setAttribute('hidden', '');
  }

  /** Every lesson starts on its first integer at the center of the viewport. */
  begin(calculation, options) {
    this.place(calculation.a, options);
    this.startPosition = calculation.a;
    this.fixedCamera = calculation.numberOfSteps <= 12n && calculation.numberOfSteps <= BigInt(Math.floor(this.safeHalfWidth));
    this.viewport.dataset.camera = this.fixedCamera ? 'fixed' : 'follow';
    this.render();
  }

  render() {
    const spacing = this.spacing;
    const half = this.viewport.clientWidth / (2 * spacing);
    const left = Math.floor(this.cameraOffset - half) - 2;
    const right = Math.ceil(this.cameraOffset + half) + 2;
    const visible = new Set();
    for (let offset = left; offset <= right; offset++) {
      const value = this.origin + BigInt(offset);
      const key = value.toString();
      visible.add(key);
      let stone = this.nodes.get(key);
      if (!stone) {
        stone = document.createElement('div');
        stone.className = 'stone';
        stone.dataset.value = key;
        const image = document.createElement('img');
        image.src = new URL('../stone.png', import.meta.url).href;
        image.alt = '';
        image.width = 208;
        image.height = 208;
        image.draggable = false;
        const label = document.createElement('span');
        label.className = 'stone-label';
        label.textContent = formatInteger(value);
        label.title = value.toString();
        const artwork = document.createElement('div');
        artwork.className = 'stone-artwork';
        artwork.append(image);
        const marker = document.createElement('span');
        marker.className = 'stone-marker';
        marker.textContent = '출발';
        stone.append(artwork, label, marker);
        this.stones.append(stone);
        this.nodes.set(key, stone);
      }
      stone.style.transform = `translateX(${(offset - this.cameraOffset) * spacing}px)`;
      stone.classList.toggle('is-zero', value === 0n);
      stone.classList.toggle('is-final', value === this.finalPosition);
      stone.classList.toggle('is-start', value === this.startPosition);
      stone.classList.toggle('is-next', value === this.nextPosition);
    }
    for (const [key, stone] of this.nodes) {
      if (!visible.has(key)) { stone.remove(); this.nodes.delete(key); }
    }
    const jumpHeight = parseFloat(getComputedStyle(this.viewport).getPropertyValue('--jump-height'));
    this.frog.style.transform = `translate(${(this.frogOffset - this.cameraOffset) * spacing}px, ${-this.arc * jumpHeight}px)`;
    if (!this.guide.hasAttribute('hidden')) this.positionArc(this.guide, this.jumpFrom, this.nextPosition);
    for (const trail of this.trails) this.positionArc(trail.node, trail.from, trail.to);
  }

  positionArc(node, from, to) {
    const relative = from - this.origin;
    const radius = BigInt(Math.ceil(this.viewport.clientWidth / this.spacing) + 3);
    const nearby = relative >= -radius && relative <= radius;
    node.style.display = nearby ? '' : 'none';
    if (!nearby) return;
    const direction = to > from ? 1 : -1;
    node.style.transform = `translateX(${(Number(relative) - this.cameraOffset) * this.spacing}px)`;
    node.querySelector('g').setAttribute('transform', direction === 1 ? '' : 'scale(-1 1)');
    const label = node.querySelector('text');
    if (label) {
      // The arc stretches with stone spacing, but its number keeps a normal
      // 16px type size instead of becoming squeezed on narrow screens.
      const height = parseFloat(getComputedStyle(node).height);
      label.setAttribute('x', '0');
      label.setAttribute('y', '0');
      label.setAttribute('transform', `translate(${direction * 120} 8) scale(${240 / this.spacing} ${90 / height})`);
    }
  }

  describe() {
    this.viewport.setAttribute('aria-label', `개구리가 ${formatInteger(this.position)}에서 ${this.facing === 1 ? '오른쪽' : '왼쪽'}을 보고 있습니다.${this.finalPosition !== null ? ' 도착한 돌입니다.' : ''}`);
  }

  place(position, { hidden = false } = {}) {
    this.position = position;
    this.origin = position;
    this.cameraOffset = 0;
    this.frogOffset = 0;
    this.arc = 0;
    this.finalPosition = null;
    this.startPosition = null;
    this.nextPosition = null;
    this.fixedCamera = false;
    this.viewport.dataset.camera = 'fixed';
    this.clearTrails();
    this.pose.style.transform = '';
    this.frog.style.opacity = hidden ? '0' : '1';
    this.frog.dataset.position = position.toString();
    this.render();
    this.describe();
  }

  face(direction, { immediate = false } = {}) {
    const body = this.frog.querySelector('.frog-body');
    if (immediate) body.style.transition = 'none';
    this.facing = direction;
    this.frog.dataset.facing = direction === 1 ? 'right' : 'left';
    this.frog.querySelector('.frog-caption').textContent = direction === 1 ? '오른쪽 보기 →' : '← 왼쪽 보기';
    if (immediate) {
      // Commit the reset with transitions disabled before restoring the
      // animated turn used by the addition/subtraction explanation.
      getComputedStyle(body).transform;
      body.style.removeProperty('transition');
    }
    this.describe();
  }

  fade(opacity) { this.frog.style.opacity = String(opacity); }

  prepareJump(from, to, skipped, reducedMotion) {
    // Rebase around the current stone without changing any screen position.
    this.cameraOffset += Number(this.origin - from);
    this.origin = from;
    this.frogOffset = 0;
    this.jumpFrom = from;
    this.nextPosition = to;
    this.skipped = skipped;
    this.guide.toggleAttribute('hidden', skipped);
    this.cameraStart = this.cameraOffset;
    const direction = to > from ? 1 : -1;
    const half = this.safeHalfWidth;
    this.cameraEnd = this.fixedCamera ? this.cameraStart : clamp(this.cameraStart, direction - half, direction + half);
    this.pose.style.transform = skipped || reducedMotion ? '' : 'scale(1.05, .88)';
    this.render();
  }

  jump({ from, to, progress, arc, skipped, reducedMotion }) {
    const direction = to > from ? 1 : -1;
    if (skipped) {
      this.origin = progress < .5 ? from : to;
      this.cameraOffset = 0;
      this.frogOffset = direction * (progress < .5 ? progress : progress - 1) * .8;
      this.frog.style.opacity = reducedMotion ? '1' : String(Math.abs(progress * 2 - 1));
    } else {
      this.frogOffset = direction * progress;
      // Follow only when needed to keep the frog in view from its centered start.
      this.cameraOffset = this.cameraStart + (this.cameraEnd - this.cameraStart) * progress;
      this.pose.style.transform = reducedMotion ? '' : `scale(${1.05 - arc * .05}, ${.88 + arc * .16})`;
    }
    this.arc = arc;
    this.render();
  }

  land(position, completed) {
    if (!this.skipped && this.nextPosition !== null) {
      const node = this.guide.cloneNode(true);
      node.removeAttribute('id');
      node.classList.add('jump-trail');
      node.removeAttribute('hidden');
      const count = completed.toString();
      node.dataset.step = count;
      const label = document.createElementNS(SVG, 'text');
      label.setAttribute('y', '8');
      label.setAttribute('text-anchor', 'middle');
      // Keep every step numbered, including after a fast-forward. Extremely
      // long counts retain their exact value in the tooltip and progress text.
      label.textContent = count.length <= 9 ? count : `${count.slice(0, 3)}…${count.slice(-3)}`;
      const title = document.createElementNS(SVG, 'title');
      title.textContent = `${count}칸 이동`;
      label.append(title);
      node.append(label);
      this.trailLayer.append(node);
      this.trails.push({ node, from: this.jumpFrom, to: position });
    }
    this.position = position;
    this.frogOffset = Number(position - this.origin);
    this.arc = 0;
    this.pose.style.transform = '';
    this.frog.style.opacity = '1';
    this.nextPosition = null;
    this.guide.setAttribute('hidden', '');
    this.frog.dataset.position = position.toString();
    this.render();
    this.describe();
  }

  finish(position) {
    this.finalPosition = position;
    this.render();
    this.describe();
  }
}
