/**
 * What an arena puzzle's build brings besides its items: hero, gear, pets and skill links, as the same picture slots and
 * popouts as everywhere. The stars and rarities are the league's, so there's nothing to set but which.
 */
import { type CSSProperties, useMemo, useState } from 'react';
import { type ArenaEntry, type Limits, SKIN_SLOTS, blessingChoices, blessingOf, blessingText, gearIds, linkChoices, linkInfo, mythicPieces, sideOf, skinChoices, loadoutOf } from '../../engine/arena/league';
import type { GameData, Gear, Hero } from '../../engine/loader';
import { activeSkins } from '../../engine/combat/setup';
import { CLASSES } from '../../engine/model';
import { assetUrl, classIcon, dragonGem, petCostIcon } from '../assets';
import { skinSkillText } from '../state/skinText';
import { imageUrl } from '../staticData';
import { TrashIcon } from './BuildPicker';
import { IconText } from '../keywordIcons';
import { rarityColor } from './BagGrid';
import { blessingHow, blessingSimulated } from './BlessingsEditor';
import { petCost, sortPets } from './PetsEditor';
import { Chips, PicGrid, PicGroups, SlotHost } from './SlotPopout';
import { type SlotTile, SlotTiles, useOpenSlot } from './SlotTiles';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const heroPic = (h: Hero) => (h.icon ? assetUrl(h.icon) : classIcon(h.class));
export const gearPic = (g: Gear | undefined) => (g?.icon ? imageUrl(g.icon) : undefined);

interface ArenaEdits {
  onHero: (id: string) => void;
  onGear: (slot: Gear['slot'], index: number, to: string | null) => void;
  onMythic: (id: string, on: boolean) => void;
  onPets: (ids: string[]) => void;
  onLinks: (ids: string[]) => void;
  onBlessings: (ids: string[]) => void;
  onSkins: (ids: string[]) => void;
}

const SLOTS: { slot: Gear['slot']; index: number; name: string }[] = [
  { slot: 'weapon', index: 0, name: 'Weapon' },
  { slot: 'shield', index: 0, name: 'Shield' },
  { slot: 'ring', index: 0, name: 'Ring 1' },
  { slot: 'ring', index: 1, name: 'Ring 2' },
  { slot: 'glove', index: 0, name: 'Glove 1' },
  { slot: 'glove', index: 1, name: 'Glove 2' },
];
const inSlot = (e: ArenaEntry, slot: Gear['slot'], i: number) => (slot === 'weapon' ? e.gear.weapon : slot === 'shield' ? e.gear.shield : (slot === 'ring' ? e.gear.rings : e.gear.gloves)[i]) ?? null;

export function ArenaSlots({ data, limits, entry, edit }: { data: GameData; limits: Limits; entry: ArenaEntry; edit: ArenaEdits }) {
  return (
    <div className="arena-slots">
      <HeroSlot data={data} limits={limits} entry={entry} onHero={edit.onHero} />
      <GearSlots data={data} limits={limits} entry={entry} edit={edit} />
      <PetSlots data={data} limits={limits} entry={entry} onPets={edit.onPets} />
      <LinkSlots data={data} limits={limits} entry={entry} onLinks={edit.onLinks} />
      <SkinSlots data={data} limits={limits} entry={entry} onSkins={edit.onSkins} />
      <BlessingSlots data={data} limits={limits} entry={entry} onBlessings={edit.onBlessings} />
    </div>
  );
}

function HeroSlot({ data, limits, entry, onHero }: { data: GameData; limits: Limits; entry: ArenaEntry; onHero: (id: string) => void }) {
  const [open, setOpen] = useOpenSlot();
  const hero = data.heroes.get(entry.hero)!;
  return (
    <SlotHost
      tiles={<SlotTiles label="Hero slot" tiles={[{ key: 'hero', label: `Hero: ${hero.name} ${limits.hero(hero.id)}★`, src: heroPic(hero), color: rarityColor(hero.rarity), badge: `${limits.hero(hero.id)}★` }]} open={open} onOpen={setOpen} />}
      open={!!open}
      title="Hero"
      onClose={() => setOpen(null)}
    >
      <PicGroups
        label="Heroes"
        value={hero.id}
        groups={CLASSES.map((c) => ({
          name: cap(c),
          options: [...data.heroes.values()].filter((h) => h.class === c).map((h) => ({ value: h.id, label: h.name, title: `${h.name} ${limits.hero(h.id)}★`, src: heroPic(h), color: rarityColor(h.rarity), badge: `${limits.hero(h.id)}★` })),
        }))}
        onPick={onHero}
      />
    </SlotHost>
  );
}

function GearSlots({ data, limits, entry, edit }: { data: GameData; limits: Limits; entry: ArenaEntry; edit: ArenaEdits }) {
  const [open, setOpen] = useOpenSlot();
  const all = gearIds(entry.gear).length;
  const free = limits.mythic === null ? 0 : limits.mythic - mythicPieces(entry);
  const rarity = (id: string) => (limits.mythic !== null && entry.mythic.includes(id) ? 'mythic' : limits.rarity(id));
  const tiles = SLOTS.map(({ slot, index, name }): SlotTile => {
    const id = inSlot(entry, slot, index);
    const g = id ? data.gear.get(id) : undefined;
    return g ? { key: `${slot}${index}`, label: `${name}: ${g.name}, ${cap(rarity(g.id))}`, src: gearPic(g), color: rarityColor(rarity(g.id)) } : { key: `${slot}${index}`, label: `${name}: empty`, empty: true, glyph: slot };
  });
  const at = SLOTS.find((s) => `${s.slot}${s.index}` === open);
  const now = at ? inSlot(entry, at.slot, at.index) : null;
  /** Two of the same ring or glove are fine, and share their rarity. */
  const copies = gearIds(entry.gear).filter((g) => g === now).length;
  const options = at ? [...data.gear.values()].filter((g) => g.slot === at.slot && g.shape).sort((a, b) => Number(b.s_rank) - Number(a.s_rank)) : [];
  return (
    <SlotHost className="arena-gear" tiles={<SlotTiles label="Gear slots" tiles={tiles} open={open} onOpen={setOpen} />} open={!!at} title={at?.name ?? ''} onClose={() => setOpen(null)}>
      {at && (
        <>
          <PicGrid
            label={at.name}
            value={now}
            options={options.map((g) => ({ value: g.id, label: g.name, src: gearPic(g), color: rarityColor(limits.mythic === null ? limits.rarity(g.id) : g.id === now ? rarity(g.id) : 'legendary'), corner: g.s_rank ? 'S' : undefined, title: limits.mythic === null ? `${g.name}, ${cap(limits.rarity(g.id))}` : g.name }))}
            onPick={(id) => edit.onGear(at.slot, at.index, id)}
            onNone={now ? () => edit.onGear(at.slot, at.index, null) : undefined}
            noneLabel="No gear here"
          />
          {now && (
            <div className="popout-details">
              <div className="row small">
                <b>{data.gear.get(now)?.name}</b>
                {!!limits.mythic && limits.mythic < SLOTS.length && (
                  <>
                    <Chips
                      label="Rarity"
                      value={rarity(now)}
                      options={[
                        { value: 'legendary', label: 'Legendary', color: rarityColor('legendary') },
                        { value: 'mythic', label: 'Mythic', color: rarityColor('mythic'), disabled: rarity(now) !== 'mythic' && free < copies, title: free < copies ? `Only ${limits.mythic} pieces can be Mythic: make another one Legendary first` : undefined },
                      ]}
                      onPick={(r) => edit.onMythic(now, r === 'mythic')}
                    />
                    <span className="muted">
                      {mythicPieces(entry)} / {Math.min(limits.mythic, all)} Mythic
                    </span>
                  </>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </SlotHost>
  );
}

function PetSlots({ data, limits, entry, onPets }: { data: GameData; limits: Limits; entry: ArenaEntry; onPets: (ids: string[]) => void }) {
  const [open, setOpen] = useOpenSlot();
  const cfg = data.config!.pets;
  const cost = (id: string) => petCost(data, id, limits.pet(id));
  const used = entry.pets.reduce((a, id) => a + cost(id), 0);
  const i = open ? Number(open.slice(3)) : -1;
  const now = entry.pets[i] ?? null;
  const tiles = Array.from({ length: cfg.max_equipped }, (_, k): SlotTile => {
    const p = entry.pets[k] ? data.pets.get(entry.pets[k]!) : undefined;
    return p ? { key: `pet${k}`, label: `Pet ${k + 1}: ${p.name} ${limits.pet(p.id)}★`, src: assetUrl(p.icon), color: rarityColor(p.rarity), badge: `${limits.pet(p.id)}★`, cost: cost(p.id) } : { key: `pet${k}`, label: 'Add a pet', empty: true, glyph: 'pet', disabled: k > entry.pets.length };
  });
  // Shop pets too (owner, 2026-12-30: "include econ pets"): they do nothing in the fights, and say so.
  const pets = sortPets([...data.pets.values()]).filter((p) => !p.ignored);
  const left = cfg.activation_points - used + (now ? cost(now) : 0);
  return (
    <SlotHost
      className="pet-host"
      tiles={<SlotTiles label="Pet slots" tiles={tiles} open={open} onOpen={setOpen} />}
      open={!!open}
      title={
        <>
          Pets{' '}
          <span className="pet-points" title="Activation points">
            <img src={petCostIcon()} alt="Pet points" />
            {used} / {cfg.activation_points}
          </span>
        </>
      }
      onClose={() => setOpen(null)}
    >
      <PicGroups
        label="Pets"
        value={now}
        groups={[...new Set(pets.map((p) => p.rarity))].map((r) => ({
          name: cap(r),
          color: rarityColor(r),
          options: pets
            .filter((p) => p.rarity === r)
            .map((p) => {
              const over = cost(p.id) > left && p.id !== now;
              return { value: p.id, label: p.name, src: assetUrl(p.icon), color: rarityColor(p.rarity), badge: `${limits.pet(p.id)}★`, disabled: over || (p.id !== now && entry.pets.includes(p.id)), title: `${p.name}, ${cost(p.id)} points${p.role === 'economy' ? ' (only helps to afford the bag)' : ''}${over ? ' (not enough points left)' : ''}` };
            }),
        }))}
        onPick={(id) => onPets(now ? entry.pets.map((p) => (p === now ? id : p)) : [...entry.pets, id])}
        onNone={now ? () => (onPets(entry.pets.filter((p) => p !== now)), setOpen(null)) : undefined}
        noneLabel="Remove pet"
      />
    </SlotHost>
  );
}

function LinkSlots({ data, limits, entry, onLinks }: { data: GameData; limits: Limits; entry: ArenaEntry; onLinks: (ids: string[]) => void }) {
  const [open, setOpen] = useOpenSlot();
  const { open: count, skills } = linkChoices(data, limits, entry.hero);
  const me = data.heroes.get(entry.hero)!;
  const tiles = data.config!.heroes.skill_link_stars.map((stars, i): SlotTile => {
    const key = `link${i}`;
    if (i >= count) return { key, label: `Link slot ${i + 1}: opens at ${stars}★`, empty: true, glyph: 'link', dim: true, locked: true, disabled: true, badge: `${stars}★` };
    const l = entry.links[i];
    const link = l ? linkInfo(data, l) : undefined;
    return link?.hero ? { key, label: `Link slot ${i + 1}: ${link.name}, from ${link.hero.name} (${link.stars}★)`, src: heroPic(link.hero), glyph: 'link', badge: `${link.stars}★` } : { key, label: `Link slot ${i + 1}: empty`, empty: true, glyph: 'link', disabled: i > entry.links.length };
  });
  const i = open ? Number(open.slice(4)) : -1;
  const now = entry.links[i] ?? null;
  const options = [...data.heroes.values()]
    .filter((h) => h.class === me.class && h.id !== me.id)
    .flatMap((h) => h.skill_links.map((l) => ({ value: l.skill, label: `${data.skills.get(l.skill)?.name ?? l.skill} (${h.name})`, src: heroPic(h), badge: `${l.stars}★`, locked: !skills.includes(l.skill), disabled: l.skill !== now && entry.links.includes(l.skill), title: `${data.skills.get(l.skill)?.name ?? l.skill}, from ${h.name}${skills.includes(l.skill) ? '' : `: needs ${l.stars}★, ${h.name} has ${limits.hero(h.id)}★ here`}` })));
  const text = now ? linkInfo(data, now).hero?.skills.find((s) => s.id === now)?.text : undefined;
  return (
    <SlotHost className="link-host" tiles={<SlotTiles label="Link slots" tiles={tiles} open={open} onOpen={setOpen} />} open={!!open} title="Skill link" onClose={() => setOpen(null)}>
      <PicGrid label="Skill links" options={options} value={now} onPick={(v) => onLinks(now ? entry.links.map((l) => (l === now ? v : l)) : [...entry.links, v])} onNone={now ? () => onLinks(entry.links.filter((l) => l !== now)) : undefined} noneLabel="No link" />
      {now && (
        <div className="popout-details small">
          <b>{data.skills.get(now)?.name ?? now}</b> <span className="muted">from {linkInfo(data, now).hero?.name}</span>
          {text && <div className="muted">{text}</div>}
        </div>
      )}
    </SlotHost>
  );
}

/** All blessings behind one gem: their rarity and values are the league's, so there's only which. */
function BlessingSlots({ data, limits, entry, onBlessings }: { data: GameData; limits: Limits; entry: ArenaEntry; onBlessings: (ids: string[]) => void }) {
  const [open, setOpen] = useOpenSlot();
  const hero = data.heroes.get(entry.hero)!;
  const own = entry.blessings ?? [];
  // The slot being filled: the first empty one, or the one clicked.
  const [at, setAt] = useState<number | null>(null);
  const now = at !== null && at < own.length ? own[at]! : null;
  const all = blessingChoices(data, hero.id);
  const groups = [
    { name: `${hero.name} only`, list: all.filter((b) => b.kind === 'unique') },
    { name: `${cap(hero.class)} only`, list: all.filter((b) => b.kind === 'class') },
    { name: 'Any hero', list: all.filter((b) => b.kind === 'common') },
  ];
  const full = own.length >= limits.blessings && !now;
  const def = now ? data.blessings.get(now) : undefined;
  return (
    <SlotHost
      className="blessing-host arena-blessings"
      tiles={<SlotTiles label="Blessings" tiles={[{ key: 'blessings', label: `Blessings: ${own.map((id) => blessingText(data, limits, id)).join(', ') || 'none'}`, src: dragonGem(hero.class), dim: !own.length, badge: `${own.length}/${limits.blessings}` }]} open={open} onOpen={(k) => (setAt(own.length >= limits.blessings ? 0 : null), setOpen(k))} />}
      open={!!open}
      title={`Blessings ${own.length} / ${limits.blessings}`}
      onClose={() => setOpen(null)}
    >
      <div className="blessing-pop">
        <div className="blessing-slots" role="tablist" aria-label="Blessing slots">
          {Array.from({ length: limits.blessings }, (_, i) => {
            const id = own[i];
            const on = now ? i === at : i === own.length;
            return (
              <div key={i} role="none" className="blessing-slot-row">
                <button role="tab" aria-selected={on} disabled={!id && i > own.length} className={`blessing-slot${on ? ' on' : ''}${id ? '' : ' empty'}`} style={id ? ({ ['--rc' as string]: rarityColor(blessingOf(data, limits, id)?.rarity ?? 'common') } as CSSProperties) : undefined} onClick={() => setAt(id ? i : null)}>
                  {id ? <span className="blessing-slot-name">{data.blessings.get(id)?.kind === 'unique' ? '★ ' : ''}{blessingText(data, limits, id)}</span> : <span className="muted">+ Empty slot</span>}
                </button>
                {id && (
                  <button className="icon-button delete" aria-label={`Remove ${data.blessings.get(id)?.name ?? id}`} title={`Remove ${data.blessings.get(id)?.name ?? id}`} onClick={() => (setAt(null), onBlessings(own.filter((_, k) => k !== i)))}>
                    <TrashIcon />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="blessing-edit">
          {groups.map(({ name, list }) =>
            list.length ? (
              <div key={name} className="blessing-group">
                <div className="pic-group-name">{name}</div>
                <Chips
                  label={name}
                  value={now ?? ''}
                  options={list.map((b) => {
                    const rare = !blessingOf(data, limits, b.id);
                    const taken = b.kind === 'unique' && b.id !== now && own.includes(b.id);
                    return { value: b.id, label: b.kind === 'unique' ? `★ ${b.name}` : b.name, disabled: rare || taken || full, title: rare ? `Too rare for ${limits.name}` : full ? 'All slots are full: pick one on the left to change it' : blessingText(data, limits, b.id) };
                  })}
                  onPick={(id) => onBlessings(now ? own.map((x, i) => (i === at ? id : x)) : [...own, id])}
                />
              </div>
            ) : null,
          )}
          {def && (
            <div className="popout-details small">
              <b>{blessingText(data, limits, def.id)}</b> <span className="muted">{blessingSimulated(def) ? blessingHow(def, data) : 'Not simulated'}</span>
            </div>
          )}
        </div>
      </div>
    </SlotHost>
  );
}

function SkinSlots({ data, limits, entry, onSkins }: { data: GameData; limits: Limits; entry: ArenaEntry; onSkins: (ids: string[]) => void }) {
  const [open, setOpen] = useOpenSlot();
  const own = entry.skins ?? [];
  // A quest about the bag that this bag doesn't meet: the skin does nothing.
  const working = useMemo(() => new Set(activeSkins(loadoutOf(data, sideOf(data, limits, entry))).map((s) => s.skin.id)), [data, limits, entry]);
  const color = (id: string) => rarityColor(data.skins.get(id)?.rarity ?? 'legendary');
  const tiles = Array.from({ length: SKIN_SLOTS }, (_, i): SlotTile => {
    const s = own[i] ? data.skins.get(own[i]!) : undefined;
    return s ? { key: `skin${i}`, label: `Skin ${i + 1}: ${s.name} ${limits.skin(s.id)}★${working.has(s.id) ? '' : ", this bag doesn't meet its quest"}`, src: assetUrl(s.icon), color: color(s.id), dim: !working.has(s.id), badge: `${limits.skin(s.id)}★` } : { key: `skin${i}`, label: `Skin ${i + 1}: empty`, empty: true, glyph: 'skin', disabled: i > own.length };
  });
  const now = open ? (own[Number(open.slice(4))] ?? null) : null;
  const s = now ? data.skins.get(now) : undefined;
  return (
    <SlotHost className="skin-host" tiles={<SlotTiles label="Skin slots" tiles={tiles} open={open} onOpen={setOpen} />} open={!!open} title="Skin" onClose={() => setOpen(null)}>
      <PicGrid
        className="skin-pics"
        label="Skins"
        value={now}
        options={skinChoices(data, entry.hero).map((k) => ({ value: k.id, label: k.name, src: assetUrl(k.icon), color: color(k.id), badge: `${limits.skin(k.id)}★`, disabled: k.id !== now && own.includes(k.id), title: `${k.skill!.name} (${k.name})${k.shop_coins ? ', only helps to afford the bag' : k.status === 'shop' ? ', does nothing here' : k.status === 'needs_values' ? ', not simulated' : ''}` }))}
        onPick={(id) => onSkins(now ? own.map((x) => (x === now ? id : x)) : [...own, id])}
        onNone={now ? () => onSkins(own.filter((x) => x !== now)) : undefined}
        noneLabel="No skin"
      />
      {s?.skill && (
        <div className="popout-details small">
          <b>{s.skill.name}</b> <span className="muted">{s.name}</span>
          <div className="muted">
            <IconText text={skinSkillText(s, limits.skin(s.id))} />
          </div>
          <div className={working.has(s.id) ? 'muted' : 'warn'}>
            Quest{working.has(s.id) ? '' : ' (not met by this bag)'}: {s.skill.quest}
          </div>
        </div>
      )}
    </SlotHost>
  );
}
