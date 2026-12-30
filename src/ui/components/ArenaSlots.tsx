/**
 * What an arena puzzle's build brings besides its items: hero, gear, pets and skill links, as the same picture slots and
 * popouts as everywhere. The stars and rarities are the league's, so there's nothing to set but which.
 */
import { type ArenaEntry, type Limits, gearIds, linkChoices, mythicPieces } from '../../engine/arena/league';
import type { GameData, Gear, Hero } from '../../engine/loader';
import { CLASSES } from '../../engine/model';
import { assetUrl, classIcon, petCostIcon } from '../assets';
import { imageUrl } from '../staticData';
import { rarityColor } from './BagGrid';
import { petCost, sortPets } from './SetupEditors';
import { Chips, PicGrid, PicGroups, SlotHost } from './SlotPopout';
import { type SlotTile, SlotTiles, useOpenSlot } from './SlotTiles';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const heroPic = (h: Hero) => (h.icon ? assetUrl(h.icon) : classIcon(h.class));
export const gearPic = (g: Gear | undefined) => (g?.icon ? imageUrl(g.icon) : undefined);

export interface ArenaEdits {
  onHero: (id: string) => void;
  onGear: (slot: Gear['slot'], index: number, to: string | null) => void;
  onMythic: (id: string, on: boolean) => void;
  onPets: (ids: string[]) => void;
  onLinks: (ids: string[]) => void;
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
              return { value: p.id, label: p.name, src: assetUrl(p.icon), color: rarityColor(p.rarity), badge: `${limits.pet(p.id)}★`, disabled: over || (p.id !== now && entry.pets.includes(p.id)), title: `${p.name}, ${cost(p.id)} points${p.role === 'economy' ? ' (only helps the realism)' : ''}${over ? ' (not enough points left)' : ''}` };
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
  const from = (skill: string) => [...data.heroes.values()].find((h) => h.skill_links.some((l) => l.skill === skill));
  const tiles = data.config!.heroes.skill_link_stars.map((stars, i): SlotTile => {
    const key = `link${i}`;
    if (i >= count) return { key, label: `Link slot ${i + 1}: opens at ${stars}★`, empty: true, glyph: 'link', dim: true, locked: true, disabled: true, badge: `${stars}★` };
    const l = entry.links[i];
    const h = l ? from(l) : undefined;
    return h ? { key, label: `Link slot ${i + 1}: ${data.skills.get(l!)?.name ?? l}, from ${h.name}`, src: heroPic(h), glyph: 'link' } : { key, label: `Link slot ${i + 1}: empty`, empty: true, glyph: 'link', disabled: i > entry.links.length };
  });
  const i = open ? Number(open.slice(4)) : -1;
  const now = entry.links[i] ?? null;
  const options = [...data.heroes.values()]
    .filter((h) => h.class === me.class && h.id !== me.id)
    .flatMap((h) => h.skill_links.map((l) => ({ value: l.skill, label: `${data.skills.get(l.skill)?.name ?? l.skill} (${h.name})`, src: heroPic(h), badge: `${l.stars}★`, locked: !skills.includes(l.skill), disabled: l.skill !== now && entry.links.includes(l.skill), title: `${data.skills.get(l.skill)?.name ?? l.skill}, from ${h.name}${skills.includes(l.skill) ? '' : `: needs ${l.stars}★, ${h.name} has ${limits.hero(h.id)}★ here`}` })));
  const text = now ? from(now)?.skills.find((s) => s.id === now)?.text : undefined;
  return (
    <SlotHost className="link-host" tiles={<SlotTiles label="Link slots" tiles={tiles} open={open} onOpen={setOpen} />} open={!!open} title="Skill link" onClose={() => setOpen(null)}>
      <PicGrid label="Skill links" options={options} value={now} onPick={(v) => onLinks(now ? entry.links.map((l) => (l === now ? v : l)) : [...entry.links, v])} onNone={now ? () => onLinks(entry.links.filter((l) => l !== now)) : undefined} noneLabel="No link" />
      {now && (
        <div className="popout-details small">
          <b>{data.skills.get(now)?.name ?? now}</b> <span className="muted">from {from(now)?.name}</span>
          {text && <div className="muted">{text}</div>}
        </div>
      )}
    </SlotHost>
  );
}
