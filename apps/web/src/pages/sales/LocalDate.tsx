export function LocalDate({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="muted">—</span>;
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return <span>{date.toLocaleDateString("en-IN")}</span>;
}
