export interface OtpInputResult {
  values: string[];
  focusIndex: number;
}

/** Accepts both one digit at a time and full codes inserted by mobile autofill. */
export function updateOtpInput(
  current: string[],
  index: number,
  inputValue: string,
): OtpInputResult {
  const digits = inputValue.replace(/\D/g, "").slice(0, current.length);
  const values = [...current];

  if (digits.length > 1) {
    for (let i = 0; i < values.length; i += 1) values[i] = digits[i] ?? "";
    return { values, focusIndex: Math.min(digits.length, values.length - 1) };
  }

  values[index] = digits.slice(-1);
  return {
    values,
    focusIndex: digits && index < values.length - 1 ? index + 1 : index,
  };
}
