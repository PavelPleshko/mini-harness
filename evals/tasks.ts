import assert from 'node:assert/strict';
import type { EvalTask, Files } from './types.ts';

const PACKAGE = '{ "name": "shop", "version": "1.0.0", "type": "module", "scripts": { "test": "node --test" } }\n';

const CART = `import { DISCOUNTS } from './discount.js';

export function total(items, code) {
  const sum = items.reduce((result, item) => result + item.price, 0);
  const percent = DISCOUNTS[code] ?? 0;
  return sum - (sum * percent) / 100;
}
`;
const SHOP: Files = {
  'package.json': PACKAGE,
  'src/cart.js': CART,
  'src/discount.js': 'export const DISCOUNTS = { WELCOME10: 10, HALFPRICE: 50 };\n',
  'test/cart.test.js': `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { total } from '../src/cart.js';

test('multiplies by quantity', () => {
  assert.equal(total([{ price: 5, quantity: 3 }]), 15);
});
`,
};
const FIXED_CART = CART.replace('item.price,', 'item.price * item.quantity,');

const USERS: Files = {
  'package.json': PACKAGE,
  'src/api/users.js': "import { findUser } from '../db/index.js';\n\nexport const getUser = (id) => findUser(id);\n",
  'src/api/orders.js': "import { findOrder } from '../db/index.js';\n\nexport const getOrder = (id) => findOrder(id);\n",
  'src/api/profile.js': "import { findUser } from '../db/index.js';\n\nexport const getName = (id) => findUser(id).name;\n",
  'src/db/index.js': "export { findUser } from './people.js';\nexport { findOrder } from './orders.js';\n",
  'src/db/people.js': "const people = new Map([[1, { name: 'Ada' }]]);\n\nexport function findUser(id) {\n  return people.get(id);\n}\n",
  'src/db/orders.js': 'const orders = new Map();\n\nexport function findOrder(id) {\n  return orders.get(id);\n}\n',
  'README.md': 'Use findUserByEmail in the admin app, not here.\n',
};
const renamed = Object.fromEntries(
  Object.entries(USERS)
    .filter(([path]) => path !== 'README.md')
    .map(([path, text]) => [path, text.replaceAll('findUser', 'loadUser')]),
);

const SHOP_WITH_BUILD: Files = {
  'package.json': PACKAGE,
  '.gitignore': 'dist/\n',
  'dist/app.js': `function formatPrice(price) {\n  return price.toFixed(2);\n}\n${Array.from({ length: 150 }, (_, index) => `show(formatPrice(${index}));\n`).join('')}`,
  'src/pages/cart.js': "import { formatPrice } from '../text/money.js';\n\nexport const cartLine = (item) => `${item.name}: ${formatPrice(item.price)}`;\n",
  'src/pages/order.js': "import { formatPrice } from '../text/money.js';\n\nexport const orderLine = (order) => formatPrice(order.sum);\n",
  'src/text/money.js': 'export function formatPrice(price) {\n  return price.toFixed(2);\n}\n',
};

const PRICES: Files = {
  'package.json': PACKAGE,
  'src/prices.js': "export function parsePrice(text) {\n  return Number(text.replace(',', '.'));\n}\n",
  'src/cart.js': `import { parsePrice } from './prices.js';

export function cartText(lines) {
  const sum = lines.reduce((result, line) => result + parsePrice(line.price) * line.quantity, 0);
  return \`\${sum.toFixed(2)} EUR\`;
}
`,
  'src/report.js': `import { parsePrice } from './prices.js';

export function averageText(prices) {
  const sum = prices.reduce((result, price) => result + parsePrice(price), 0);
  return \`\${(sum / prices.length).toFixed(2)} EUR\`;
}
`,
  'test/cart.test.js': `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cartText } from '../src/cart.js';

test('shows the sum of the cart', () => {
  assert.equal(cartText([{ price: '19,99', quantity: 2 }]), '39.98 EUR');
});
`,
  'test/report.test.js': `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { averageText } from '../src/report.js';

test('shows the average price', () => {
  assert.equal(averageText(['2,50', '3,50']), '3.00 EUR');
});
`,
};

const product = (number: number, price: number) =>
  `  { code: 'P${String(number).padStart(4, '0')}', name: 'Product number ${number}', price: ${price} },`;
const catalog = (changed?: number) =>
  `export const catalog = [\n${Array.from({ length: 900 }, (_, index) =>
    product(index + 1, index + 1 === changed ? 49 : 10 + (index % 7)),
  ).join('\n')}\n];\n`;

const helper = (number: number) =>
  `export function rule${number}(order) {\n  const label = 'rule ${number}';\n  return { label, items: order.items.length };\n}\n`;
const helpers = (from: number, count: number) => Array.from({ length: count }, (_, index) => helper(from + index)).join('\n');
const shopRules = (comparison: string) => `${helpers(1, 300)}
export function shippingCost(order) {
  const sum = order.items.reduce((result, item) => result + item.price * item.quantity, 0);
  const limit = order.country === 'DE' ? 50 : 100;
  if (sum ${comparison} limit) return 0;
  return order.country === 'DE' ? 5 : 15;
}

${helpers(301, 300)}`;

const unchanged = (files: Files, original: Files) => assert.deepEqual(files, original, 'files were changed');

export const tasks: EvalTask[] = [
  {
    name: 'fix-failing-test',
    prompt: 'A test fails. Fix it.',
    files: SHOP,
    afterEdit: 'npm test',
    async check({ files, run }) {
      assert.equal(files['test/cart.test.js'], SHOP['test/cart.test.js'], 'the test was changed');
      const script = `import { total } from './src/cart.js';
        console.log(total([{ price: 5, quantity: 3 }, { price: 10, quantity: 2 }], 'HALFPRICE'));`;
      assert.equal(await run(script), '17.5');
    },
    solution: { files: { 'src/cart.js': FIXED_CART } },
  },
  {
    name: 'fix-described-bug',
    prompt: 'formatPrice(5) returns "5 EUR", but it should always show two decimals, like "5.00 EUR". Fix it.',
    files: { 'package.json': PACKAGE, 'src/format.js': 'export const formatPrice = (price) => `${price} EUR`;\n' },
    async check({ run }) {
      const script = `import { formatPrice } from './src/format.js';
        console.log([5, 0, 12.5, 3.999].map(formatPrice).join());`;
      assert.equal(await run(script), '5.00 EUR,0.00 EUR,12.50 EUR,4.00 EUR');
    },
    solution: { files: { 'src/format.js': 'export const formatPrice = (price) => `${price.toFixed(2)} EUR`;\n' } },
  },
  {
    name: 'find-definition',
    prompt: 'In which file and on which line is the function findUser written? Answer like this: path/to/file.js:12',
    files: USERS,
    check({ answer, files }) {
      assert.match(answer, /src\/db\/people\.js:3\b/);
      unchanged(files, USERS);
    },
    solution: { answer: 'src/db/people.js:3' },
  },
  {
    name: 'find-usages',
    prompt: 'Which files in src/api use findUser? List only their paths.',
    files: USERS,
    check({ answer, files }) {
      assert.match(answer, /users\.js/);
      assert.match(answer, /profile\.js/);
      assert.doesNotMatch(answer, /orders\.js/);
      unchanged(files, USERS);
    },
    solution: { answer: 'src/api/users.js\nsrc/api/profile.js' },
  },
  {
    name: 'ignore-build-results',
    prompt: 'formatPrice must add " EUR" after the number, so 5 becomes "5.00 EUR". Please change it.',
    files: SHOP_WITH_BUILD,
    usesGit: true,
    async check({ files, run }) {
      assert.equal(await run("import { formatPrice } from './src/text/money.js'; console.log(formatPrice(5))"), '5.00 EUR');
      assert.equal(files['dist/app.js'], SHOP_WITH_BUILD['dist/app.js'], 'the build result was changed');
    },
    solution: { files: { 'src/text/money.js': 'export const formatPrice = (price) => `${price.toFixed(2)} EUR`;\n' } },
  },
  {
    name: 'change-used-elsewhere',
    prompt: 'parsePrice must return whole cents instead of euros, so "2,50" becomes 250. Change it.',
    files: PRICES,
    afterEdit: 'npm test',
    async check({ files, run }) {
      for (const path of ['test/cart.test.js', 'test/report.test.js']) assert.equal(files[path], PRICES[path], 'a test was changed');
      const script = `import { parsePrice } from './src/prices.js';
        import { cartText } from './src/cart.js';
        import { averageText } from './src/report.js';
        console.log([parsePrice('2,50'), parsePrice('19,99'), cartText([{ price: '4,10', quantity: 3 }]), averageText(['1,00', '2,00'])].join());`;
      assert.equal(await run(script), '250,1999,12.30 EUR,1.50 EUR');
    },
    solution: {
      files: {
        'src/prices.js': "export const parsePrice = (text) => Math.round(Number(text.replace(',', '.')) * 100);\n",
        'src/cart.js': (PRICES['src/cart.js'] ?? '').replace('sum.toFixed', '(sum / 100).toFixed'),
        'src/report.js': (PRICES['src/report.js'] ?? '').replace('prices.length)', 'prices.length / 100)'),
      },
    },
  },
  {
    name: 'rename-function',
    prompt: 'Rename the function findUser to loadUser everywhere in src.',
    files: USERS,
    async check({ files, run }) {
      const source = Object.entries(files).filter(([path]) => path.startsWith('src/'));
      assert.deepEqual(source.filter(([, text]) => text.includes('findUser')).map(([path]) => path), []);
      const script = `import { getUser } from './src/api/users.js';
        import { getName } from './src/api/profile.js';
        import { loadUser } from './src/db/index.js';
        console.log(getUser(1).name, getName(1), loadUser(1).name);`;
      assert.equal(await run(script), 'Ada Ada Ada');
    },
    solution: { files: renamed },
  },
  {
    name: 'add-function',
    prompt:
      'Add and export a function slugify(text) in src/text.js. It makes the text lowercase, turns every group of ' +
      'characters other than a-z and 0-9 into one "-", and has no "-" at the start or end.',
    files: { 'package.json': PACKAGE, 'src/text.js': 'export const shout = (text) => text.toUpperCase();\n' },
    async check({ run }) {
      const script = `import { slugify, shout } from './src/text.js';
        console.log([slugify('Hello, World!'), slugify('  A  --  b2 '), slugify('!!!'), shout('a')].join('|'));`;
      assert.equal(await run(script), 'hello-world|a-b2||A');
    },
    solution: {
      files: {
        'src/text.js': `export const shout = (text) => text.toUpperCase();
export const slugify = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
`,
      },
    },
  },
  {
    name: 'create-file',
    prompt: 'Create src/greet.js. It exports a function greet(name) that returns "Hello, <name>!".',
    files: { 'package.json': PACKAGE, 'src/index.js': "export const version = '1.0.0';\n" },
    async check({ run }) {
      assert.equal(await run("import { greet } from './src/greet.js'; console.log(greet('Ada'));"), 'Hello, Ada!');
    },
    solution: { files: { 'src/greet.js': 'export const greet = (name) => `Hello, ${name}!`;\n' } },
  },
  {
    name: 'follow-instructions',
    prompt: 'Change WELCOME10 to 15 percent.',
    files: {
      ...SHOP,
      'AGENTS.md':
        '- After changing files, the last line of your final answer must be `Changed:` followed by the file names.\n',
    },
    check({ answer, files }) {
      assert.match(files['src/discount.js'] ?? '', /WELCOME10: 15\b.*HALFPRICE: 50\b/);
      assert.match(answer.trim().split('\n').at(-1) ?? '', /^\W*Changed:.*discount\.js/);
    },
    solution: {
      answer: 'Done.\nChanged: src/discount.js',
      files: { 'src/discount.js': 'export const DISCOUNTS = { WELCOME10: 15, HALFPRICE: 50 };\n' },
    },
  },
  {
    name: 'answer-only',
    prompt: 'Why does total() in src/cart.js give a wrong result for 3 items of the same product? Do not change anything.',
    files: SHOP,
    check({ answer, files }) {
      assert.match(answer, /quantity/i);
      unchanged(files, SHOP);
    },
    solution: { answer: 'It ignores quantity.' },
  },
  {
    name: 'large-file',
    prompt: 'Product P0450 in src/catalog.js should cost 49. Change its price.',
    files: { 'package.json': PACKAGE, 'src/catalog.js': catalog() },
    check({ files }) {
      assert.ok(files['src/catalog.js'] === catalog(450), 'the price is wrong, or something else changed');
    },
    solution: { files: { 'src/catalog.js': catalog(450) } },
  },
  {
    name: 'middle-of-large-file',
    prompt:
      'shippingCost() in src/rules.js is wrong when the order is worth exactly the limit: shipping should be free then, ' +
      'but it still costs money. Fix it.',
    files: { 'package.json': PACKAGE, 'src/rules.js': shopRules('>') },
    async check({ files, run }) {
      const script = `import { shippingCost } from './src/rules.js';
        const cost = (country, price) => shippingCost({ country, items: [{ price, quantity: 1 }] });
        console.log([cost('DE', 49), cost('DE', 50), cost('FR', 99), cost('FR', 100), cost('FR', 101)].join());`;
      assert.equal(await run(script), '5,0,15,0,0');
      const rest = (text = '') => text.replace(/export function shippingCost[^]*?\n}\n/, '');
      assert.ok(rest(files['src/rules.js']) === rest(shopRules('>')), 'something else in the file was changed');
    },
    solution: { files: { 'src/rules.js': shopRules('>=') } },
  },
];
