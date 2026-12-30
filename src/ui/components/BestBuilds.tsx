/**
 * The best build of each arena league (the owner's goal, 2026-12-29: "the perfect build for each stage of progression"):
 * its bag, gear, pets and links, how it does against the league's other builds, and the starting equipment to make it with.
 */
import { type CSSProperties, useMemo, useState } from 'react';
import { type ArenaEntry, type Limits, RANDOM, fromArenaBuild, guestRating, leagueList, leagueRatings, limitsOf, loadoutOf, sideOf } from '../../engine/arena/league';
import { shownRating } from '../../engine/arena/groups';
import { realismOf, realismText } from '../../engine/arena/realism';
import type { GameData } from '../../engine/loader';
import type { ArenaBuild } from '../../engine/model';
import { coinIcon, navIcon } from '../assets';
import { heroPic } from './ArenaSlots';
import { rarityColor } from './BagGrid';
import { Bag, BuildPics, PicRow, type Shown, twoRows, winTone } from './ArenaPics';
import { imageUrl } from '../staticData';

export function BestBuilds({ data, say, onTry }: { data: GameData; say: (text: string) => void; onTry: (league: string, entry: ArenaEntry) => void }) {
  const leagues = leagueList(data).filter((l) => l.id !== RANDOM);
  const [rich, setRich] = useState(false);
  return (
    <>
      <div className="tabs best-coins" role="tablist" aria-label="Coins">
        <button role="tab" aria-selected={!rich} className={rich ? '' : 'active'} title="The best builds a good player can really get out of the shop" onClick={() => setRich(false)}>
          <img src={coinIcon()} alt="" /> Achievable
        </button>
        <button role="tab" aria-selected={rich} className={rich ? 'active' : ''} title="The best build when it doesn't matter if the shop ever shows it" onClick={() => setRich(true)}>
          <img src={coinIcon()} alt="" /> Any items
        </button>
      </div>
      <div className="best-builds">
        {leagues.map((l) => (
          <League key={`${l.id}${rich}`} data={data} id={l.id} color={rarityColor(l.color)} rich={rich} say={say} onTry={onTry} />
        ))}
      </div>
    </>
  );
}

function League({ data, id, color, rich, say, onTry }: { say: (text: string) => void; data: GameData; id: string; color: string; rich: boolean; onTry: (league: string, entry: ArenaEntry) => void }) {
  const limits = useMemo(() => limitsOf(data, id)!, [data, id]);
  const builds = useMemo(() => data.arena_builds.filter((b) => b.league === id && !b.any_coins), [data, id]);
  const free = useMemo(() => data.arena_builds.find((b) => b.league === id && b.any_coins), [data, id]);
  /** Which build of the league is shown; -1 = the one that doesn't have to be realistic. */
  const [at, setAt] = useState(rich && free ? -1 : 0);
  const b = at < 0 ? free : builds[at];
  if (!b)
    return (
      <section className="panel best-league" aria-label={limits.name}>
        <h2 style={{ ['--rc' as string]: color } as CSSProperties}>{limits.name}</h2>
        <p className="small muted">No build yet.</p>
      </section>
    );
  return <Card data={data} say={say} limits={limits} color={color} b={b} at={at} builds={builds} free={rich ? free : undefined} noFree={rich && !free} onShow={setAt} onTry={() => onTry(id, fromArenaBuild(b))} />;
}

function Card({ data, limits, color, b, at, builds, free, noFree, say, onShow, onTry }: { say: (text: string) => void; data: GameData; limits: Limits; color: string; b: ArenaBuild; at: number; builds: ArenaBuild[]; free?: ArenaBuild; noFree: boolean; onShow: (i: number) => void; onTry: () => void }) {
  const entry = useMemo(() => fromArenaBuild(b), [b]);
  const loadout = useMemo(() => loadoutOf(data, sideOf(data, limits, entry)), [data, limits, entry]);
  const real = useMemo(() => realismOf(data, limits, entry, b.start), [data, limits, entry, b]);
  const hero = data.heroes.get(b.hero)!;
  const rating = useMemo(() => (b.any_coins ? guestRating(builds, b.wins ?? []) : leagueRatings(builds)[at]!), [builds, b, at]);
  const start = (b.start ?? []).map((id): Shown => {
    const i = data.items.get(id)!;
    return { key: id, label: i.name, src: i.image ? imageUrl(i.image) : undefined, color: rarityColor(i.rarity) };
  });
  return (
    <section className="panel best-league" aria-label={limits.name}>
      <header>
        <h2 style={{ ['--rc' as string]: color } as CSSProperties}>{limits.name}</h2>
        <button className={`real-button small ${winTone(real.realism)}`} title={realismText(data, real)} onClick={() => say(realismText(data, real))}>
          <img src={coinIcon()} alt="Coins" /> {real.cost} / {real.max}
          <span className="real-share">{Math.round(100 * real.realism)}%</span>
        </button>
        <button className="primary" onClick={onTry} title="Change it and test it against the league">
          Try it
        </button>
      </header>
      <div className="best-name">
        <img src={heroPic(hero)} alt="" />
        <span>
          <b>{hero.name}</b> <span className="muted">{limits.hero(hero.id)}★</span>
          <span className="small muted">{b.by ? `${b.name}, by ${b.by}` : b.name}</span>
        </span>
        <span className="best-average" title="Rating, up to 1000: how much it wins against its league. Beating a strong build counts more than beating a weak one, and builds that lose to the same thing share their weight">
          {shownRating(rating)}
          <small>rating</small>
        </span>
      </div>
      <Bag loadout={loadout} />
      <BuildPics data={data} limits={limits} entry={entry} />
      <PicRow label="Start with" pics={start} />
      <div className="small muted best-against">{noFree ? `Nothing beats the achievable one here. Wins against` : 'Wins against'}</div>
      <div className="arena-others" style={twoRows(builds.length + (free ? 1 : 0))} role="list" aria-label={`${limits.name} builds`}>
        {free && (
          <button role="listitem" className={`arena-other free${at < 0 ? ' shown' : ''}`} title="The best build with any items, achievable or not" onClick={() => onShow(-1)}>
            <img src={heroPic(data.heroes.get(free.hero)!)} alt="Any items" />
            <span>
              <img src={coinIcon()} alt="" />
            </span>
          </button>
        )}
        {builds.map((o, i) => {
          const h = data.heroes.get(o.hero)!;
          const w = (b.wins?.[i] ?? 50) / 100;
          return (
            <button key={i} role="listitem" className={`arena-other ${i === at ? 'shown' : winTone(w)}`} title={`${h.name}: ${o.name}${i === at ? '' : ` (wins ${Math.round(w * 100)}% against it)`}`} onClick={() => onShow(i)}>
              <img src={heroPic(h)} alt={h.name} />
              <span>{i === at ? '-' : `${Math.round(w * 100)}%`}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
