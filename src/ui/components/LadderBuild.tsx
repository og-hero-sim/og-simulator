/**
 * One build of the ladder in full (the owner, 2027-01-01: "Let me click on one of these builds to see a full breakdown of the matchups and
 * exact stats and gear and stuff"): its bag, everything it brings with names, stars and rarities, where its coins come from, what it
 * wins against every other build, and its exact stats, item by item.
 */
import { useEffect, useMemo, useRef } from 'react';
import type { ShownBuild } from '../../engine/arena/ladder';
import { gearIds, loadoutOf, sideOf, soldGear, tallyText } from '../../engine/arena/league';
import { priceOf, priceText, suggestedCoins } from '../../engine/arena/realism';
import { withPetSpawns } from '../../engine/combat/spawns';
import { shopOf } from '../../engine/economy';
import type { GameData } from '../../engine/loader';
import { formatShown } from '../../engine/numbers';
import { coinIcon, statusIcon, heroPic } from '../assets';
import { Bag, BuildPics, winTone } from './ArenaPics';
import { StatTile } from './Chips';
import { AccountStats, ItemStats } from './DetailedStats';
import { Dialog } from './Dialog';
import { Kinds } from './LadderKinds';

/** "Rose: Spike"; many builds were named with their hero already. */
export function nameOf(data: GameData, b: ShownBuild): string {
  const hero = `${data.heroes.get(b.entry.hero)!.name}:`;
  return b.name.startsWith(hero) ? b.name : `${hero} ${b.name}`;
}

/** Every other build with the % this one wins against it, the hardest first. */
export const matchupsOf = (builds: readonly ShownBuild[], b: ShownBuild) => builds.flatMap((o) => (o.at === b.at ? [] : [{ o, w: b.wins[o.at]! }])).sort((x, y) => x.w - y.w || x.o.place - y.o.place);

export function LadderBuild({ data, b, builds, action, onPick, onClose }: { data: GameData; b: ShownBuild; builds: readonly ShownBuild[]; /** What its card's button does. */ action: { label: string; onClick: () => void }; onPick: (code: string) => void; onClose: () => void }) {
  const { limits, entry } = b;
  // As it goes into a fight: with what its pets and skins put in the bag.
  const loadout = useMemo(() => withPetSpawns(loadoutOf(data, sideOf(data, limits, entry))).loadout, [data, limits, entry]);
  const price = useMemo(() => priceOf(data, limits, entry), [data, limits, entry]);
  const sold = soldGear(entry);
  const from = priceText(data, price);
  const foes = matchupsOf(builds, b);
  const beaten = foes.filter((f) => f.w > 50).length;
  const average = foes.length ? foes.reduce((a, f) => a + f.w, 0) / foes.length : null;
  const suggested = suggestedCoins(data, limits, entry);
  const { hp, atk, initial_block: block } = loadout.profile.basic_stats;
  // Another build starts at its top, with its main button ready and no matchup marked.
  const all = useRef<HTMLDivElement>(null);
  useEffect(() => {
    all.current?.closest('.dialog')?.querySelector<HTMLElement>('button.primary')?.focus({ preventScroll: true });
    all.current?.scrollTo?.(0, 0);
  }, [b.code]);
  return (
    <Dialog title={nameOf(data, b)} onCancel={onClose} actions={[{ ...action, kind: 'primary' }]} cancelLabel="Close" className="arena-look fought ladder-look">
      <div className="ladder-look-all" ref={all}>
        <Kinds data={data} b={b} />
        <div className="stat-tiles small-tiles">
          <StatTile label="Elo" value={b.rating ?? '-'} sub={`number ${b.place} of ${builds.length}`} />
          <StatTile label="Beats" value={`${beaten}/${foes.length}`} sub={average === null ? undefined : `${Math.round(average)}% on average`} />
          <StatTile icon={coinIcon()} label="Coins" value={price.cost} sub={`aim for ~${suggested}`} />
          {b.achievable !== undefined && <StatTile label="Achievable" value={`${b.achievable}%`} sub="of it in a good run" />}
          <StatTile icon={statusIcon('HP')} label="HP" value={formatShown(Number(hp))} sub={Number(hp) === limits.stats!.hp ? undefined : `${formatShown(limits.stats!.hp)} without blessings`} />
          <StatTile icon={statusIcon('Attack')} label="ATK" value={formatShown(Number(atk))} />
          <StatTile icon={statusIcon('Block')} label="Block" value={formatShown(Number(block))} />
        </div>
        <div className="arena-look-in">
          <div>
            <Bag loadout={loadout} />
            {from && (
              <p className="small muted ladder-price">
                <img src={coinIcon()} alt="Coins" /> {price.cost} = {from}
              </p>
            )}
            {sold.length > 0 && (
              <p className="small muted ladder-price">
                <img src={coinIcon()} alt="Coins" /> Sells {tallyText(sold.map((i) => data.gear.get(gearIds(entry.gear)[i]!)!.name))}: +{sold.length * shopOf(data).gear_sells_for} to spend
              </p>
            )}
            <BuildPics key={b.code} data={data} limits={limits} entry={entry} levels full />
          </div>
          <div>
            <h3>Matchups, hardest first</h3>
            <div className="ladder-foes" role="list" aria-label="Matchups">
              {foes.map(({ o, w }) => (
                <div key={o.code} role="listitem">
                  <button onClick={() => onPick(o.code)} title={`Wins ${Math.round(w)}% against ${nameOf(data, o)}, number ${o.place}. Click to see that build`}>
                    <img src={heroPic(data.heroes.get(o.entry.hero)!)} alt="" />
                    <span>{nameOf(data, o)}</span>
                    <b className={winTone(w / 100)}>{Math.round(w)}%</b>
                  </button>
                </div>
              ))}
            </div>
            <AccountStats loadout={loadout} />
          </div>
        </div>
        <ItemStats key={b.code} loadout={loadout} label={nameOf(data, b)} />
      </div>
    </Dialog>
  );
}
