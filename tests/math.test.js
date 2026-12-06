import { parseInteger, calculate, planJumps, formatEquation } from '../src/math.js';
import { animateCalculation } from '../src/animation.js';

function assert(condition, message) { if (!condition) throw new Error(message); }
export const cases = [
  ['3', '+', '2', '5'], ['3', '+', '-2', '1'],
  ['3', '-', '2', '1'], ['3', '-', '-2', '5'],
  ['-3', '+', '2', '-1'], ['-3', '-', '-2', '-1'],
  ['0', '-', '-2', '2'], ['5', '+', '0', '5'],
  ['150', '-', '-200', '350'],
];

export async function runMathTests() {
  const passed = [];
  for (const [a, operation, b, expected] of cases) {
    const calculation = calculate(parseInteger(a), parseInteger(b), operation);
    assert(calculation.finalPosition.toString() === expected, `${a} ${operation} ${b} should equal ${expected}`);
    let position = calculation.a;
    let facing = 0;
    let finished = false;
    const phases = [];
    const view = {
      place(value) { position = value; },
      face(direction) { facing = direction; },
      phase(name) { phases.push(name); },
      skip() {},
      jump({ from, to }) {
        assert(facing === (operation === '+' ? 1 : -1), 'Facing must remain fixed throughout every jump');
        assert(from === position, 'Each jump must begin on the previously landed stone');
        assert(to > from === (calculation.displacement > 0n), 'Movement direction must follow the signed displacement');
      },
      land(value) { position = value; },
      finish() { finished = true; },
    };
    await animateCalculation(calculation, view, new AbortController().signal, { reducedMotion: true });
    assert(position.toString() === expected && finished, 'Animation must finish on the exact result');
    assert(phases.join(',') === 'prepare,start,face,move', 'Preparation must precede the ordered learning stages');
    passed.push(formatEquation(calculation));
  }

  for (const invalid of ['', ' ', '3.5', '1e3', 'Infinity', 'NaN', '0x10', '--2', '+-2', '2 3', '1,000']) {
    let rejected = false;
    try { parseInteger(invalid); } catch { rejected = true; }
    assert(rejected, `Invalid input must be rejected: ${invalid}`);
  }
  assert(parseInteger(' −0003 ') === -3n && parseInteger('+004') === 4n && parseInteger('-0') === 0n, 'Signed and padded integers should normalize');
  passed.push('Input validation and sign normalization');

  const huge = 10n ** 100n;
  for (const a of [-huge, -10n, 0n, 10n, huge]) {
    for (const b of [-huge, -200n, -13n, -12n, -1n, 0n, 1n, 12n, 13n, 200n, huge]) {
      for (const operation of ['+', '-']) {
        const calculation = calculate(a, b, operation);
        const plan = planJumps(calculation);
        const displacement = plan.reduce((sum, jump) => sum + jump.distance, 0n);
        const length = plan.reduce((sum, jump) => sum + (jump.distance < 0n ? -jump.distance : jump.distance), 0n);
        assert(a + displacement === (operation === '+' ? a + b : a - b), 'A bounded plan must retain the exact displacement');
        assert(length === (b < 0n ? -b : b), 'Plan must retain the exact distance');
        assert(plan.length <= 12, 'Animation work must be bounded for arbitrary input magnitudes');
      }
    }
  }
  assert(calculate(9007199254740993n, 2n, '+').finalPosition === 9007199254740995n, 'Integers above Number.MAX_SAFE_INTEGER must stay exact');
  passed.push('110 signed plans, acceleration boundaries, and 101-digit arithmetic');

  const controller = new AbortController();
  let finished = false;
  let aborted = false;
  const cancellation = animateCalculation(calculate(3n, -2n, '-'), {
    place() {}, face() {}, phase() {}, finish() { finished = true; },
  }, controller.signal);
  controller.abort();
  try { await cancellation; } catch (error) { aborted = error.name === 'AbortError'; }
  assert(aborted && !finished, 'Cancelled animations must not complete');
  passed.push('Cancellation before the first jump');
  return passed;
}
