import { planJumps } from './math.js';

const ease = t => t * t * (3 - 2 * t);
const abortError = () => new DOMException('Animation cancelled', 'AbortError');

/** A cancellable clock. Aborting also cancels its scheduled frame. */
export function tween(duration, update, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(abortError());
    let frame;
    const start = performance.now();
    const abort = () => { cancelAnimationFrame(frame); reject(abortError()); };
    signal.addEventListener('abort', abort, { once: true });
    const tick = now => {
      if (signal.aborted) return;
      const progress = Math.min(1, (now - start) / Math.max(1, duration));
      try { update(progress); } catch (error) {
        signal.removeEventListener('abort', abort);
        reject(error);
        return;
      }
      if (progress < 1) frame = requestAnimationFrame(tick);
      else {
        signal.removeEventListener('abort', abort);
        resolve();
      }
    };
    frame = requestAnimationFrame(tick);
  });
}

/** The view receives facing and position separately, including backward jumps. */
export async function animateCalculation(calculation, view, signal, { reducedMotion = false } = {}) {
  const pause = duration => tween(reducedMotion ? 1 : duration, () => {}, signal);
  let position = calculation.a;
  view.phase('prepare', calculation);
  if (reducedMotion) view.fade?.(0);
  else await tween(180, progress => view.fade?.(1 - ease(progress)), signal);

  // Reset location and facing only while invisible. The operation's turn is
  // the only visible rotation, including when replaying a subtraction.
  view.place(position, calculation, { hidden: true });
  view.face(1, { immediate: true });
  view.phase('start', { position });
  if (reducedMotion) view.fade?.(1);
  else {
    await pause(80);
    await tween(240, progress => view.fade?.(ease(progress)), signal);
  }
  await pause(650);
  view.phase('face', calculation);
  await pause(350);
  view.face(calculation.facingDirection);
  await pause(900);

  const jumps = planJumps(calculation);
  let completedSteps = 0n;
  view.phase('move', calculation);
  await pause(850);
  for (const jump of jumps) {
    const from = position;
    const to = from + jump.distance;
    view.skip(jump.skipped ? jump.distance : null);
    view.prepareJump?.(from, to, jump.skipped, reducedMotion);
    await pause(jump.skipped ? 100 : 120);
    // A skipped interval changes the exact origin at the apex; it never
    // converts an unbounded integer to a floating-point coordinate.
    const hopDuration = calculation.numberOfSteps <= 6n ? 720 : 440;
    await tween(reducedMotion ? 1 : jump.skipped ? 1050 : hopDuration, progress => {
      view.jump({ from, to, progress: ease(progress), arc: reducedMotion ? 0 : Math.sin(Math.PI * progress), skipped: jump.skipped, reducedMotion });
    }, signal);
    position = to;
    completedSteps += jump.distance < 0n ? -jump.distance : jump.distance;
    view.land(position, completedSteps, calculation.numberOfSteps);
    await pause(jump.skipped ? 200 : calculation.numberOfSteps <= 6n ? 260 : 100);
  }
  view.skip(null);
  view.finish(calculation);
}
