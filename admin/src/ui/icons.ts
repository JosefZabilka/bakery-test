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
import arrow_forward from '@material-symbols/svg-400/outlined/arrow_forward.svg?raw';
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
import person from '@material-symbols/svg-400/outlined/person.svg?raw';
import bar_chart from '@material-symbols/svg-400/outlined/bar_chart.svg?raw';
import download from '@material-symbols/svg-400/outlined/download.svg?raw';
import block from '@material-symbols/svg-400/outlined/block.svg?raw';
import person_off from '@material-symbols/svg-400/outlined/person_off.svg?raw';
import swap_vert from '@material-symbols/svg-400/outlined/swap_vert.svg?raw';
import menu from '@material-symbols/svg-400/outlined/menu.svg?raw';
import group from '@material-symbols/svg-400/outlined/group.svg?raw';
import outgoing_mail from '@material-symbols/svg-400/outlined/outgoing_mail.svg?raw';
import monitor_heart from '@material-symbols/svg-400/outlined/monitor_heart.svg?raw';
import lock from '@material-symbols/svg-400/outlined/lock.svg?raw';
import tablet_mac from '@material-symbols/svg-400/outlined/tablet_mac.svg?raw';
import chevron_left from '@material-symbols/svg-400/outlined/chevron_left.svg?raw';
import check_circle from '@material-symbols/svg-400/outlined/check_circle.svg?raw';
import send from '@material-symbols/svg-400/outlined/send.svg?raw';
import more_vert from '@material-symbols/svg-400/outlined/more_vert.svg?raw';
import filter_list from '@material-symbols/svg-400/outlined/filter_list.svg?raw';
import dns from '@material-symbols/svg-400/outlined/dns.svg?raw';
import person_add from '@material-symbols/svg-400/outlined/person_add.svg?raw';
import call_split from '@material-symbols/svg-400/outlined/call_split.svg?raw';
import backspace from '@material-symbols/svg-400/outlined/backspace.svg?raw';
import local_shipping from '@material-symbols/svg-400/outlined/local_shipping.svg?raw';
import shopping_cart from '@material-symbols/svg-400/outlined/shopping_cart.svg?raw';
import palette from '@material-symbols/svg-400/outlined/palette.svg?raw';
import upload from '@material-symbols/svg-400/outlined/upload.svg?raw';
import language from '@material-symbols/svg-400/outlined/language.svg?raw';
import drag_indicator from '@material-symbols/svg-400/outlined/drag_indicator.svg?raw';
import arrow_upward from '@material-symbols/svg-400/outlined/arrow_upward.svg?raw';
import arrow_downward from '@material-symbols/svg-400/outlined/arrow_downward.svg?raw';
import archive from '@material-symbols/svg-400/outlined/archive.svg?raw';
import unarchive from '@material-symbols/svg-400/outlined/unarchive.svg?raw';
import open_in_new from '@material-symbols/svg-400/outlined/open_in_new.svg?raw';
import content_copy from '@material-symbols/svg-400/outlined/content_copy.svg?raw';
import link from '@material-symbols/svg-400/outlined/link.svg?raw';
import code from '@material-symbols/svg-400/outlined/code.svg?raw';
import key from '@material-symbols/svg-400/outlined/key.svg?raw';
import menu_book from '@material-symbols/svg-400/outlined/menu_book.svg?raw';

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
  arrow_forward: pathOf(arrow_forward),
  refresh: pathOf(refresh),
  calendar_today: pathOf(calendar_today),
  add_photo_alternate: pathOf(add_photo_alternate),
  image: pathOf(image),
  mail: pathOf(mail),
  remove: pathOf(remove),
  visibility_off: pathOf(visibility_off),
  event_busy: pathOf(event_busy),
  storefront: pathOf(storefront),
  palette: pathOf(palette),
  upload: pathOf(upload),
  language: pathOf(language),
  cloud_off: pathOf(cloud_off),
  person: pathOf(person),
  bar_chart: pathOf(bar_chart),
  download: pathOf(download),
  block: pathOf(block),
  person_off: pathOf(person_off),
  swap_vert: pathOf(swap_vert),
  menu: pathOf(menu),
  group: pathOf(group),
  outgoing_mail: pathOf(outgoing_mail),
  monitor_heart: pathOf(monitor_heart),
  lock: pathOf(lock),
  tablet_mac: pathOf(tablet_mac),
  chevron_left: pathOf(chevron_left),
  check_circle: pathOf(check_circle),
  send: pathOf(send),
  more_vert: pathOf(more_vert),
  filter_list: pathOf(filter_list),
  dns: pathOf(dns),
  person_add: pathOf(person_add),
  call_split: pathOf(call_split),
  backspace: pathOf(backspace),
  local_shipping: pathOf(local_shipping),
  shopping_cart: pathOf(shopping_cart),
  drag_indicator: pathOf(drag_indicator),
  arrow_upward: pathOf(arrow_upward),
  arrow_downward: pathOf(arrow_downward),
  archive: pathOf(archive),
  unarchive: pathOf(unarchive),
  open_in_new: pathOf(open_in_new),
  content_copy: pathOf(content_copy),
  link: pathOf(link),
  code: pathOf(code),
  key: pathOf(key),
  menu_book: pathOf(menu_book),
} as const;

export type IconName = keyof typeof icons;
