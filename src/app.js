import { parseInteger, calculate, formatInteger } from './math.js';
import { animateCalculation } from './animation.js';
import { NumberLine } from './number-line.js';

const $ = selector => document.querySelector(selector);
const form = $('#calculator');
const first = $('#first-number');
const second = $('#second-number');
const result = $('#result');
const status = $('#status');
const line = new NumberLine($('#number-line'), $('#stones'), $('#frog'));
const changeOperation = $('#change-operation');
const controls = [...form.querySelectorAll('input, button:not(#reset)'), ...document.querySelectorAll('[data-example]'), $('#replay')];
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
let activeRun = null;

function setBusy(busy) {
  controls.forEach(control => { control.disabled = busy; });
  form.setAttribute('aria-busy', String(busy));
  document.body.dataset.animating = String(busy);
}

function setPhase(phase) {
  document.body.dataset.phase = phase;
}

function selectOperation(collapsed) {
  $('#operation-options').classList.toggle('is-selected', collapsed);
  changeOperation.hidden = !collapsed;
  changeOperation.setAttribute('aria-expanded', String(!collapsed));
}

function clearResult() {
  result.textContent = '?';
  result.removeAttribute('data-complete');
  result.removeAttribute('title');
  status.classList.remove('is-result');
  $('#skip-summary').hidden = true;
  $('#replay').hidden = true;
  line.finalPosition = null;
  line.startPosition = null;
  line.clearTrails();
  line.render();
  line.describe();
}

function clearErrors() {
  [first, second].forEach(input => {
    input.removeAttribute('aria-invalid');
    document.getElementById(input.getAttribute('aria-describedby')).textContent = '';
  });
}

function updatePosition(position) { $('#current-position').textContent = formatInteger(position); }

function showEquation({ a, b, operation, finalPosition }) {
  const parts = [
    ['start', formatInteger(a)],
    ['facing', operation === '+' ? '+' : '−'],
    ['movement', b < 0n ? `(${formatInteger(b)})` : formatInteger(b)],
    [null, '='],
    ['result', formatInteger(finalPosition)],
  ];
  status.replaceChildren();
  for (const [role, text] of parts) {
    if (status.childNodes.length) status.append(' ');
    const token = document.createElement('span');
    if (role) token.className = `meaning-${role}`;
    token.textContent = text;
    status.append(token);
  }
}

function movementExplanation({ b, numberOfSteps, facingDirection }) {
  if (b === 0n) return '0이므로 같은 돌에 그대로 있어요.';
  return `${facingDirection === 1 ? '오른쪽' : '왼쪽'}을 보며 ${b < 0n ? '뒤로' : '앞으로'} ${formatInteger(numberOfSteps)}칸 이동했어요.`;
}

const view = {
  place(position, calculation, options) { line.begin(calculation, options); updatePosition(position); },
  fade(opacity) { line.fade(opacity); },
  face(direction, options) {
    line.face(direction, options);
    $('#facing-text').textContent = direction === 1 ? '오른쪽' : '왼쪽';
    $('#facing-icon').textContent = direction === 1 ? '→' : '←';
  },
  phase(phase, calculation) {
    setPhase(phase);
    if (phase === 'prepare') {
      status.textContent = '새 계산을 시작해요.';
      $('#step-count').textContent = '';
    } else if (phase === 'start') {
      status.textContent = `${formatInteger(calculation.position)}에서 시작해요.`;
      $('#moving-text').textContent = '준비 중';
      $('#moving-icon').textContent = '·';
      $('#step-count').textContent = '';
    } else if (phase === 'face') {
      status.textContent = calculation.operation === '+' ? '더하기니까 오른쪽을 그대로 봐요.' : '빼기니까 왼쪽으로 돌아서요.';
      $('#step-count').textContent = '';
    } else {
      const { b, movementDirection, numberOfSteps } = calculation;
      $('#moving-icon').textContent = movementDirection === 1 ? '→' : movementDirection === -1 ? '←' : '·';
      $('#moving-text').textContent = b === 0n ? '제자리' : `${b < 0n ? '뒤로' : '앞으로'} · ${movementDirection === 1 ? '오른쪽' : '왼쪽'}`;
      $('#step-count').textContent = b === 0n ? '' : `0 / ${formatInteger(numberOfSteps)}칸`;
      status.textContent = b === 0n ? '0이므로 움직이지 않아요.' : `${b < 0n ? '음수' : '양수'} ${formatInteger(b)}이므로 ${b < 0n ? '뒤로' : '앞으로'} ${formatInteger(numberOfSteps)}칸 뛰어요.`;
    }
  },
  prepareJump(from, to, skipped, reducedMotion) { line.prepareJump(from, to, skipped, reducedMotion); },
  jump(frame) { line.jump(frame); },
  skip(distance) {
    const badge = $('#skip-badge');
    badge.hidden = distance === null;
    if (distance !== null) {
      const count = distance < 0n ? -distance : distance;
      const text = `${distance > 0n ? '오른쪽' : '왼쪽'}으로 ${formatInteger(count)}칸 빠르게 이동`;
      badge.textContent = text;
      const summary = $('#skip-summary');
      summary.textContent = `중간 ${formatInteger(count)}칸 생략 · 앞뒤 4칸씩 표시`;
      summary.hidden = false;
    }
  },
  land(position, completed, total) {
    line.land(position, completed);
    updatePosition(position);
    $('#step-count').textContent = `${formatInteger(completed)} / ${formatInteger(total)}칸`;
  },
  finish(calculation) {
    line.finish(calculation.finalPosition);
    updatePosition(calculation.finalPosition);
    result.textContent = formatInteger(calculation.finalPosition);
    result.title = calculation.finalPosition.toString();
    result.dataset.complete = 'true';
    showEquation(calculation);
    status.classList.add('is-result');
    $('#step-count').textContent = movementExplanation(calculation);
    $('#replay').hidden = false;
    setPhase('complete');
  },
};

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (activeRun) return;
  clearErrors();
  clearResult();
  let invalid = null;
  const values = [first, second].map(input => {
    try { return parseInteger(input.value); }
    catch (error) {
      input.setAttribute('aria-invalid', 'true');
      document.getElementById(input.getAttribute('aria-describedby')).textContent = error.message;
      invalid ??= input;
    }
  });
  if (invalid) {
    status.textContent = '입력한 수를 확인해 주세요. 양수, 음수, 0을 사용할 수 있어요.';
    invalid.focus();
    return;
  }
  const calculation = calculate(values[0], values[1], form.elements.operation.value);
  selectOperation(true);
  const run = new AbortController();
  activeRun = run;
  setBusy(true);
  try {
    await animateCalculation(calculation, view, run.signal, { reducedMotion: motionPreference.matches });
  } catch (error) {
    if (error.name !== 'AbortError') {
      console.error(error);
      status.textContent = '움직임이 중단되었어요. =를 눌러 다시 해 보세요.';
      setPhase('error');
    }
  } finally {
    // A cancelled run must not unlock or overwrite a newer run.
    if (activeRun === run) { activeRun = null; setBusy(false); }
  }
});

function reset() {
  activeRun?.abort();
  activeRun = null;
  setBusy(false);
  // A button with id="reset" shadows the native form.reset method.
  HTMLFormElement.prototype.reset.call(form);
  clearErrors();
  clearResult();
  selectOperation(false);
  line.place(0n);
  updatePosition(0n);
  view.face(1, { immediate: true });
  view.skip(null);
  $('#moving-text').textContent = '준비 중';
  $('#moving-icon').textContent = '·';
  $('#step-count').textContent = '';
  status.textContent = '두 정수와 연산을 고른 뒤 =를 눌러 보세요.';
  setPhase('ready');
}

$('#reset').addEventListener('click', reset);
$('#replay').addEventListener('click', () => form.requestSubmit());
changeOperation.addEventListener('click', () => {
  selectOperation(false);
  form.querySelector('input[name="operation"]:checked').focus();
});
for (const operation of form.querySelectorAll('input[name="operation"]')) {
  const select = () => { if (!activeRun) selectOperation(true); };
  operation.addEventListener('click', select);
  operation.addEventListener('change', select);
}
for (const input of form.querySelectorAll('input')) {
  input.addEventListener('input', () => {
    clearResult();
    clearErrors();
    status.textContent = '두 정수와 연산을 고른 뒤 =를 눌러 보세요.';
    $('#step-count').textContent = '';
    setPhase('ready');
  });
}
for (const example of document.querySelectorAll('[data-example]')) {
  example.addEventListener('click', () => {
    if (activeRun) return;
    const [a, operation, b] = example.dataset.example.split(',');
    first.value = a;
    second.value = b;
    form.querySelector(`input[name="operation"][value="${operation}"]`).checked = true;
    form.scrollIntoView({ behavior: motionPreference.matches ? 'instant' : 'smooth', block: 'start' });
    form.requestSubmit();
  });
}
reset();
