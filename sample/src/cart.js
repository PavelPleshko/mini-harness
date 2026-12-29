import { DISCOUNTS } from './discount.js';

export function total(items, code) {
  const sum = items.reduce((result, item) => result + item.price, 0);
  const percent = DISCOUNTS[code] ?? 0;
  return sum - (sum * percent) / 100;
}
