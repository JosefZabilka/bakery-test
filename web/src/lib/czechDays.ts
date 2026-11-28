// Czech weekday forms for sentences («Na sobotu 28. 11.», «v sobotu», «do pátku», «úterní nabídky»).
// ISO weekday 1 = Monday … 7 = Sunday; dates are YYYY-MM-DD business dates (Prague).
const NBSP = '\u00a0';
const ACC = ['', 'pondělí', 'úterý', 'středu', 'čtvrtek', 'pátek', 'sobotu', 'neděli'];
const GEN = ['', 'pondělí', 'úterý', 'středy', 'čtvrtka', 'pátku', 'soboty', 'neděle'];
const ADJ = ['', 'pondělní', 'úterní', 'středeční', 'čtvrteční', 'páteční', 'sobotní', 'nedělní'];
const SHORT = ['', 'po', 'út', 'st', 'čt', 'pá', 'so', 'ne'];

export function isoWeekday(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const wd = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12)).getUTCDay();
  return wd === 0 ? 7 : wd;
}

function dayMonth(isoDate: string): string {
  const [, m, d] = isoDate.split('-').map(Number);
  return `${d}.${NBSP}${m}.`;
}

/** «sobotu 28. 11.» (after «na», «Vybrat», «v»). */
export function dayAcc(isoDate: string, withDate = true): string {
  const name = ACC[isoWeekday(isoDate)] ?? '';
  return withDate ? `${name} ${dayMonth(isoDate)}` : name;
}

/** «v sobotu» / «ve středu» / «ve čtvrtek» (time expression). */
export function onDay(isoDate: string, withDate = false): string {
  const wd = isoWeekday(isoDate);
  const prep = wd === 3 || wd === 4 ? 've' : 'v';
  return `${prep}${NBSP}${dayAcc(isoDate, withDate)}`;
}

/** «pátku» (after «do»). */
export function dayGen(isoDate: string): string {
  return GEN[isoWeekday(isoDate)] ?? '';
}

/** «úterní» (adjective). */
export function dayAdj(isoDate: string): string {
  return ADJ[isoWeekday(isoDate)] ?? '';
}

/** «pá» */
export function dayShort(isoDate: string): string {
  return SHORT[isoWeekday(isoDate)] ?? '';
}
