import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inUseOf, rowInUse, type InUseAgent } from './inuse.ts';

const acct = (id: string, ready = true, limited = false): { id: string; ready: boolean; limited: boolean; room?: number | null } => ({ id, ready, limited });
const claude = (ready = true, limited = false): InUseAgent => ({ id: 'claude', claude: true, accounts: [acct('claude', ready, limited)] });
const codex = (...accounts: ReturnType<typeof acct>[]): InUseAgent => ({ id: 'codex', accounts });

test('Automatic: the first subscription with room, only one across all agents', () => {
  const agents = [claude(), codex(acct('codex'), acct('codex-2'))];
  assert.deepEqual(inUseOf(agents, null, ['claude', 'codex']), { agent: 'claude', account: 'claude' });
  assert.deepEqual(inUseOf(agents, { provider: 'auto' }, ['codex', 'claude']), { agent: 'codex', account: 'codex' });
});

test('Automatic: Claude out moves it to the next subscription, its first account with room', () => {
  const agents = [claude(true, true), codex(acct('codex', true, true), acct('codex-2', false), acct('codex-3'))];
  assert.deepEqual(inUseOf(agents, null, ['claude', 'codex']), { agent: 'codex', account: 'codex-3' });
});

test('a fixed default comes first, also before the subscription order', () => {
  const agents = [claude(), codex(acct('codex'))];
  assert.deepEqual(inUseOf(agents, { provider: 'codex' }, ['claude', 'codex']), { agent: 'codex', account: 'codex' });
  const router = { id: 'openrouter', accounts: [acct('openrouter')] };
  assert.deepEqual(inUseOf([...agents, router], { provider: 'openrouter' }, ['claude', 'codex']), { agent: 'openrouter', account: 'openrouter' });
});

test('a fixed default without room: the first subscription with room; none: the default keeps it', () => {
  const agents = [claude(), codex(acct('codex', true, true))];
  assert.deepEqual(inUseOf(agents, { provider: 'codex' }, ['claude', 'codex']), { agent: 'claude', account: 'claude' });
  const out = [claude(true, true), codex(acct('codex', true, true))];
  assert.deepEqual(inUseOf(out, { provider: 'codex' }, ['claude', 'codex']), { agent: 'codex', account: 'codex' });
  assert.equal(inUseOf(out, null, ['claude', 'codex']), null);
});

test('a default whose provider is gone counts as Automatic', () => {
  assert.deepEqual(inUseOf([claude()], { provider: 'gone' }, ['claude']), { agent: 'claude', account: 'claude' });
});

test('rows: Claude by its active account, the others by id; an older server keeps the old rule', () => {
  const inUse = { agent: 'codex', account: 'codex-2' };
  assert.equal(rowInUse(inUse, { claude: true, active: true }, true), false);
  assert.equal(rowInUse(inUse, { id: 'codex-2' }, false), true);
  assert.equal(rowInUse(inUse, { id: 'codex' }, true), false);
  assert.equal(rowInUse({ agent: 'claude', account: 'claude' }, { claude: true, active: true }, false), true);
  assert.equal(rowInUse({ agent: 'claude', account: 'claude' }, { claude: true, active: false }, false), false);
  assert.equal(rowInUse(null, { id: 'codex' }, true), false);
  assert.equal(rowInUse(undefined, { id: 'codex' }, true), true);
});

test('"Most room left": the free account with the most room, across agents; a fixed default still first', () => {
  const agents: InUseAgent[] = [
    { id: 'claude', claude: true, accounts: [{ ...acct('claude'), room: 20 }] },
    codex({ ...acct('codex'), room: 50 }, { ...acct('codex-2'), room: 90 }, { ...acct('codex-3', true, true), room: 100 }),
  ];
  assert.deepEqual(inUseOf(agents, null, ['claude', 'codex'], 'room'), { agent: 'codex', account: 'codex-2' });
  assert.deepEqual(inUseOf(agents, null, ['claude', 'codex'], 'order'), { agent: 'claude', account: 'claude' });
  assert.deepEqual(inUseOf(agents, { provider: 'claude' }, ['claude', 'codex'], 'room'), { agent: 'claude', account: 'claude' });
});

test('a manual pick lasts until exhausted, without changing order or most room left', () => {
  const pick = { agent: 'codex', account: 'codex-2' };
  const agents = [claude(), codex({ ...acct('codex'), room: 90 }, { ...acct('codex-2'), room: 10 })];
  const order = ['claude', 'codex'];
  for (const by of ['order', 'room'] as const) assert.deepEqual(inUseOf(agents, null, order, by, pick), pick);
  agents[1].accounts[1].limited = true;
  assert.equal(inUseOf(agents, null, order, 'order', pick)?.agent, 'claude');
  assert.equal(inUseOf(agents, null, order, 'room', pick)?.account, 'codex');
});
