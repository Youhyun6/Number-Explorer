/** Mathematical state uses BigInt exclusively. Pixels and time are separate. */
export function parseInteger(raw) {
  const value = String(raw).trim().replaceAll('−', '-');
  if (!/^[+-]?\d+$/.test(value)) {
    throw new Error('−3, 0, 12처럼 정수를 입력해 주세요.');
  }
  return BigInt(value);
}

export function calculate(a, b, operation) {
  if (typeof a !== 'bigint' || typeof b !== 'bigint') {
    throw new TypeError('두 수 모두 정확한 정수여야 합니다.');
  }
  if (operation !== '+' && operation !== '-') {
    throw new Error('덧셈 또는 뺄셈을 선택해 주세요.');
  }
  const facingDirection = operation === '+' ? 1 : -1;
  const displacement = BigInt(facingDirection) * b;
  return {
    a, b, operation, facingDirection, displacement,
    finalPosition: a + displacement,
    numberOfSteps: b < 0n ? -b : b,
    movementDirection: displacement < 0n ? -1 : displacement > 0n ? 1 : 0,
  };
}

/** At most twelve animated segments, independent of the magnitude of b. */
export function planJumps(calculation) {
  const { numberOfSteps, movementDirection } = calculation;
  const direction = BigInt(movementDirection);
  if (numberOfSteps <= 12n) {
    return Array.from({ length: Number(numberOfSteps) }, () => ({ distance: direction, skipped: false }));
  }
  return [
    ...Array.from({ length: 4 }, () => ({ distance: direction, skipped: false })),
    { distance: (numberOfSteps - 8n) * direction, skipped: true },
    ...Array.from({ length: 4 }, () => ({ distance: direction, skipped: false })),
  ];
}

export function formatInteger(value) {
  return value.toString().replace('-', '−');
}

export function formatEquation({ a, b, operation, finalPosition }) {
  const second = b < 0n ? `(${formatInteger(b)})` : formatInteger(b);
  return `${formatInteger(a)} ${operation === '-' ? '−' : '+'} ${second} = ${formatInteger(finalPosition)}`;
}
