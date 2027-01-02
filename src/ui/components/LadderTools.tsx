/** The build ladder's search bar: text, sorting, my Mythics, kinds of builds, what a build loses to, and a lowest and highest for every metric (state/ladderSearch.ts). */
import { heroPic } from '../assets';
import { type CSSProperties, type ReactNode, useState } from 'react';
import type { ShownBuild } from '../../engine/arena/ladder';
import type { GameData, Gear } from '../../engine/loader';
import { kindsIn } from '../state/ladderKinds';
import { METRICS, type LadderSearch, NO_SEARCH, boxFiltersOn, filtersOn, metricOf } from '../state/ladderSearch';
import { gearPic } from './ArenaSlots';
import { rarityColor } from './BagGrid';
import { nameOf } from './LadderBuild';
import { NumInput } from './NumInput';
import { PicSelect } from './PicSelect';
import { SearchInput } from './SearchInput';
import { Chips, SlotHost, ToggleChip } from './SlotPopout';

const SLOTS: { slot: Gear['slot']; name: string }[] = [
  { slot: 'weapon', name: 'Weapons' },
  { slot: 'shield', name: 'Shields' },
  { slot: 'ring', name: 'Rings' },
  { slot: 'glove', name: 'Gloves' },
];

export function LadderTools({ data, search, onSearch, shown, builds, onEnter }: { onEnter: () => void; data: GameData; search: LadderSearch; onSearch: (s: LadderSearch) => void; shown: number; builds: readonly ShownBuild[] }) {
  const [open, setOpen] = useState<'mine' | 'filters' | null>(null);
  const set = (s: Partial<LadderSearch>) => onSearch({ ...search, ...s });
  const kinds = kindsIn(data, builds);
  const popout = (id: 'mine' | 'filters', name: string, on: number, title: string, children: ReactNode) => (
    <SlotHost
      tiles={
        <button className={on ? 'active' : ''} aria-expanded={open === id} title={title} onClick={() => setOpen(open === id ? null : id)}>
          {name}
          {!!on && <span className="ladder-count">{on}</span>}
        </button>
      }
      open={open === id}
      title={name}
      onClose={() => setOpen(null)}
    >
      {children}
    </SlotHost>
  );
  return (
    <div className="ladder-tools" role="search" aria-label="Search builds">
      <SearchInput className="ladder-text" value={search.text} onChange={(e) => set({ text: e.target.value })} placeholder="Hero, item, gear, pet, player…" aria-label="Search builds by what's in them" title="Everything you type has to be in the build. A comma separates names: parting rose, mimic" />
      <span className="ladder-sort">
        <PicSelect label="Sort by" value={search.sort} options={METRICS.map((m) => ({ value: m.id, label: m.name }))} onChange={(sort) => set({ sort })} picSize={0} />
        <button className="icon-button" aria-label={search.up ? 'Lowest first' : 'Highest first'} title={`${metricOf(search.sort).name}: ${search.up ? 'lowest' : 'highest'} first. Click to turn it round`} onClick={() => set({ up: !search.up })}>
          {search.up ? '↑' : '↓'}
        </button>
      </span>
      {popout('mine', 'My Mythics', Number(search.mine.on), 'Only builds your Mythic gear can make', <MyMythics data={data} mine={search.mine} onMine={(mine) => set({ mine })} />)}
      {popout(
        'filters',
        'Filters',
        boxFiltersOn(search),
        'What kind of build it is, what it loses to, and a lowest and highest for every number',
        <div className="ladder-filters">
          <div className="ladder-loses" title="Only builds that lose more than half their fights against this one">
            <span className="small">Loses to</span>
            <PicSelect label="Loses to" value={search.losesTo} placeholder="Any build" options={[...builds].sort((a, b) => a.place - b.place).map((b) => ({ value: b.code, label: nameOf(data, b), src: heroPic(data.heroes.get(b.entry.hero)!), tag: `number ${b.place}` }))} onChange={(losesTo) => set({ losesTo })} />
          </div>
          {kinds.length > 0 && (
            <div className="ladder-kinds" role="group" aria-label="Kind of build">
              {kinds.map(({ id, kind, count }) => (
                <ToggleChip key={id} on={search.kinds.includes(id)} title={`${kind.title}: ${count} of ${builds.length} builds. With more than one picked, a build has to be all of them`} onChange={(on) => set({ kinds: on ? [...search.kinds, id] : search.kinds.filter((k) => k !== id) })}>
                  <img src={kind.icon} alt="" />
                  {kind.name}
                </ToggleChip>
              ))}
            </div>
          )}
          <Ranges ranges={search.ranges} onRanges={(r) => set({ ranges: r })} />
        </div>,
      )}
      <button onClick={onEnter} title="Paste a build's code, set its HP and ATK, and get the command that adds it">Enter a build</button>
      {filtersOn(search) > 0 && (
        <>
          <button onClick={() => onSearch({ ...search, text: '', ranges: NO_SEARCH.ranges, losesTo: NO_SEARCH.losesTo, kinds: NO_SEARCH.kinds, mine: { ...search.mine, on: false } })} title="Show every build again. Your Mythics stay saved">
            Show all
          </button>
          <span className="small muted">
            {shown} of {builds.length}
          </span>
        </>
      )}
    </div>
  );
}

function MyMythics({ data, mine, onMine }: { data: GameData; mine: LadderSearch['mine']; onMine: (m: LadderSearch['mine']) => void }) {
  const cfg = data.config!.gear;
  const top = (cfg.max_tier.mythic ?? 0) * cfg.mythic_copies_per_plus;
  // One more with each click, as many as can be worn, then none. The first pick switches the search on.
  const more = (g: Gear) => {
    const n = ((mine.have[g.id] ?? 0) + 1) % (cfg.slots[g.slot] + 1);
    const { [g.id]: _, ...rest } = mine.have;
    onMine({ ...mine, on: true, have: n ? { ...rest, [g.id]: n } : rest });
  };
  return (
    <div className="ladder-mine">
      <ToggleChip on={mine.on} onChange={(on) => onMine({ ...mine, on })}>
        Only builds I can make
      </ToggleChip>
      <div className="ladder-copies" title="They work for any weapon, so it's one number. Every + of a Mythic weapon needs one">
        <span className="small">Extra Mythic copies</span>
        <Chips label="Extra Mythic copies" options={Array.from({ length: top + 1 }, (_, n) => ({ value: n, label: n === top ? `${n} or more` : String(n) }))} value={Math.min(mine.copies, top)} onPick={(copies) => onMine({ ...mine, on: true, copies })} />
      </div>
      {SLOTS.map(({ slot, name }) => (
        <div key={slot} className="pic-group">
          <div className="pic-group-name">{name}</div>
          <div className="gear-pics ladder-gear" role="group" aria-label={`My Mythic ${name.toLowerCase()}`}>
            {[...data.gear.values()]
              .filter((g) => g.slot === slot && g.shape)
              .sort((a, b) => Number(b.s_rank) - Number(a.s_rank))
              .map((g) => {
                const n = mine.have[g.id] ?? 0;
                return (
                  <button key={g.id} className={`gear-pic${n ? ' picked' : ''}`} aria-pressed={n > 0} aria-label={`${g.name}${n > 1 ? ` ×${n}` : ''}`} title={`${g.name}${n ? `: I have ${n}` : ''}`} style={{ ['--rc' as string]: rarityColor('mythic') } as CSSProperties} onClick={() => more(g)}>
                    <img src={gearPic(g)} alt="" />
                    {n > 1 && <span className="pic-badge">×{n}</span>}
                  </button>
                );
              })}
          </div>
        </div>
      ))}
    </div>
  );
}

function Ranges({ ranges, onRanges }: { ranges: LadderSearch['ranges']; onRanges: (r: LadderSearch['ranges']) => void }) {
  const change = (id: string, end: 'min' | 'max', text: string) => {
    const { [id]: mine = {}, ...rest } = ranges;
    const next = { ...mine };
    if (text === '') delete next[end];
    else next[end] = Number(text);
    onRanges(Object.keys(next).length ? { ...rest, [id]: next } : rest);
  };
  return (
    <div className="ladder-ranges">
      {METRICS.map((m) => (
        <div key={m.id} className="ladder-range" role="group" aria-label={m.name} title={m.title}>
          <span className="small">
            {m.name}
            {m.unit && <span className="muted"> {m.unit}</span>}
          </span>
          <NumInput allowEmpty value={ranges[m.id]?.min} placeholder="min" aria-label={`${m.name}: at least`} onChange={(e) => change(m.id, 'min', e.target.value)} />
          <NumInput allowEmpty value={ranges[m.id]?.max} placeholder="max" aria-label={`${m.name}: at most`} onChange={(e) => change(m.id, 'max', e.target.value)} />
        </div>
      ))}
    </div>
  );
}
