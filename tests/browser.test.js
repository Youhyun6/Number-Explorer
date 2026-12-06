import { cases, runMathTests } from './math.test.js';

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate, timeout = 12000) {
  const start = performance.now();
  while (!predicate()) {
    if (performance.now() - start > timeout) throw new Error('Timed out waiting for the activity');
    await wait(20);
  }
}

export async function runBrowserTests() {
  const passed = await runMathTests();
  const first = document.querySelector('#first-number');
  const second = document.querySelector('#second-number');
  const form = document.querySelector('#calculator');
  const frog = document.querySelector('#frog');
  const result = document.querySelector('#result');
  const reset = document.querySelector('#reset');
  const choose = (a, operation, b) => {
    first.value = a;
    second.value = b;
    document.querySelector(`input[name="operation"][value="${operation}"]`).checked = true;
  };

  assert(frog.dataset.position === '0' && frog.dataset.facing === 'right', 'Initial frog must stand on zero facing right');
  const zero = document.querySelector('.stone[data-value="0"]').getBoundingClientRect();
  assert(Math.abs(zero.x + zero.width / 2 - innerWidth / 2) < 1, 'Zero must be centered in the viewport');
  assert(document.documentElement.lang === 'ko', 'The activity must use Korean');
  assert(!/[A-Za-z]{3,}/.test(document.body.innerText), 'Visible activity copy must be in Korean');
  const choices = [...document.querySelectorAll('.operation-choice')];
  const visibleChoices = () => choices.filter(choice => choice.getBoundingClientRect().width > 0);
  assert(visibleChoices().length === 2, 'Both operations must be available initially');
  document.querySelector('input[name="operation"][value="-"]').click();
  assert(visibleChoices().length === 1 && visibleChoices()[0].querySelector('input').value === '-', 'Selecting subtraction must leave only the selected symbol');
  document.querySelector('#change-operation').click();
  assert(visibleChoices().length === 2, 'Change operation must reopen both choices');
  document.querySelector('input[name="operation"][value="+"]').click();
  assert(visibleChoices().length === 1, 'Selecting addition must also collapse the choices');
  reset.click();
  passed.push('Centered zero, Korean interface, and selectable single operation');
  assert(document.querySelectorAll('.stone').length < 30, 'Initial stone count must be bounded');
  for (const [a, operation, b, expected] of cases) {
    choose(a, operation, b);
    form.requestSubmit();
    const startStone = document.querySelector('.stone.is-start').getBoundingClientRect();
    const startFrog = frog.getBoundingClientRect();
    assert(Math.abs(startStone.x + startStone.width / 2 - innerWidth / 2) < 1, 'Every calculation must center its starting stone');
    assert(Math.abs(startFrog.x + startFrog.width / 2 - innerWidth / 2) < 1, 'Every calculation must start the frog at the viewport center');
    assert(first.disabled && second.disabled && document.querySelector('#calculate').disabled, 'Calculation controls must be locked');
    assert(!reset.disabled, 'Reset must be available during animation');
    assert(result.textContent === '?', 'Result must remain hidden until animation finishes');
    await until(() => document.body.dataset.animating === 'false');
    assert(result.textContent.replace('−', '-') === expected, `UI result is incorrect for ${a} ${operation} ${b}`);
    assert(frog.dataset.position === expected, 'Rendered frog must land on result');
    assert(frog.dataset.facing === (operation === '+' ? 'right' : 'left'), 'Final facing must depend only on the operation');
    assert(document.querySelector('.stone.is-final')?.dataset.value === expected, 'Final stone must be highlighted');
    assert(!first.disabled, 'Inputs must unlock after the run');
    assert(document.querySelectorAll('.stone').length < 30, 'Stone DOM must stay bounded across repeated calculations');
  }
  assert(!document.querySelector('#skip-summary').hidden && document.querySelector('#skip-summary').textContent.includes('192'), 'Large jumps must state the exact skipped distance');
  passed.push('All nine required cases through the real UI');

  choose('9007199254740993', '-', '-200');
  form.requestSubmit();
  await until(() => document.body.dataset.animating === 'false');
  assert(result.textContent === '9007199254741193', 'Browser must preserve unsafe integer precision');
  assert(document.querySelector('.stone.is-final').dataset.value === '9007199254741193', 'Exact large final stone must exist');
  passed.push('Exact large inputs and virtualized rendering in the browser');

  for (const invalid of ['', '1.2', '1e6', '--2']) {
    choose(invalid, '+', '2');
    form.requestSubmit();
    assert(first.getAttribute('aria-invalid') === 'true', 'Invalid values must be identified');
    assert(document.querySelector('#first-error').textContent.length > 0, 'Errors must explain how to correct input');
    assert(document.activeElement === first, 'Focus must move to the invalid field');
    assert(!first.disabled && result.textContent === '?', 'Invalid calculations must not animate or show a stale result');
  }
  choose('3', '+', 'invalid');
  form.requestSubmit();
  assert(second.getAttribute('aria-invalid') === 'true' && document.activeElement === second, 'The second input must be validated independently');
  passed.push('Invalid inputs, error messages, and focus management');

  choose('150', '-', '-200');
  form.requestSubmit();
  reset.click();
  choose('3', '+', '-2');
  form.requestSubmit();
  await until(() => document.body.dataset.animating === 'false');
  assert(result.textContent === '1', 'Cancelled animation must not overwrite a new run');
  first.value = '4';
  first.dispatchEvent(new Event('input', { bubbles: true }));
  assert(result.textContent === '?' && !document.querySelector('.stone.is-final'), 'Editing a number must clear stale results');
  reset.click();
  assert(frog.dataset.position === '0' && frog.dataset.facing === 'right' && result.textContent === '?', 'Reset must restore initial state');
  passed.push('Reset, immediate restart, and stale-result clearing');

  document.querySelector('[data-example="3,-,-2"]').click();
  await until(() => document.body.dataset.animating === 'false');
  assert(result.textContent === '5' && frog.dataset.facing === 'left', 'Example buttons must run the correct calculation');
  assert(document.querySelectorAll('.jump-trail').length === 2, 'Each completed hop must leave a visible path');
  assert([...document.querySelectorAll('.jump-trail')].every(path => getComputedStyle(path).display !== 'none' && path.getBoundingClientRect().width > 0), 'Trail SVGs must actually be painted, not merely exist in the DOM');
  assert(!document.querySelector('#replay').hidden, 'A completed lesson must be replayable');
  document.querySelector('#replay').click();
  await until(() => document.body.dataset.animating === 'false');
  assert(result.textContent === '5' && document.querySelectorAll('.jump-trail').length === 2, 'Replay must clear the old paths and show exactly the new hops');
  const rects = [...document.querySelectorAll('.stone')].sort((a, b) => Number(BigInt(a.dataset.value) - BigInt(b.dataset.value))).map(stone => stone.getBoundingClientRect());
  const gap = rects[1].x - rects[0].x;
  assert(rects.slice(1).every((rect, i) => Math.abs(rect.x - rects[i].x - gap) < .1), 'Stones must remain equally spaced');
  assert(document.documentElement.scrollWidth <= innerWidth, 'Layout must fit the viewport');
  assert([...document.images].every(image => image.complete && image.naturalWidth > 0), 'All artwork must load');
  passed.push('Example interaction, equal spacing, viewport fit, and image loading');
  return passed;
}

/** Run once with motion enabled to observe orientation during backward travel. */
export async function runMotionTest() {
  const form = document.querySelector('#calculator');
  document.querySelector('#first-number').value = '3';
  document.querySelector('#second-number').value = '-2';
  document.querySelector('input[name="operation"][value="-"]').checked = true;
  form.requestSubmit();
  await until(() => document.body.dataset.phase === 'move');
  const frog = document.querySelector('#frog');
  const body = frog.querySelector('.frog-body');
  const observations = [];
  const stone = document.querySelector('.stone[data-value="3"]');
  const stoneX = stone.getBoundingClientRect().x;
  const startX = frog.getBoundingClientRect().x;
  let previousX = startX;
  const frame = document.querySelector('#number-line');
  const fixedCamera = frame.dataset.camera === 'fixed';
  assert(Math.abs(startX + frog.getBoundingClientRect().width / 2 - innerWidth / 2) < 1, 'Normal-motion lessons must also start in the center');
  let sawPan = false;
  let sawGuide = false;
  let sawFullHop = false;
  while (document.body.dataset.animating === 'true') {
    const matrix = new DOMMatrix(getComputedStyle(body).transform);
    assert(frog.dataset.facing === 'left' && matrix.a < 0, 'Frog must visibly face left while moving right');
    observations.push(frog.style.transform);
    const x = frog.getBoundingClientRect().x;
    assert(x >= previousX - .1, 'Backward rightward travel must never appear to slide back left');
    const currentStoneX = stone.getBoundingClientRect().x;
    if (fixedCamera) assert(Math.abs(currentStoneX - stoneX) < .1, 'Keep stones still when the centered route fits');
    sawPan ||= Math.abs(currentStoneX - stoneX) > 1;
    const frogBounds = frog.getBoundingClientRect();
    assert(frogBounds.left >= 0 && frogBounds.right <= innerWidth, 'The following camera must keep the frog visible');
    previousX = x;
    sawGuide ||= getComputedStyle(document.querySelector('#jump-guide')).display !== 'none';
    const spacing = parseFloat(getComputedStyle(document.querySelector('#number-line')).getPropertyValue('--stone-gap'));
    sawFullHop ||= (x - currentStoneX) - (startX - stoneX) > spacing * 1.85;
    await wait(25);
  }
  assert(new Set(observations).size > 5, 'Normal motion must include multiple visible animation frames');
  assert(sawGuide && sawFullHop, 'The frog must travel two whole stones relative to its starting stone');
  if (!fixedCamera) assert(sawPan, 'The camera must follow when the centered route exceeds the visible range');
  assert(document.querySelector('#result').textContent === '5', 'Normal animation must finish at 5');
  form.requestSubmit();
  await until(() => getComputedStyle(document.querySelector('#jump-guide')).display !== 'none');
  await wait(230);
  document.querySelector('#reset').click();
  await wait(350);
  assert(frog.dataset.position === '0' && getComputedStyle(document.querySelector('#jump-guide')).display === 'none' && !document.querySelector('.jump-trail'), 'Reset during a jump must restore zero and clear every path');
  assert(document.body.dataset.animating === 'false' && document.querySelector('#result').textContent === '?', 'No cancelled frame may overwrite reset');
  return 'Centered starts, edge following, retained facing, and cancellable paths';
}

/** Reproduce the reported clipping and missing labels after a skipped interval. */
export async function runVisualRegressions({ extended = false } = {}) {
  const form = document.querySelector('#calculator');
  const frame = document.querySelector('#number-line');
  const huge = 10n ** 100n + 200n;
  const checks = extended ? [['0', '-', `-${huge}`, huge.toString()]] : [];
  checks.push(['-150', '+', '-200', '-350'], ['150', '-', '-200', '350']);
  for (const [a, operation, b, expected] of checks) {
    document.querySelector('#reset').click();
    document.querySelector('#first-number').value = a;
    document.querySelector('#second-number').value = b;
    document.querySelector(`input[name="operation"][value="${operation}"]`).checked = true;
    form.requestSubmit();
    await until(() => document.body.dataset.animating === 'false');
    assert(document.querySelector('.stone.is-final').dataset.value === expected, 'Large calculation must retain its exact result');
    const bounds = frame.getBoundingClientRect();
    const label = document.querySelector('.stone.is-final .stone-label').getBoundingClientRect();
    assert(label.top >= bounds.top && label.bottom <= bounds.bottom - 8, `Result box must have bottom clearance at ${innerWidth} × ${innerHeight}`);
    assert(label.left >= bounds.left + 4 && label.right <= bounds.right - 4, 'Result box must stay inside both horizontal edges');

    const total = -BigInt(b);
    const tail = [...document.querySelectorAll('.jump-trail')].slice(-4);
    assert(tail.length === 4, 'The final four hops must be retained');
    tail.forEach((path, index) => {
      const count = (total - 3n + BigInt(index)).toString();
      const number = path.querySelector('text');
      assert(path.dataset.step === count && number, 'Step counts must continue after the skipped interval');
      const display = number.firstChild.textContent;
      assert(count.length <= 9 ? display === count : display.endsWith(count.slice(-3)), 'A step number must be visible even beyond 99');
      assert(number.querySelector('title').textContent === `${count}칸 이동`, 'Every long step label must preserve the exact count');
    });
    const visible = tail.filter(path => getComputedStyle(path).display !== 'none');
    assert(visible.length > 0 && visible.every(path => path.querySelector('text').getBoundingClientRect().height > 0), 'Post-skip step numbers must actually render');
    if (total === 200n) assert(visible.every(path => path.querySelector('text').getBoundingClientRect().width >= 24), 'Mobile step numbers must not be squeezed by the SVG viewport');
  }

  const color = selector => getComputedStyle(document.querySelector(selector)).color;
  const start = color('#first-number');
  const facing = color('.operation-choice input:checked + span');
  const movement = color('#second-number');
  const result = color('#result');
  assert(new Set([start, facing, movement, result]).size === 4, 'The four meanings must have four distinct colors');
  assert(color('.stone-marker') === start && color('#status .meaning-start') === start, 'Starting values and starting stone must share a color');
  assert(color('.frog-caption') === facing && color('#status .meaning-facing') === facing, 'Operation and facing cue must share a color');
  assert(color('#jump-guide') === movement && getComputedStyle(document.querySelector('.jump-trail text')).fill === movement && color('#status .meaning-movement') === movement, 'Input, arrow, and step number must share the movement color');
  assert(color('.stone.is-final .stone-label') === result && color('#status .meaning-result') === result, 'Both result displays must share a color');
  return 'Unclipped result boxes, post-skip labels, and consistent semantic colors';
}

export async function runExampleScrollTest() {
  const help = document.querySelector('.help');
  const equation = document.querySelector('.equation-controls');
  document.querySelector('#reset').click();
  help.open = true;
  await new Promise(resolve => requestAnimationFrame(resolve));
  window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  await until(() => equation.getBoundingClientRect().top < 0);
  document.querySelector('[data-example="150,-,-200"]').click();
  await until(() => {
    const rect = equation.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= innerHeight;
  });
  assert(document.querySelector('#first-number').value === '150' && document.querySelector('#second-number').value === '-200', 'Scrolling must preserve the selected example');
  document.querySelector('#reset').click();
  help.open = false;
  window.scrollTo({ top: 0, behavior: 'instant' });
  return 'Examples scroll the complete equation into view';
}

export async function prepareReplayTest() {
  document.querySelector('#reset').click();
  document.querySelector('#first-number').value = '9';
  document.querySelector('#second-number').value = '5';
  document.querySelector('input[name="operation"][value="-"]').checked = true;
  document.querySelector('#calculator').requestSubmit();
  await until(() => document.body.dataset.animating === 'false');
  assert(document.querySelector('#frog').dataset.position === '4' && document.querySelector('#frog').dataset.facing === 'left', 'Prepare 9 − 5 = 4, facing left');
}

/** The reset to right must be invisible; subtraction gets one visible turn. */
export async function runReplayTransitionTest() {
  const frog = document.querySelector('#frog');
  const body = frog.querySelector('.frog-body');
  const opacity = () => Number(getComputedStyle(frog).opacity);
  const facingChanges = [];
  const visibleTurns = [];
  const observer = new MutationObserver(records => {
    if (records.some(record => record.attributeName === 'data-facing')) {
      facingChanges.push({ facing: frog.dataset.facing, opacity: opacity() });
    }
  });
  const onTurn = event => {
    if (event.target === body && event.propertyName === 'transform' && opacity() > 0) visibleTurns.push(frog.dataset.facing);
  };
  observer.observe(frog, { attributes: true, attributeFilter: ['data-facing'] });
  body.addEventListener('transitionrun', onTurn);
  let sawFadeOut = false;
  let sawHiddenReset = false;
  let sawFadeIn = false;
  try {
    document.querySelector('#replay').click();
    const deadline = performance.now() + 15000;
    while (document.body.dataset.animating === 'true') {
      assert(performance.now() < deadline, 'Replay must complete');
      const phase = document.body.dataset.phase;
      const alpha = opacity();
      const facingScale = new DOMMatrix(getComputedStyle(body).transform).a;
      if (phase === 'prepare') {
        assert(frog.dataset.position === '4' && facingScale < -.99, 'The old frog must fade out at 4 without turning');
        sawFadeOut ||= alpha > 0 && alpha < 1;
      }
      if (phase === 'start') {
        assert(frog.dataset.position === '9' && facingScale > .99, 'The new frog must already face right when it reappears at 9');
        sawHiddenReset ||= alpha === 0;
        sawFadeIn ||= alpha > 0 && alpha < 1;
        const rect = frog.getBoundingClientRect();
        assert(Math.abs(rect.x + rect.width / 2 - innerWidth / 2) < 1, 'The reappearing frog must be centered');
      }
      await wait(16);
    }
  } finally {
    observer.disconnect();
    body.removeEventListener('transitionrun', onTurn);
  }
  assert(sawFadeOut && sawHiddenReset && sawFadeIn, 'Separate calculations with a complete fade-out and fade-in');
  const resetTurns = facingChanges.filter(change => change.facing === 'right');
  assert(resetTurns.length === 1 && resetTurns[0].opacity === 0, 'Reset orientation only when the frog is fully invisible');
  assert(visibleTurns.join(',') === 'left', 'Only the subtraction turn may animate visibly');
  assert(frog.dataset.position === '4' && frog.dataset.facing === 'left' && document.querySelector('#result').textContent === '4', 'Replay 9 − 5 must still end at 4 facing left');

  const checkReset = () => {
    assert(frog.dataset.position === '0' && frog.dataset.facing === 'right' && opacity() === 1, 'Reset during fading must restore a visible right-facing frog on zero');
    assert(document.body.dataset.animating === 'false' && document.querySelector('#result').textContent === '?', 'A cancelled fade must not resume or publish a result');
  };
  document.querySelector('#replay').click();
  await until(() => opacity() > 0 && opacity() < 1);
  document.querySelector('#reset').click();
  await wait(300);
  checkReset();

  document.querySelector('#first-number').value = '9';
  document.querySelector('#second-number').value = '5';
  document.querySelector('input[name="operation"][value="-"]').checked = true;
  document.querySelector('#calculator').requestSubmit();
  await until(() => document.body.dataset.phase === 'start' && opacity() > 0 && opacity() < 1);
  document.querySelector('#reset').click();
  await wait(300);
  checkReset();
  return '9 − 5 replay: hidden reset, one visible left turn, and cancellation during both fades';
}
