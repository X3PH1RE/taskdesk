// The phones read GET /api/providers.inUse. Web and desktop apply the same rule to streaming vendor statuses.
import { byRoom, roomOf } from './suborder.ts';
import { providerLimit } from './vendors.ts';
import { capHit } from './provideraccount.ts';
import type { ProviderStatus } from './api.ts';

/** One account of an agent as the providers list shows it (an agent with one sign-in: the agent itself). */
export type InUseAccount = { id: string; ready: boolean; limited: boolean; /** room left in percent (suborder.ts roomOf), for "Most room left" */ room?: number | null };
/** An agent in the person's view: Claude (its usable account is the active Claude account) or another one. */
export type InUseAgent = { id: string; claude?: boolean; accounts: InUseAccount[] };
export type InUse = { agent: string; account: string };

/**
 * The account the next new task takes, or null when none can take one.
 * - `use`: the person's fixed default (⇧A); null or Automatic: none.
 * - `subscriptions`: the person's subscriptions (agent ids) in their order: Automatic starts on the first with room,
 *   and a task whose agent is out moves on in this order (server/fallback.ts).
 * - Claude's account id is `claude`: the clients mark the active Claude account.
 * - `by`: the person's fallback rule: `order` takes the subscriptions in their order, `room` the account with the most
 *   room left first (runner.ts pickSubscription).
 * A fixed default comes first (its accounts in order, runner.ts pickAccount); while none of its accounts has room, the
 * subscriptions. When nothing has room the fixed default's first account keeps it (a new task starts there and waits);
 * Automatic then has none.
 */
export function inUseOf(agents: readonly InUseAgent[], use: { provider: string } | null, subscriptions: readonly string[], by: 'order' | 'room' = 'order', preferred?: InUse | null): InUse | null {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const fixed = use && use.provider !== 'auto' && byId.has(use.provider) ? use.provider : null;
  const of = (agent: InUseAgent, a: InUseAccount): InUse => ({ agent: agent.id, account: agent.claude ? 'claude' : a.id });
  const freeIn = (agent: InUseAgent | undefined) => (agent ? agent.accounts.filter((a) => a.ready && !a.limited).map((a) => of(agent, a)) : []);
  if (preferred && subscriptions.includes(preferred.agent)) {
    const match = freeIn(byId.get(preferred.agent)).find((a) => a.agent === 'claude' || a.account === preferred.account);
    if (match) return match;
  }
  const own = freeIn(fixed ? byId.get(fixed) : undefined)[0];
  if (own) return own;
  const subs = subscriptions.filter((id) => id !== fixed).map((id) => byId.get(id));
  const free = subs.flatMap(freeIn);
  if (by === 'room' && free.length > 1) {
    const room = new Map<string, number | null>(subs.flatMap((agent) => (agent ? agent.accounts.map((a) => [`${agent.id}/${a.id}`, a.room ?? null] as [string, number | null]) : [])));
    const key = (x: InUse) => `${x.agent}/${x.account}`;
    const order = byRoom(free.map(key), (k) => room.get(k) ?? null);
    return free.find((x) => key(x) === order[0])!;
  }
  if (free[0]) return free[0];
  const first = fixed ? byId.get(fixed)?.accounts[0] : undefined;
  return fixed && first ? { agent: fixed, account: byId.get(fixed)!.claude ? 'claude' : first.id } : null;
}

/** Whether a row carries "In use": a Claude account row (`active` from /api/accounts) or another agent's account row.
 *  `inUse` undefined (a server from before it): the row's own old rule (`fallback`). */
export function rowInUse(inUse: InUse | null | undefined, row: { claude: true; active: boolean } | { claude?: false; id: string }, fallback: boolean): boolean {
  if (inUse === undefined) return fallback;
  if (!inUse) return false;
  return row.claude ? inUse.agent === 'claude' && row.active : inUse.account === row.id;
}

type Status = Pick<ProviderStatus, 'id' | 'ready' | 'usage' | 'limitedUntil' | 'cap'> & { accounts?: Status[]; canTakeNew?: boolean };

/**
 * inUseOf from the providers list as GET /api/providers folds it (one entry per agent, its accounts inside): an
 * account has room while it is ready, not limited and under its usage cap; Claude counts as one account, the active
 * one (`claudeRoom`: its room left, for "Most room left"). The server (routes/accounts.ts) and the web call this.
 */
export function inUseFromStatuses(providers: readonly Status[], use: { provider: string; model?: string } | null | undefined, subscriptions: readonly string[], by: 'order' | 'room', claudeRoom: number | null, now = Date.now(), preferred?: InUse | null): InUse | null {
  const room = (a: Status) => ({ id: a.id, ready: a.ready && a.canTakeNew !== false, limited: !!providerLimit(a, now) || !!capHit(a, now), room: a.id === 'claude' ? claudeRoom : roomOf(a.usage, now) });
  const agents = providers.map((p) => (p.id === 'claude' ? { id: p.id, claude: true, accounts: [room(p)] } : { id: p.id, accounts: (p.accounts?.length ? p.accounts : [p]).map(room) }));
  const fixed = use && use.provider !== 'auto' && use.model !== 'auto' ? { provider: use.provider.replace(/^(codex|antigravity)-\d+$/, '$1') } : null;
  return inUseOf(agents, fixed, subscriptions, by, preferred);
}
