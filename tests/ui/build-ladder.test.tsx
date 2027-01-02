// @vitest-environment jsdom
/** The build ladder on the Puzzle page (the owner, 2026-12-30: "a compact gallery style format showing all the details of each build very briefly"). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { HARDLY_EVER, TOO_DEAR } from '../arena-price-codes';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { encodeLeagueBuild } from '../../src/engine/arena/code';
import { blessingText, fromArenaBuild, gearIds, linkInfo, soldGear } from '../../src/engine/arena/league';
import { askFirst, priceOf, realismOf, tooDear } from '../../src/engine/arena/realism';
import { type OwnBuild, copiesNeeded, decodeOwnBuild, mythicNeeds, statRange } from '../../src/engine/arena/account';
import { OTHER_KINDS } from '../../src/engine/arena/kinds';
import { ladderBuilds } from '../../src/engine/arena/ladder';
import { kindOf } from '../../src/ui/state/ladderKinds';
import { METRICS, NO_SEARCH, canMake, loadLadderSearch, searchLadder, searchOn } from '../../src/ui/state/ladderSearch';
import { BuildPics } from '../../src/ui/components/ArenaPics';
import { LadderBuild, nameOf } from '../../src/ui/components/LadderBuild';
import { PuzzlePage } from '../../src/ui/components/PuzzlePage';
import { LADDER_EVERY_MS, LADDER_URL, ago } from '../../src/ui/state/ladder';
import { sampleLadder } from '../../tools/ui-check/ladder-sample';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
let answer: { status: number; body: unknown };
const get = vi.fn(async () => ({ status: answer.status, ok: answer.status === 200, json: async () => answer.body }));
beforeEach(() => {
  localStorage.clear();
  answer = { status: 200, body: sampleLadder(data) };
  get.mockClear();
  vi.stubGlobal('fetch', get);
});
afterEach(() => (cleanup(), vi.useRealTimers(), vi.unstubAllGlobals()));
const open = () => render(<PuzzlePage data={data} say={() => {}} link="ladder" />);
const cards = () => within(screen.getByRole('list', { name: 'Builds' })).getAllByRole('listitem').filter((x) => x.classList.contains('ladder-card'));

describe('Build ladder', () => {
  it('shows every build of every league in one list, best first, with its bag, gear, pets and price', async () => {
    open();
    await waitFor(() => expect(cards()).toHaveLength(data.arena_builds.filter((b) => !b.gone).length));
    const ratings = cards().map((c) => Number(c.querySelector('.best-average')!.firstChild!.textContent));
    expect(ratings).toEqual([...ratings].sort((a, b) => b - a));
    const first = cards()[0]!;
    expect(first.querySelector('.bag-preview')).toBeTruthy();
    expect(first.querySelectorAll('.ladder-pics .slot-tile').length).toBeGreaterThan(8);
    expect(within(first).getByText(/% *$/, { selector: '.ladder-cost' })).toBeTruthy();
  });

  it('says at the top that it\'s calculating, and why, until every fight is done (the owner, 2027-01-01: "I need a text at the top of the ladder saying that its calculating")', async () => {
    const top = async (change: object) => {
      answer = { status: 200, body: { ...sampleLadder(data), again: undefined, minutes: undefined, waiting: 0, left: 0, ...change } };
      open();
      await waitFor(() => cards());
      const first = document.querySelector('.ladder')!.firstElementChild!;
      const says = first.getAttribute('role') === 'status' ? first.textContent : null;
      cleanup();
      return says;
    };
    expect(await top({ left: 780, again: 780, minutes: 65 })).toBe('Calculating… An update changed the fights, so every build fights again. 780 matchups left, about 65 minutes. The ranking can still change.');
    expect(await top({ left: 1, waiting: 1, minutes: 1 })).toBe('Calculating… 1 new build still fighting. 1 matchup left, about 1 minute. The ranking can still change.');
    expect(await top({ left: 1900, again: 900, waiting: 2, minutes: 158 })).toContain('every build fights again. 1900 matchups left, about 3 hours.');
    // A file from before this existed.
    expect(await top({ left: 17 })).toContain('17 matchups left. The');
    expect(await top({})).toBeNull();
  });

  it("shows the weapon's +x on every build, +0 as well (the owner, 2026-12-31)", async () => {
    open();
    await waitFor(() => cards());
    const all = ladderBuilds(data, sampleLadder(data));
    expect(cards().map((c) => c.querySelector('.ladder-pics .gear-level')?.textContent)).toEqual(all.map((b) => `+${b.account.gear[0]!.tier}`));
    expect(new Set(all.map((b) => b.account.gear[0]!.tier)).size).toBeGreaterThan(1);
  });

  it('shows the stars of every pet, skin and skill link, and all blessings (the owner, 2027-01-01: "Skill link, pet, and skin stars are all missing")', async () => {
    open();
    await waitFor(() => cards());
    ladderBuilds(data, sampleLadder(data)).forEach((b, i) => {
      const stars = [...cards()[i]!.querySelectorAll('.ladder-pics .slot-badge:not(.gear-level)')].map((x) => x.textContent);
      expect(stars).toEqual([...b.entry.pets.map(b.limits.pet), ...(b.entry.skins ?? []).map(b.limits.skin), ...b.entry.links.map((l) => linkInfo(data, l).stars)].map((n) => `${n}★`));
      const words = cards()[i]!.querySelector('.best-blessings')?.textContent ?? '';
      for (const id of b.entry.blessings ?? []) expect(words).toContain(data.blessings.get(id)!.name);
    });
  });

  it('a click on a build opens everything about it: matchups, stats, gear and coins (the owner, 2027-01-01: "Let me click on one of these builds to see a full breakdown")', async () => {
    open();
    await waitFor(() => cards());
    const all = ladderBuilds(data, sampleLadder(data));
    const [b, other] = [all[1]!, all[2]!];
    fireEvent.click(cards()[1]!.querySelector('.ladder-pics')!);
    const box = within(screen.getByRole('dialog', { name: nameOf(data, b) }));
    const foes = within(box.getByRole('list', { name: 'Matchups' })).getAllByRole('button');
    const shares = foes.map((f) => Number(f.querySelector('b')!.textContent!.replace('%', '')));
    expect(shares).toEqual(b.wins.filter((_, i) => i !== 1).map(Math.round).sort((x, y) => x - y));
    const words = screen.getByRole('dialog').textContent!;
    const { pet, skin } = b.limits;
    // Pictures only; the one pointed at or tapped says its name on a line of its own (Discord suggestion, 2027-01-02).
    const pics = [...screen.getByRole('dialog').querySelectorAll<HTMLElement>('.best-pics button.slot-tile')];
    const names = pics.map((p) => p.title);
    for (const id of b.entry.pets) expect(names).toContain(`${data.pets.get(id)!.name} ${pet(id)}★`);
    for (const id of b.entry.skins ?? []) expect(names.some((n) => n.includes(data.skins.get(id)!.name) && n.endsWith(`${skin(id)}★`))).toBe(true);
    for (const id of gearIds(b.entry.gear)) expect(names.some((n) => n.startsWith(data.gear.get(id)!.name))).toBe(true);
    expect(screen.getByRole('dialog').querySelector('.best-named')).toBeNull();
    const line = screen.getByRole('dialog').querySelector('.best-name-line')!;
    fireEvent.click(pics[1]!);
    expect(line.textContent).toBe(pics[1]!.title);
    for (const id of b.entry.blessings ?? []) expect(words).toContain(blessingText(data, b.limits, id));
    expect(words).toContain(`Coins${priceOf(data, b.limits, b.entry).cost}aim for`);
    expect(box.getByRole('table', { name: `${nameOf(data, b)} items` }).querySelectorAll('tbody tr').length).toBeGreaterThan(gearIds(b.entry.gear).length);
    // A matchup opens that build.
    fireEvent.click(foes.find((f) => f.title.includes(`${nameOf(data, other)}, number ${other.place}.`))!);
    expect(screen.getByRole('dialog', { name: nameOf(data, other) })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a build that sells gear shows which pieces, in grey, and the coins they bring (the owner, 2027-01-01: "you can sell gear for 1 coin each in the shop")', async () => {
    const ladder = sampleLadder(data);
    const at = ladderBuilds(data, ladder).findIndex((b) => b.entry.gear.rings.length === 2);
    const b = ladderBuilds(data, ladder)[at]!;
    const rings = b.entry.gear.rings;
    const entry = { ...b.entry, gear: { ...b.entry.gear, rings: [rings[0]!, rings[0]!] }, placements: b.entry.placements.filter((p) => !rings.includes(p.item)) };
    expect(soldGear(entry)).toHaveLength(2);
    render(<LadderBuild data={data} b={{ ...b, entry }} builds={ladderBuilds(data, ladder)} action={{ label: 'Export', onClick: () => {} }} onPick={() => {}} onClose={() => {}} />);
    const words = document.body.textContent!;
    expect(words).toContain(`Sells ${data.gear.get(rings[0]!)!.name} ×2: +2 to spend`);
    expect(document.querySelectorAll('.ladder-look .slot-tile.dim')).toHaveLength(2);
  });

  it('names an artifact only when the build has it', () => {
    const b = ladderBuilds(data, sampleLadder(data)).find((x) => data.gear.get(x.entry.gear.weapon!)?.artifact)!;
    const name = data.gear.get(b.entry.gear.weapon!)!.artifact!.name;
    const shown = (noArtifact: boolean) => (cleanup(), render(<BuildPics data={data} limits={{ ...b.limits, noArtifact }} entry={b.entry} full />).container.innerHTML);
    expect(shown(false)).toContain(name);
    expect(shown(true)).not.toContain(name);
  });

  it('opens a build in its league, to change and test', async () => {
    open();
    await waitFor(() => cards());
    const at = sampleLadder(data).builds.findIndex((b) => b.code.startsWith('OGL1.diamond.'));
    fireEvent.click(within(cards()[at]!).getByRole('button', { name: 'Try it' }));
    expect(screen.getByRole('tab', { name: 'Arena puzzle' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Diamond' }).getAttribute('aria-selected')).toBe('true');
  });

  it('finds the builds my Mythics and extra copies can make, only once switched on, and remembers them', async () => {
    const all = ladderBuilds(data, sampleLadder(data));
    const want = all.find((b) => copiesNeeded(data, b) === 4)!;
    const { unmount } = open();
    await waitFor(() => expect(cards()).toHaveLength(all.length));
    fireEvent.click(screen.getByRole('button', { name: 'My Mythics' }));
    for (const [id, n] of Object.entries(mythicNeeds(want))) for (let i = 0; i < n; i++) fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${data.gear.get(id)!.name}( ×\\d)?$`) }));
    const names = () => cards().map((c) => c.getAttribute('aria-label'));
    const codesOf = (copies: number) => all.filter((b) => canMake(data, { on: true, have: mythicNeeds(want), copies }, b));
    expect(names()).toEqual(codesOf(0).map((b) => nameOf(data, b)));
    expect(codesOf(0)).not.toContain(want);
    fireEvent.click(screen.getByRole('radio', { name: '4 or more' }));
    expect(cards()).toHaveLength(codesOf(4).length);
    expect(codesOf(4)).toContain(want);
    expect(codesOf(4).some((b) => b.league === 'platinum')).toBe(true); // builds without Mythics always fit
    unmount();
    open();
    await waitFor(() => expect(cards()).toHaveLength(codesOf(4).length));
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(cards()).toHaveLength(all.length);
    expect(loadLadderSearch().mine).toEqual({ on: false, have: mythicNeeds(want), copies: 4 });
  });

  // The owner, 2027-01-02, to "pick a build and see everything it beats": "Yeah".
  it('shows only the builds that lose to a picked one, and forgets one that left the ladder', async () => {
    open();
    await waitFor(() => cards());
    const all = ladderBuilds(data, sampleLadder(data));
    const foe = all[3]!;
    const beaten = all.filter((b) => b !== foe && foe.wins[b.at]! > 50);
    expect(beaten.length).toBeGreaterThan(3);
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.change(screen.getByLabelText('Loses to', { selector: 'select' }), { target: { value: foe.code } });
    expect(cards().map((c) => c.getAttribute('aria-label'))).toEqual(beaten.map((b) => nameOf(data, b)));
    expect(loadLadderSearch().losesTo).toBe(foe.code);
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(cards()).toHaveLength(all.length);
    cleanup();
    localStorage.setItem('og-sim/ladder-search', JSON.stringify({ ...NO_SEARCH, losesTo: 'gone' }));
    open();
    await waitFor(() => expect(cards()).toHaveLength(all.length));
    expect(screen.queryByRole('button', { name: 'Show all' })).toBeNull();
  });

  // The owner, 2027-01-02: "Add the tags too".
  it('says what kind of build each one is, and shows only the builds that are all of the picked kinds', async () => {
    const all = ladderBuilds(data, sampleLadder(data));
    open();
    await waitFor(() => expect(cards()).toHaveLength(all.length));
    const burner = all.findIndex((b) => b.kinds!.join() === 'burn,spell,freeze');
    expect(within(within(cards()[burner]!).getByRole('list', { name: 'Kind of build' })).getAllByRole('listitem').map((k) => k.textContent)).toEqual(['Burn', 'Spell', 'Freeze']);
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const pick = (name: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Kind of build' })).getByRole('switch', { name }));
    const are = (...kinds: string[]) => all.filter((b) => kinds.every((k) => b.kinds!.includes(k))).map((b) => nameOf(data, b));
    const names = () => cards().map((c) => c.getAttribute('aria-label'));
    pick('Burn');
    expect(names()).toEqual(are('burn'));
    pick('Stun');
    expect(names()).toEqual(are('burn', 'stun'));
    expect(are('burn').length).toBeGreaterThan(are('burn', 'stun').length);
    expect(loadLadderSearch().kinds).toEqual(['burn', 'stun']);
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(cards()).toHaveLength(all.length);
    // The text search knows them too; a kind nobody has any more filters nothing.
    expect(searchLadder(data, all, { ...NO_SEARCH, text: 'stall' }).map((b) => nameOf(data, b))).toEqual(expect.arrayContaining(are('stall')));
    expect(searchOn(all, { ...NO_SEARCH, kinds: ['regen', 'burn'] }).kinds).toEqual(['burn']);
    // Every kind the server can find has a name and a picture.
    for (const id of ['burn', 'spike', 'poison', 'freeze', 'stun', ...OTHER_KINDS]) expect(kindOf(data, id), id).toMatchObject({ name: expect.stringMatching(/./), icon: expect.stringMatching(/./) });
    expect(kindOf(data, 'nothing')).toBeNull();
  });

  it('sorts and filters by every number, both ways, and keeps the place by rating', async () => {
    const all = ladderBuilds(data, sampleLadder(data));
    for (const m of METRICS) {
      const [down, up] = [false, true].map((u) => searchLadder(data, all, { ...NO_SEARCH, sort: m.id, up: u }).map(m.of).filter((x) => x !== null));
      expect(down).toEqual([...down!].sort((a, b) => b - a));
      expect(up).toEqual([...up!].sort((a, b) => a - b));
      const mid = down![Math.floor(down!.length / 2)]!;
      const some = searchLadder(data, all, { ...NO_SEARCH, ranges: { [m.id]: { min: mid, max: mid } } });
      expect(some.length).toBeGreaterThan(0);
      expect(some.every((b) => m.of(b) === mid)).toBe(true);
    }
    open();
    await waitFor(() => cards());
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'worst' } });
    fireEvent.click(screen.getByRole('button', { name: 'Highest first' }));
    const want = searchLadder(data, all, { ...NO_SEARCH, sort: 'worst', up: true });
    expect(cards().map((c) => Number(c.querySelector('.ladder-place')!.textContent))).toEqual(want.map((b) => b.place));
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.change(screen.getByLabelText('Coins: at most'), { target: { value: '120' } });
    expect(cards()).toHaveLength(all.filter((b) => b.cost! <= 120).length);
    fireEvent.change(screen.getByLabelText('Coins: at most'), { target: { value: '1' } });
    expect(screen.getByText('No build fits this search.')).toBeTruthy();
  });

  it("searches by what's in a build", () => {
    const all = ladderBuilds(data, sampleLadder(data));
    const b = all[0]!;
    const pet = data.pets.get(b.entry.pets[0]!)!.name;
    const hits = searchLadder(data, all, { ...NO_SEARCH, text: `${data.heroes.get(b.entry.hero)!.name}, ${pet}` });
    expect(hits).toContain(b);
    expect(hits.every((x) => x.entry.pets.some((p) => data.pets.get(p)!.name.includes(pet)))).toBe(true);
    expect(searchLadder(data, all, { ...NO_SEARCH, text: 'zzzz' })).toEqual([]);
  });

  it('exports a build whose stars are no league\'s, instead of trying it in one', async () => {
    open();
    await waitFor(() => cards());
    const at = sampleLadder(data).builds.findIndex((b) => b.code.startsWith('OGC1.'));
    expect(within(cards()[at]!).queryByRole('button', { name: 'Try it' })).toBeNull();
    fireEvent.click(within(cards()[at]!).getByRole('button', { name: 'Export' }));
    expect(screen.getByRole('dialog', { name: /^Export / })).toBeTruthy();
  });

  it('enters a build with the HP and ATK picked for its gear, and gives the command that adds it', async () => {
    const copied: string[] = [];
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText: async (t: string) => void copied.push(t) } }));
    open();
    await waitFor(() => cards());
    fireEvent.click(screen.getByRole('button', { name: 'Enter a build' }));
    const box = within(screen.getByRole('dialog', { name: 'Enter a build' }));
    const copy = () => box.getByRole('button', { name: /^Cop/ }) as HTMLButtonElement;
    expect(copy().disabled).toBe(true);
    fireEvent.change(box.getByLabelText('Paste a build code'), { target: { value: 'nonsense' } });
    expect(box.getByText(/That code doesn't work/)).toBeTruthy();
    const at = (want: (b: OwnBuild) => boolean) => data.arena_builds.filter((x) => !x.gone).map((x) => encodeLeagueBuild(x.league, fromArenaBuild(x))).find((c) => want(decodeOwnBuild(data, c)!))!;
    const first = at((x) => !tooDear(data, x.limits, x.entry) && !askFirst(data, realismOf(data, x.limits, x.entry)));
    fireEvent.change(box.getByLabelText('Paste a build code'), { target: { value: first } });
    fireEvent.change(box.getByRole('slider', { name: 'HP' }), { target: { value: '100' } });
    fireEvent.change(box.getByRole('slider', { name: 'ATK' }), { target: { value: '0' } });
    await act(async () => void fireEvent.click(copy()));
    const made = decodeOwnBuild(data, copied[0]!.replace('/ladder add codes:', ''))!;
    const range = statRange(data, made.entry.gear, made.account.gear);
    expect(made.limits.stats).toMatchObject({ hp: Math.round(range.hp[1]), atk: Math.round(range.atk[0]) });
    expect(box.getByText(/% achievable/)).toBeTruthy();
    // The realistic score is always there; one no run can pay for can't be copied, one hardly any run gets asks first.
    const enter = (code: string) => fireEvent.change(box.getByLabelText('Paste a build code'), { target: { value: code } });
    enter(TOO_DEAR);
    expect(box.getByText(/This can't join the ladder: it costs \d+ coins/)).toBeTruthy();
    expect(copy().disabled).toBe(true);
    enter(HARDLY_EVER);
    expect(box.getByText(/of 100 runs get at least 75% of it/)).toBeTruthy();
    copied.length = 0;
    fireEvent.click(copy());
    expect(copied).toEqual([]);
    await act(async () => void fireEvent.click(box.getByRole('button', { name: 'Yes, copy it anyway' })));
    expect(copied[0]).toMatch(/ sure:yes$/);
  }, 20_000);

  it('gets new results by itself, and keeps the old ones when the server does not answer', async () => {
    vi.useFakeTimers();
    open();
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    const before = cards().length;
    answer = { status: 500, body: null };
    await act(async () => void (await vi.advanceTimersByTimeAsync(LADDER_EVERY_MS)));
    expect(cards()).toHaveLength(before);
    expect(screen.getByText(/couldn't look for new results/)).toBeTruthy();
    const next = sampleLadder(data, '2030-01-01T00:00:00.000Z');
    next.builds = next.builds.slice(0, 2).map((b) => ({ ...b, wins: b.wins.slice(0, 2) }));
    answer = { status: 200, body: next };
    await act(async () => void (await vi.advanceTimersByTimeAsync(LADDER_EVERY_MS)));
    expect(cards()).toHaveLength(2);
  });

  it('says so when there is nothing yet or it fails', async () => {
    answer = { status: 404, body: null };
    open();
    expect(await screen.findByText('No builds yet.')).toBeTruthy();
    cleanup();
    answer = { status: 200, body: { v: 9 } };
    open();
    expect(await screen.findByText(/Couldn't load the build ladder/)).toBeTruthy();
  });

  it('reads the file where the bot puts it', () => {
    const { export: e, ladder } = parse(readFileSync(join(__dirname, '../../bot/config.yaml'), 'utf8'));
    expect(LADDER_URL).toBe(`https://raw.githubusercontent.com/${e.repo}/${ladder.branch}/${ladder.path}`);
    const now = Date.parse('2026-12-30T12:00:00Z');
    expect(['2026-12-30T11:59:40Z', '2026-12-30T11:59:00Z', '2026-12-30T09:30:00Z', '2026-12-27T12:00:00Z'].map((t) => ago(t, now))).toEqual(['just now', '1 minute ago', '2 hours ago', '3 days ago']);
  });
});
