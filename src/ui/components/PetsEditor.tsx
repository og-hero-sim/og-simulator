/** The Pets box, and what pets cost to bring. */
import { IconText } from '../keywordIcons';
import { Chips, PicGroups, SlotHost, StarChips, ToggleChip } from './SlotPopout';
import { lastingSpawns } from '../../engine/combat/spawns';
import type { GameData } from '../../engine/loader';
import { PetRarity, type Profile } from '../../engine/model';
import { petSkillText } from '../state/petText';
import { rarityColor } from './BagGrid';
import { imageUrl } from '../staticData';
import { PicSelect } from './PicSelect';
import { assetUrl, petCostIcon } from '../assets';
import { type SlotTile, SlotTiles, useOpenSlot } from './SlotTiles';
import type { Update } from './setupTypes';

/** Mythic → rare, then by name. */
export function sortPets<T extends { name: string; rarity: string }>(pets: T[]): T[] {
  const rarities: readonly string[] = PetRarity.options;
  const rank = (r: string) => rarities.indexOf(r);
  return [...pets].sort((a, b) => rank(b.rarity) - rank(a.rarity) || a.name.localeCompare(b.name));
}

export function petCost(data: GameData, id: string, stars: number): number {
  const pet = data.pets.get(id);
  if (!pet) return 0;
  return Math.max(0, pet.activation_cost + pet.star_effects.filter((s) => s.stars <= stars).reduce((a, s) => a + (s.activation_cost_delta ?? 0), 0));
}

/** Active pets' activation cost against the points every hero has per run (a double-up build: config dual_hero.pet_activation_points). */
export function petPoints(data: GameData, profile: Profile, dual = false): { used: number; max: number } {
  const cfg = data.config!;
  return { used: profile.pets.filter((p) => p.active).reduce((a, p) => a + petCost(data, p.id, p.stars), 0), max: dual ? cfg.dual_hero.pet_activation_points : cfg.pets.activation_points };
}

/**
 * How many of a pet's lasting spawns (Large Venomous Spiders) this build has from earlier rounds; they start the fight
 * hatched, also with the pet switched off (user, 2026-12-24). Any number can be picked: too many for the round only gets a warning (validate.ts).
 */
function KeptSpawns({ data, pet, onPick }: { data: GameData; pet: Profile['pets'][number]; onPick: (n: number) => void }) {
  const def = data.pets.get(pet.id);
  const lasting = def ? lastingSpawns(def, pet)[0] : undefined;
  if (!lasting) return null;
  const spawn = data.items.get(lasting.stays_as);
  const name = spawn?.name ?? lasting.stays_as;
  const from = data.items.get(lasting.item)?.name ?? lasting.item;
  const top = Math.max(data.config!.pets.lasting_spawns.max, lasting.kept);
  return (
    <div className="row small kept-spawns" title={`${name}s from earlier rounds: they start the fight hatched, also with the pet off. With it on, this round's ${from} comes on top.`}>
      {spawn?.image && <img src={imageUrl(spawn.image)} alt="" />}
      <span>Already hatched</span>
      <Chips label={`${name}s already hatched`} options={Array.from({ length: top + 1 }, (_, n) => ({ value: n, label: String(n) }))} value={lasting.kept} onPick={onPick} />
    </div>
  );
}

export function PetsEditor({ data, profile, update, dual = false, compact = false, off = false }: { /** The mode has no pets (raids): greyed, nothing to click. */ off?: boolean; data: GameData; profile: Profile; update: Update; dual?: boolean; compact?: boolean }) {
  const cfg = data.config!;
  const { used, max } = petPoints(data, profile, dual);
  const sorted = sortPets([...data.pets.values()]);
  const [openSlot, setOpenSlot] = useOpenSlot();
  const addPet = () =>
    update((p) => {
      // Pets I own first.
      const pick = [...p.owned_pets.map((o) => o.id), ...sorted.map((d) => d.id)].find((id) => data.pets.has(id) && !p.pets.some((x) => x.id === id));
      if (!pick) return;
      p.pets.push({ id: pick, stars: p.owned_pets.find((o) => o.id === pick)?.stars ?? 0, active: true });
    });
  const tiles: SlotTile[] = [
    ...profile.pets.map((pet, i) => {
      const d = data.pets.get(pet.id);
      return { key: `pet${i}`, label: `Pet ${i + 1}: ${d?.name ?? pet.id} ${pet.stars}★${pet.active ? '' : ' (not active)'}`, src: assetUrl(d?.icon), color: d ? rarityColor(d.rarity) : undefined, badge: `${pet.stars}★`, dim: !pet.active,
        cost: petCost(data, pet.id, pet.stars),
        // Turn a pet on / off from its tile, without opening it (user, 2026-12-14).
        toggle: { on: pet.active, label: `Activate ${d?.name ?? pet.id}`, onChange: (v: boolean) => update((p) => void (p.pets[i]!.active = v)) },
      };
    }),
    ...Array.from({ length: Math.max(0, cfg.pets.max_equipped - profile.pets.length) }, (_, k) => ({ key: `add${k}`, label: 'Add a pet', empty: true, glyph: 'pet' })),
  ];
  if (off) {
    return (
      <div className="pets-off" title="Pets can't be on in raids">
        <SlotTiles label="Pet slots" className="pet-slots" tiles={tiles.map(({ toggle: _t, ...t }) => ({ ...t, dim: true, disabled: true }))} open={null} onOpen={() => {}} />
      </div>
    );
  }
  if (compact) {
    // A slot opens the picture picker beside it, pets split by rarity (user, 2026-12-13: never an automatic pick).
    const i = openSlot?.startsWith('pet') ? Number(openSlot.slice(3)) : -1;
    const pet = i >= 0 ? profile.pets[i] : undefined;
    const def = pet ? data.pets.get(pet.id) : undefined;
    const shown = def && pet ? petSkillText(def.skill.text, def.star_effects, pet.stars) : null;
    const pick = (v: string) =>
      update((p) => {
        const stars = p.owned_pets.find((o) => o.id === v)?.stars ?? 0;
        if (i >= 0 && p.pets[i]) p.pets[i] = { id: v, stars, active: p.pets[i]!.active };
        else if (p.pets.length < cfg.pets.max_equipped) p.pets.push({ id: v, stars, active: true });
      });
    const rarities = [...new Set(sorted.map((d) => d.rarity))];
    return (
      <SlotHost
        className="pet-host"
        tiles={<SlotTiles label="Pet slots" className="pet-slots" tiles={tiles} open={openSlot} onOpen={setOpenSlot} />}
        open={!!openSlot}
        title={pet ? `Pet ${i + 1}` : 'Add a pet'}
        onClose={() => setOpenSlot(null)}
      >
        <PicGroups
          label="Pets"
          value={pet?.id ?? null}
          groups={rarities.map((r) => ({
            name: r[0]!.toUpperCase() + r.slice(1),
            color: rarityColor(r),
            options: sorted
              .filter((d) => d.rarity === r)
              .map((d) => ({
                value: d.id,
                label: d.name,
                src: assetUrl(d.icon),
                color: rarityColor(d.rarity),
                title: `${d.name}${d.ignored ? ' (not simulated)' : d.role === 'economy' ? ' (shop only)' : ''}`,
                // One of each pet (user, 2026-11-06).
                disabled: d.id !== pet?.id && profile.pets.some((x) => x.id === d.id),
              })),
          }))}
          onPick={(v) => {
            pick(v);
            if (i < 0) setOpenSlot(`pet${profile.pets.length}`);
          }}
          onNone={
            pet
              ? () => {
                  update((p) => void p.pets.splice(i, 1));
                  setOpenSlot(null);
                }
              : undefined
          }
          noneLabel="Remove pet"
        />
        {pet && (
          <div className="popout-details">
            <div className="row small">
              <b>{def?.name ?? pet.id}</b>
              <StarChips label="Pet stars" max={cfg.pets.max_stars} value={pet.stars} onPick={(v) => update((p) => void (p.pets[i]!.stars = v))} />
              <ToggleChip on={pet.active} onChange={(v) => update((p) => void (p.pets[i]!.active = v))} title="Its skill is used this run (costs points)">
                Active
              </ToggleChip>
              <span className="pet-points" title="Activation cost">
                <img src={petCostIcon()} alt="Cost" />
                {petCost(data, pet.id, pet.stars)}
              </span>
            </div>
            <KeptSpawns data={data} pet={pet} onPick={(n) => update((p) => void (p.pets[i]!.kept = n || undefined))} />
            {def && shown && (
              <div className="small muted pet-text">
                {def.skill.name}: <IconText text={shown.text} />
                {shown.extra.map((x) => (
                  <div key={x}>{x}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </SlotHost>
    );
  }
  return (
    <>
      {/* The points bar only in the list view; compact shows the points as a fraction (user, 2026-12-13). */}
      {!compact && (
        <div className={`meter${used > max ? ' over' : ''}`} title={`Active pets cost ${used} / ${max} points`}>
          <div style={{ width: `${Math.min(100, (used / max) * 100)}%` }} />
        </div>
      )}
      {compact && (
        <SlotTiles
          label="Pet slots"
          className="pet-slots"
          tiles={tiles}
          open={openSlot}
          onOpen={(k) => {
            if (k?.startsWith('add')) {
              addPet();
              setOpenSlot(`pet${profile.pets.length}`);
            } else setOpenSlot(k);
          }}
        />
      )}
      {profile.pets.map((pet, i) => {
        if (compact && openSlot !== `pet${i}`) return null;
        const def = data.pets.get(pet.id);
        const shown = def ? petSkillText(def.skill.text, def.star_effects, pet.stars) : null;
        return (
          <div key={i} className={compact ? 'slot-open slot-open-up' : undefined} style={{ marginTop: 4 }}>
            <div className="row small">
              <PicSelect
                label={`Pet ${i + 1}`}
                value={pet.id}
                picSize={28}
                options={sorted.map((d) => ({
                  value: d.id,
                  label: d.name,
                  src: assetUrl(d.icon),
                  color: rarityColor(d.rarity),
                  group: d.rarity[0]!.toUpperCase() + d.rarity.slice(1),
                  tag: d.ignored ? 'not simulated' : d.role === 'economy' ? 'shop only' : undefined,
                  // One of each pet (user, 2026-11-06).
                  disabled: d.id !== pet.id && profile.pets.some((x) => x.id === d.id),
                }))}
                onChange={(v) => update((p) => void (p.pets[i] = { active: pet.active, id: v, stars: p.owned_pets.find((o) => o.id === v)?.stars ?? 0 }))}
              />
              <select value={pet.stars} aria-label="Pet stars" title="Your account's stars for this pet (the same in every build)" onChange={(e) => update((p) => void (p.pets[i]!.stars = Number(e.target.value)))}>
                {Array.from({ length: cfg.pets.max_stars + 1 }, (_, s) => (
                  <option key={s} value={s}>
                    {s}★
                  </option>
                ))}
              </select>
              <label title="Its skill is used this run (costs points)">
                <input type="checkbox" checked={pet.active} onChange={(e) => update((p) => void (p.pets[i]!.active = e.target.checked))} /> active
              </label>
              <span className="muted" title="Activation cost">
                {petCost(data, pet.id, pet.stars)} pt
              </span>
              <button aria-label="Remove pet" onClick={() => update((p) => void p.pets.splice(i, 1))}>
                ✕
              </button>
            </div>
            <KeptSpawns data={data} pet={pet} onPick={(n) => update((p) => void (p.pets[i]!.kept = n || undefined))} />
            {def && shown && (
              <div className="small muted pet-text" title={[shown.text, ...shown.extra].join('\n')}>
                {def.skill.name}: <IconText text={shown.text} />
                {shown.extra.map((x) => (
                  <div key={x}>{x}</div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {!compact && profile.pets.length < cfg.pets.max_equipped && (
        <button style={{ marginTop: 6 }} onClick={addPet}>
          Add pet
        </button>
      )}

    </>
  );
}
