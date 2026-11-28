// Material Symbols Outlined (weight 400, fill 0). Only the icons the kit uses are bundled.
import add from '@material-symbols/svg-400/outlined/add.svg?raw';
import check from '@material-symbols/svg-400/outlined/check.svg?raw';
import close from '@material-symbols/svg-400/outlined/close.svg?raw';
import call from '@material-symbols/svg-400/outlined/call.svg?raw';
import deleteIcon from '@material-symbols/svg-400/outlined/delete.svg?raw';
import error from '@material-symbols/svg-400/outlined/error.svg?raw';
import info from '@material-symbols/svg-400/outlined/info.svg?raw';
import menu from '@material-symbols/svg-400/outlined/menu.svg?raw';
import progress from '@material-symbols/svg-400/outlined/progress_activity.svg?raw';
import remove from '@material-symbols/svg-400/outlined/remove.svg?raw';
import cart from '@material-symbols/svg-400/outlined/shopping_bag.svg?raw';
import visibility from '@material-symbols/svg-400/outlined/visibility.svg?raw';
import visibilityOff from '@material-symbols/svg-400/outlined/visibility_off.svg?raw';
import warning from '@material-symbols/svg-400/outlined/warning.svg?raw';

const pathOf = (svg: string): string => /\sd="([^"]+)"/.exec(svg)?.[1] ?? '';

export const icons = {
  add: pathOf(add),
  check: pathOf(check),
  close: pathOf(close),
  call: pathOf(call),
  delete: pathOf(deleteIcon),
  error: pathOf(error),
  info: pathOf(info),
  menu: pathOf(menu),
  progress_activity: pathOf(progress),
  remove: pathOf(remove),
  cart: pathOf(cart),
  visibility: pathOf(visibility),
  visibility_off: pathOf(visibilityOff),
  warning: pathOf(warning),
} as const;

export type IconName = keyof typeof icons;
