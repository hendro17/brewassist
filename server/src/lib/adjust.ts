// C7 feedback adjust: one-variable delta from sweet/acid/body scores.
// SSOT brewlogic-06 C7: sweet low + acid sharp = under (grind -1 finer);
// bitter high + dry = over (grind +1 coarser, temp -1C); body low thin = weak (ratio 1:15 or dose +1g).
// Threshold 55 = low, 75 = high. Change one variable per iteration (strongest signal wins).
export function suggestAdjust(fb: { sweet: number; acid: number; body: number }): { tune: string; delta: Record<string, number>; next_tune_hint: string } {
  const s = Number(fb.sweet), a = Number(fb.acid), b = Number(fb.body)
  if (s < 55 && a > 75) return { tune: 'under', delta: { grind_um: -1 }, next_tune_hint: 'Under-extracted: grind 1 step finer, keep temp/ratio.' }
  if (s < 55 && b > 75) return { tune: 'over', delta: { grind_um: 1 }, next_tune_hint: 'Over-extracted (bitter/dry): grind 1 step coarser; keep temp/ratio.' }
  if (b < 55) return { tune: 'weak', delta: { dose_g: 1 }, next_tune_hint: 'Weak/thin body: dose +1g (or ratio toward 1:15).' }
  return { tune: 'met', delta: {}, next_tune_hint: 'In range — no change needed.' }
}
