import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Provider, getProviderConfig } from '../../src/model/providers.ts';

test('uses the local model by default', () => {
  assert.equal(getProviderConfig().name, Provider.OLLAMA);
});

test('has a complete config for every provider', () => {
  for (const name of Object.values(Provider)) {
    const config = getProviderConfig(name);
    assert.equal(config.name, name);
    assert.ok(config.url && config.model && config.hint);
  }
});

test('rejects an unknown provider', () => {
  assert.throws(() => getProviderConfig('nope'), /Unknown provider "nope".*ollama, openrouter/);
});
