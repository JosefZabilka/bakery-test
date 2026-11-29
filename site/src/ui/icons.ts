// Material Symbols Outlined (FILL 0, wght 400, opsz 24): only the glyphs the site uses (Bragi, outputs/t1107 §1.4).
import arrowForwardSvg from '@material-symbols/svg-400/outlined/arrow_forward.svg?raw';
import lockSvg from '@material-symbols/svg-400/outlined/lock.svg?raw';
import checkCircleSvg from '@material-symbols/svg-400/outlined/check_circle.svg?raw';
import closeSvg from '@material-symbols/svg-400/outlined/close.svg?raw';
import expandMoreSvg from '@material-symbols/svg-400/outlined/keyboard_arrow_down.svg?raw'; // «expand_more» in Figma (renamed in the package)
import chevronRightSvg from '@material-symbols/svg-400/outlined/chevron_right.svg?raw';
import menuSvg from '@material-symbols/svg-400/outlined/menu.svg?raw';
import checkSvg from '@material-symbols/svg-400/outlined/check.svg?raw';
import errorSvg from '@material-symbols/svg-400/outlined/error.svg?raw';
import infoSvg from '@material-symbols/svg-400/outlined/info.svg?raw';
import progressActivitySvg from '@material-symbols/svg-400/outlined/progress_activity.svg?raw';
import storefrontSvg from '@material-symbols/svg-400/outlined/storefront.svg?raw';
import scheduleSvg from '@material-symbols/svg-400/outlined/schedule.svg?raw';
import personSvg from '@material-symbols/svg-400/outlined/person.svg?raw';
import callSvg from '@material-symbols/svg-400/outlined/call.svg?raw';
import mailSvg from '@material-symbols/svg-400/outlined/mail.svg?raw';
import calendarTodaySvg from '@material-symbols/svg-400/outlined/calendar_today.svg?raw';
import receiptLongSvg from '@material-symbols/svg-400/outlined/receipt_long.svg?raw';
import printSvg from '@material-symbols/svg-400/outlined/print.svg?raw';
import barChartSvg from '@material-symbols/svg-400/outlined/bar_chart.svg?raw';
import inventorySvg from '@material-symbols/svg-400/outlined/inventory.svg?raw';
import eventAvailableSvg from '@material-symbols/svg-400/outlined/event_available.svg?raw';
import bakeryDiningSvg from '@material-symbols/svg-400/outlined/bakery_dining.svg?raw';
import settingsSvg from '@material-symbols/svg-400/outlined/settings.svg?raw';
import groupSvg from '@material-symbols/svg-400/outlined/group.svg?raw';
import dnsSvg from '@material-symbols/svg-400/outlined/dns.svg?raw';
import codeSvg from '@material-symbols/svg-400/outlined/code.svg?raw';
import databaseSvg from '@material-symbols/svg-400/outlined/database.svg?raw';
import uploadSvg from '@material-symbols/svg-400/outlined/upload.svg?raw';
import downloadSvg from '@material-symbols/svg-400/outlined/download.svg?raw';
import shoppingCartSvg from '@material-symbols/svg-400/outlined/shopping_cart.svg?raw';
import warningSvg from '@material-symbols/svg-400/outlined/warning.svg?raw';

const raw = {
  arrow_forward: arrowForwardSvg,
  lock: lockSvg,
  check_circle: checkCircleSvg,
  close: closeSvg,
  expand_more: expandMoreSvg,
  chevron_right: chevronRightSvg,
  menu: menuSvg,
  check: checkSvg,
  error: errorSvg,
  info: infoSvg,
  progress_activity: progressActivitySvg,
  storefront: storefrontSvg,
  schedule: scheduleSvg,
  person: personSvg,
  call: callSvg,
  mail: mailSvg,
  calendar_today: calendarTodaySvg,
  receipt_long: receiptLongSvg,
  print: printSvg,
  bar_chart: barChartSvg,
  inventory: inventorySvg,
  event_available: eventAvailableSvg,
  bakery_dining: bakeryDiningSvg,
  settings: settingsSvg,
  group: groupSvg,
  dns: dnsSvg,
  code: codeSvg,
  database: databaseSvg,
  upload: uploadSvg,
  download: downloadSvg,
  shopping_cart: shoppingCartSvg,
  warning: warningSvg,
};

export type IconName = keyof typeof raw;

/** The `d` of each glyph's single path (viewBox 0 -960 960 960). */
export const icons = Object.fromEntries(Object.entries(raw).map(([k, svg]) => [k, /\sd="([^"]+)"/.exec(svg)?.[1] ?? ''])) as Record<IconName, string>;
