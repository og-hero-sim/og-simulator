/**
 * The work behind a ticket: download the pictures, sort and crop them, ask Claude, build the monster codes,
 * estimate gauntlet power, and save everything once the player confirms. Network and disk come in as `deps`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import type { GameData } from '../../src/engine/loader';
import { type MonsterGrade, decodeMonsterCode } from '../../src/engine/saves/monsterCode';
import { buildMonster, norm, placeTapped, type BuiltMonster } from './build';
import { estimatePower, ratios, relativeError, samplesFrom, type WeaponSample } from './catalogue';
import { type ChapterWave, checkDuplicate, isBossWave, keyOf, validChapterWave, wavesIn } from './chapters';
import type { BotConfig } from './config';
import { costUsd, readShots, type Reading } from './extract';
import { decodeImage, markTapped, prepareShot, traitIcons, type Shot } from './images';
import type { BuiltSummary, Picture, Ticket } from './session';
import { type Store, monthOf } from './store';
import { wavesCovered } from './session';

export interface Deps {
  cfg: BotConfig;
  data: GameData;
  store: Store;
  claude: Pick<Anthropic, 'beta'>;
  fetchBytes: (url: string) => Promise<Uint8Array>;
  /** Where pictures and trait icons are kept (null in tests = keep nothing). */
  dataDir: string | null;
  now?: () => number;
}

export interface ReadDeps extends Deps {
  /** Something went wrong on the bot's side (Reporter.error): the server log and #mod-channel. */
  problem: (where: string, e: unknown) => unknown;
}

interface ReadOutcome {
  /** Set when the ticket can't go on (Claude declined, an exact duplicate). */
  stop?: string;
  cw: ChapterWave | null;
  /** What to ask the player for (empty = nothing). */
  missing: string[];
  /** Notes shown with the summary. */
  problems: string[];
  /** For the owner (misspellings, rule mismatches, estimate checks). */
  flags: string[];
  reading: Reading;
  built: BuiltSummary[];
  /** The ticket's pictures that couldn't be opened through no fault of the player (the download, the disk, the bot itself). */
  failed: Picture[];
}

const EMPTY: Reading = { chapter: null, wave: null, wave_total: null, chapter_name: null, monsters: [], items: [], problems: [] };

/** Where a submission's screenshots are kept on the server (made when it isn't there yet). */
function submissionDir(dataDir: string, id: number): string {
  const dir = join(dataDir, 'submissions', String(id));
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Writes a picture into its submission's folder, numbered in the order they came; returns the file. */
function savePicture(dir: string, name: string, bytes: Uint8Array): string {
  const file = join(dir, `${readdirSync(dir).length + 1}-${name.replace(/[^\w.-]/g, '_')}`);
  writeFileSync(file, bytes);
  return file;
}

/** Downloads pictures as soon as they arrive, so the ticket can be read again after its thread is gone. */
export async function keepPictures(deps: Pick<Deps, 'dataDir' | 'fetchBytes'>, id: number, pictures: Picture[]): Promise<Picture[]> {
  if (!deps.dataDir) return pictures;
  const dir = submissionDir(deps.dataDir, id);
  const out: Picture[] = [];
  for (const p of pictures) {
    if (p.file) {
      out.push(p);
      continue;
    }
    try {
      out.push({ ...p, file: savePicture(dir, p.name, await deps.fetchBytes(p.url)) });
    } catch {
      out.push(p); // read from the URL later (or reported then)
    }
  }
  return out;
}

/** `rereadOf`: a moderator is reading this submission again; its own earlier monsters don't count as duplicates. */
export async function readTicket(deps: ReadDeps, t: Ticket, rereadOf?: number): Promise<ReadOutcome> {
  const { cfg, store } = deps;
  const now = deps.now ?? Date.now;
  const problems: string[] = [];
  const flags: string[] = [];
  const failed: Picture[] = [];
  const missing: string[] = [];
  const fail = (stop: string): ReadOutcome => ({ stop, cw: null, missing: [], problems, flags, reading: EMPTY, built: [], failed });

  // 1. Pictures → screens and crops.
  const shots: Shot[] = [];
  /** Enemy screens only, for their trait icons: a decoded screenshot takes about 10 MB, and the server has 1 GB. */
  const images = new Map<number, ReturnType<typeof decodeImage>>();
  for (const [i, p] of t.pictures.entries()) {
    try {
      let bytes: Uint8Array;
      if (p.file && existsSync(p.file)) bytes = readFileSync(p.file);
      else {
        bytes = await deps.fetchBytes(p.url);
        if (deps.dataDir) p.file = savePicture(submissionDir(deps.dataDir, t.id), p.name, bytes);
      }
      let img: ReturnType<typeof decodeImage>;
      try {
        img = decodeImage(bytes);
      } catch {
        problems.push(`Picture ${i + 1} (${p.name}) isn't a PNG or JPEG screenshot I can open.`);
        continue;
      }
      const shot = prepareShot(img, i + 1, cfg);
      if (shot.kind === 'enemy') images.set(shot.n, img);
      shots.push(shot);
    } catch (e) {
      await deps.problem(`opening picture ${i + 1} of submission #${t.id}`, e);
      failed.push(p);
      missing.push(`Picture ${i + 1} (${p.name}) again: something went wrong on my side while opening it.`);
      problems.push(`Picture ${i + 1} (${p.name}) couldn't be opened: something went wrong on my side.`);
    }
  }
  markTapped(shots);
  if (!shots.some((s) => s.kind === 'enemy' || s.kind === 'card')) missing.push('The enemy bag (tap the bag icon next to the enemy, before the fight).');
  if (!shots.some((s) => s.kind === 'result')) missing.push('The victory screen (win, tap View Backpack).');
  if (!shots.length && failed.length) return { ...fail('something went wrong on my side while opening your pictures. A moderator has been told. Press a button in the listing channel to send them again.'), missing };
  if (!shots.length) return { ...fail('No pictures I could open.'), missing };

  // 2. Claude. No spending stop here: the cap is set in the Anthropic dashboard (owner, 2026-12-13).
  const month = monthOf(now());
  const traitNames = [...deps.data.enemy_traits.values()].map((x) => x.name);
  const res = await readShots(deps.claude, cfg, shots, { gauntlet: t.gauntlet === true, junk: t.junk, traitNames, notes: t.notes });
  store.addUsage(month, res.usage, costUsd(cfg, res.usage));
  if (!res.reading) return fail(res.error ?? 'No reading came back.');
  // The bot's own measurement of the tapped items beats Claude's guess at their cells.
  const tapped = shots.flatMap((s) => (s.tapped?.length ? [{ screenshot: s.n, cells: s.tapped }] : []));
  const reading: Reading = placeTapped({ ...res.reading, problems: [...res.reading.problems] }, tapped);

  // 4. Chapter and wave.
  const read: ChapterWave | null = reading.chapter && reading.wave ? { chapter: reading.chapter, wave: reading.wave } : null;
  // A full chapter run's batch can sit in the wrong slot (a known wave played by habit): its victory screen decides.
  const fromShot = t.waveFromScreenshot === true && read !== null && (!t.cw || read.chapter === t.cw.chapter);
  const cw = fromShot ? read : (t.cw ?? read);
  if (fromShot && t.cw && read && read.wave !== t.cw.wave) {
    problems.push(`These screenshots were sent as round ${t.cw.wave}, but the victory screen says round ${read.wave}, so I saved them as round ${read.wave}.`);
  } else if (t.cw && read && (read.chapter !== t.cw.chapter || read.wave !== t.cw.wave)) {
    problems.push(`You said chapter ${keyOf(t.cw)}, but the screenshot shows ${keyOf(read)}. I kept ${keyOf(t.cw)}; press Something is wrong if that's not right.`);
  }
  if (cw) {
    const bad = validChapterWave(cfg.chapters, cw);
    if (bad) problems.push(`Chapter ${keyOf(cw)}: ${bad}`);
    if (reading.wave_total && reading.chapter === cw.chapter && reading.wave_total !== wavesIn(cfg.chapters, cw.chapter)) {
      flags.push(`Screenshot says chapter ${cw.chapter} has ${reading.wave_total} rounds; config.yaml says ${wavesIn(cfg.chapters, cw.chapter)}.`);
    }
  }

  // 5. Monsters.
  const gauntlet = t.gauntlet === true;
  const waves = cw ? wavesCovered(cw, reading.monsters.length, gauntlet, cfg.chapters.gauntlet.burst) : [];
  if (gauntlet && reading.monsters.length < cfg.chapters.gauntlet.burst) {
    missing.push(`Bag screens of all ${cfg.chapters.gauntlet.burst} monsters in this line (I found ${reading.monsters.length}).`);
  }
  const built: BuiltMonster[] = reading.monsters.map((_, i) => {
    // Owner: the wave decides boss or not; other waves get no grade (told apart by name, labelled later).
    const wave = cw ? (waves[i] ?? cw.wave) : null;
    const grade: MonsterGrade | undefined = cw && wave && isBossWave(cfg.chapters, { chapter: cw.chapter, wave }) ? 'boss' : undefined;
    const label = cw ? `${cw.chapter}-${wave}` : 'chapter unknown';
    return buildMonster(deps.data, reading, i, { site: cfg.site, label, grade, junk: gauntlet ? null : t.junk });
  });
  for (const b of built) {
    for (const p of b.problems) (p.startsWith('Send') || p.startsWith('I could not read') ? missing : problems).push(p);
    flags.push(...b.flags);
  }
  missing.push(...reading.problems.filter((p) => /send|missing|cut off/i.test(p)));
  problems.push(...reading.problems.filter((p) => !/send|missing|cut off/i.test(p)));

  // 6. Power the player couldn't see: estimate from the weapon catalogue.
  const known = [...store.weaponSamples(), ...built.flatMap((b) => samplesFrom(b.monster))];
  const summaries: BuiltSummary[] = built.map((b, i) => {
    let power = b.monster.combat_power ?? null;
    let estimated = false;
    const est = estimatePower(b.monster, ratios(known.filter((s) => !b.monster.combat_power || s.power !== b.monster.combat_power)));
    if (power === null && est) {
      power = Math.round(est.power);
      estimated = true;
    } else if (power !== null && est && gauntlet) {
      flags.push(`Power estimate check for ${b.monster.name}: estimated ${Math.round(est.power)}, real ${power} (${Math.round(relativeError(est.power, power) * 100)}% off).`);
    }
    if (power === null && !gauntlet) problems.push(`No combat power for ${b.monster.name || 'this monster'}: send the victory screen (View Backpack).`);
    return { wave: waves[i] ?? cw?.wave ?? 0, name: b.monster.name, hp: b.monster.hp ?? null, power, powerEstimated: estimated, code: b.code, link: b.link };
  });

  // 7. Duplicates.
  if (cw) {
    const doc = store.documented(rereadOf);
    for (const w of summaries.map((s) => s.wave)) {
      const d = checkDuplicate(cfg.chapters, { chapter: cw.chapter, wave: w }, doc);
      if (d.exact) return { ...fail(`Chapter ${cw.chapter}-${w} is already documented. Thank you anyway!`), cw };
      if (d.twins.length) problems.push(`Chapter ${d.twins.map(keyOf).join(', ')} (same monsters, 25 chapters apart) is already documented; this one still helps with the scaling.`);
    }
  }

  // 8. Trait icons (to fill in the trait pictures).
  if (deps.dataDir) saveTraitIcons(deps, reading, shots, images);

  return { cw, missing: [...new Set(missing)].slice(0, 8), problems: [...new Set(problems)], flags: [...new Set(flags)], reading, built: summaries, failed };
}

function saveTraitIcons(deps: Deps, reading: Reading, shots: Shot[], images: Map<number, ReturnType<typeof decodeImage>>) {
  const dir = join(deps.dataDir!, 'traits');
  mkdirSync(dir, { recursive: true });
  for (const m of reading.monsters) {
    const shot = shots.find((s) => s.kind === 'enemy' && m.screenshots.includes(s.n));
    if (!shot?.grid) continue;
    const icons = traitIcons(images.get(shot.n)!, shot.grid, deps.cfg, m.traits.length);
    m.traits.forEach((tr, i) => {
      const name = tr.name ?? null;
      if (!name || !icons[i]) return;
      const path = join(dir, `${norm(name) || 'trait'}.png`);
      if (deps.store.traitIcon(name) === null) writeFileSync(path, icons[i]!);
      deps.store.saveTrait(name, path, tr.tooltip);
    });
  }
}

/** Saves a confirmed ticket: its monsters, weapon samples and (for gauntlets) the chapter. */
export function finishTicket(store: Store, t: Ticket): void {
  if (!t.cw || !t.built?.length) throw new Error('Nothing to save.');
  // Weapon samples only from real (shown) power, never from an estimate.
  const samples: WeaponSample[] = t.built.filter((b) => b.power !== null && !b.powerEstimated).flatMap((b) => samplesFrom(decodeMonsterCode(b.code).monster));
  store.finish(
    t.id,
    t.built.map((b) => ({ chapter: t.cw!.chapter, wave: b.wave, name: b.name, hp: b.hp, power: b.power, power_estimated: b.powerEstimated ? 1 : 0, code: b.code })),
    samples,
  );
  if (t.gauntlet) store.addGauntlet(t.cw.chapter);
  // Unclear item text waits for a moderator's explanation (Explain button in #mod-channel).
  for (const it of t.reading?.items ?? []) if (it.unclear) store.addUnclear(t.id, it.name, it.effect_text ?? '', it.unclear);
}
