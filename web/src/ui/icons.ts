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

import localshipping from '@material-symbols/svg-400/outlined/local_shipping.svg?raw';
import schedule from '@material-symbols/svg-400/outlined/schedule.svg?raw';
import calendaraddon from '@material-symbols/svg-400/outlined/calendar_add_on.svg?raw';
import checkcircle from '@material-symbols/svg-400/outlined/check_circle.svg?raw';
import arrowback from '@material-symbols/svg-400/outlined/arrow_back.svg?raw';
import arrowforward from '@material-symbols/svg-400/outlined/arrow_forward.svg?raw';
import storefront from '@material-symbols/svg-400/outlined/storefront.svg?raw';
import locationon from '@material-symbols/svg-400/outlined/location_on.svg?raw';
import payments from '@material-symbols/svg-400/outlined/payments.svg?raw';
import refresh from '@material-symbols/svg-400/outlined/refresh.svg?raw';
import linkoff from '@material-symbols/svg-400/outlined/link_off.svg?raw';
import chevronright from '@material-symbols/svg-400/outlined/chevron_right.svg?raw';
import eventbusy from '@material-symbols/svg-400/outlined/event_busy.svg?raw';
import mail from '@material-symbols/svg-400/outlined/mail.svg?raw';
import personadd from '@material-symbols/svg-400/outlined/person_add.svg?raw';
import calendartoday from '@material-symbols/svg-400/outlined/calendar_today.svg?raw';
import search from '@material-symbols/svg-400/outlined/search.svg?raw';
import history from '@material-symbols/svg-400/outlined/history.svg?raw';
import markemailunread from '@material-symbols/svg-400/outlined/mark_email_unread.svg?raw';
import radiobuttonunchecked from '@material-symbols/svg-400/outlined/radio_button_unchecked.svg?raw';
import person from '@material-symbols/svg-400/outlined/person.svg?raw';
import logout from '@material-symbols/svg-400/outlined/logout.svg?raw';
import edit from '@material-symbols/svg-400/outlined/edit.svg?raw';
import favorite from '@material-symbols/svg-400/outlined/favorite.svg?raw';
import receiptlong from '@material-symbols/svg-400/outlined/receipt_long.svg?raw';
import homepin from '@material-symbols/svg-400/outlined/home_pin.svg?raw';
// Renamed in the package (expand_more → keyboard_arrow_down).
import expandmore from '@material-symbols/svg-400/outlined/keyboard_arrow_down.svg?raw';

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
  schedule: pathOf(schedule),
  calendar_add_on: pathOf(calendaraddon),
  check_circle: pathOf(checkcircle),
  arrow_back: pathOf(arrowback),
  arrow_forward: pathOf(arrowforward),
  storefront: pathOf(storefront),
  location_on: pathOf(locationon),
  payments: pathOf(payments),
  refresh: pathOf(refresh),
  link_off: pathOf(linkoff),
  chevron_right: pathOf(chevronright),
  event_busy: pathOf(eventbusy),
  mail: pathOf(mail),
  person_add: pathOf(personadd),
  calendar_today: pathOf(calendartoday),
  search: pathOf(search),
  history: pathOf(history),
  mark_email_unread: pathOf(markemailunread),
  radio_button_unchecked: pathOf(radiobuttonunchecked),
  person: pathOf(person),
  logout: pathOf(logout),
  edit: pathOf(edit),
  favorite: pathOf(favorite),
  receipt_long: pathOf(receiptlong),
  home_pin: pathOf(homepin),
  expand_more: pathOf(expandmore),
  local_shipping: pathOf(localshipping),
} as const;

export type IconName = keyof typeof icons;
