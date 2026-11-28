import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

type PublicSettings = { openingHours: { weekday: number; open: string; close: string }[] };

/** Opening weekdays (ISO 1–7) from the shop settings the website uses; cached for a minute. */
export function useOpenWeekdays(): number[] | null {
  const q = useQuery({ queryKey: ['public', 'settings'], queryFn: () => api.get<PublicSettings>('/public/settings'), staleTime: 60_000 });
  return q.data ? q.data.openingHours.map((h) => h.weekday).sort((a, b) => a - b) : null;
}

const IN_DAY = ['', 'v pondělí', 'v úterý', 've středu', 've čtvrtek', 'v pátek', 'v sobotu', 'v neděli'];

/** E16 hint: [5, 6] → «Pečeme v pátek a v sobotu». */
export function bakingSentence(days: number[]): string {
  const parts = [...days].sort((a, b) => a - b).map((d) => IN_DAY[d] ?? '');
  if (parts.length <= 1) return `Pečeme ${parts.join('')}`;
  return `Pečeme ${parts.slice(0, -1).join(', ')} a ${parts[parts.length - 1]}`;
}
