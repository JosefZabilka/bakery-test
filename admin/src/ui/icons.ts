// Material Symbols Outlined (weight 400, fill 0), only the icons in use.
import add from '@material-symbols/svg-400/outlined/add.svg?raw';
import check from '@material-symbols/svg-400/outlined/check.svg?raw';
import close from '@material-symbols/svg-400/outlined/close.svg?raw';
import error from '@material-symbols/svg-400/outlined/error.svg?raw';
import info from '@material-symbols/svg-400/outlined/info.svg?raw';
import logout from '@material-symbols/svg-400/outlined/logout.svg?raw';
import progress from '@material-symbols/svg-400/outlined/progress_activity.svg?raw';
import receipt from '@material-symbols/svg-400/outlined/receipt_long.svg?raw';
import bakery from '@material-symbols/svg-400/outlined/bakery_dining.svg?raw';
import inventory from '@material-symbols/svg-400/outlined/inventory_2.svg?raw';
import schedule from '@material-symbols/svg-400/outlined/schedule.svg?raw';
import warning from '@material-symbols/svg-400/outlined/warning.svg?raw';

const pathOf = (svg: string): string => /\sd="([^"]+)"/.exec(svg)?.[1] ?? '';

export const icons = {
  add: pathOf(add),
  check: pathOf(check),
  close: pathOf(close),
  error: pathOf(error),
  info: pathOf(info),
  logout: pathOf(logout),
  progress_activity: pathOf(progress),
  receipt_long: pathOf(receipt),
  bakery_dining: pathOf(bakery),
  inventory_2: pathOf(inventory),
  schedule: pathOf(schedule),
  warning: pathOf(warning),
} as const;

export type IconName = keyof typeof icons;
