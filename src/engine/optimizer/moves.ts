/** One change to a build for the optimizer to try next: targeted (from its diagnosis), a better spot, or a random tweak. */
import { buildSynergyReport } from '../effects/synergy';
import type { GameData, Item } from '../loader';
import { type Loadout, buildLoadout, buildValue } from '../loadout';
import type { ItemEffect, LayoutData, Profile } from '../model';
import type { Candidate, OptimizeOptions } from '../optimize';
import type { Rng } from '../rng';
import { availableSupplies, supplySummary } from '../validate';
import { type Fits, type Placement, bestSpot, distinctRotations, fixIdle, idleItems, sameShape, totalLinks } from './arrange';
import { boostsFor, buildSteals, countersFor, rolesOf } from './roles';

let nextId = 0;
const newId = (item: string) => `${item}#opt${++nextId}`;

export interface Move {
  placements: Placement[];
  change: string;
  reason: string;
  lo: Loadout;
  /** The item id taken out, for replacements. */
  replaced?: string;
}

/** A change that keeps the rule for all items together, if there is one (`itemsAllowed`). */
export function neighbour(rng: Rng, data: GameData, profile: Profile, base: LayoutData, cur: Candidate, opts: OptimizeOptions, shop: Item[], failed: Map<string, number>, fits: Fits): Move | null {
  for (let attempt = 0; attempt < 30; attempt++) {
    const m = anyNeighbour(rng, data, profile, base, cur, opts, shop, failed, fits);
    if (!m || !opts.itemsAllowed) return m;
    if (opts.itemsAllowed(m.placements.filter((p) => !p.supply && data.items.get(p.item)?.kind === 'item').map((p) => p.item))) return m;
  }
  return null;
}

/** One change to the current build: targeted (from its diagnosis), a re-place at the best spot, or a random tweak. */
function anyNeighbour(rng: Rng, data: GameData, profile: Profile, base: LayoutData, cur: Candidate, opts: OptimizeOptions, shop: Item[], failed: Map<string, number>, fits: Fits): Move | null {
  const placements = cur.placements;
  const { width, height } = buildLoadout(data, profile, { ...base, placements: [] }).bag;
  const nameOf = (p: Placement) => data.items.get(p.item)?.name ?? data.gear.get(p.item)?.name ?? p.item;
  const curLo = buildLoadout(data, profile, { ...base, placements });
  const steals = buildSteals(curLo);
  // Layout-only moves must not lose dot links: moving an item out of a glove's reach for nothing is never tried.
  const curLinks = totalLinks(curLo);
  const keepsLinks = (lo: Loadout) => totalLinks(lo) >= curLinks;
  const hasIdle = idleItems(data, curLo, placements.map((p) => ({ ...p, id: p.id ?? newId(p.item) }))).length > 0;
  const kinds0 = !opts.allowItemChanges
    ? ['replace_spot', 'replace_spot', 'replace_spot', 'move', 'move', 'swap', 'rotate']
    : opts.shopItems === false
    ? ['supply', 'supply', 'supply', 'supply', 'replace_spot', 'replace_spot', 'move', 'swap', 'rotate']
    : ['targeted', 'targeted', 'targeted', 'targeted', 'alternative', 'alternative', 'alternative', 'supply', 'supply', 'add', 'replace_spot', 'replace_spot', 'move', 'swap', 'rotate', 'replace'];
  // An item doing nothing is the first thing to look at.
  const kinds = hasIdle ? [...kinds0, 'idle', 'idle', 'idle', 'idle'] : kinds0;
  const current = buildValue(buildLoadout(data, profile, { ...base, placements })).total;
  const budget = opts.valueBudget ?? current;
  for (let attempt = 0; attempt < 60; attempt++) {
    const kind = rng.pick(kinds)!;
    const next = placements.map((p) => ({ ...p, id: p.id ?? newId(p.item) }));

    if (kind === 'targeted' || kind === 'replace') {
      const d = cur.diagnosis;
      // Weakness first when losing, strength first otherwise (70 / 30); then fall back through the other ideas.
      const losing = cur.winRate < 0.5 || (d.worst?.score ?? 0) < 0;
      const weakFirst = opts.goal === 'damage' ? false : losing ? rng.chance(75) : rng.chance(30);
      // For damage alone, nothing the enemy does needs an answer: only push my own damage.
      const counter = (opts.goal === 'damage' ? [] : (d.worst?.threats ?? [])).slice(0, 3).map((x) => ({
        want: countersFor(x.source),
        why: `counter: ${x.source} does ${(x.share * 100).toFixed(0)}% of the damage I take vs ${d.worst!.opponent}`,
      }));
      const push = d.strengths.slice(0, 3).map((x) => ({ want: boostsFor(x.source, data, steals), why: `push: ${x.source} is ${(x.share * 100).toFixed(0)}% of my damage` }));
      const ideas = kind === 'targeted' ? (weakFirst ? [...counter, ...push] : [...push, ...counter]) : [];
      let reason = 'random swap';
      let wanted: string[] = [];
      // Drop the weakest shop item (or a random one).
      // Items whose replacement already failed twice are left alone (they matter more than their numbers show).
      const weakIds = d.weakItems.map((w) => w.id).filter((id) => next.some((p) => p.id === id && (failed.get(p.item) ?? 0) < 2));
      const shopIdx = next.map((p, k) => [p, k] as const).filter(([p]) => !p.supply && data.items.get(p.item)?.kind === 'item');
      const pick = kind === 'targeted' && weakIds.length ? shopIdx.find(([p]) => p.id === weakIds[rng.int(Math.min(2, weakIds.length))]) : rng.pick(shopIdx);
      if (!pick) continue;
      const [old, k] = pick;
      const oldValue = data.items.get(old.item)!.value;
      let options = shop.filter((s) => s.id !== old.item && current - oldValue + s.value <= budget);
      if (kind === 'targeted') {
        let found = false;
        for (const idea of ideas) {
          const scored = options.map((s) => ({ s, n: [...rolesOf(s)].filter((r) => idea.want.includes(r)).length })).filter((x) => x.n > 0);
          if (!scored.length) continue;
          options = scored.sort((a, b) => b.n - a.n).slice(0, 12).map((x) => x.s);
          reason = idea.why;
          wanted = idea.want;
          found = true;
          break;
        }
        if (!found) continue; // no item for any idea within the budget: try another kind of change
      }
      const item = rng.pick(options);
      if (!item) continue;
      next[k] = { id: newId(item.id), item: item.id, x: old.x, y: old.y, rotation: old.rotation, supply: false };
      const spot = bestSpot(rng, fits, next, k, width, height);
      const fills = [...rolesOf(item)].filter((x) => wanted.includes(x));
      if (spot)
        return {
          placements: spot.placements,
          lo: spot.lo,
          change: `replace ${nameOf(old)} with ${item.name}`,
          reason: kind === 'targeted' ? `${reason} → ${item.name} (${fills.join(', ')}) for ${nameOf(old)}, which did the least` : reason,
          replaced: old.item,
        };
      continue;
    }

    if (kind === 'idle') {
      const idle = idleItems(data, curLo, next);
      const k = rng.pick(idle);
      if (k === undefined) continue;
      const fix = fixIdle(data, profile, base, fits, next, k, curLinks);
      if (fix) return { ...fix, reason: `an item doing nothing: ${fix.reason}` };
      continue;
    }

    if (kind === 'alternative') {
      // A different item doing a similar job, that still fits what the items pointing at it look for
      // (a Spell under Witch's Mirror and a staff stays a Spell).
      const lo = fits(next);
      if (!lo) continue;
      const shopIdx = next.map((p, k) => [p, k] as const).filter(([p]) => !p.supply && data.items.get(p.item)?.kind === 'item' && (failed.get(p.item) ?? 0) < 2);
      const pick = rng.pick(shopIdx);
      if (!pick) continue;
      const [old, k] = pick;
      const oldItem = data.items.get(old.item)!;
      const synergy = buildSynergyReport(lo);
      const needs: { from: string; tags: string[] }[] = [];
      for (const [yid, s] of synergy) {
        if (yid === old.id || !s.dotTargets.includes(old.id!)) continue;
        for (const e of (lo.entries.get(yid)?.def.effects ?? []) as ItemEffect[]) {
          for (const f of [e.uses_dots ? e.filter : undefined, e.watch === 'dots' || e.watch === 'self_and_dots' ? e.watch_filter : undefined, e.per_dot]) {
            if (f?.tags_any?.length && f.tags_any.some((tag) => oldItem.tags.includes(tag))) needs.push({ from: s.name.replace(/ #\d+$/, ''), tags: f.tags_any });
          }
        }
      }
      // …and it keeps doing what the old item did to the items under its own dots (a staff that activates Spells).
      const gives = (synergy.get(old.id!)?.gives ?? []).filter((g) => g.targets.length > 0).map((g) => g.effect);
      const doesSame = (s: Item) =>
        gives.every((g) =>
          (s.effects as ItemEffect[]).some(
            (e) => e.uses_dots && e.action === g.action && (!g.filter?.tags_any || !e.filter?.tags_any || e.filter.tags_any.some((tag) => g.filter!.tags_any!.includes(tag))),
          ),
        );
      const oldRoles = rolesOf(oldItem);
      const oldValue = oldItem.value;
      const scored = shop
        .filter((s) => s.id !== old.item && current - oldValue + s.value <= budget && needs.every((n) => n.tags.some((tag) => s.tags.includes(tag))) && doesSame(s))
        .map((s) => ({ s, n: s.tags.filter((tag) => oldItem.tags.includes(tag)).length + 2 * [...rolesOf(s)].filter((x) => oldRoles.has(x)).length }))
        .filter((x) => x.n > 0)
        .sort((a, b) => b.n - a.n)
        .slice(0, 10);
      const alt = rng.pick(scored)?.s;
      if (!alt) continue;
      next[k] = { id: newId(alt.id), item: alt.id, x: old.x, y: old.y, rotation: old.rotation, supply: false };
      let placed: { placements: Placement[]; lo: Loadout } | null = null;
      for (const rotation of [old.rotation, ...distinctRotations(data, alt.id)]) {
        const tryNext = next.slice();
        tryNext[k] = { ...next[k]!, rotation };
        const l = fits(tryNext);
        if (l) {
          placed = { placements: tryNext, lo: l };
          break;
        }
      }
      placed ??= bestSpot(rng, fits, next, k, width, height);
      if (!placed) continue;
      const keeps = [...new Set(needs.map((n) => `${n.from} (${n.tags.join('/')})`))];
      return {
        placements: placed.placements,
        lo: placed.lo,
        change: `replace ${nameOf(old)} with ${alt.name}`,
        reason: `alternative to ${nameOf(old)}${keeps.length ? `, still fits ${keeps.join(', ')}` : ''}${gives.length ? `; does the same to its dots (${[...new Set(gives.map((g) => g.action))].join(', ')})` : ''}`,
        replaced: old.item,
      };
    }

    if (kind === 'supply') {
      if (opts.startingEquipment === false) continue;
      // Starting equipment: swap one for another unlocked one, or bring one more, within Supply Ability.
      const sum = supplySummary(curLo);
      if (!sum) continue;
      const cost = (id: string) => data.config!.supply_cost[data.items.get(id)!.rarity];
      const have = new Set(next.filter((p) => p.supply).map((p) => p.item));
      const avail = availableSupplies(curLo).filter((a) => !have.has(a.item.id));
      const d = cur.diagnosis;
      const idea = opts.goal !== 'damage' && (cur.winRate < 0.5 || (d.worst?.score ?? 0) < 0) && d.worst?.threats[0] ? countersFor(d.worst.threats[0].source) : d.strengths[0] ? boostsFor(d.strengths[0].source, data, steals) : [];
      const rank = (items: typeof avail) => {
        const good = items.filter((a) => [...rolesOf(a.item)].some((x) => idea.includes(x)));
        return good.length ? good : items;
      };
      const work = (id: string) => {
        let w = 0;
        for (const o of cur.opponents) {
          const s = o.breakdown.items[id];
          if (s) w += s.damage + s.healing + s.block + s.statuses + s.moved;
        }
        return w;
      };
      const supplyIdx = next
        .map((p, k) => [p, k] as const)
        .filter(([p]) => p.supply && data.items.has(p.item))
        .sort((x, y) => work(x[0].id!) - work(y[0].id!));
      const swapOut = supplyIdx[rng.int(Math.min(2, supplyIdx.length))];
      if (!swapOut || rng.chance(30)) {
        const options = rank(avail.filter((a) => sum.used + a.cost <= sum.capacity));
        const a = rng.pick(options);
        if (!a) continue;
        const withNew = [...next, { id: newId(a.item.id), item: a.item.id, x: 0, y: 0, rotation: 0 as const, supply: true }];
        const spot = bestSpot(rng, fits, withNew, withNew.length - 1, width, height);
        if (spot) return { placements: spot.placements, lo: spot.lo, change: `bring ${a.item.name} (starting equipment)`, reason: `Supply Ability left (${sum.used} / ${sum.capacity})` };
        continue;
      }
      const [old, k] = swapOut;
      const options = rank(avail.filter((a) => sum.used - cost(old.item) + a.cost <= sum.capacity));
      const a = rng.pick(options);
      if (!a) continue;
      next[k] = { id: newId(a.item.id), item: a.item.id, x: old.x, y: old.y, rotation: old.rotation, supply: true };
      const spot = bestSpot(rng, fits, next, k, width, height);
      if (spot)
        return {
          placements: spot.placements,
          lo: spot.lo,
          change: `starting equipment: ${nameOf(old)} → ${a.item.name}`,
          reason: `${nameOf(old)} did the least of the starting equipment${idea.length ? ` (looking for ${idea.slice(0, 3).join(' / ')})` : ''}`,
          replaced: old.item,
        };
      continue;
    }

    if (kind === 'add') {
      const options = shop.filter((s) => current + s.value <= budget);
      const item = rng.pick(options);
      if (!item) continue;
      const withNew = [...next, { id: newId(item.id), item: item.id, x: 0, y: 0, rotation: 0 as const, supply: false }];
      const spot = bestSpot(rng, fits, withNew, withNew.length - 1, width, height);
      if (spot) return { placements: spot.placements, lo: spot.lo, change: `add ${item.name}`, reason: `value left in the budget (${budget - current})` };
      continue;
    }

    if (kind === 'replace_spot') {
      const k = rng.int(next.length);
      const p = next[k];
      if (!p) continue;
      const spot = bestSpot(rng, fits, next, k, width, height);
      if (!spot) continue;
      const q = spot.placements[k]!;
      if (q.x === p.x && q.y === p.y && sameShape(data, p.item, q.rotation, p.rotation)) continue;
      if (!keepsLinks(spot.lo)) continue;
      return { placements: spot.placements, lo: spot.lo, change: `move ${nameOf(p)} to (${q.x},${q.y})${q.rotation ? ` ${q.rotation}°` : ''}`, reason: 'best-linked spot for its dots' };
    }

    if (kind === 'move' || kind === 'rotate') {
      const i = rng.int(next.length);
      const p = next[i];
      if (!p) continue;
      const rots = distinctRotations(data, p.item);
      if (kind === 'rotate' && rots.length < 2) continue; // symmetric: rotating changes nothing
      for (let t = 0; t < 40; t++) {
        const cand = kind === 'move' ? { ...p, x: rng.int(width), y: rng.int(height), rotation: rots[rng.int(rots.length)]! } : { ...p, rotation: rots[rng.int(rots.length)]! };
        if (cand.x === p.x && cand.y === p.y && sameShape(data, p.item, cand.rotation, p.rotation)) continue;
        next[i] = cand;
        const lo = fits(next);
        if (lo && keepsLinks(lo)) return { placements: next, lo, change: kind === 'move' ? `move ${nameOf(p)} to (${cand.x},${cand.y})${cand.rotation ? ` ${cand.rotation}°` : ''}` : `rotate ${nameOf(p)} to ${cand.rotation}°`, reason: 'random tweak' };
      }
      continue;
    }

    // swap
    if (next.length < 2) continue;
    const [a, b] = rng.sample(next.map((_, k) => k), 2) as [number, number];
    const pa = next[a]!;
    const pb = next[b]!;
    if (pa.item === pb.item) continue;
    next[a] = { ...pa, x: pb.x, y: pb.y };
    next[b] = { ...pb, x: pa.x, y: pa.y };
    for (const ra of [pa.rotation, ...distinctRotations(data, pa.item)]) {
      next[a] = { ...next[a]!, rotation: ra };
      const lo = fits(next);
      if (lo && keepsLinks(lo)) return { placements: next, lo, change: `swap ${nameOf(pa)} ↔ ${nameOf(pb)}`, reason: 'random tweak' };
    }
  }
  return null;
}
