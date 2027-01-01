/** The Skins box: the skins the build's hero brings. */
import { IconText } from '../keywordIcons';
import { useEffect } from 'react';
import { PicGrid, SlotHost, StarChips, ToggleChip } from './SlotPopout';
import type { GameData, Hero, Skin } from '../../engine/loader';
import { skinWearers } from '../../engine/loadout';
import type { Profile } from '../../engine/model';
import { skinSkillText } from '../state/skinText';
import { rarityColor } from './BagGrid';
import { Pic } from './Pic';
import { assetUrl, classIcon } from '../assets';
import { type SlotTile, SlotTiles, useOpenSlot } from './SlotTiles';
import type { Update } from './setupTypes';
import { SlotNotes } from './SlotNotes';

const skinFor = (skin: Skin, hero: Hero | undefined) => {
  const a = skin.available;
  return !!hero && !!a && (a.all || (a.classes ?? []).includes(hero.class) || (a.heroes ?? []).includes(hero.id));
};

/** The skins this build's hero (either hero of a double-up build: `partnerId`) can bring (up to 2), each with its stars and whether its quest is done. */
export function SkinsEditor({ data, profile, update, partnerId = null, compact = false }: { data: GameData; profile: Profile; update: Update; partnerId?: string | null; compact?: boolean }) {
  const [openSlot, setOpenSlot] = useOpenSlot();
  useEffect(() => {
    if (!openSlot) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpenSlot(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openSlot, setOpenSlot]);
  const hero = profile.active_hero ? data.heroes.get(profile.active_hero) : undefined;
  const partner = partnerId ? data.heroes.get(partnerId) : undefined;
  const equipped = profile.equipped_skins ?? [];
  // Two heroes: each has a slot of its own, for a skin that fits them (user, 2026-12-29). One that nobody can wear shows in a free slot.
  const dual = !!hero && !!partner && partner.id !== hero.id;
  const slotHero = (i: number) => (i === 0 || !dual ? hero : partner);
  const worn = dual ? skinWearers({ hero: hero!, partner: partner!, data }, equipped) : null;
  const spare = equipped.filter((id) => worn && !worn.get(id));
  const inSlot = worn ? [0, 1].map((i) => equipped.find((id) => worn.get(id)?.id === slotHero(i)?.id) ?? spare.shift()) : equipped;
  const starsOf = (id: string) => profile.skins?.find((x) => x.id === id)?.stars ?? 0;
  const all = [...data.skins.values()].filter((s) => s.skill && !s.enemy_only);
  // The ones this hero can use, plus any brought that it can't (so they can be taken off).
  const shown = all.filter((s) => skinFor(s, hero) || skinFor(s, partner) || equipped.includes(s.id));
  if (!hero) return <div className="small muted">Pick a hero to see the skins they can use.</div>;
  if (shown.length === 0) return <div className="small muted">No skin skill is available to {hero.name}.</div>;
  /** A skin whose quest is read from the bag can only be forced on; any other's quest is marked done. */
  const questKey = (s: Skin) => (s.quest_check && s.quest_check.type !== 'run' ? 'skin_quests_forced' : 'skin_quests_done');
  const setQuest = (s: Skin, on: boolean) =>
    update((p) => {
      const key = questKey(s);
      const list = (p[key] ?? []).filter((x) => x !== s.id);
      p[key] = on ? [...list, s.id] : list;
    });
  const tiles: SlotTile[] = [
    ...[0, 1].map((i): SlotTile => {
      const sk = inSlot[i] ? data.skins.get(inSlot[i]!) : undefined;
      const wearer = slotHero(i);
      const owner = dual && wearer ? { owner: wearer.icon ? assetUrl(wearer.icon) : classIcon(wearer.class) } : {};
      const whose = dual && wearer ? `${wearer.name}'s skin` : `Skin ${i + 1}`;
      return sk
        ? { // Its quest on the picture, like a pet's switch (tester, 2026-12-28).
            toggle: { on: (profile[questKey(sk)] ?? []).includes(sk.id), tick: true, label: `${sk.name}: ${questKey(sk) === 'skin_quests_forced' ? 'force on' : 'quest done'}`, onChange: (on) => setQuest(sk, on) },
            ...owner, key: `skin${i}`, label: `${whose}: ${sk.name}`, src: assetUrl(sk.icon), color: (profile.skin_quests_done ?? []).includes(sk.id) || (profile.skin_quests_forced ?? []).includes(sk.id) ? rarityColor(sk.rarity ?? 'legendary') : undefined, badge: `${profile.skins?.find((x) => x.id === sk.id)?.stars ?? 0}★` }
        : { ...owner, key: `skin${i}`, label: `${whose}: empty`, empty: true, glyph: 'skin' };
    }),
  ];
  const list = (
    <>
      {shown.map((s) => {
        const on = equipped.includes(s.id);
        const stars = profile.skins?.find((x) => x.id === s.id)?.stars ?? 0;
        return (
          <div key={s.id} style={{ marginTop: 4 }}>
            <div className="skin-row small">
              <label className="check-line" style={{ flex: 1, minWidth: 0 }} title={`${skinSkillText(s, stars)}${s.skill!.by_grade ? `\nBy grade: ${s.skill!.by_grade}` : ''}\nQuest: ${s.skill!.quest}`}>
                <input
                  type="checkbox"
                  aria-label={`Bring ${s.name}`}
                  disabled={!on && equipped.length >= 2}
                  checked={on}
                  onChange={(e) =>
                    update((p) => {
                      p.equipped_skins = (p.equipped_skins ?? []).filter((x) => x !== s.id);
                      p.skin_quests_done = (p.skin_quests_done ?? []).filter((x) => x !== s.id);
                      p.skin_quests_forced = (p.skin_quests_forced ?? []).filter((x) => x !== s.id);
                      if (e.target.checked) {
                        p.equipped_skins = [...p.equipped_skins, s.id].slice(0, 2);
                        // Bringing a skin means owning it.
                        if (!(p.skins ?? []).some((x) => x.id === s.id)) p.skins = [...(p.skins ?? []), { id: s.id, stars }];
                      }
                    })
                  }
                />
                <span className="skin-pic pic-frame" style={{ ['--rc' as string]: rarityColor(s.rarity ?? 'legendary') }}>
                  <Pic icon={s.icon} size={28} />
                </span>
                <span className="skin-name">
                  <b>{s.skill!.name}</b> <span className="muted">({s.name})</span>
                  {s.status === 'shop' && <span className="muted"> · shop only</span>}
                  {s.status === 'needs_values' && <span className="warn"> · not simulated</span>}
                </span>
              </label>
              <select aria-label={`${s.name} stars`} title="Your account's stars for this skin (the same in every build)" value={String(stars)} onChange={(e) => update((p) => void (p.skins = [...(p.skins ?? []).filter((x) => x.id !== s.id), { id: s.id, stars: Number(e.target.value) }]))}>
                {Array.from({ length: 6 }, (_, k) => (
                  <option key={k} value={k}>
                    {k}★
                  </option>
                ))}
              </select>
              {s.quest_check && s.quest_check.type !== 'run' ? (
                <label title="Its quest is checked from the bag. Force it on: the skill works even if this bag doesn't meet the quest now (it was met earlier in the run, e.g. creatures sold since)">
                  <input
                    type="checkbox"
                    aria-label={`${s.name} forced on`}
                    disabled={!on}
                    checked={on && (profile.skin_quests_forced ?? []).includes(s.id)}
                    onChange={(e) =>
                      update((p) => {
                        const list = (p.skin_quests_forced ?? []).filter((x) => x !== s.id);
                        p.skin_quests_forced = e.target.checked ? [...list, s.id] : list;
                      })
                    }
                  />{' '}
                  force on
                </label>
              ) : (
              <label title="The skill only works once its quest is done in the run">
                <input
                  type="checkbox"
                  aria-label={`${s.name} quest done`}
                  disabled={!on}
                  checked={on && (profile.skin_quests_done ?? []).includes(s.id)}
                  onChange={(e) =>
                    update((p) => {
                      const list = (p.skin_quests_done ?? []).filter((x) => x !== s.id);
                      p.skin_quests_done = e.target.checked ? [...list, s.id] : list;
                    })
                  }
                />{' '}
                quest
              </label>
              )}
            </div>
            {on && !skinFor(s, hero) && !skinFor(s, partner) && <div className="small warn">Not available to {hero.name}: it does nothing with this hero.</div>}
          </div>
        );
      })}
    </>
  );
  if (compact) {
    // Same popout as the other slots (user, 2026-12-13): skin pictures with no frame unless that skin's effect is
    // active (brought, and its quest done or forced on), then the picked one's stars and quest as chips.
    const i = openSlot?.startsWith('skin') ? Number(openSlot.slice(4)) : -1;
    const cur = i >= 0 ? inSlot[i] : undefined;
    const wearer = slotHero(Math.max(0, i));
    const s = cur ? data.skins.get(cur) : undefined;
    const active = (id: string) => equipped.includes(id) && ((profile.skin_quests_done ?? []).includes(id) || (profile.skin_quests_forced ?? []).includes(id));
    const stars = s ? (profile.skins?.find((x) => x.id === s.id)?.stars ?? 0) : 0;
    const pick = (v: string | null) => {
      const list = dual ? [0, 1].map((k) => (k === i ? v : inSlot[k])).filter((x): x is string => !!x) : [...equipped];
      // A skin anyone can wear goes to the first hero while that one has none: the box follows it.
      if (dual && v) setOpenSlot(`skin${skinWearers({ hero: hero!, partner: partner!, data }, list).get(v)?.id === hero!.id ? 0 : 1}`);
      update((p) => {
        const old = cur;
        if (old) {
          p.skin_quests_done = (p.skin_quests_done ?? []).filter((x) => x !== old);
          p.skin_quests_forced = (p.skin_quests_forced ?? []).filter((x) => x !== old);
        }
        if (!dual) {
          if (!v) list.splice(i, 1);
          else if (i < list.length) list[i] = v;
          else list.push(v);
        }
        if (v) {
          // Bringing a skin means owning it.
          if (!(p.skins ?? []).some((x) => x.id === v)) p.skins = [...(p.skins ?? []), { id: v, stars: 0 }];
        }
        p.equipped_skins = list.slice(0, 2);
      });
    };
    return (
      <>
      <SlotHost
        className="skin-host"
        tiles={<SlotTiles label="Skin slots" className="skin-slots" tiles={tiles} open={openSlot} onOpen={setOpenSlot} />}
        open={i >= 0}
        title={dual && wearer ? `${wearer.name}'s skin` : `Skin ${i + 1}`}
        onClose={() => setOpenSlot(null)}
      >
        <PicGrid
          className="skin-pics"
          label="Skins"
          value={cur ?? null}
          options={shown.filter((k) => !dual || skinFor(k, wearer) || k.id === cur).map((k) => ({
            value: k.id,
            label: k.name,
            src: assetUrl(k.icon),
            color: active(k.id) ? rarityColor(k.rarity ?? 'legendary') : undefined,
            title: `${k.skill!.name} (${k.name})${k.status === 'shop' ? ', shop only' : k.status === 'needs_values' ? ', not simulated' : ''}`,
            disabled: k.id !== cur && equipped.includes(k.id),
          }))}
          onPick={(v) => pick(v)}
          onNone={cur ? () => pick(null) : undefined}
          noneLabel="No skin"
        />
        {s && (
          <div className="popout-details">
            <div className="row small">
              <b>{s.skill!.name}</b>
              <span className="muted">{s.name}</span>
            </div>
            <div className="row small">
              <StarChips label={`${s.name} stars`} max={5} value={stars} onPick={(v) => update((p) => void (p.skins = [...(p.skins ?? []).filter((x) => x.id !== s.id), { id: s.id, stars: v }]))} />
              {s.quest_check && s.quest_check.type !== 'run' ? (
                <ToggleChip on={(profile.skin_quests_forced ?? []).includes(s.id)} onChange={(v) => setQuest(s, v)} title="Its quest is checked from the bag. Force it on: the skill works even if this bag doesn't meet the quest now">
                  Force on
                </ToggleChip>
              ) : (
                <ToggleChip on={(profile.skin_quests_done ?? []).includes(s.id)} onChange={(v) => setQuest(s, v)} title="The skill only works once its quest is done in the run">
                  Quest done
                </ToggleChip>
              )}
            </div>
            <div className="small muted skin-reward">
              <IconText text={skinSkillText(s, stars)} />
            </div>
            <div className="small muted">Quest: {s.skill!.quest}</div>
            {!skinFor(s, wearer) && <div className="small warn">Not available to {wearer!.name}: it does nothing with this hero.</div>}
          </div>
        )}
      </SlotHost>
      <SlotNotes notes={equipped.flatMap((id) => { const k = data.skins.get(id); return k?.skill ? [{ name: k.skill.name, from: k.name, text: skinSkillText(k, starsOf(id)), src: assetUrl(k.icon), stars: starsOf(id) }] : []; })} />
      </>
    );
  }
  const listOpen = !compact || !!openSlot?.startsWith('skin');
  return (
    <>
      {compact && <SlotTiles label="Skin slots" className="skin-slots" tiles={tiles} open={openSlot} onOpen={setOpenSlot} />}
      {listOpen && !compact && <div className="skin-list">{list}</div>}
      {/* Compact: a popup over the page, like a hero's in the Profile tab (user, 2026-12-13): pick up to 2, set stars. */}
      {listOpen && compact && (
        <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpenSlot(null)}>
          <div className="dialog panel skin-popup" role="dialog" aria-modal="true" aria-label="Skins">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0 }}>Skins <span className="small muted">{equipped.length} / 2</span></h2>
              <button className="icon-button" aria-label="Close" onClick={() => setOpenSlot(null)}>
                ✕
              </button>
            </div>
            <div className="skin-list">{list}</div>
          </div>
        </div>
      )}
    </>
  );
}
