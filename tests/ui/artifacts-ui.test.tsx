// @vitest-environment jsdom
/** Artifacts in the Gear box and Artifacts & Relics in the Profile tab (user, 2026-12-12). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema, type Profile } from '../../src/engine/model';
import { ArtifactStars, GearEditor } from '../../src/ui/components/SetupEditors';
import { ProfileEditor } from '../../src/ui/components/ProfileEditor';

afterEach(cleanup);

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const profileOf = (extra: string) => loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\n${extra}` }, data).profile!;

describe('Gear box', () => {
  it("a weapon with an artifact shows its stars and main stat beside the bonus stat; picking stars saves them account-wide", () => {
    const p = profileOf('gear:\n  weapon: { id: primal_flame, rarity: epic, tier: 0 }\nartifacts: [{ id: primal_flame, stars: 2 }]\n');
    const update = vi.fn();
    render(<GearEditor data={data} profile={p} update={update} loadout={buildLoadout(data, p, LayoutSchema.parse({ placements: [] }))} />);
    const sel = screen.getByLabelText('Flameheart stars') as HTMLSelectElement;
    expect(sel.value).toBe('2');
    // "-" (not owned, user 2026-12-13) then 0★ … 10★.
    expect(sel.options).toHaveLength(12);
    expect(sel.options[0]!.value).toBe('');
    expect(sel.options[0]!.textContent).toBe('-');
    expect(document.body.textContent).toMatch(/Flameheart.*All DMG Reduction \+31%/);
    fireEvent.change(sel, { target: { value: "4" } });
    expect(update).toHaveBeenCalled();
    const next = structuredClone(p);
    update.mock.calls.at(-1)![0](next);
    expect(next.artifacts).toEqual([{ id: 'primal_flame', stars: 4 }]);
    // 0★ is owned (kept); "-" removes it.
    fireEvent.change(sel, { target: { value: '0' } });
    update.mock.calls.at(-1)![0](next);
    expect(next.artifacts).toEqual([{ id: 'primal_flame', stars: 0 }]);
    fireEvent.change(sel, { target: { value: '' } });
    update.mock.calls.at(-1)![0](next);
    expect(next.artifacts).toEqual([]);
  });

  it('a weapon whose artifact is not owned shows "-", a greyed locked picture and no main stat', () => {
    const p = profileOf('gear:\n  weapon: { id: primal_flame, rarity: epic, tier: 0 }\n');
    const { container } = render(<GearEditor data={data} profile={p} update={vi.fn()} loadout={buildLoadout(data, p, LayoutSchema.parse({ placements: [] }))} />);
    const sel = screen.getByLabelText('Flameheart stars') as HTMLSelectElement;
    expect(sel.value).toBe('');
    const pick = container.querySelector('.artifact-pick')!;
    expect(pick.classList.contains('not-owned')).toBe(true);
    expect(pick.querySelector('.lock-pic .pic-lock')).not.toBeNull();
    expect(pick.textContent).not.toMatch(/All DMG Reduction \+/);
  });

  it('in the picture popout the stars are chips, "-" first and greyed', () => {
    const p = profileOf('gear:\n  weapon: { id: primal_flame, rarity: epic, tier: 0 }\n');
    const update = vi.fn();
    render(<ArtifactStars data={data} profile={p} update={update} gear={data.gear.get('primal_flame')!} chips />);
    const chips = screen.getByRole('radiogroup', { name: 'Flameheart stars' }).querySelectorAll('button');
    expect(chips).toHaveLength(12);
    expect(chips[0]!.textContent).toBe('-');
    expect(chips[0]!.classList.contains('chip-none')).toBe(true);
    expect(chips[0]!.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(chips[1]!);
    const next = structuredClone(p);
    update.mock.calls.at(-1)![0](next);
    expect(next.artifacts).toEqual([{ id: 'primal_flame', stars: 0 }]);
  });

  it('a weapon without an artifact shows none', () => {
    const p = profileOf('gear:\n  weapon: { id: everfrozen, rarity: epic, tier: 0 }\n');
    render(<GearEditor data={data} profile={p} update={vi.fn()} loadout={buildLoadout(data, p, LayoutSchema.parse({ placements: [] }))} />);
    expect(screen.queryByLabelText(/ stars$/)).toBeNull();
    // Said beside the bonus stat, so a missing artifact doesn't look like a missing feature (user, 2026-12-12).
    expect(screen.getByText('Artifact: none known').getAttribute('title')).toMatch(/Flameheart \(Primal Flame\)/);
  });
});

describe('Profile tab', () => {
  it('lists the 6 artifacts and 6 relics below Auras; relic stars change the account', () => {
    const p = profileOf('relics: [{ id: tainted_goblet, stars: 2 }]\n');
    const onChange = vi.fn();
    const { container } = render(<ProfileEditor data={data} profile={p} issues={[]} loadoutIssues={[]} onChange={onChange} />);
    const panel = container.querySelector('[data-tour="profile.artifacts"]')!;
    expect(panel.previousElementSibling!.getAttribute('data-tour')).toBe('profile.auras');
    expect(panel.querySelectorAll('select')).toHaveLength(12);
    // New account: every artifact not owned, greyed with a lock; owned relics in colour.
    for (const id of ['Flameheart', 'Spine of Hatred']) expect((screen.getByLabelText(`${id} stars`) as HTMLSelectElement).value).toBe('');
    expect(panel.querySelectorAll('.lock-pic')).toHaveLength(6 - 1 + 5); // Banshee's Hairpin has no picture yet
    expect(panel.textContent).toMatch(/Tainted Goblet · Poison DMG Increase \+3%/);
    fireEvent.change(screen.getByLabelText('Silverplume stars'), { target: { value: '0' } });
    expect((onChange.mock.calls.at(-1)![0] as Profile).relics).toContainEqual({ id: 'silverplume', stars: 0 });
    fireEvent.change(screen.getByLabelText('Tainted Goblet stars'), { target: { value: '' } });
    expect((onChange.mock.calls.at(-1)![0] as Profile).relics.some((r) => r.id === 'tainted_goblet')).toBe(false);
  });
});
