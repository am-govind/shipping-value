/** Pure CLP financial calculation helpers for construction-linked billing. */

export function calcNoteBalance(totalAmount: number, paidAmount: number): number {
  return Math.max(0, Number((totalAmount - paidAmount).toFixed(2)));
}

export function calcMilestoneAllocatedPct(milestones: { percentage: number | string }[]): number {
  const sum = milestones.reduce((acc, m) => acc + (Number(m.percentage) || 0), 0);
  return Number(sum.toFixed(2));
}

export function calcReceiptAllocationRemaining(receiptAmount: number, allocatedAmount: number): number {
  return Math.max(0, Number((receiptAmount - allocatedAmount).toFixed(2)));
}
