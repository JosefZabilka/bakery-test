// Material Symbols Outlined (weight 400, fill 0), only the icons in use.
import add from '@material-symbols/svg-400/outlined/add.svg?raw';
import check from '@material-symbols/svg-400/outlined/check.svg?raw';
import close from '@material-symbols/svg-400/outlined/close.svg?raw';
import errorIcon from '@material-symbols/svg-400/outlined/error.svg?raw';
import info from '@material-symbols/svg-400/outlined/info.svg?raw';
import logout from '@material-symbols/svg-400/outlined/logout.svg?raw';
import progress from '@material-symbols/svg-400/outlined/progress_activity.svg?raw';
import receipt from '@material-symbols/svg-400/outlined/receipt_long.svg?raw';
import bakery from '@material-symbols/svg-400/outlined/bakery_dining.svg?raw';
import inventory from '@material-symbols/svg-400/outlined/inventory_2.svg?raw';
import schedule from '@material-symbols/svg-400/outlined/schedule.svg?raw';
import warning from '@material-symbols/svg-400/outlined/warning.svg?raw';
import search from '@material-symbols/svg-400/outlined/search.svg?raw';
import print from '@material-symbols/svg-400/outlined/print.svg?raw';
import edit from '@material-symbols/svg-400/outlined/edit.svg?raw';
import deleteIcon from '@material-symbols/svg-400/outlined/delete.svg?raw';
import undo from '@material-symbols/svg-400/outlined/undo.svg?raw';
import call from '@material-symbols/svg-400/outlined/call.svg?raw';
import chevron_right from '@material-symbols/svg-400/outlined/chevron_right.svg?raw';
import keyboard_arrow_down from '@material-symbols/svg-400/outlined/keyboard_arrow_down.svg?raw';
import keyboard_arrow_up from '@material-symbols/svg-400/outlined/keyboard_arrow_up.svg?raw';
import arrow_back from '@material-symbols/svg-400/outlined/arrow_back.svg?raw';
import refresh from '@material-symbols/svg-400/outlined/refresh.svg?raw';
import calendar_today from '@material-symbols/svg-400/outlined/calendar_today.svg?raw';
import add_photo_alternate from '@material-symbols/svg-400/outlined/add_photo_alternate.svg?raw';
import image from '@material-symbols/svg-400/outlined/image.svg?raw';
import mail from '@material-symbols/svg-400/outlined/mail.svg?raw';
import remove from '@material-symbols/svg-400/outlined/remove.svg?raw';
import visibility_off from '@material-symbols/svg-400/outlined/visibility_off.svg?raw';
import event_busy from '@material-symbols/svg-400/outlined/event_busy.svg?raw';
import storefront from '@material-symbols/svg-400/outlined/storefront.svg?raw';
import cloud_off from '@material-symbols/svg-400/outlined/cloud_off.svg?raw';

const pathOf = (svg: string): string => /\sd="([^"]+)"/.exec(svg)?.[1] ?? '';

export const icons = {
  add: pathOf(add),
  check: pathOf(check),
  close: pathOf(close),
  error: pathOf(errorIcon),
  info: pathOf(info),
  logout: pathOf(logout),
  progress_activity: pathOf(progress),
  receipt_long: pathOf(receipt),
  bakery_dining: pathOf(bakery),
  inventory_2: pathOf(inventory),
  schedule: pathOf(schedule),
  warning: pathOf(warning),
  search: pathOf(search),
  print: pathOf(print),
  edit: pathOf(edit),
  delete: pathOf(deleteIcon),
  undo: pathOf(undo),
  call: pathOf(call),
  chevron_right: pathOf(chevron_right),
  keyboard_arrow_down: pathOf(keyboard_arrow_down),
  keyboard_arrow_up: pathOf(keyboard_arrow_up),
  arrow_back: pathOf(arrow_back),
  refresh: pathOf(refresh),
  calendar_today: pathOf(calendar_today),
  add_photo_alternate: pathOf(add_photo_alternate),
  image: pathOf(image),
  mail: pathOf(mail),
  remove: pathOf(remove),
  visibility_off: pathOf(visibility_off),
  event_busy: pathOf(event_busy),
  storefront: pathOf(storefront),
  cloud_off: pathOf(cloud_off),
} as const;

export type IconName = keyof typeof icons;
