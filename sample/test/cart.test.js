import { test } from 'node:test';
import assert from 'node:assert/strict';
import { total } from '../src/cart.js';

test('applies a discount code', () => {
  assert.equal(total([{ price: 100, quantity: 1 }], 'WELCOME10'), 90);
});

test('multiplies by quantity', () => {
  assert.equal(total([{ price: 5, quantity: 3 }]), 15);
});
