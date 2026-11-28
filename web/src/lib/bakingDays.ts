// "Pečeme v pátek a v sobotu" for products not baked on the chosen day (ISO weekdays 1–7).
const LOCATIVE = ['', 'v pondělí', 'v úterý', 've středu', 've čtvrtek', 'v pátek', 'v sobotu', 'v neděli'];

export function bakingDaysLabel(days: number[]): string {
  const names = [...new Set(days)].sort((a, b) => a - b).map((d) => LOCATIVE[d]).filter(Boolean);
  if (names.length === 0) return 'Teď nepečeme';
  if (names.length === 1) return `Pečeme ${names[0]}`;
  return `Pečeme ${names.slice(0, -1).join(', ')} a ${names[names.length - 1]}`;
}
