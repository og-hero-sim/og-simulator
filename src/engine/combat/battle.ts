/**
 * Tick-based battle (SPEC §7): 0.02 s ticks (config timing.tick_seconds), cooldowns with haste and Freeze, accuracy, crits,
 * damage reduction / vulnerability with the 25% floor, immunities, block, statuses (permanent or
 * timed; Stun, Seal, Invincible, Heal Amount Reduction), cleanse / remove / steal, gear skills,
 * pet-spawned items, spell activation, battle-start order, Berserk, and the Stage, Gauntlet and
 * Boss Rush modes.
 *
 * Deterministic: all randomness comes from one seeded Rng.
 */
import type { Cell } from '../bag';
import { type EffectApi, HANDLERS, isRecast } from '../effects/handlers';
import { isStaticStatEffect } from '../effects/resolve';
import type { Item } from '../loader';
import type { Loadout } from '../loadout';
import type { Config, EffectCondition, ItemEffect, ItemStatPct, ScaledValue, StatusData } from '../model';
import { parseAbbrev, resolveRatio } from '../numbers';
import { Rng } from '../rng';
import {
  FractionalStacks,
  addStacks,
  expireStacks,
  hasBehaviour,
  removeStacks,
  setNonStacking,
  stacksOf,
  statusPct,
  takeDueStacks,
} from '../statuses/runtime';
import { type BerserkBonus, NO_BERSERK, berserkBonus } from './berserk';
import { BattleTrace, NoTrace, type RollKind, type TargetRef, effectCategory, fighterRef, itemRef } from './trace';
import { type EnemyInput, asPlayer, buildEnemy, buildEnemyFromBuild, enemyKind, enemyPrefix, hasPlayerItems } from './enemy';
import { frameSide, isSealed, snapshotBag } from './replay';
import { buildPlayer, combatItemFromDef, withCooldownDelta } from './setup';
import { withoutPets } from './spawns';
import {
  type BagSnapshot,
  type BattleEvent,
  type BattleFrame,
  type FrameSide,
  type ItemNow,
  type BattleResult,
  type CombatItem,
  type Combatant,
  type CombatantReport,
  type DamageType,
  type Endless,
  type FightResult,
  type ItemReport,
  type Side,
  type StatusMoves,
  type StatusStack,
  other,
} from './types';

export interface BattleOptions {
  /** Battle mode (config `modes`): stage, gauntlet, boss_rush. */
  mode?: string;
  /** Overrides the mode's time limit, in seconds (per fight, or total for Gauntlet). */
  durationS?: number;
  seed?: number | string;
  /** Keep a timestamped event log. */
  log?: boolean;
  /** Record the battle breakdown (default true); false leaves `trace` empty and runs a little faster. */
  trace?: boolean;
  /** Record every tick for the replay (`frames` in the result). Changes nothing in the battle. */
  frames?: boolean;
}

/** An event's shared rolls before the first one (made on first use: most events roll nothing). Never written to. */
const NO_ROLLS_YET: Map<string, boolean> = new Map();

interface Listener {
  owner: CombatItem;
  effect: ItemEffect;
  index: number;
  listening: boolean;
}

/** A side's effects by what sets them off, for the bags (`mine`, `theirs`) they were read from. */
interface EffectIndex {
  mine: readonly CombatItem[];
  theirs: readonly CombatItem[];
  /** How many owners each side had: items could also be added in place. */
  counts: readonly [number, number];
  byTrigger: Map<string, Listener[]>;
  /** My own "Every Ns" effects and passive Executes, asked for every tick. */
  timers: (Omit<Listener, 'listening'> & { key: string })[];
  executes: Omit<Listener, 'listening'>[];
}

export class BattleSetupError extends Error {}

/** Thrown when triggers nest deeper than combat.max_chain_depth; caught in Battle.run. `steps` fills up on the way out, innermost first. */
class EndlessLoop extends Error {
  steps: { side: Side; item?: string }[] = [];
}
/** The innermost steps that show who goes round in the circle; the ones before them only led there. */
const LOOP_STEPS = 100;

/** Item events: whose item did it matters (watch: self / dots / any). */
const ITEM_EVENTS = new Set([
  'on_miss',
  'on_hit',
  'on_weapon_hit',
  'on_skill_hit',
  'on_attack',
  'on_activation',
  'on_use',
  'on_crit',
  'on_status_applied',
  'on_damage_dealt',
  'on_skill_activation',
  'on_heal',
]);

/** A gear skill's own lines ("On Skill Hit: Activates Burn 9 times"): part of the skill, so they work whenever it does. */
const OWN_SKILL_TRIGGERS = new Set(['on_skill_activation', 'on_skill_hit']);

const pctTag = (n: number) => Math.round(n * 10) / 10;

/** Each of my items right after the Start of Battle effects (Haste from gloves, Swift, Focus …). */
export interface StartStats {
  cooldown: number | null;
  hastePct: number;
  accuracy: number | null;
  critChancePct: number;
  critDamagePct: number;
  /** One non-crit hit before the enemy's reductions. */
  damagePerHit: number | null;
  skillDamagePerHit: number | null;
}

/** Battle start for the first fight, then my items' numbers (nothing else is simulated). */
export function battleStartStats(loadout: Loadout, enemy: EnemyInput, opts: BattleOptions = {}): Map<string, StartStats> {
  return new Battle(loadout, [enemy], opts).startSnapshot();
}

/** Run one battle. Gauntlet / Boss Rush take a list of enemies (one per fight). */
export function runBattle(loadout: Loadout, enemies: EnemyInput | EnemyInput[], opts: BattleOptions = {}): BattleResult {
  return new Battle(loadout, Array.isArray(enemies) ? enemies : [enemies], opts).run();
}

interface PerStatusBonus {
  target: string;
  stat: ItemStatPct;
  amount: number;
  status: string;
  on: 'self' | 'enemy';
  max?: number;
}

/** What kind of activation it is. */
interface ActivationKind {
  /** Its own cooldown. */
  own?: boolean;
  /** One of its "Attack 0 ~ N more times". */
  extra?: boolean;
  /** "Activate again" (hats). */
  recast?: boolean;
  /** Its turn in the hit queue came. */
  fromQueue?: boolean;
  /** Its cast time has passed. */
  cast?: boolean;
  /** Set off by its own effect ("On Enemy Stun: … land a Critical Hit"). */
  bySelf?: boolean;
  /** The item whose effect set it off (for the log). */
  by?: string;
  /** Every hit crits. */
  sureCrit?: boolean;
  /** The items that led to it (Battle.chain). */
  chain?: readonly string[];
}

class Battle implements EffectApi {
  private readonly cfg: Config;
  private readonly defs: ReadonlyMap<string, StatusData>;
  private readonly rng: Rng;
  private readonly tickS: number;
  private readonly sides: Record<Side, Combatant>;
  private readonly itemsById = new Map<string, CombatItem>();
  private order: Side[];
  private readonly mode: string;
  private readonly fightLimit: number;
  private readonly totalLimit: number;
  private readonly berserkPerFight: boolean;
  private readonly bossFights: Set<number>;
  private readonly logOn: boolean;
  private readonly log: BattleEvent[] = [];
  private readonly frames: BattleFrame[] | null;
  private frameBefore: Partial<Record<Side, FrameSide>> = {};
  private readonly warnings = new Set<string>();
  private readonly reports: Record<string, ItemReport> = {};
  /** What each item and status did, by kind of modifier, with every chance roll (the battle breakdown). */
  private readonly trace: BattleTrace;
  /** The item effect being run (outcomes and stat rolls inside it are credited to it). */
  private traceCtx: { owner: CombatItem; category: string } | null = null;
  private readonly frac = new FractionalStacks();
  private readonly limitCounts = new Map<string, number>();
  /** Progress of timers that haste speeds up, in ticks. */
  private readonly hastedTimers = new Map<string, number>();
  /** Where in its range each item's random one-time timer falls in this fight (0 to 1). */
  private timerShares = new Map<string, number>();
  /** The current fight is against a player (PvP rules). */
  private pvp = false;
  private pvpApplied = false;
  /** The dying Spike holder's Spike is resolving (it may still deal damage). */
  private spikeWindow = false;
  /** The status damage being emitted comes from an activation that status damage set off (Ring of Chaotic Spikes): it sets off no further one. */
  private repeatedActivation = false;
  /** The status damage being reported is a crit's repeat (Primal Flame's mythic): effects with skip_crit_repeats don't fire. */
  private critRepeat = false;
  /** The current enemy's loadout when it has a build (transform_item on its side). */
  private enemyLoadout: Loadout | null = null;
  private enemyPrefixNow = 'enemy:';
  /** cooldown_s: the tick an effect can fire again. */
  private readonly readyAt = new Map<string, number>();
  private readonly bumps = new Map<string, number>();
  private readonly rateCounts = new Map<string, number>();
  /** Items whose "Lose HP" couldn't be paid the last time its trigger went off: what the HP buys doesn't happen either. */
  private readonly unpaid = new Set<string>();
  private readonly hpArmed = new Map<string, boolean>();
  /** Recasts ("activate again") per item this tick (weapon spells' recasts wait in the hit queue, weaponSlot). */
  private recastCounts = { tick: -1, counts: new Map<string, number>() };
  /** The tick each status-reading spell last acted (it acts once per tick). */
  private readonly actedAt = new Map<string, number>();
  private readonly readsCache = new Map<string, boolean>();
  /** The activation being emitted: a recast (hats may not roll on it), or a wasted one (the item's own effects don't run). */
  private actMode: { recast: boolean; muted: CombatItem | null } = { recast: false, muted: null };
  /** Work queued for a later tick: the next hit of a multi-hit, the next activation of "Activates Burn 9 times", a crit repeat. */
  private scheduled: { tick: number; run: () => void }[] = [];
  /** Config timing.recast_seconds and timing.spell_chain_seconds in ticks: 0 = in the same tick. */
  private readonly recastTicks: number;
  private readonly chainTicks: number;
  /** The hit queue (config timing.hit_queue_seconds) in ticks: 0 = everything in the same tick. */
  private readonly queueTicks: number;
  /** Each weapon's hit queue: the last tick it has an activation (or a hit of one) booked for. */
  private weaponSlot = new Map<string, number>();
  private readonly timedBonuses: { item: CombatItem; stat: ItemStatPct; amount: number; until: number }[] = [];
  private readonly untilHit: { item: CombatItem; stat: ItemStatPct; amount: number }[] = [];
  private perStatus: PerStatusBonus[] = [];
  private readonly dealt: Record<Side, number> = { player: 0, enemy: 0 };
  private readonly taken: Record<Side, number> = { player: 0, enemy: 0 };
  private readonly statusTotals: Record<string, number> = {};
  private readonly enemyStatusTotals: Record<string, number> = {};
  private readonly moves: Record<Side, StatusMoves> = {
    player: { cleansed: 0, removed: 0, stolen: 0, reflected: 0, spent: {} },
    enemy: { cleansed: 0, removed: 0, stolen: 0, reflected: 0, spent: {} },
  };
  private readonly fights: FightResult[] = [];
  private readonly bags: BagSnapshot[] = [];
  private readonly loadout: Loadout;
  private hitCtx: { reductionPct: number } | null = null;
  /** Sides whose HP reached 0 this tick; settled at the end of the tick (actions in one tick happen together). */
  private readonly dying = new Set<Side>();
  /** Damage the current hit dealt (charge_counter reads it). */
  private lastHitDamage = 0;
  /** Amount of the event being handled (on_heal: overheal). */
  private lastEventAmount = 0;
  /** "every N" triggers: what has built up toward the next firing. */
  private readonly everyAcc = new Map<string, number>();
  /** Set while on_lethal effects run; prevent_lethal turns the killing blow into 1 damage. */
  private lethalCtx: { toOne: boolean; avoid: boolean; weapon: boolean } | null = null;
  /** Stacks each side removed or stole from the other, by status (amount_from.removed). */
  private readonly removedFromFoe: Record<Side, Record<string, number>> = { player: {}, enemy: {} };
  /** Activations waiting for the activation that set them off to finish (see activate). */
  private readonly activationFrames: (() => void)[][] = [];
  /** The items whose On Activation led to the activation happening now, itself last (combat.spell_chain_returns). */
  private chain: readonly string[] = [];
  /** Per tool spell: the tick its last waiting repeat goes off (timing.recast_seconds). */
  private readonly recastAt = new Map<string, number>();
  /** Item bonuses that follow a live value (Forbidden Power: up to +25% as HP goes missing). */
  private scaledBonuses: { target: CombatItem; owner: CombatItem; effect: ItemEffect }[] = [];
  /** One chance roll per (item, roll_group) while an event is handled. */
  private rollCache: Map<string, boolean> | null = null;
  /** The bonus at the Berserk stacks asked for last (both sides' go up together). */
  private berserkNow = NO_BERSERK;
  private listenerCache: Partial<Record<Side, EffectIndex>> = {};
  /** The "On Weapon Hit: x% chance to Attack" effects that rolled already for the attack whose hit is being handled. */
  private rolledThisAttack = new Set<string>();
  /** The item whose event set off the effect being run (credited with statuses it helped apply). */
  private assistItem: CombatItem | null = null;
  /** Stacks the effect being run adds after the inflict bonuses (stacks_flat). */
  private flatStacks = 0;
  /** The weapon whose hit is being worked out, if the target's answer Sealed it just now. */
  private sealedByHit: CombatItem | null = null;
  /** The effect being run skips inflict bonuses (ignore_inflict_bonus). */
  private noInflictBonus = false;
  /** Block removed by effects during the trigger being handled (Flesh Burst's bonus). */
  private removedBlock = 0;
  private berserkAnnounced = false;
  /** per_dot multiplier for the effect being handled (value() applies it). */
  private valueScale = 1;
  private tick = 0;
  private fightTick = 0;
  private fightOver = false;
  /** Triggers inside triggers right now. */
  private nested = 0;
  private endless: Endless | undefined;
  private fightWinner: Side = 'enemy';
  private fightReason: 'death' | 'timeout' = 'timeout';
  /** Passive rules about HP for each side (cap_healing, delay_hp_loss), from what's registered. */
  private hpRules: Record<Side, { capPct?: number; delay?: ItemEffect }> = { player: {}, enemy: {} };
  /** Sides whose counter is being released right now. */
  private releasing = new Set<Side>();

  constructor(
    input: Loadout,
    private readonly enemies: EnemyInput[],
    private readonly opts: BattleOptions,
  ) {
    const cfg = input.data.config;
    if (!cfg) throw new BattleSetupError('No config loaded.');
    this.cfg = cfg;
    this.defs = input.data.statuses;
    this.rng = new Rng(opts.seed ?? 1);
    this.tickS = cfg.timing.tick_seconds;
    const ticksOf = (s: number) => (s > 0 ? Math.max(1, Math.round(s / this.tickS)) : 0);
    this.recastTicks = ticksOf(cfg.timing.recast_seconds);
    this.chainTicks = ticksOf(cfg.timing.spell_chain_seconds);
    this.queueTicks = cfg.timing.hit_queue_seconds > 0 ? Math.max(1, Math.round(cfg.timing.hit_queue_seconds / this.tickS)) : 0;
    this.logOn = opts.log ?? false;
    this.frames = opts.frames ? [] : null;
    this.trace = opts.trace === false ? new NoTrace() : new BattleTrace();

    this.mode = opts.mode ?? 'stage';
    const m = cfg.modes[this.mode];
    if (!m) throw new BattleSetupError(`Unknown battle mode "${this.mode}" (config modes: ${Object.keys(cfg.modes).join(', ')}).`);
    if (m.later) throw new BattleSetupError(`Mode "${this.mode}" isn't simulated yet [later].`);
    if (enemies.length === 0) throw new BattleSetupError('No enemy.');
    if (enemies.length !== m.fights) {
      throw new BattleSetupError(
        `${this.mode} has ${m.fights} fight${m.fights === 1 ? '' : 's'} but ${enemies.length} enem${enemies.length === 1 ? 'y was' : 'ies were'} given.`,
      );
    }
    const ticks = (s: number) => Math.round(s / this.tickS);
    if (m.fixed_time) opts = { ...opts, durationS: undefined };
    // Per-fight limit (Stage, Boss Rush) or one total limit (Gauntlet); a duration overrides whichever the mode uses.
    let fightLimit = m.fight_seconds !== undefined ? ticks(opts.durationS ?? m.fight_seconds) : Infinity;
    this.totalLimit = m.total_seconds !== undefined ? ticks(opts.durationS ?? m.total_seconds) : Infinity;
    if (!Number.isFinite(fightLimit) && !Number.isFinite(this.totalLimit)) fightLimit = ticks(opts.durationS ?? 30);
    this.fightLimit = fightLimit;
    this.berserkPerFight = m.fight_seconds !== undefined || cfg.multi_fight.berserk_per_fight;
    this.bossFights = new Set(m.boss_fights);

    const p = buildPlayer(m.pets ? input : withoutPets(input));
    this.loadout = p.loadout;
    p.warnings.forEach((w) => this.warnings.add(w));
    this.sides = { player: p.player, enemy: p.player /* replaced per fight */ };
    this.sides.player.berserkEnabled = cfg.berserk.sides.chapter === 'both';
    this.order = cfg.timing.side_order === 'enemy_first' ? ['enemy', 'player'] : ['player', 'enemy'];
    for (const it of this.sides.player.items) this.register(it);
    for (const s of this.sides.player.skillSources ?? []) this.register(s);
    this.bags.push(snapshotBag(this.loadout, 'player', 0, ''));
  }

  // ---------------------------------------------------------------- fights

  private register(it: CombatItem) {
    for (const { effect } of it.effects) {
      if (effect.action === 'cap_healing') this.hpRules[it.side].capPct = Math.min(effect.pct!, this.hpRules[it.side].capPct ?? Infinity);
      else if (effect.action === 'delay_hp_loss') this.hpRules[it.side].delay = effect;
    }
    this.itemsById.set(it.id, it);
    this.reports[it.id] ??= { name: it.name, side: it.side, attacks: 0, hits: 0, misses: 0, crits: 0, damage: 0, healing: 0, block: 0, statuses: {}, activations: 0, skillActivations: 0, triggers: 0, assisted: {}, spent: {}, moved: 0 };
  }

  private setupFight(i: number) {
    this.timerShares.clear();
    const modePvp = this.cfg.modes[this.mode]?.pvp ?? false;
    const asTyped = this.enemies[i]!;
    const player = modePvp || enemyKind(asTyped, this.loadout.data) === 'player';
    const { input, ignored } = player ? asPlayer(asTyped) : { input: asTyped, ignored: [] };
    if (ignored.length) this.warnOnce(`${asTyped.name} is a player, so its ${ignored.join(', ')} don't apply (they're for monsters).`);
    const boss = !player && (this.bossFights.has(i + 1) || (input.boss ?? false));
    const e = input.build
      ? buildEnemyFromBuild(this.loadout.data, input, boss, i)
      : { ...buildEnemy(input, this.cfg.combat.default_crit_damage_pct, boss, i, this.tickS), loadout: null };
    this.enemyLoadout = e.loadout;
    this.enemyPrefixNow = enemyPrefix(i);
    if (e.loadout) this.bags.push(snapshotBag(e.loadout, 'enemy', i, this.enemyPrefixNow));
    e.warnings.forEach((w) => this.warnings.add(w));
    // PvP (the enemy is a player): both sides' HP and Block × the multiplier, PvP Berserk rules, PvP final DMG.
    // Arena is always PvP; elsewhere the enemy's kind decides (a player when its build has player items).
    if (modePvp && input.kind === 'monster') this.warnOnce(`${this.mode} is PvP: ${input.name} is set to a monster but fights as a player (HP and Block ×${this.cfg.pvp.hp_block_multiplier}).`);
    if (!modePvp && input.kind === 'monster' && hasPlayerItems(this.loadout.data, input)) {
      this.warnOnce(`${input.name} has player items but is set to a monster, so there's no PvP ×${this.cfg.pvp.hp_block_multiplier} HP and Block.`);
    }
    this.pvp = player;
    if (this.pvp) {
      const m = this.cfg.pvp.hp_block_multiplier;
      e.enemy.maxHp *= m;
      e.enemy.hp *= m;
      e.enemy.block *= m;
      if (!this.pvpApplied) {
        const me = this.sides.player;
        me.maxHp *= m;
        me.hp *= m;
        me.block *= m;
        this.pvpApplied = true;
        if (this.enemies.length > 1) this.warnOnce(`A player enemy in a ${this.enemies.length}-fight mode: my HP and Block are ×${m} from fight ${i + 1} on.`);
      }
    }
    const who = this.pvp ? this.cfg.berserk.sides.pvp : this.cfg.berserk.sides.chapter;
    this.sides.player.berserkEnabled = who === 'both';
    e.enemy.berserkEnabled = (who === 'enemy' || who === 'both') && input.berserk !== false && !(input.traits ?? []).includes('short_time_limit');
    this.sides.enemy = e.enemy;
    this.hpRules.enemy = {};
    for (const it of e.enemy.items) this.register(it);
    for (const s of e.enemy.skillSources ?? []) this.register(s);
    this.fightTick = 0;
    this.fightOver = false;
    this.berserkAnnounced = false;
    this.scheduled = [];
    if (this.enemies.length > 1) this.logOn && this.emitLog({ type: 'note', side: 'enemy', detail: `Fight ${i + 1}: ${input.name}${boss ? ' (boss)' : ''}` });
    for (const s of input.starting_statuses ?? []) {
      this.applyStatusTo(this.sides.enemy, s.status, s.stacks, 'enemy', s.duration, undefined, 'starts with');
    }
  }

  /** Between fights: temporary (pet-spawned) items disappear; cooldowns carry over or reset. */
  private nextFight() {
    const p = this.sides.player;
    const gone = p.items.filter((it) => it.temporary);
    if (gone.length) {
      p.items = p.items.filter((it) => !it.temporary);
      this.logOn && this.emitLog({ type: 'note', side: 'player', detail: `${gone.length} temporary item(s) disappear` });
    }
    if (!this.cfg.multi_fight.carry_cooldowns) for (const it of p.items) it.progress = 0;
  }

  run(): BattleResult {
    let lost = false;
    for (let i = 0; i < this.enemies.length && !lost; i++) {
      this.setupFight(i);
      try {
        if (i === 0) this.start();
        else this.nextFight();
        this.frames?.push(this.frame(i));
        while (!this.fightOver && this.fightTick < this.fightLimit && this.tick < this.totalLimit) {
          this.step();
          this.frames?.push(this.frame(i));
        }
      } catch (e) {
        if (!(e instanceof EndlessLoop)) throw e;
        this.stopEndless(e);
      }
      // Out of time in a fight that defeats me then (not PvP, where HP % decides): Echoing Pain still goes off.
      if (!this.fightOver && !this.timeoutByHp() && this.releaseOnTimeout('player')) this.settleDeaths();
      if (!this.fightOver) {
        const t = this.timeoutWinner();
        this.fightWinner = t.winner;
        this.fightReason = 'timeout';
        this.logOn && this.emitLog({ type: 'timeout', side: 'player', detail: `Time limit reached${t.why ? `: ${t.why}` : ''}` });
        // Raids: when time is up I'm defeated, whatever protects me (Invincible, lethal saves).
        if (this.cfg.modes[this.mode]?.timeout_kills) {
          this.sides.player.hp = 0;
          this.fightWinner = 'enemy';
          this.logOn && this.emitLog({ type: 'note', side: 'enemy', detail: 'Time is up: the raid boss defeats you (nothing prevents it)' });
        }
      }
      // What came after the last tick (the time limit) belongs to it.
      if (this.frames?.length) this.frames[this.frames.length - 1] = this.frame(i);
      this.trace.endFight(this.tick, this.tickS);
      this.fights.push({
        enemy: this.sides.enemy.name,
        winner: this.fightWinner,
        reason: this.fightReason,
        duration: Math.round(this.fightTick * this.tickS * 1000) / 1000,
        boss: this.sides.enemy.boss,
      });
      if (this.fightWinner !== 'player') lost = true;
    }
    return this.result();
  }

  /** A battle that can't go on: the side whose items go round in a circle loses it, so no search or score is won by a simulator bug. */
  private stopEndless(e: EndlessLoop) {
    const circle = e.steps.slice(0, LOOP_STEPS);
    const sides = new Set(circle.map((s) => s.side));
    const side = sides.size === 1 ? circle[0]!.side : null;
    const items = [...new Set(circle.flatMap((s) => s.item?.replace(/ #\d+$/, '') ?? []))];
    this.endless = { side, items };
    this.warnOnce(`Simulator bug: an endless loop${items.length ? ` (${items.join(', ')})` : ''}: effects set each other off without end in one moment, so the battle was stopped${side ? ` and counts as lost for ${this.sides[side].name}` : ''}. This isn't a game rule; please report the build.`);
    this.dying.clear();
    this.fightOver = true;
    this.fightWinner = side ? other(side) : this.timeoutWinner().winner;
    this.fightReason = 'timeout';
  }

  startSnapshot(): Map<string, StartStats> {
    this.setupFight(0);
    this.start();
    const me = this.sides.player;
    const foe = this.sides.enemy;
    const out = new Map<string, StartStats>();
    const hit = (base: number, typePct: number) =>
      base * (1 + me.atkPct / 100) * this.modifier(typePct, this.stat(me, 'all_dmg_increase') + this.berserk(me).dmgPct) * (1 + this.finalPct(me, foe) / 100);
    for (const it of me.items) {
      out.set(it.id, {
        cooldown: Number.isFinite(this.cooldownOf(it)) ? this.cooldownOf(it) : null,
        hastePct: this.hasteOf(it),
        accuracy:
          it.accuracy === null
            ? null
            : it.accuracy + this.bonus(it, 'accuracy_pct') + statusPct(me, this.defs, 'accuracy_bonus') + (this.stat(me, 'accuracy_bonus') - (me.stats.accuracy_bonus ?? 0)),
        critChancePct: Math.min(this.cfg.combat.crit_rate_cap_pct ?? Infinity, it.critChancePct + this.bonus(it, 'crit_chance_pct')),
        critDamagePct: it.critDamagePct + this.bonus(it, 'crit_damage_pct'),
        damagePerHit: it.damage ? hit(it.damage.base, it.damage.typePct + this.bonus(it, 'damage_pct')) : null,
        skillDamagePerHit: it.skill?.damage ? hit(it.skill.damage.base, it.skill.damage.typePct + this.bonus(it, 'skill_damage_pct')) : null,
      });
    }
    return out;
  }

  /** Battle start (SPEC §7.2): 1. pet-spawned items (setup), 2. statuses and stats, 3. damaging effects. */
  private start() {
    // Bonuses per status stack, worked out at each hit.
    this.perStatus = [];
    this.scaledBonuses = [];
    // Both sides: an enemy build's Cobra Whip works like mine (owner's build, 2026-12-30: it did nothing on the enemy side).
    for (const it of this.order.flatMap((side) => [...this.owners(this.sides[side])])) {
      for (const { effect } of it.effects) {
        if (effect.action !== 'add_stat_pct' || !effect.per_status || (effect.trigger !== 'passive' && effect.trigger !== 'battle_start')) continue;
        for (const t of this.itemTargets(it, effect)) {
          this.perStatus.push({ target: t.id, stat: effect.stat!, amount: effect.amount!, status: effect.per_status.status, on: effect.per_status.on, max: effect.per_status.max_stacks });
        }
      }
    }
    // Passive detailed-stat bonuses apply while their condition holds ("While Block is active, all DMG +30%").
    for (const side of this.order) {
      const c = this.sides[side];
      for (const it of this.owners(c)) {
        for (const { effect } of it.effects) {
          if (effect.trigger !== 'passive') continue;
          // Hero skills' "+x% to items" passives aren't in the items' fixed stats (stats.ts only sees the bag).
          if (effect.action === 'add_stat_pct' && !effect.per_status) {
            for (const t of this.itemTargets(it, effect)) {
              if (effect.amount_from || effect.condition) this.scaledBonuses.push({ target: t, owner: it, effect });
              else if (it.kind === 'skill' || !isStaticStatEffect(effect)) t.dynamic[effect.stat!] += this.scaledAmount(it, effect);
            }
            continue;
          }
          if (effect.action !== 'add_player_stat') continue;
          if (!this.loadout.data.stats.has(effect.player_stat!)) this.warnOnce(`${it.name}: unknown stat "${effect.player_stat}".`);
          const target = effect.target === 'enemy' ? this.sides[other(side)] : c;
          const dynamic = effect.amount_from?.missing_hp || effect.amount_from?.status || effect.amount_from?.removed ? { owner: it, effect } : undefined;
          target.conditionalStats.push({ stat: effect.player_stat!, amount: dynamic ? 0 : this.scaledAmount(it, effect), when: effect.condition ?? { who: 'self' }, label: it.name, dynamic });
        }
      }
    }
    // Start-of-battle actions in priority order (config battle_start_priority, or an effect's own
    // priority); ties go by side order, then bag position (top to bottom, left to right).
    this.rollOrder();
    const prio = this.cfg.battle_start_priority;
    const jobs: { key: number[]; run: () => void }[] = [];
    this.order.forEach((side, s) => {
      for (const it of [...this.owners(this.sides[side])]) {
        const pos = it.origin ? it.origin.y * 100 + it.origin.x : 0;
        for (const { effect, index } of it.effects) {
          // Readings not confirmed in game are never silent.
          if (effect.assumption) this.warnOnce(`Assumption — ${it.name}: ${effect.assumption}`);
          if (effect.trigger !== 'battle_start' && effect.trigger !== 'passive') continue;
          if (effect.trigger === 'passive' && (effect.action === 'add_stat_pct' || effect.action === 'add_player_stat' || effect.action === 'execute' || effect.action === 'cap_healing' || effect.action === 'delay_hp_loss')) continue;
          const p = effect.priority ?? prio[effect.action] ?? prio.default ?? 45;
          jobs.push({ key: [p, s, pos, index], run: () => this.runEffect(it, effect, index, 0) });
        }
        // Gear weapons hit at the start of battle; normal items start on their cooldown.
        if (it.kind === 'gear' && it.damage) {
          jobs.push({ key: [prio.gear_basic_attack ?? prio.attack ?? 50, s, pos, -1], run: () => this.attack(it, 0) });
        }
      }
    });
    jobs.sort((a, b) => a.key.reduce((d, v, i) => d || v - b.key[i]!, 0));
    for (const j of jobs) j.run();
    this.settleDeaths();
  }

  // ---------------------------------------------------------------- one tick

  private step() {
    this.tick++;
    this.fightTick++;
    this.rateCounts.clear();
    this.rollOrder();
    for (const side of this.order) this.updateBerserk(this.sides[side]);

    // Queued in order; work queued now for this same tick runs too.
    for (let i = 0; i < this.scheduled.length; i++) {
      const job = this.scheduled[i]!;
      if (job.tick !== this.tick) continue;
      this.scheduled.splice(i--, 1);
      job.run();
      if (this.fightOver) return;
    }

    this.landDelayed();
    if (this.fightOver) return;
    this.recheckHpOnUnseal();
    if (this.fightOver) return;
    this.statusTimers();
    if (this.fightOver) return;
    this.effectTimers();
    if (this.fightOver) return;
    this.checkExecutes();
    if (this.fightOver) return;
    for (const side of this.order) {
      for (const it of [...this.sides[side].items]) {
        this.advanceSkill(it);
        if (this.fightOver) return;
        this.advance(it);
        if (this.fightOver) return;
      }
    }
    this.settleDeaths();
    // Durations count whole ticks: something applied at tick t for d seconds is active through tick t + d.
    this.expire();
  }

  private get t(): number {
    return Math.round(this.tick * this.tickS * 1000) / 1000;
  }

  private ticksFor(seconds: number): number {
    return Math.max(1, Math.round(seconds / this.tickS));
  }

  private untilFor(durationS: number | undefined): number | undefined {
    return durationS === undefined ? undefined : this.tick + this.ticksFor(durationS);
  }

  /** Timed stacks, stat changes and bonuses whose time is up (run at the end of each tick). */
  private expire() {
    for (const side of ['player', 'enemy'] as const) {
      const c = this.sides[side];
      // (Most of this only matters for the log; arrays are only rebuilt when something ends.)
      const before = this.logOn ? new Map([...c.statuses].map(([id, s]) => [id, s.stacks])) : null;
      for (const id of expireStacks(c, this.tick)) {
        const left = c.statuses.get(id)?.stacks ?? 0;
        const lost = (before?.get(id) ?? 0) - left;
        this.logOn && this.emitLog({ type: 'status', side, target: side, detail: `${c.name}: ${lost} ${id} wears off (now ${left})` });
      }
      if (c.timedStats.some((s) => s.until <= this.tick)) {
        for (const s of c.timedStats) {
          if (s.until <= this.tick) this.logOn && this.emitLog({ type: 'note', side, target: side, detail: `${c.name}: ${s.stat} ${s.amount >= 0 ? '+' : ''}${s.amount} ends` });
        }
        c.timedStats = c.timedStats.filter((s) => s.until > this.tick);
      }
      if (c.conditionalStats.some((s) => s.until !== undefined && s.until <= this.tick)) {
        for (const s of c.conditionalStats) {
          if (s.until !== undefined && s.until <= this.tick) {
            this.logOn && this.emitLog({ type: 'note', side, target: side, detail: `${c.name}: ${s.stat} ${s.amount >= 0 ? '+' : ''}${s.amount} (${s.label}) ends` });
          }
        }
        c.conditionalStats = c.conditionalStats.filter((s) => s.until === undefined || s.until > this.tick);
      }
    }
    if (this.logOn) {
      for (const side of ['player', 'enemy'] as const) {
        for (const it of this.sides[side].items) {
          if (it.sealedUntil > 0 && it.sealedUntil === this.tick) this.emitLog({ type: 'note', side, source: it.id, detail: `${it.name}: Seal ends` });
        }
      }
    }
    for (let i = this.timedBonuses.length - 1; i >= 0; i--) {
      const b = this.timedBonuses[i]!;
      if (b.until <= this.tick) {
        b.item.dynamic[b.stat] -= b.amount;
        this.timedBonuses.splice(i, 1);
        this.logOn && this.emitLog({ type: 'note', side: b.item.side, source: b.item.id, detail: `${b.item.name}: ${b.stat} ${b.amount >= 0 ? '+' : ''}${b.amount} ends` });
      }
    }
  }

  /** side_order random: a seeded coin flip for who acts first, each tick and at the start of battle. */
  private rollOrder() {
    if (this.cfg.timing.side_order !== 'random') return;
    this.order = this.rng.chance(50) ? ['player', 'enemy'] : ['enemy', 'player'];
  }

  /** A seeded coin flip: heads is the side that acts first, so a fight with the sides' order turned round stays its mirror image. */
  private coin(): Side {
    return this.order[this.rng.chance(50) ? 0 : 1]!;
  }

  // ---------------------------------------------------------------- who dies and who wins

  /**
   * death_timing immediate: a fighter at 0 HP does nothing more this tick (no actions, effects or
   * damage), so the first killing blow wins. The Spike bug is the exception (spikeWindow).
   */
  private dead(side: Side): boolean {
    return this.cfg.combat.death_timing === 'immediate' && this.dying.has(side) && !this.spikeWindow;
  }

  /**
   * End of tick: whoever reached 0 HP dies. Both at once (other than the Spike case) → config
   * combat.mutual_kill_winner (player, enemy, or a seeded coin flip).
   */
  private settleDeaths() {
    if (this.dying.size === 0) return;
    const tie = this.cfg.combat.mutual_kill_winner;
    const winner: Side = this.dying.size === 2 ? (tie === 'random' ? this.coin() : tie) : other([...this.dying][0]!);
    if (this.dying.size === 2) this.logOn && this.emitLog({ type: 'note', side: winner, detail: `Both fall in the same tick: ${this.sides[winner].name} wins${tie === 'random' ? ' (coin flip)' : ''}` });
    for (const side of this.dying) {
      const c = this.sides[side];
      c.hp = Math.min(c.hp, 0);
      this.logOn && this.emitLog({ type: 'death', side, detail: `${c.name} is defeated` });
      c.hp = 0;
    }
    this.dying.clear();
    this.fightOver = true;
    this.fightWinner = winner;
    this.fightReason = 'death';
  }

  /** Out of time: HP % decides who wins (PvP and modes set so), instead of me being defeated. */
  private timeoutByHp(): boolean {
    return this.pvp || this.cfg.modes[this.mode]?.timeout_winner === 'hp_pct';
  }

  /**
   * Time ran out: the enemy wins (stages). In PvP (Arena, or a chapter fight against a player; and any mode with
   * timeout_winner hp_pct) config pvp.timeout_checks decide in order (user, 2026-11-24): the higher remaining HP %,
   * then the higher Block / max HP. All equal: settled like a mutual kill. Returns the winner and why.
   */
  private timeoutWinner(): { winner: Side; why: string } {
    if (!this.timeoutByHp()) return { winner: 'enemy', why: '' };
    const measure = { hp_pct: (c: Combatant) => Math.max(0, c.hp) / Math.max(1, c.maxHp), block_ratio: (c: Combatant) => Math.max(0, c.block) / Math.max(1, c.maxHp) };
    const label = { hp_pct: 'more HP % left', block_ratio: 'more Block for its max HP (HP % equal)' };
    for (const check of this.cfg.pvp.timeout_checks) {
      const me = measure[check](this.sides.player);
      const foe = measure[check](this.sides.enemy);
      if (Math.abs(me - foe) > 1e-12) {
        const winner: Side = me > foe ? 'player' : 'enemy';
        return { winner, why: `${this.sides[winner].name} has ${label[check]}` };
      }
    }
    const tie = this.cfg.combat.mutual_kill_winner;
    const winner: Side = tie === 'random' ? this.coin() : tie;
    return { winner, why: `HP % and Block equal: ${this.sides[winner].name} wins${tie === 'random' ? ' (coin flip)' : ''}` };
  }

  /** The time limit defeats `side`: its counters are released first (Echoing Pain, official notes 1.33.0). True if that killed the other side. */
  private releaseOnTimeout(side: Side): boolean {
    for (const { owner, effect, index } of this.lethalListeners(side)) if (effect.action === 'release_counter') this.runEffect(owner, effect, index, 0);
    return this.dying.has(other(side));
  }

  // ---------------------------------------------------------------- berserk

  /**
   * Berserk (SPEC §7.6) on a clock: the fight's (Stage, Boss Rush) or the whole battle's (Gauntlet).
   * Stack 1 arrives 20.00 s into the fight, when the game's clock shows 10 (Arena: 15 s, the mode's berserk_start_seconds), or as soon as an enemy
   * enters after that; then +1 on every whole interval of the clock (20.0, 21.0, 22.0 … s), not counted from when the enemy entered.
   */
  private updateBerserk(c: Combatant) {
    if (!c.berserkEnabled) return;
    const cfg = this.cfg.berserk;
    const time = Math.round((this.berserkPerFight ? this.fightTick : this.tick) * this.tickS * 1000) / 1000;
    const start = this.cfg.modes[this.mode]?.berserk_start_seconds ?? cfg.start_seconds;
    if (time + 1e-9 < start) return;
    const k = (time - start) / cfg.interval_seconds;
    const onBoundary = Math.abs(k - Math.round(k)) < 1e-6;
    let n = c.berserkStacks;
    if (n === 0) n = 1;
    else if (onBoundary) n++;
    if (n !== c.berserkStacks) {
      const entering = c.berserkStacks === 0;
      c.berserkStacks = n;
      const b = berserkBonus(n, this.cfg.berserk);
      this.logOn && this.emitLog({ type: 'berserk', side: c.side, amount: n, detail: `${c.name} Berserk ${n}: +${b.dmgPct}% DMG, +${b.hastePct}% haste, +${b.accuracyPct}% accuracy` });
      if (entering && !this.berserkAnnounced) {
        this.berserkAnnounced = true;
        for (const side of this.order) this.emit('on_berserk', side, undefined, 0);
      }
    }
  }

  private berserk(c: Combatant): BerserkBonus {
    if (!c.berserkEnabled) return NO_BERSERK;
    if (this.berserkNow.stacks !== c.berserkStacks) this.berserkNow = berserkBonus(c.berserkStacks, this.cfg.berserk);
    return this.berserkNow;
  }

  // ---------------------------------------------------------------- item stats in combat

  /** An item's combat-time bonus: gained during battle + per status stack (SPEC §5.2). */
  private bonus(it: CombatItem, stat: ItemStatPct): number {
    let total = it.dynamic[stat];
    for (const s of this.scaledBonuses) {
      if (s.target !== it || s.effect.stat !== stat) continue;
      if (s.effect.condition && !this.conditionHolds(s.owner, s.effect.condition)) continue;
      const over = s.effect.amount_from?.accuracy_over;
      if (s.effect.amount_from?.target_crit && stat !== 'crit_chance_pct') {
        const a = Math.min(this.cfg.combat.crit_rate_cap_pct ?? Infinity, it.critChancePct + this.bonus(it, 'crit_chance_pct')) * s.effect.amount_from.factor;
        total += s.effect.amount_from.max !== undefined ? Math.min(s.effect.amount_from.max, a) : a;
      } else if (over !== undefined) {
        // Adrenaline: the target's own accuracy above the threshold (never below 0).
        const acc = (it.accuracy ?? 0) + this.bonus(it, 'accuracy_pct') + statusPct(this.sides[it.side], this.defs, 'accuracy_bonus');
        const a = Math.max(0, acc - over) * s.effect.amount_from!.factor;
        total += s.effect.amount_from!.max !== undefined ? Math.min(s.effect.amount_from!.max, a) : a;
      } else total += this.scaledAmount(s.owner, s.effect);
    }
    for (const b of this.perStatus) {
      if (b.target !== it.id || b.stat !== stat) continue;
      const holder = b.on === 'self' ? this.sides[it.side] : this.sides[other(it.side)];
      const n = stacksOf(holder, b.status);
      total += b.amount * (b.max !== undefined ? Math.min(n, b.max) : n);
    }
    return total;
  }

  /** Item filter in combat (tags, gear, enhanced cells). */
  matches(t: CombatItem, f: NonNullable<ItemEffect['filter']>): boolean {
    if (f.rarity && (!t.rarity || !(f.rarity as string[]).includes(t.rarity))) return false;
    if (f.tags_any && !f.tags_any.some((x) => t.tags.includes(x))) return false;
    if (f.tags_all && !f.tags_all.every((x) => t.tags.includes(x))) return false;
    if (f.tags_none && f.tags_none.some((x) => t.tags.includes(x))) return false;
    if (f.exclude_gear && t.kind === 'gear') return false;
    if (f.enhanced !== undefined && !!t.enhanced !== f.enhanced) return false;
    if (f.applies && !t.effects.some(({ effect }) => effect.action === 'apply_status' && effect.status === f.applies)) return false;
    return true;
  }

  /** Everything whose effects can fire for a side: bag items and hero skills. */
  private owners(c: Combatant): CombatItem[] {
    return c.skillSources?.length ? [...c.items, ...c.skillSources] : c.items;
  }

  /** passive amount_from / per_bag: the amount an effect gives right now. */
  private scaledAmount(owner: CombatItem, effect: ItemEffect): number {
    const c = this.sides[owner.side];
    let amount = effect.amount ?? 0;
    if (effect.per_bag) {
      const f = effect.per_bag;
      const kinds = new Set(
        c.items.filter((i) => (!f.tags_any || f.tags_any.some((x) => i.tags.includes(x))) && (!f.tags_all || f.tags_all.every((x) => i.tags.includes(x)))).map((i) => i.itemId),
      );
      amount = f.inverse ? amount / Math.max(1, kinds.size) : amount * kinds.size;
    }
    if (effect.per_bag_reduce) {
      const f = effect.per_bag_reduce;
      const n = c.items.filter((i) => this.matches(i, f)).length;
      amount = Math.max(f.min ?? 0, amount - f.step * n);
    }
    const a = effect.amount_from;
    if (a) {
      const foe = this.sides[other(c.side)];
      const base = a.missing_hp
        ? (100 * (c.maxHp - Math.max(0, c.hp))) / Math.max(1, c.maxHp)
        : a.remaining_hp
          ? (100 * Math.max(0, c.hp)) / Math.max(1, c.maxHp)
          : a.enemy_remaining_hp
            ? (100 * Math.max(0, foe.hp)) / Math.max(1, foe.maxHp)
        : a.status
          ? stacksOf(a.status_on === 'enemy' ? this.sides[other(c.side)] : c, a.status)
          : a.removed
            ? (this.removedFromFoe[c.side][a.removed] ?? 0)
            : this.stat(c, a.stat ?? '');
      amount = base * a.factor;
      if (a.max !== undefined) amount = Math.min(a.max, amount);
    }
    return amount;
  }

  /** A detailed stat in battle: Stat Details + conditional blessing bonuses that currently hold. */
  private stat(c: Combatant, id: string): number {
    let v = c.stats[id] ?? 0;
    for (const b of c.conditionalStats) {
      if (b.stat !== id || (b.until !== undefined && b.until <= this.tick) || !this.holdsFor(c, b.when)) continue;
      v += b.dynamic ? this.scaledAmount(b.dynamic.owner, b.dynamic.effect) : b.amount;
    }
    return v;
  }

  combatStat(c: Combatant, id: string): number {
    let timed = 0;
    for (const s of c.timedStats) if (s.stat === id) timed += s.amount;
    return (c.combatStats[id] ?? 0) + timed;
  }

  /** The item's total haste now, in %: Item Haste, haste from effects, Swift and Berserk. */
  private hasteOf(it: CombatItem): number {
    const owner = this.sides[it.side];
    return it.staticHastePct + this.bonus(it, 'haste_pct') + statusPct(owner, this.defs, 'haste') + this.berserk(owner).hastePct;
  }

  /** cooldown = base / (1 + haste) × (1 + Freeze / 100), clamped to the minimum (SPEC §7.3). */
  cooldownOf(it: CombatItem): number {
    if (it.baseCooldown === null) return Infinity;
    const owner = this.sides[it.side];
    const div = 1 + this.hasteOf(it) / 100;
    if (div <= 0) return Infinity;
    const freeze = 1 + statusPct(owner, this.defs, 'slow') / 100;
    return Math.max(this.cfg.timing.min_cooldown_seconds ?? 0, (it.baseCooldown / div) * freeze);
  }

  private stunned(c: Combatant): boolean {
    return hasBehaviour(c, this.defs, 'stun');
  }

  private sealed(it: CombatItem): boolean {
    return isSealed(it, this.tick);
  }

  /** Does the Seal on this gear stop its skill altogether? (config combat.seal_gear_skill) */
  private skillSealed(it: CombatItem): boolean {
    return this.cfg.combat.seal_gear_skill === 'stops' && this.sealed(it);
  }

  private advance(it: CombatItem) {
    if (it.baseCooldown === null) return;
    if (it.maxAttacks !== null && it.attacks >= it.maxAttacks) return;
    // Stun: cooldowns don't progress. Seal: this item is disabled.
    if (this.stunned(this.sides[it.side]) || this.sealed(it)) return;
    const cd = this.cooldownOf(it);
    if (!Number.isFinite(cd)) return;
    if (it.schedule) return this.advanceSchedule(it, it.baseCooldown / cd);
    it.progress += this.tickS / cd;
    if (it.progress >= 1 - 1e-9) {
      // At most one activation per tick; leftover progress carries over (never a whole cooldown).
      it.progress = Math.min(Math.max(0, it.progress - 1), 1 - 1e-6);
      this.activate(it, 0, { own: true });
    }
  }

  /** An enemy weapon with fixed hit times: each attack starts its cast time before its hit lands (`speed` = haste and Freeze). */
  private advanceSchedule(it: CombatItem, speed: number) {
    const s = it.schedule!;
    s.clock += this.tickS * speed;
    const cast = it.castTicks ?? 0;
    while (s.next < s.hits.length && s.hits[s.next]!.at_s - cast * this.tickS <= s.clock + 1e-9 && !this.fightOver) {
      const { powerful, always_hits: sure } = s.hits[s.next++]!;
      it.attacks++;
      this.reports[it.id]!.attacks++;
      this.logOn && this.emitLog({ type: 'attack', side: it.side, source: it.id, detail: `${it.name} attacks${powerful ? ' (Powerful Attack)' : ''}` });
      this.later(cast, () => this.resolveHit(it, powerful ? 'skill' : 'weapon', 0, sure));
    }
  }

  /** Gear skills on a fixed timer: haste and Freeze never change them (SPEC §4.5). */
  private advanceSkill(it: CombatItem) {
    const s = it.skill;
    if (!s || s.intervalTicks === null) return;
    if ((this.cfg.combat.seal_gear_skill !== 'keeps' && this.sealed(it)) || (this.cfg.combat.stun_pauses_gear_skills && this.stunned(this.sides[it.side]))) return;
    s.ticks++;
    if (s.ticks >= s.intervalTicks) {
      s.ticks = 0;
      this.activateSkill(it, 0);
    }
  }

  // ---------------------------------------------------------------- activations, attacks, skills

  /** Ticks between this item's own queued hits (stats.hit_spacing_s, or the hit queue's). */
  private spacingOf(it: CombatItem): number {
    return it.hitSpacingTicks || this.queueTicks;
  }

  /**
   * The weapon hit queue (user, 2026-11-06): a weapon activated again while it still has hits to send (this tick,
   * or queued) waits its turn, config timing.hit_queue_seconds after the last. True = queued, run later.
   */
  private queueWeapon(it: CombatItem, run: () => void): boolean {
    if (!it.damage || this.queueTicks <= 0) return false;
    const last = this.weaponSlot.get(it.id);
    if (last === undefined || last < this.tick) {
      this.weaponSlot.set(it.id, this.tick);
      return false;
    }
    const at = last + this.spacingOf(it);
    this.weaponSlot.set(it.id, at);
    this.later(at - this.tick, run);
    return true;
  }

  /** A weapon's attack takes its queue slots for all its hits, so the next activation's hits come after them. */
  private bookHits(it: CombatItem, hits: number) {
    if (this.queueTicks <= 0 || hits <= 1) return;
    this.weaponSlot.set(it.id, Math.max(this.weaponSlot.get(it.id) ?? -Infinity, this.tick + (hits - 1) * this.spacingOf(it)));
  }

  activate(it: CombatItem, depth: number, how: ActivationKind = {}) {
    const { own, extra, recast, fromQueue, cast } = how;
    if (this.fightOver || (!cast && this.sealed(it)) || this.dead(it.side)) return;
    // Cast time: the whole activation (On Activation, On Attack, hits) goes off that much later, while the cooldown keeps
    // running. Extra hits and recasts come out of the same cast.
    const castTicks = own || how.bySelf ? it.castTicks : (it.activatedCastTicks ?? it.castTicks);
    if (castTicks && !cast && !extra && !recast) {
      this.logAttack(it, it.hits, how.by);
      this.later(castTicks, () => this.activate(it, 0, { ...how, cast: true }));
      return;
    }
    if (!fromQueue && this.queueWeapon(it, () => this.activate(it, 0, { ...how, fromQueue: true }))) return;
    if (fromQueue) this.weaponSlot.set(it.id, Math.max(this.weaponSlot.get(it.id) ?? -Infinity, this.tick));
    if (depth > this.cfg.combat.max_chain_depth) {
      this.warnOnce(`Simulator bug: an endless loop of activations (${it.name}) was cut off after ${this.cfg.combat.max_chain_depth} steps. This isn't a game rule; please report the build.`);
      return;
    }
    if (it.maxAttacks !== null && it.attacks >= it.maxAttacks) return;
    // A spell that reads statuses acts once per tick (user, 2026-10-20): another activation in the same tick is
    // wasted. It still counts as an activation for what watches it (Witch's Mirror, the hats).
    const once = this.cfg.combat.recast.status_reading_once_per_tick && this.readsStatuses(it);
    const wasted = once && this.actedAt.get(it.id) === this.tick;
    if (once) this.actedAt.set(it.id, this.tick);
    this.reports[it.id]!.activations++;
    if (!own) this.logOn && this.emitLog({ type: 'activation', side: it.side, source: it.id, by: how.by, detail: `${it.name} activated${recast ? ' again' : ''}${wasted ? ' (wasted: it already acted this tick)' : ''}` });
    // Items this activation sets off (Lightning Rod on the Stun it causes) go after it finishes its own
    // effects, in the same tick: Instant Freeze spends its 25 Freeze before it can be activated again.
    const queued: (() => void)[] = [];
    this.activationFrames.push(queued);
    const prevMode = this.actMode;
    this.actMode = { recast: !!recast, muted: wasted ? it : null };
    const prevChain = this.chain;
    this.chain = [...(how.chain ?? []), it.id];
    try {
      this.emit('on_activation', it.side, it, depth);
    } finally {
      this.activationFrames.pop();
      this.actMode = prevMode;
      this.chain = prevChain;
    }
    if (!this.fightOver && it.damage && !wasted) this.attack(it, depth, true, cast, how.sureCrit);
    for (const go of queued) go();
    // "Attack 0 ~ N more time(s)": each extra attack is an activation of its own, one spacing after the last
    // (user, 2026-10-17), so On Activation effects and dot watchers (Witch's Mirror, Wizard's Hat) see it again.
    if (!extra && it.randomExtraHits && !this.fightOver) {
      const n = Math.floor(this.rng.next() * (it.randomExtraHits + 1));
      const k = it.randomExtraHits + 1;
      this.trace.roll(it.side, it.id, it.name, 'attack', 'extra_hits', { value: n, mean: it.randomExtraHits / 2, variance: (k * k - 1) / 12 });
      if (n > 0) {
        this.logOn && this.emitLog({ type: 'note', side: it.side, source: it.id, detail: `${it.name} attacks ${n} more time${n > 1 ? 's' : ''}` });
        const spacing = this.spacingOf(it);
        this.later(spacing, () =>
          this.sequence(
            n,
            () => {
              this.activate(it, depth, { extra: true, sureCrit: how.sureCrit, chain: how.chain });
              return 1;
            },
            spacing,
          ),
        );
      }
    }
  }

  /**
   * "Activate [dot] Spell" from an effect: right away, or after the activation that caused it. Set off by another
   * spell's own On Activation (`chained`), it comes timing.spell_chain_seconds later. A recast ("activate again", one
   * per hat that rolls it) of a tool spell comes timing.recast_seconds after the last one; a weapon spell's recasts go
   * in its hit queue.
   */
  triggerActivation(it: CombatItem, depth: number, how: { recast?: boolean; chained?: boolean; bySelf?: boolean; sureCrit?: boolean } = {}) {
    const { recast, chained, bySelf, sureCrit } = how;
    const by = this.traceCtx?.owner.id;
    const chain = this.chain;
    // "Even when linked to other spells, it cannot activate itself."
    if (chained && !this.cfg.combat.spell_chain_returns && chain.includes(it.id)) return;
    this.ctxOutcome('activate', itemRef(it), {});
    if (recast) {
      const rc = this.cfg.combat.recast;
      if (this.recastCounts.tick !== this.tick) this.recastCounts = { tick: this.tick, counts: new Map() };
      const n = (this.recastCounts.counts.get(it.id) ?? 0) + 1;
      this.recastCounts.counts.set(it.id, n);
      if (n > rc.max_per_tick) {
        this.warnOnce(`${it.name} was activated again more than ${rc.max_per_tick} times in one tick; the rest were cut off (a simulator guard, not a game rule).`);
        return;
      }
      if (it.damage && this.queueTicks > 0) {
        // Behind whatever the weapon already has queued (it acted this tick: it caused this recast). A new tick:
        // the chain starts over (it isn't a loop inside one tick).
        const last = Math.max(this.weaponSlot.get(it.id) ?? -Infinity, this.tick);
        const at = last + this.spacingOf(it);
        this.weaponSlot.set(it.id, at);
        this.later(at - this.tick, () => this.activate(it, 0, { recast: true, fromQueue: true, chain, by }));
        return;
      }
      if (this.recastTicks > 0) {
        const at = Math.max(this.recastAt.get(it.id) ?? -Infinity, this.tick) + this.recastTicks;
        this.recastAt.set(it.id, at);
        this.later(at - this.tick, () => this.activate(it, 0, { recast: true, chain, by }));
        return;
      }
    }
    const kind: ActivationKind = { recast, bySelf, sureCrit, by, chain: recast || chained ? chain : [] };
    if (chained && this.chainTicks > 0) {
      this.later(this.chainTicks, () => this.activate(it, 0, kind));
      return;
    }
    const frame = this.activationFrames.at(-1);
    if (frame) frame.push(() => this.activate(it, depth, kind));
    else this.activate(it, depth, kind);
  }

  /** The item's own On Activation effects read statuses: a condition on one, or removing / stealing / triggering them (config). */
  private readsStatuses(it: CombatItem): boolean {
    const known = this.readsCache.get(it.id);
    if (known !== undefined) return known;
    const actions = this.cfg.combat.recast.status_reading_actions;
    const reads = it.effects.some(({ effect: e }) => {
      if ((e.trigger !== 'on_activation' && e.trigger !== 'on_use') || (e.watch ?? 'self') !== 'self') return false;
      const c = e.condition;
      return actions.includes(e.action) || !!(c && (c.status !== undefined || c.no_status !== undefined || c.statuses_total || c.status_over_foe_hp));
    });
    this.readsCache.set(it.id, reads);
    return reads;
  }

  /** The log shows an attack when it starts, so its hits come a cast time later. */
  private logAttack(it: CombatItem, hits: number, by?: string) {
    this.logOn && this.emitLog({ type: 'attack', side: it.side, source: it.id, by, detail: `${it.name} attacks${hits > 1 ? ` (${hits} hits)` : ''}` });
  }

  /** `cast` = its cast time has passed already (or it has none); `logged` = the log has it from when the cast started. */
  attack(it: CombatItem, depth: number, cast = !it.castTicks, logged = false, sureCrit = false) {
    if (this.fightOver || !it.damage || (!(cast && it.castTicks) && this.sealed(it)) || this.dead(it.side)) return;
    const by = this.traceCtx?.category === 'extra_attack' ? this.traceCtx.owner.id : undefined;
    if (!cast) {
      this.logAttack(it, it.hits, by);
      this.later(it.castTicks!, () => this.attack(it, 0, true, true, sureCrit));
      return;
    }
    if (it.maxAttacks !== null && it.attacks >= it.maxAttacks) return;
    it.attacks++;
    this.reports[it.id]!.attacks++;
    this.ctxOutcome('extra_attack', itemRef(it), {});
    const hits = it.hits + (it.nextExtraHits ?? 0);
    it.nextExtraHits = 0;
    if (!logged) this.logAttack(it, hits, by);
    this.emit('on_attack', it.side, it, depth);
    this.bookHits(it, hits);
    const rolled = new Set<string>();
    this.sequence(
      hits,
      () => {
        this.resolveHit(it, 'weapon', depth, false, sureCrit, rolled);
        return 1;
      },
      this.spacingOf(it),
    );
  }

  /** A gear skill activates: with a cast time (config-free, per skill: Primal Flame 1.2 s) it goes off that much later. */
  activateSkill(it: CombatItem, depth: number) {
    const s = it.skill;
    if (!s || this.fightOver || this.skillSealed(it) || this.dead(it.side)) return;
    if (s.castTicks > 0) {
      this.logOn && this.emitLog({ type: 'note', side: it.side, source: it.id, detail: `${it.name}: skill casting (${Math.round(s.castTicks * this.tickS * 1000) / 1000} s)` });
      this.later(s.castTicks, () => this.releaseSkill(it, 0));
      return;
    }
    this.releaseSkill(it, depth);
  }

  private releaseSkill(it: CombatItem, depth: number) {
    const s = it.skill;
    if (!s || this.fightOver || this.skillSealed(it) || this.dead(it.side)) return;
    s.activations++;
    this.reports[it.id]!.skillActivations++;
    this.logOn && this.emitLog({ type: 'activation', side: it.side, source: it.id, detail: `${it.name}: skill activates` });
    this.emit('on_skill_activation', it.side, it, depth);
    if (s.takesTurn) {
      it.progress -= 1;
      this.emit('on_attack', it.side, it, depth);
    }
    const hits = s.hits + s.bonusHits + (s.extraHitsStatus ? stacksOf(this.sides[it.side], s.extraHitsStatus) : 0);
    if (!s.damage) return;
    const rolled = new Set<string>();
    this.sequence(
      hits,
      () => {
        this.resolveHit(it, 'skill', depth, false, false, rolled);
        return 1;
      },
      s.spacingTicks ?? undefined,
    );
  }

  /** Run `fn` now, or `ticks` ticks from now (0 = right away). */
  private later(ticks: number, fn: () => void) {
    if (ticks <= 0) fn();
    else this.scheduled.push({ tick: this.tick + ticks, run: fn });
  }

  /**
   * `times` steps one after another (config timing.hit_queue_seconds apart): the first now.
   * A step returns how many damage events it took (a crit Burn dealt twice = 2), and the next step
   * waits that many spacings. Stops when a step returns 0 or the fight ends.
   */
  sequence(times: number, step: (i: number) => number, spacingTicks?: number) {
    const spacing = spacingTicks ?? this.queueTicks;
    const run = (i: number) => {
      if (i >= times || this.fightOver) return;
      const used = step(i);
      if (used <= 0) return;
      this.later(used * spacing, () => run(i + 1));
    };
    run(0);
  }

  /** Skill Gauge: +pct %. Timer skills: the timer moves forward by pct % of its interval ("Refunds 25% Skill Charge"). */
  chargeSkill(it: CombatItem, pct: number, depth: number) {
    this.ctxOutcome('skill_charge', itemRef(it), { amount: pct });
    const s = it.skill;
    if (it.schedule) return; // its Powerful Attacks are in its hit times
    if (s && !s.gauge && s.intervalTicks !== null) {
      s.ticks += Math.round((s.intervalTicks * pct) / 100);
      while (s.ticks >= s.intervalTicks && !this.fightOver) {
        s.ticks -= s.intervalTicks;
        this.activateSkill(it, depth + 1);
      }
      return;
    }
    if (!s?.gauge) {
      this.warnOnce(`${it.name}: charge_skill on an item without a skill.`);
      return;
    }
    s.gaugePct += pct;
    while (s.gaugePct >= 100 - 1e-9 && !this.fightOver) {
      s.gaugePct -= 100;
      this.activateSkill(it, depth + 1);
    }
  }

  /**
   * One hit of a weapon attack or gear skill: Invincible → accuracy → crit → pre-hit reductions →
   * damage → Vamp / Burn / Spike → item triggers (SPEC §5.2, §7.3).
   * `rolled` = the "x% chance to Attack" effects this attack's earlier hits rolled already (shared by its hits).
   */
  /** One hit's damage now, before what the one who's hit takes off it. `crit` and `lucky` are factors: 1 = neither. */
  private hitDamage(it: CombatItem, isSkill: boolean, crit: number, lucky: number): number {
    const att = this.sides[it.side];
    const def = this.sides[other(it.side)];
    const dmg = (isSkill ? it.skill : it)!.damage!;
    // Courage to Protect All: extra damage from current Block.
    const fromBlock =
      (att.block * (this.stat(att, 'weapon_dmg_from_block_pct') + this.bonus(it, 'block_dmg_pct'))) / 100 / (this.pvp ? this.cfg.pvp.block_dmg_pct_divisor : 1) + (this.atkOf(att) * this.bonus(it, 'atk_dmg_pct')) / 100;
    return (
      (((dmg.base + (dmg.pctOfFoeMaxHp ? (def.maxHp * dmg.pctOfFoeMaxHp) / 100 : 0)) * (1 + att.atkPct / 100) + (this.atkOf(att) * this.bonus(it, 'atk_ratio_pct')) / 100) * this.hitModifier(it, isSkill) * crit * lucky +
        fromBlock) *
      (1 + this.finalPct(att, def) / 100)
    );
  }

  /** What one hit's DMG % bonuses multiply it by. */
  private hitModifier(it: CombatItem, isSkill: boolean): number {
    const att = this.sides[it.side];
    const def = this.sides[other(it.side)];
    const typePct =
      (isSkill ? it.skill : it)!.damage!.typePct + this.bonus(it, isSkill ? 'skill_damage_pct' : 'damage_pct') + (this.stunned(def) ? this.stat(att, 'dmg_vs_stunned') : 0) + this.weaponWeakness(def);
    return this.modifier(typePct, this.stat(att, 'all_dmg_increase') + this.berserk(att).dmgPct);
  }

  private resolveHit(it: CombatItem, kind: 'weapon' | 'skill', depth: number, sure = false, sureCrit = false, rolled = new Set<string>()) {
    const isSkill = kind === 'skill';
    const src = isSkill ? it.skill : it;
    if (this.fightOver || !src?.damage || this.dead(it.side)) return;
    const att = this.sides[it.side];
    const def = this.sides[other(it.side)];
    const rep = this.reports[it.id]!;
    const c = this.cfg.combat;
    const weaponLike = !isSkill || c.skill_hits_are_weapon_hits;

    if (hasBehaviour(def, this.defs, 'invincible')) {
      this.logOn && this.emitLog({ type: 'miss', side: it.side, source: it.id, detail: `${it.name}: ${def.name} is Invincible` });
      return;
    }

    if (weaponLike && hasBehaviour(def, this.defs, 'evade_all')) {
      rep.misses++;
      this.logOn && this.emitLog({ type: 'miss', side: it.side, source: it.id, detail: `${it.name}: ${def.name} evades` });
      this.emit('on_dodge', def.side, it, depth);
      this.emit('on_miss', att.side, it, depth);
      this.endUntilHit(it);
      return; // the same as a miss: nothing is set off, also not a skill's status activations (owner, 2026-12-27)
    }

    const accuracy = isSkill ? it.skill!.accuracy : it.accuracy;
    const always = sure || (isSkill ? it.skill!.alwaysHit : it.alwaysHit);
    if (weaponLike && !always && accuracy !== null) {
      const raw =
        accuracy +
        this.bonus(it, 'accuracy_pct') +
        statusPct(att, this.defs, 'accuracy_bonus') +
        this.berserk(att).accuracyPct +
        // Accuracy gained in battle (Focus Training, Forbidden Power); the profile part is in the item's accuracy.
        (this.stat(att, 'accuracy_bonus') - (att.stats.accuracy_bonus ?? 0)) -
        this.stat(def, 'evasion') -
        statusPct(def, this.defs, 'evasion_bonus');
      const chance = Math.min(c.hit_chance_cap_pct, Math.max(c.hit_chance_floor_pct, raw));
      if (!this.rolled(chance, it.side, it.id, it.name, 'attack', 'accuracy')) {
        rep.misses++;
        this.logOn && this.emitLog({ type: 'miss', side: it.side, source: it.id, detail: `${it.name}${isSkill ? ' skill' : ''} missed (${pctTag(chance)}% to hit)` });
        this.emit('on_dodge', def.side, it, depth);
        this.emit('on_miss', att.side, it, depth);
        this.endUntilHit(it);
        return; // a plain miss sets nothing off, also not a skill's status activations (raid recordings, 2026-12-27)
      }
    }

    const critChance = Math.min(
      c.crit_rate_cap_pct ?? Infinity,
      (isSkill ? it.skill!.critChancePct : it.critChancePct) + this.bonus(it, 'crit_chance_pct') - this.stat(att, 'crit_rate_reduction'),
    );
    const crit = sureCrit || (it.autoCritWhen !== undefined && this.conditionHolds(it, it.autoCritWhen)) || this.rolled(critChance, it.side, it.id, it.name, 'attack', 'crit');
    const critDmg = it.critDamagePct + this.bonus(it, 'crit_damage_pct') + this.combatStat(def, 'crit_vulnerability');
    // Hawk Eye: a chance for a weapon crit to deal more.
    const lucky = crit && this.stat(att, 'weapon_crit_proc_chance') > 0 && this.rolled(this.stat(att, 'weapon_crit_proc_chance'), it.side, it.id, it.name, 'attack', 'crit');
    const bonuses = this.hitModifier(it, isSkill);
    const amount = this.hitDamage(it, isSkill, crit ? 1 + critDmg / 100 : 1, lucky ? 1 + this.stat(att, 'weapon_crit_proc_dmg') / 100 : 1);
    rep.hits++;
    if (crit) rep.crits++;
    this.endUntilHit(it);
    this.logOn && this.emitLog({ type: 'hit', side: it.side, source: it.id, crit, detail: `${it.name}${isSkill ? ' skill' : ''} hits${crit ? ' (crit)' : ''}` });

    // Pre-hit reductions ("On Attacked: 50% chance to reduce DMG taken by 20%").
    let extra = 0;
    const sealedBefore = this.sealed(it);
    if (weaponLike) {
      this.hitCtx = { reductionPct: 0 };
      this.emit('before_attacked', def.side, it, depth);
      extra = this.hitCtx.reductionPct;
      this.hitCtx = null;
    }
    const wasDying = this.dying.has(def.side);
    const outcome = { evaded: false };
    this.lastHitDamage = this.damage(att, def, amount, isSkill ? 'skill' : 'weapon', it, {
      crit,
      bonuses,
      extraReductionPct: extra,
      ignoresReduction: !!src.damage.pctOfFoeMaxHp && this.cfg.combat.max_hp_hits_ignore_reduction,
      outcome,
    });
    if (this.fightOver) return;
    if (outcome.evaded) {
      // Evading a killing blow is a dodge like any other: the hit sets nothing off (owner, 2026-12-27).
      rep.hits--;
      if (crit) rep.crits--;
      rep.misses++;
      if (weaponLike) {
        this.emit('on_dodge', def.side, it, depth);
        this.emit('on_miss', att.side, it, depth);
      }
      return;
    }

    if (weaponLike) this.statusOnWeaponHit(att, def, !wasDying && this.dying.has(def.side));
    if (this.fightOver) return;
    // Event amount = the damage this hit dealt ("extra DMG equal to 50% of Attack DMG").
    const dealt = this.lastHitDamage;
    // A Seal this hit ran into (Mithril Shield) comes before the weapon's own lines, a skill's too.
    this.sealedByHit = !sealedBefore && this.sealed(it) ? it : null;
    this.emit(isSkill ? 'on_skill_hit' : 'on_hit', att.side, it, depth, undefined, dealt);
    this.sealedByHit = null;
    if (this.fightOver) return;
    if (weaponLike) {
      const prev = this.rolledThisAttack;
      this.rolledThisAttack = rolled;
      this.emit('on_weapon_hit', att.side, it, depth, undefined, dealt);
      this.rolledThisAttack = prev;
    }
    if (this.fightOver) return;
    if (crit) this.emit('on_crit', att.side, it, depth);
    if (this.fightOver) return;
    if (weaponLike) this.emit('on_attacked', def.side, it, depth);
  }

  private modifier(typePct: number, allPct: number): number {
    return this.cfg.combat.all_dmg_mode === 'separate' ? (1 + typePct / 100) * (1 + allPct / 100) : 1 + (typePct + allPct) / 100;
  }

  /** Attack DMG Vulnerability that adds to the attacker's DMG % bonuses (config; final = it multiplies the damage taken instead). */
  private weaponWeakness(def: Combatant): number {
    return this.cfg.combat.attack_vulnerability_mode === 'additive' ? this.combatStat(def, 'attack_dmg_vulnerability') : 0;
  }

  /**
   * The share of a blow that's left after the target's reductions and vulnerabilities, at least the floor.
   * Measured in three arena recordings (2027-01-01): DMG Reduction comes off the attacker's DMG % bonuses
   * (+45% DMG against 57% = 0.88x), Final DMG multiplies that, and what an item takes off this one hit
   * (Mithril Shield) is a share of the blow without any bonuses, like the floor.
   * `bonuses` = what the blow was multiplied by already, `final` the same for Final DMG.
   */
  private shareLeft(bonuses: number, final: number, reductionPct: number, vulnPct: number, hitReductionPct: number): number {
    const c = this.cfg.combat;
    const floor = c.damage_taken_floor_pct / 100;
    if (c.dmg_reduction_mode === 'final') return Math.max(floor, 1 - (reductionPct + hitReductionPct) / 100 + vulnPct / 100);
    const full = bonuses * final;
    return Math.max(floor, final * (bonuses * (1 + vulnPct / 100) - reductionPct / 100) - hitReductionPct / 100) / full;
  }

  /** Final DMG multipliers: vs bosses (PvP comes with Arena). */
  private finalPct(att: Combatant, def: Combatant): number {
    return (def.boss ? (att.stats.final_dmg_boss_increase ?? 0) : 0) + (this.pvp ? (att.stats.final_dmg_pvp_increase ?? 0) : 0);
  }

  // ---------------------------------------------------------------- damage, healing, block

  /**
   * Invincible → reduction & vulnerability (25% floor) → damage-to-1 immunities → Divine Protection →
   * absorb (Waterdrop Cushion) → block → HP (SPEC §7.3). Returns the damage taken.
   */
  private damage(
    from: Combatant,
    to: Combatant,
    amount: number,
    type: DamageType,
    source?: CombatItem,
    opts: { status?: string; crit?: boolean; ignoresBlock?: boolean; /** What the attacker's DMG % bonuses multiplied this by (1 = none). */ bonuses?: number; /** What an item of the target takes off this one hit. */ extraReductionPct?: number; /** The target's DMG Reduction doesn't lower it (hits based on max HP). */ ignoresReduction?: boolean; /** HP loss already worked out earlier (Bleed): no reduction, Block or delay. */ settled?: boolean; /** Told when an on_lethal effect evaded the blow. */ outcome?: { evaded: boolean } } = {},
  ): number {
    if (this.fightOver || amount <= 0 || this.dead(from.side)) return 0;
    if (hasBehaviour(to, this.defs, 'invincible')) {
      this.logOn && this.emitLog({ type: 'note', side: to.side, detail: `${to.name} is Invincible: no damage` });
      return 0;
    }
    const weaponish = type === 'weapon' || type === 'skill';
    let reduction = 0;
    let vuln = statusPct(to, this.defs, 'vulnerability') + this.stat(to, 'dmg_taken_increase');
    if (!opts.ignoresReduction && (weaponish || type === 'status')) reduction += this.combatStat(to, 'dmg_reduction');
    if (weaponish) {
      if (!opts.ignoresReduction) reduction += this.combatStat(to, 'attack_dmg_reduction');
      if (this.cfg.combat.attack_vulnerability_mode === 'final') vuln += this.combatStat(to, 'attack_dmg_vulnerability');
    }
    if (opts.status) {
      reduction += this.combatStat(to, `${opts.status}_dmg_reduction`);
      vuln += this.combatStat(to, `${opts.status}_vulnerability`);
    }
    let amt = opts.settled ? amount : amount * this.shareLeft(opts.bonuses ?? 1, opts.bonuses === undefined ? 1 : 1 + this.finalPct(from, to) / 100, reduction, vuln, opts.extraReductionPct ?? 0);
    if ((weaponish && to.immunities.has('weapon_attack')) || (opts.status && to.immunities.has(opts.status))) amt = Math.min(amt, 1);
    for (const [id] of [...to.statuses]) {
      if (this.defs.get(id)?.behaviour === 'damage_to_one') {
        amt = Math.min(amt, 1);
        removeStacks(to, id, 1);
        this.logOn && this.emitLog({ type: 'note', side: to.side, detail: `${to.name}: ${id} sets the damage to 1` });
        break;
      }
    }
    let absorbed = 0;
    for (const [id, s] of [...to.statuses]) {
      if (opts.settled || this.defs.get(id)?.behaviour !== 'absorb' || amt - absorbed <= 0) continue;
      const k = Math.min(s.stacks, amt - absorbed);
      removeStacks(to, id, k);
      absorbed += k;
    }
    const left = amt - absorbed;
    const toBlock = opts.ignoresBlock ? 0 : Math.min(to.block, left);
    to.block -= toBlock;
    // Part of the HP loss may come later (Bleed).
    const later = opts.settled ? 0 : this.delayedPart(to, left - toBlock);
    const hpNow = left - toBlock - later;
    if (hpNow >= to.hp && to.hp > 0 && !this.dying.has(to.side)) {
      const avoided = this.lethalAvoided(to, source, weaponish);
      if (avoided === 'avoid' || avoided === 'evade') {
        // An avoided killing blow leaves the Block it went through (owner: an evade 2026-12-27, Celestial Shield 2026-12-28).
        to.block += toBlock;
        if (avoided === 'evade' && opts.outcome) opts.outcome.evaded = true;
        this.logOn && this.emitLog({ type: 'note', side: to.side, detail: `${to.name} avoids the killing blow` });
        return 0;
      }
      if (avoided === 'one') {
        // The whole blow becomes 1 DMG, so the Block it would have gone through stays too (owner, 2026-12-27).
        to.block += toBlock;
        const one = to.hp > 1 ? 1 : 0;
        to.hp -= one;
        this.logOn && this.emitLog({ type: 'note', side: to.side, detail: `${to.name}: the killing blow is reduced to 1` });
        return one;
      }
    }
    // Totals count only what was actually taken off: no overkill, nothing after HP reached 0.
    const counted = absorbed + toBlock + Math.max(0, Math.min(hpNow, to.hp));
    to.hp -= hpNow;
    this.delay(to, later);
    this.dealt[from.side] += counted;
    this.taken[to.side] += counted;
    if (source) this.reports[source.id]!.damage += counted;
    if (opts.status) {
      const tot = from.side === 'player' ? this.statusTotals : this.enemyStatusTotals;
      tot[opts.status] = (tot[opts.status] ?? 0) + counted;
      this.trace.outcome(from.side, `status:${opts.status}`, this.statusName(opts.status), `status:${opts.status}`, fighterRef(to), { damage: counted });
    } else if (source && this.traceCtx?.owner === source && this.traceCtx.category === 'effect_damage') {
      this.trace.outcome(source.side, source.id, source.name, 'effect_damage', fighterRef(to), { damage: counted });
    }
    this.logOn && this.emitLog({
      type: 'damage',
      side: from.side,
      source: source?.id ?? opts.status,
      target: to.side,
      amount: amt,
      crit: opts.crit,
      status: opts.status,
      blocked: toBlock,
      detail: `${type}${opts.status ? ` (${opts.status})` : ''}: ${Math.round(amt)} → ${to.name}${toBlock > 0 ? ` (${Math.round(toBlock)} to block)` : ''}${absorbed > 0 ? ` (${Math.round(absorbed)} absorbed)` : ''}`,
    });
    if (to.hp <= 0) {
      // Settled at the end of the tick, so everything else in this tick still happens.
      this.dying.add(to.side);
      return amt;
    }
    this.refill(to);
    const hpLost = Math.max(0, Math.min(hpNow, to.hp + hpNow));
    if (hpLost > 0) this.emit('on_hp_lost', to.side, undefined, 0, undefined, Math.min(hpLost, to.maxHp));
    if (source) this.emit('on_damage_dealt', from.side, source, 0);
    this.checkHp(to);
    return amt;
  }

  /** How much of an HP loss `c` takes later instead of now (delay_hp_loss). */
  private delayedPart(c: Combatant, lost: number): number {
    const rule = this.hpRules[c.side].delay;
    return rule && lost > 0 ? (lost * rule.pct!) / 100 : 0;
  }

  /** Turn an HP amount into stacks that are lost later: 1 stack = 1% of max HP, each hit with its own time. */
  private delay(c: Combatant, amount: number) {
    const rule = this.hpRules[c.side].delay;
    if (!rule || amount <= 0) return;
    const n = (100 * amount) / c.maxHp;
    addStacks(c, rule.status!, n, other(c.side), this.untilFor(rule.duration_s));
    this.logOn && this.emitLog({ type: 'status', side: c.side, target: c.side, amount, detail: `${c.name}: ${Math.round(amount)} HP becomes ${Number(n.toFixed(2))} ${rule.status} (now ${Number(stacksOf(c, rule.status!).toFixed(2))})` });
  }

  /** Delayed HP loss (delayed_hp_loss statuses: Bleed) whose time is up. Reductions and Block already counted when it was hit. */
  private landDelayed() {
    for (const side of this.order) {
      const c = this.sides[side];
      const rule = this.hpRules[side].delay;
      if (!rule || this.dead(side)) continue;
      const n = takeDueStacks(c, rule.status!, this.tick);
      if (n > 0) this.damage(this.sides[other(side)], c, (n * c.maxHp) / 100, 'effect', undefined, { status: rule.status!, ignoresBlock: true, settled: true });
      if (this.fightOver) return;
    }
  }

  /** The most HP `c` can be healed to (cap_healing). */
  private healCeiling(c: Combatant): number {
    const cap = this.hpRules[c.side].capPct;
    return cap === undefined ? c.maxHp : Math.min(c.maxHp, (c.maxHp * cap) / 100);
  }

  /** A heal takes `heal_clears_pct` % of its amount off the delayed HP loss, the part that would land first. Config: the whole heal counts, or only the HP it recovered. */
  private healClearsDelayed(c: Combatant, want: number, recovered: number) {
    const healed = this.cfg.combat.heal_clears_delayed === 'full_amount' ? want : recovered;
    const rule = this.hpRules[c.side].delay;
    if (!rule?.heal_clears_pct || healed <= 0) return;
    const n = removeStacks(c, rule.status!, (healed * rule.heal_clears_pct) / c.maxHp);
    if (n > 0) this.logOn && this.emitLog({ type: 'status', side: c.side, target: c.side, detail: `${c.name}: the heal removes ${Number(n.toFixed(2))} ${rule.status} (${Number(stacksOf(c, rule.status!).toFixed(2))} left)` });
  }

  /** Heal effectiveness: 1 + heal bonus % − Heal Amount Reduction %, floor 0 (SPEC §5.3). */
  private healMult(target: Combatant, vamp = false): number {
    const bonus = this.stat(target, 'healing_power_enhance') + (vamp ? (target.stats.vamp_recovery_amount ?? 0) : 0);
    return Math.max(0, 1 + bonus / 100 - statusPct(target, this.defs, 'heal_reduction') / 100);
  }

  /** heal × heal effectiveness (healMult). */
  heal(target: Combatant, amount: number, owner?: CombatItem, vamp = false): number {
    if (this.fightOver || amount <= 0) return 0;
    const want = amount * this.healMult(target, vamp);
    const healed = Math.max(0, Math.min(want, this.healCeiling(target) - target.hp));
    target.hp += healed;
    this.healClearsDelayed(target, want, healed);
    if (owner) this.reports[owner.id]!.healing += healed;
    if (owner) this.trace.outcome(owner.side, owner.id, owner.name, 'heal', fighterRef(target), { amount: healed });
    this.logOn && this.emitLog({
      type: 'heal',
      side: target.side,
      source: owner?.id,
      amount: healed,
      detail: `${target.name} heals ${Math.round(healed)}${healed < want ? ` (${Math.round(want - healed)} overheal)` : ''}`,
    });
    this.checkHp(target);
    if (this.fightOver || (owner && owner.side !== target.side)) return healed;
    this.emit('on_heal', target.side, owner, 0, undefined, want - healed);
    return healed;
  }

  gainBlock(target: Combatant, amount: number, owner: CombatItem) {
    if (this.fightOver || amount <= 0) return;
    const gained = amount * (1 + this.stat(target, 'block_gain') / 100);
    target.block += gained;
    this.reports[owner.id]!.block += gained;
    this.trace.outcome(owner.side, owner.id, owner.name, 'block', fighterRef(target), { amount: gained });
    this.logOn && this.emitLog({ type: 'block', side: target.side, source: owner.id, amount: gained, detail: `${target.name} gains ${Math.round(gained)} block` });
    this.emit('on_block_gained', target.side, owner, 0, undefined, gained);
  }

  removeBlock(target: Combatant, amount: number, owner: CombatItem) {
    if (this.fightOver) return;
    const removed = Math.min(target.block, amount);
    target.block -= removed;
    this.removedBlock += removed;
    this.trace.outcome(owner.side, owner.id, owner.name, 'block_removed', fighterRef(target), { amount: removed });
    this.logOn && this.emitLog({ type: 'block_removed', side: owner.side, source: owner.id, amount: removed, detail: `${owner.name} removes ${Math.round(removed)} block` });
  }

  /** False when the HP isn't there to pay (config self_hp_loss_short: skip): nothing is lost then. */
  loseHp(target: Combatant, amount: number, owner: CombatItem): boolean {
    if (this.fightOver) return true;
    const most = target.hp - this.cfg.combat.self_hp_loss_floor;
    if (amount > most && owner.side === target.side && this.cfg.combat.self_hp_loss_short === 'skip') return false;
    const all = Math.max(0, Math.min(amount, most));
    const later = this.delayedPart(target, all);
    const lost = all - later;
    target.hp -= lost;
    this.delay(target, later);
    this.logOn && this.emitLog({ type: 'hp_lost', side: target.side, source: owner.id, amount: lost, detail: `${target.name} loses ${Math.round(lost)} HP` });
    this.refill(target);
    this.checkHp(target);
    if (lost > 0 && owner.side === target.side) this.emit('on_self_hp_loss', target.side, owner, 0, undefined, lost);
    if (lost > 0) this.emit('on_hp_lost', target.side, undefined, 0, undefined, lost);
    return true;
  }

  effectDamage(owner: CombatItem, target: Combatant, amount: number, type: 'effect' | 'weapon' = 'effect', canCrit?: { bonusPct: number }, flat = false) {
    const from = this.sides[owner.side];
    const allPct = this.stat(from, 'all_dmg_increase') + this.berserk(from).dmgPct;
    // Pet attacks crit with my Crit Rate (+ their own bonus) and my Crit DMG.
    const crit =
      !!canCrit &&
      this.rolled(Math.min(this.cfg.combat.crit_rate_cap_pct ?? Infinity, this.stat(from, 'crit_rate') + canCrit.bonusPct - this.stat(from, 'crit_rate_reduction')), owner.side, owner.id, owner.name, 'effect_damage', 'crit');
    const critMult = crit ? 1 + ((from.stats.crit_dmg ?? this.cfg.combat.default_crit_damage_pct) + this.combatStat(target, 'crit_vulnerability')) / 100 : 1;
    if (crit) this.reports[owner.id]!.crits++;
    const bonuses = flat ? undefined : this.modifier(type === 'weapon' ? this.weaponWeakness(target) : 0, allPct);
    this.damage(from, target, amount * (bonuses === undefined ? 1 : bonuses * (1 + this.finalPct(from, target) / 100)) * critMult, type, owner, { crit, bonuses });
  }

  /**
   * A hit is about to kill `c`: run its on_lethal effects. The blow is avoided if `c` is Invincible
   * afterwards (Celestial Shield), or the enemy died during them (Scream's 1-frame invincibility).
   */
  private lethalAvoided(c: Combatant, source: CombatItem | undefined, weapon: boolean): 'none' | 'avoid' | 'evade' | 'one' {
    if (!this.owners(c).some((it) => it.effects.some(({ effect }) => effect.trigger === 'on_lethal'))) return 'none';
    const foe = other(c.side);
    const foeWasDying = this.dying.has(foe);
    const prev = this.lethalCtx;
    this.lethalCtx = { toOne: false, avoid: false, weapon };
    let toOne = false;
    let avoid = false;
    try {
      this.emit('on_lethal', c.side, source, 0);
      toOne = this.lethalCtx.toOne;
      avoid = this.lethalCtx.avoid;
    } finally {
      this.lethalCtx = prev;
    }
    if (avoid) return 'evade';
    if (hasBehaviour(c, this.defs, 'invincible') || (!foeWasDying && this.dying.has(foe))) return 'avoid';
    return toOne ? 'one' : 'none';
  }

  /**
   * Waterdrop Cushion (refill_hp statuses): while below full HP, stacks heal 1% of max HP each, up to
   * full. Runs right after HP drops (before "HP below x%" triggers) and when stacks are gained.
   * Heal effectiveness scales each stack (user, 2026-12-14): -60% net → 0.4% per stack; at or below
   * -100% the cushion heals nothing and keeps its stacks. Doesn't fire on_heal [UNVERIFIED].
   */
  private refill(c: Combatant) {
    const full = this.healCeiling(c);
    if (c.hp <= 0 || c.hp >= full || this.dying.has(c.side)) return;
    const mult = this.healMult(c);
    if (mult <= 0) return;
    for (const [id, s] of [...c.statuses]) {
      if (this.defs.get(id)?.behaviour !== 'refill_hp' || s.stacks <= 0) continue;
      const missingPct = (100 * (full - c.hp)) / c.maxHp;
      const exact = missingPct / mult;
      const need = this.cfg.combat.refill_rounding === 'ceil' ? Math.ceil(exact - 1e-9) : exact;
      const use = Math.min(s.stacks, need);
      const want = (use * mult * c.maxHp) / 100;
      const healed = Math.min(full - c.hp, want);
      removeStacks(c, id, use);
      c.hp += healed;
      this.healClearsDelayed(c, want, healed);
      this.logOn && this.emitLog({ type: 'heal', side: c.side, status: id, amount: healed, detail: `${c.name}: ${id} refills ${Math.round(healed)} HP (${Number(use.toFixed(2))} stacks, ${Number(stacksOf(c, id).toFixed(2))} left)` });
      if (c.hp >= full) break;
    }
  }

  /** An item whose Seal ended last tick checks its "When HP ≤ x%" trigger now, if HP is already that low. */
  private recheckHpOnUnseal() {
    if (!this.cfg.combat.hp_below_waits_for_unseal) return;
    for (const side of this.order) {
      const c = this.sides[side];
      if (this.dead(side) || !c.items.some((it) => it.sealedUntil > 0 && it.sealedUntil === this.tick - 1)) continue;
      this.checkHp(c);
      if (this.fightOver) return;
    }
  }

  /** hp_below triggers fire when HP crosses the threshold, and re-arm when healed above it. */
  private checkHp(c: Combatant) {
    for (const it of this.owners(c)) {
      // One item's lines go off together: its heal doesn't lift HP past the threshold of its next line (Wooden Shield).
      const hp = c.hp;
      for (const { effect, index } of it.effects) {
        if (effect.trigger !== 'hp_below') continue;
        const key = `${it.id}#${index}`;
        const below = hp <= (c.maxHp * effect.hp_pct!) / 100;
        const armed = this.hpArmed.get(key) ?? true;
        // A sealed item can't use its "When HP ≤ x%" trigger; it keeps it for when the Seal ends (Black Feather).
        if (below && armed && this.cfg.combat.hp_below_waits_for_unseal && this.sealed(it)) continue;
        if (below && armed) {
          this.hpArmed.set(key, false);
          this.runEffect(it, effect, index, 0);
          if (this.fightOver) return;
        } else if (!below) this.hpArmed.set(key, true);
      }
    }
  }

  // ---------------------------------------------------------------- counters

  chargeCounter(owner: CombatItem, status: string, pct: number) {
    const n = (this.lastHitDamage * pct) / 100;
    if (n <= 0) return;
    addStacks(this.sides[owner.side], status, n, owner.side);
    this.logOn && this.emitLog({ type: 'status', side: owner.side, source: owner.id, target: owner.side, status, amount: n, detail: `${owner.name}: +${Math.round(n)} ${status} (now ${Math.round(stacksOf(this.sides[owner.side], status))})` });
  }

  /** `pct` % of what `status` charged last round (the build's carried_counters): it counts as charged now (Echo, user 2026-12-24). */
  gainCarriedCounter(owner: CombatItem, status: string, pct: number) {
    const from = owner.side === 'player' ? this.loadout : this.enemyLoadout;
    const n = (parseAbbrev(from?.layoutData.carried_counters?.[status] ?? 0) * pct) / 100;
    if (n <= 0) return;
    addStacks(this.sides[owner.side], status, n, owner.side);
    this.logOn && this.emitLog({ type: 'status', side: owner.side, source: owner.id, detail: `${owner.name}: starts with ${Math.round(n)} ${status} from last round` });
  }

  releaseCounter(owner: CombatItem, status: string, keep = false) {
    // Two Deathrattles that keep their charge: each release is a killing blow that sets the other one off. Once each is
    // enough, or it never ends [UNVERIFIED: who falls first].
    if (this.releasing.has(owner.side)) return;
    const own = this.sides[owner.side];
    const n = stacksOf(own, status);
    if (n <= 0) return;
    if (!keep) {
      removeStacks(own, status, n);
      this.countSpent(owner, status, n);
    }
    this.logOn && this.emitLog({ type: 'effect', side: owner.side, source: owner.id, detail: `${owner.name}: releases ${Math.round(n)} ${status}` });
    this.releasing.add(owner.side);
    try {
      this.damage(own, this.sides[other(owner.side)], n, 'effect', owner);
    } finally {
      this.releasing.delete(owner.side);
    }
  }

  // ---------------------------------------------------------------- statuses

  applyStatus(owner: CombatItem, target: Combatant, status: string, stacks: number, depth: number, durationS?: number) {
    this.applyStatusTo(target, status, stacks, owner.side, durationS, owner, undefined, depth);
  }

  /**
   * Apply a status: immunity → (Stun: resistance roll) → Inflict Increase × pet multiplier →
   * resistance % → fractional stacks → timed or permanent (SPEC §5.3).
   */
  private applyStatusTo(target: Combatant, status: string, stacks: number, inflicter: Side, durationS?: number, owner?: CombatItem, verb?: string, depth = 0) {
    if (this.fightOver) return;
    const def = this.defs.get(status);
    if (!def) {
      this.warnOnce(`Unknown status "${status}".`);
      return;
    }
    if (target.immunities.has(status)) {
      this.logOn && this.emitLog({ type: 'status', side: inflicter, target: target.side, detail: `${target.name} is immune to ${status}` });
      return;
    }
    // Snowball Fight: timed Burn / Freeze I inflict last longer.
    if (durationS !== undefined && owner && owner.side === inflicter) durationS += this.stat(this.sides[inflicter], `${status}_duration_bonus_s`);
    const until = this.untilFor(durationS);
    if (def.behaviour === 'stun' || def.stacking === false) {
      if (def.behaviour === 'stun') {
        const res = this.combatStat(target, 'stun_resistance');
        const chance = this.cfg.combat.stun_resistance_mode === 'multiply' ? 100 * (1 - res / 100) : 100 - res;
        if (!this.rolled(chance, inflicter, owner?.id ?? `status:${status}`, owner?.name ?? this.statusName(status), `status:${status}`, 'resist')) {
          this.logOn && this.emitLog({ type: 'status', side: inflicter, target: target.side, detail: `${target.name} resists Stun` });
          this.emit('on_status_resisted', target.side, undefined, depth, status);
          return;
        }
      }
      const wasStunned = def.behaviour === 'stun' && this.stunned(target);
      setNonStacking(target, status, inflicter, this.tick, until, this.cfg.combat.stun_reapply);
      if (owner) this.bumpReport(owner, status, 1);
      if (owner) this.trace.outcome(owner.side, owner.id, owner.name, `status:${status}`, fighterRef(target), { amount: 1, seconds: durationS });
      this.logOn && this.emitLog({
        type: 'status',
        side: inflicter,
        source: owner?.id,
        target: target.side,
        status,
        amount: 1,
        detail: `${owner?.name ?? target.name}: ${verb ?? '+'} ${status} on ${target.name}${durationS ? ` for ${durationS}s` : ''}`,
      });
      if (def.behaviour === 'stun' && owner) this.emit('on_stun', owner.side, owner, depth);
      if (wasStunned && owner) this.emit('on_restun', owner.side, owner, depth);
      if (owner) this.emit('on_status_applied', owner.side, owner, depth, status, 1);
      return;
    }
    const from = this.sides[inflicter];
    const tagged = owner
      ? (from.taggedInflict ?? []).filter((b) => b.statuses.includes(status) && b.tags.some((t) => owner.tags.includes(t))).reduce((a, b) => a + b.pct, 0)
      : 0;
    // Resistance: <status>_resistance, plus All Debuff Resist for statuses that have a resistance stat (Burn, Poison, Freeze).
    const resist = owner && this.loadout.data.stats.has(`${status}_resistance`) ? this.combatStat(target, `${status}_resistance`) + this.combatStat(target, 'all_debuff_resist') : 0;
    const inflict = this.noInflictBonus ? 0 : (owner ? this.stat(from, `${status}_inflict_increase`) : 0) + tagged + (owner?.inflictPct?.[status] ?? 0);
    const times = this.noInflictBonus || !owner ? 1 : owner.inflictMultiplier.reduce((a, m) => (m.status === status && (!m.by || m.by.includes(owner.itemId)) ? a * m.factor : a), 1);
    // Resistance comes off the inflict bonuses (arena recordings, 2027-01-01: 5 Poison with +50% is exactly 6 against 30%, and 5 or 6 against 40%).
    const exact = stacks * Math.max(0, 1 + (inflict - resist) / 100) * times + this.flatStacks * Math.max(0, 1 - resist / 100);
    const n = owner ? this.frac.take(`${owner.id}>${status}>${target.side}`, exact) : Math.floor(exact + 1e-9);
    if (n <= 0) return;
    addStacks(target, status, n, inflicter, until);
    if (owner) this.bumpReport(owner, status, n);
    if (owner) this.trace.outcome(owner.side, owner.id, owner.name, `status:${status}`, fighterRef(target), { amount: n, seconds: durationS });
    // "Inflict the enemy's most common debuff": also under that effect's own tab, by the status it picked.
    if (owner && this.traceCtx?.owner === owner && this.traceCtx.category === 'status:picked') {
      this.trace.outcome(owner.side, owner.id, owner.name, 'status:picked', this.statusRef(status, target.side), { amount: n, seconds: durationS });
    }
    if (owner && this.assistItem) {
      const a = this.reports[this.assistItem.id]!.assisted;
      a[status] = (a[status] ?? 0) + n;
    }
    this.logOn && this.emitLog({
      type: 'status',
      side: inflicter,
      source: owner?.id,
      target: target.side,
      status,
      amount: n,
      detail: `${owner?.name ?? target.name}: ${verb ?? '+'}${verb ? ' ' : ''}${n} ${status} on ${target.name}${durationS ? ` for ${durationS}s` : ''} (now ${stacksOf(target, status)})`,
    });
    if (def.behaviour === 'refill_hp') this.refill(target);
    if (owner) this.emit('on_status_applied', owner.side, owner, depth, status, n);
    // Consider This Yours: part of a debuff the enemy gives me goes back to them (not reflected again).
    // Stat-like debuffs that can't be removed (Heal Amount Reduction) can't be reflected either (user, 2026-10-18).
    const reflect = this.stat(target, 'debuff_reflect_pct');
    if (reflect > 0 && verb !== 'reflects' && inflicter !== target.side && def.polarity === 'debuff' && def.removable !== false) {
      const back = this.frac.take(`reflect>${target.side}>${status}`, (n * reflect) / 100);
      if (back > 0) {
        const foe = this.sides[inflicter];
        addStacks(foe, status, back, target.side, until);
        this.moves[target.side].reflected += back;
        this.trace.outcome(target.side, 'reflect', 'Reflected', `status:${status}`, fighterRef(foe), { amount: back });
        this.logOn && this.emitLog({ type: 'status', side: target.side, target: foe.side, status, amount: back, detail: `${target.name}: reflects ${back} ${status} onto ${foe.name} (now ${stacksOf(foe, status)})` });
      }
    }
  }

  private bumpReport(owner: CombatItem, status: string, n: number) {
    const rep = this.reports[owner.id]!;
    rep.statuses[status] = (rep.statuses[status] ?? 0) + n;
  }

  /** Status damage: stacks × ratio × stat, + that status's DMG Increase, can crit (SPEC §5.3, §7.3). */
  private statusDamage(dealer: Combatant, victim: Combatant, status: string, stacks: number, mult = 1, repeated = false): number {
    const def = this.defs.get(status);
    const per = def?.amount_per_stack;
    if (!def || !per) return 0;
    this.trace.fire(dealer.side, `status:${status}`, this.statusName(status), `status:${status}`);
    const scaler = per.of === 'holder' ? (def.behaviour === 'damage_attacker' ? dealer : victim) : dealer;
    const base = mult * stacks * per.ratio * (per.scales_with === 'atk' ? this.atkOf(scaler) : scaler.maxHp);
    const typePct = this.stat(dealer, `${status}_dmg_increase`);
    const allPct = this.stat(dealer, 'all_dmg_increase') + this.berserk(dealer).dmgPct;
    // Status crits: the dealer's Crit Rate + the status's own Crit Rate (Archwizard's Ring: Burn Crit
    // Rate; no cap unless config says so); anything at or over 100% always crits, once. "Crit DMG per Crit
    // Rate" only counts the rate up to config status_crit_dmg_per_rate_cap_pct (user, 2026-12-14: no cap).
    const statusRate = Math.min(this.cfg.combat.status_crit_rate_cap_pct ?? Infinity, this.stat(dealer, `${status}_crit_rate`));
    const rawChance = this.stat(dealer, 'crit_rate') + (def.crit_chance_pct ?? 0) + statusRate - this.stat(dealer, 'crit_rate_reduction');
    const crit = this.rolled(Math.min(this.cfg.combat.crit_rate_cap_pct ?? Infinity, rawChance), dealer.side, `status:${status}`, this.statusName(status), `status:${status}`, 'crit');
    const critDmg =
      (dealer.stats.crit_dmg ?? this.cfg.combat.default_crit_damage_pct) +
      (def.crit_damage_pct ?? 0) +
      this.combatStat(victim, 'crit_vulnerability') +
      this.stat(dealer, `${status}_crit_dmg`) +
      (Math.min(this.cfg.combat.status_crit_dmg_per_rate_cap_pct ?? Infinity, this.cfg.combat.status_crit_dmg_per_rate_from === 'bonus' ? statusRate : rawChance) *
        this.stat(dealer, `${status}_crit_dmg_per_crit_rate`)) /
        100;
    const bonuses = this.modifier(typePct, allPct);
    const amount = base * bonuses * (crit ? 1 + critDmg / 100 : 1) * (1 + this.finalPct(dealer, victim) / 100);
    // "Burn that lands as a Critical Hit deals DMG 2 times": each time is its own damage event, a tick apart.
    const times = crit ? 1 + Math.max(0, Math.round(this.stat(dealer, `${status}_crit_repeat`))) : 1;
    const ignoresBlock = this.stat(dealer, 'status_ignores_block') > 0;
    this.sequence(times, (i) => {
      this.damage(dealer, victim, amount, 'status', undefined, { status, crit, bonuses, ignoresBlock });
      const prev = this.repeatedActivation;
      const prevRepeat = this.critRepeat;
      this.repeatedActivation = repeated;
      this.critRepeat = i > 0;
      try {
        this.emit('on_status_damage', dealer.side, undefined, 0, status, amount);
      } finally {
        this.repeatedActivation = prev;
        this.critRepeat = prevRepeat;
      }
      return 1;
    });
    return times;
  }

  private statusHeal(holder: Combatant, status: string, stacks: number) {
    const per = this.defs.get(status)?.amount_per_stack;
    if (!per) return;
    this.trace.fire(holder.side, `status:${status}`, this.statusName(status), `status:${status}`);
    const healed = this.heal(holder, stacks * per.ratio * (per.scales_with === 'hp' ? holder.maxHp : this.atkOf(holder)), undefined, status === 'vamp');
    this.trace.outcome(holder.side, `status:${status}`, this.statusName(status), `status:${status}`, fighterRef(holder), { amount: healed });
    this.logOn && this.emitLog({ type: 'note', side: holder.side, detail: `(${status} ×${stacks})` });
  }

  /** Vamp on the attacker's weapon hit; Burn and Spike on the defender being hit. One roll for all stacks. */
  private statusOnWeaponHit(att: Combatant, def: Combatant, killedByHit = false) {
    for (const [id, s] of [...att.statuses]) {
      const d = this.defs.get(id);
      if (d?.trigger !== 'holder_weapon_hit') continue;
      if (!this.rolled(d.chance_pct ?? 100, att.side, `status:${id}`, this.statusName(id), `status:${id}`, 'proc')) continue;
      if (d.behaviour === 'heal_holder') this.statusHeal(att, id, s.stacks);
      if (this.fightOver) return;
    }
    for (const [id, s] of [...def.statuses]) {
      const d = this.defs.get(id);
      if (d?.trigger !== 'holder_hit_by_weapon') continue;
      // Burn helps whoever inflicted it; Spike helps its holder.
      const lucky = d.behaviour === 'damage_attacker' ? def.side : s.inflicter;
      if (!this.rolled(d.chance_pct ?? 100, lucky, `status:${id}`, this.statusName(id), `status:${id}`, 'proc')) continue;
      if (d.behaviour === 'damage_holder') this.statusDamage(this.sides[s.inflicter], def, id, s.stacks);
      else if (d.behaviour === 'damage_attacker') {
        // The Spike bug: the holder's Spike still answers the hit that kills them.
        this.spikeWindow = true;
        try {
          this.statusDamage(def, att, id, s.stacks);
        } finally {
          this.spikeWindow = false;
        }
        // Known game bug: if my hit kills them but their Spike kills me, they survive on 1 HP.
        if (killedByHit && this.dying.has(att.side) && this.dying.has(def.side)) {
          def.hp = 1;
          this.dying.delete(def.side);
          this.logOn && this.emitLog({ type: 'note', side: def.side, detail: `${def.name} survives on 1 HP (Spike killed the attacker)` });
        }
      }
      if (this.fightOver) return;
    }
  }

  /** Timed statuses (Poison, Regen) run on a global timer from battle start (SPEC §5.3). */
  private statusTimers() {
    for (const side of this.order) {
      const c = this.sides[side];
      // Listed first: a proc can add or remove statuses.
      const held: { id: string; s: StatusStack; d: StatusData }[] = [];
      for (const [id, s] of c.statuses) {
        const d = this.defs.get(id);
        if (d?.trigger === 'timer') held.push({ id, s, d });
      }
      for (const { id, s, d } of held) {
        // Venom's blessing: the inflicter's Poison ticks faster (<status>_interval_bonus_s, negative = faster).
        const base = d.interval_s ?? this.cfg.timing.status_timer_seconds;
        const bonus = d.behaviour === 'damage_holder' ? this.stat(this.sides[s.inflicter], `${id}_interval_bonus_s`) : 0;
        if (this.tick % this.ticksFor(Math.max(this.tickS, base + bonus)) !== 0) continue;
        const lucky = d.behaviour === 'damage_holder' ? s.inflicter : c.side;
        if (!this.rolled(d.chance_pct ?? 100, lucky, `status:${id}`, this.statusName(id), `status:${id}`, 'proc')) continue;
        if (d.behaviour === 'damage_holder') this.statusDamage(this.sides[s.inflicter], c, id, s.stacks);
        else if (d.behaviour === 'heal_holder') this.statusHeal(c, id, s.stacks);
        if (this.fightOver) return;
      }
    }
  }

  // ---------------------------------------------------------------- item-effect triggers

  /** passive execute effects: the enemy dies the moment the condition holds. */
  private checkExecutes() {
    for (const side of this.order) {
      for (const { owner, effect, index } of this.effectIndex(side).executes) {
        if (effect.condition && !this.conditionHolds(owner, effect.condition)) continue;
        this.runEffect(owner, effect, index, 0);
        if (this.fightOver || this.dying.size) {
          this.settleDeaths();
          return;
        }
      }
    }
  }

  /** Kill the opponent outright (an Execute ignores block and HP). */
  execute(owner: CombatItem) {
    const foe = this.opponent(owner);
    if (this.fightOver || foe.hp <= 0) return;
    if (foe.immunities.has('execute')) {
      this.warnOnce(`${foe.name} can't be executed: ${owner.name}'s Execute does nothing.`);
      return;
    }
    this.logOn && this.emitLog({ type: 'effect', side: owner.side, source: owner.id, target: foe.side, detail: `${owner.name}: executes ${foe.name}` });
    this.dealt[owner.side] += foe.hp;
    this.taken[foe.side] += foe.hp;
    foe.hp = 0;
    this.dying.add(foe.side);
  }

  /** An item's "Every Ns" (owner, 2026-12-26: haste speeds up all of them, only pets and weapon skills are fixed): it gains 1 + haste per tick and is due at the full interval, keeping what's left over. */
  private hastedTimerDue(it: CombatItem, key: string, intervalS: number): boolean {
    const full = this.ticksFor(intervalS);
    const progress = (this.hastedTimers.get(key) ?? 0) + Math.max(0, 1 + this.hasteOf(it) / 100);
    const due = progress >= full - 1e-9;
    this.hastedTimers.set(key, due ? progress - full : progress);
    return due;
  }

  /** When a one-time timer goes off: at_s, or a random moment up to at_s_max, the same one for all of an item's effects. */
  private timerAt(owner: CombatItem, from: number, to: number | undefined): number {
    if (to === undefined) return from;
    let share = this.timerShares.get(owner.id);
    if (share === undefined) this.timerShares.set(owner.id, (share = this.rng.next()));
    return from + share * (to - from);
  }

  private effectTimers() {
    for (const side of this.order) {
      for (const { owner, effect, index, key } of this.effectIndex(side).timers) {
        if (effect.until_s !== undefined && this.tick > Math.round(effect.until_s / this.tickS)) continue;
        const due =
          (effect.interval_s !== undefined && (owner.kind !== 'skill' ? this.hastedTimerDue(owner, key, effect.interval_s) : this.tick % this.ticksFor(effect.interval_s) === 0)) ||
          (effect.at_s !== undefined && this.tick === Math.max(1, Math.round(this.timerAt(owner, effect.at_s, effect.at_s_max) / this.tickS)));
        if (!due) continue;
        this.runEffect(owner, effect, index, 0);
        if (this.fightOver) return;
      }
    }
  }

  private watches(owner: CombatItem, effect: ItemEffect, trigger: string, ev: CombatItem | undefined, listening = false): boolean {
    // "When [dot] Item removes 25 Freeze": the item that took the stacks off; without `watch` any removal counts.
    const removal = trigger === 'on_status_removed' && effect.watch !== undefined && effect.watch !== 'any';
    if (!ITEM_EVENTS.has(trigger) && !removal) return true; // combatant-level: on_attacked, on_dodge, before_attacked, on_block_gained, on_stun
    // No item behind the event (a status heal): only "any" effects count it.
    if (!ev) return effect.watch === 'any';
    if (trigger === 'on_weapon_hit' && !ev.tags.includes('weapon')) return false;
    const w = effect.watch ?? (trigger === 'on_weapon_hit' ? (effect.uses_dots ? 'dots' : 'any') : 'self');
    const ok =
      w === 'self'
        ? ev.id === owner.id
        : w === 'dots'
          ? owner.dotTargets.includes(ev.id)
          : w === 'self_and_dots'
            ? ev.id === owner.id || owner.dotTargets.includes(ev.id)
            : ev.side === (listening ? other(owner.side) : owner.side);
    if (!ok) return false;
    const f = effect.watch_filter;
    if (f?.tags_any && !f.tags_any.some((t) => ev.tags.includes(t))) return false;
    if (f?.tags_all && !f.tags_all.every((t) => ev.tags.includes(t))) return false;
    // "On Fastest Weapon Hit": only the item that is the fastest / strongest match right now.
    if (f?.pick) {
      const pool = this.sides[ev.side].items.filter((i) => this.matches(i, f));
      if (this.pickOne(pool, f.pick) !== ev) return false;
    }
    return true;
  }

  private emit(trigger: ItemEffect['trigger'], side: Side, ev: CombatItem | undefined, depth: number, status?: string, amount = 0) {
    if (this.nested >= this.cfg.combat.max_chain_depth) throw new EndlessLoop();
    const prevRolls = this.rollCache;
    const prevRemoved = this.removedBlock;
    const prevAmount = this.lastEventAmount;
    this.rollCache = NO_ROLLS_YET;
    this.removedBlock = 0;
    // event_pct reads the event amount: overheal (on_heal), hit damage (on_hit), stacks applied (on_status_applied) …
    this.lastEventAmount = amount;
    this.nested++;
    try {
      this.emitInner(trigger, side, ev, depth, status, amount);
    } catch (e) {
      if (e instanceof EndlessLoop) e.steps.push({ side, item: ev?.name });
      throw e;
    } finally {
      this.nested--;
      this.rollCache = prevRolls;
      this.removedBlock = prevRemoved;
      this.lastEventAmount = prevAmount;
    }
  }

  /** What a side's effects are set off by, kept until either bag changes (transform clears it: it changes a bag in place). */
  private effectIndex(side: Side): EffectIndex {
    const me = this.sides[side];
    const them = this.sides[other(side)];
    const mine = me.items.length + (me.skillSources?.length ?? 0);
    const theirs = them.items.length + (them.skillSources?.length ?? 0);
    const now = this.listenerCache[side];
    if (now && now.mine === me.items && now.theirs === them.items && now.counts[0] === mine && now.counts[1] === theirs) return now;
    const index: EffectIndex = { mine: me.items, theirs: them.items, counts: [mine, theirs], byTrigger: new Map(), timers: [], executes: [] };
    for (const owner of this.owners(me))
      for (const { effect, index: i } of owner.effects) {
        if (effect.trigger === 'timer') index.timers.push({ owner, effect, index: i, key: `${owner.side}:${owner.id}:${i}` });
        else if (effect.trigger === 'passive' && effect.action === 'execute') index.executes.push({ owner, effect, index: i });
      }
    return (this.listenerCache[side] = index);
  }

  /**
   * The effects an event on `side` can set off, in the order they run: my items' (then skill sources') effects, then
   * the opponent's that listen to my events (listen: enemy). Kept per side and trigger until either bag changes.
   */
  private listenersFor(trigger: ItemEffect['trigger'], side: Side): Listener[] {
    const cache = this.effectIndex(side);
    let list = cache.byTrigger.get(trigger);
    if (list) return list;
    const me = this.sides[side];
    const them = this.sides[other(side)];
    list = [];
    const matches = (t: ItemEffect['trigger']) => t === trigger || (trigger === 'on_activation' && t === 'on_use');
    for (const [owners, listening] of [[this.owners(me), false], [this.owners(them), true]] as const)
      for (const owner of owners)
        for (const { effect, index } of owner.effects) if ((effect.listen === 'enemy') === listening && matches(effect.trigger)) list.push({ owner, effect, index, listening });
    cache.byTrigger.set(trigger, list);
    return list;
  }

  /**
   * on_lethal listeners in order: other saves (Celestial Shield), paying to survive on 1 HP (Spiral Spear), dodges
   * (Call it Survival Instinct: official notes 1.39.0, and the owner heard the same on 2026-12-24, unconfirmed), then
   * releasing a counter (Echoing Pain, last of all: official notes 1.46.0).
   */
  private lethalListeners(side: Side): Listener[] {
    const rank = ({ effect: e }: Listener) => (e.action === 'release_counter' ? 3 : e.action !== 'prevent_lethal' ? 0 : e.avoid ? 2 : 1);
    return [...this.listenersFor('on_lethal', side)].sort((a, b) => rank(a) - rank(b));
  }

  /** Something already saved this side from the killing blow being worked out. */
  private lethalSaved(side: Side): boolean {
    return !!this.lethalCtx && (this.lethalCtx.toOne || this.lethalCtx.avoid || hasBehaviour(this.sides[side], this.defs, 'invincible'));
  }

  private emitInner(trigger: ItemEffect['trigger'], side: Side, ev: CombatItem | undefined, depth: number, status: string | undefined, amount: number) {
    for (const { owner, effect, index, listening } of trigger === 'on_lethal' ? this.lethalListeners(side) : this.listenersFor(trigger, side)) {
      {
        if (trigger === 'on_lethal' && this.lethalCtx) {
          // Saved already by a dodge: the rest isn't used. Weapon-only effects skip other damage.
          if (this.lethalCtx.avoid) return;
          if (effect.lethal_from === 'weapon' && !this.lethalCtx.weapon) continue;
          if (effect.action === 'release_counter' && this.lethalSaved(side)) continue;
        }
        if (!this.watches(owner, effect, trigger, ev, listening)) continue;
        if (trigger === 'on_activation') {
          // A wasted activation: the item's own effects don't run.
          if (owner === this.actMode.muted && ev === owner && (effect.watch ?? 'self') !== 'dots') continue;
          // No chain (config): the hats don't roll on a recast (nor what shares their roll: Frost Mage's Hat's Block).
          if (this.actMode.recast && !this.cfg.combat.recast.chain && this.recastRoll(owner, effect)) continue;
        }
        if (
          (trigger === 'on_status_applied' || trigger === 'on_status_damage' || trigger === 'on_status_resisted') &&
          effect.params?.status !== undefined &&
          effect.params.status !== status
        )
          continue;
        if (trigger === 'on_status_damage' && this.critRepeat && effect.skip_crit_repeats) continue;
        if (trigger === 'on_status_damage' && this.repeatedActivation && effect.action === 'trigger_status') continue;
        const only = effect.params?.statuses as string[] | undefined;
        if (only && (!status || !only.includes(status))) continue;
        // "If removed" on enemy buffs only (Witch's Mirror): params.polarity limits the status kind.
        if (effect.params?.polarity !== undefined && (!status || this.defs.get(status)?.polarity !== effect.params.polarity)) continue;
        if (effect.min_event_amount !== undefined && amount <= effect.min_event_amount) continue;
        if (effect.every !== undefined) {
          // "On Inflicting 100 Freeze": fire once per full threshold built up.
          const key = `${owner.id}#${index}`;
          const step = typeof effect.every === 'number' ? effect.every : this.scaled(owner, effect.every);
          if (!step || step <= 0) continue;
          // The count is stored before the effect runs: an effect that feeds its own count (Blazing Spirit's
          // attack inflicts Burn) must see the threshold already spent, or it fires forever.
          // Attacks carry no amount: each one counts as 1.
          this.everyAcc.set(key, (this.everyAcc.get(key) ?? 0) + (trigger === 'on_attack' ? 1 : amount));
          let reached = 0;
          while ((this.everyAcc.get(key) ?? 0) + 1e-9 >= step && !this.fightOver) {
            this.everyAcc.set(key, this.everyAcc.get(key)! - step);
            if (effect.every_combine) reached++;
            else this.runEffect(owner, effect, index, depth, ev);
          }
          // every_combine: several thresholds at once fire once, `amount` × that many.
          if (reached > 0) this.runEffect(owner, reached === 1 ? effect : { ...effect, amount: (effect.amount ?? 1) * reached }, index, depth, ev);
        } else this.runEffect(owner, effect, index, depth, ev);
        if (this.fightOver) return;
      }
    }
  }

  /** An "activate again" effect, or one rolled together with it. */
  private recastRoll(owner: CombatItem, effect: ItemEffect): boolean {
    if (isRecast(effect)) return true;
    return effect.roll_group !== undefined && owner.effects.some(({ effect: e }) => e.roll_group === effect.roll_group && isRecast(e));
  }

  /** copies_add_chance: every copy of the item on this side whose same effect works right now (not sealed). */
  private chanceCopies(owner: CombatItem, effect: ItemEffect, index: number): CombatItem[] {
    return this.owners(this.sides[owner.side]).filter(
      (o) => o.itemId === owner.itemId && !this.sealed(o) && o.effects.some((e) => e.index === index && e.effect.copies_add_chance && e.effect.trigger === effect.trigger),
    );
  }

  private runEffect(owner: CombatItem, effect: ItemEffect, index: number, depth: number, ev?: CombatItem) {
    if (this.fightOver || this.dead(owner.side)) return;
    if (effect.condition && !this.conditionHolds(owner, effect.condition)) return;
    const scale = effect.per_dot ? this.perDot(owner, effect) : 1;
    if (scale === 0) return;
    if (this.sealed(owner) && !(ev === owner && OWN_SKILL_TRIGGERS.has(effect.trigger) && !this.skillSealed(owner) && this.sealedByHit !== owner)) return;
    if (this.unpaid.size && effect.action !== 'lose_hp' && this.unpaid.has(`${owner.id}:${effect.trigger}`)) return;
    const key = `${owner.id}#${index}`;
    const limitKey = effect.limit?.shared ? this.limitKey(owner, effect, index) : key;
    if (effect.limit && (this.limitCounts.get(limitKey) ?? 0) >= effect.limit.per_battle) return;
    const rate = this.cfg.timing.trigger_rate_limits[effect.trigger];
    if (rate !== undefined && (this.rateCounts.get(key) ?? 0) >= rate) return;
    if (effect.chance_pct !== undefined) {
      if (effect.trigger === 'on_weapon_hit' && effect.action === 'attack' && this.cfg.combat.chance_to_attack_rolls === 'per_attack') {
        // One roll for all hits of the attack, made by the first that lands.
        const roller = `${owner.side}:${owner.id}#${index}`;
        if (this.rolledThisAttack.has(roller)) return;
        this.rolledThisAttack.add(roller);
      }
      let chance = effect.chance_pct;
      if (effect.copies_add_chance) {
        // One roll for all copies, made by the first.
        const copies = this.chanceCopies(owner, effect, index);
        if (copies[0] !== owner) return;
        chance = copies.reduce((sum, o) => sum + (o.effects.find((e) => e.index === index)!.effect.chance_pct ?? 0), 0);
      }
      // Stun Rate (Electrostatic Force, Meteor Hammer) and an enemy's Stun Resist pushed below 0 (Guard's Gloves) are added
      // up and raise the chance itself: 45% with +20% and -25% is 45% x 1.45 = 65.2% (in-game cards, 2026-12-30).
      if (effect.action === 'apply_status' && effect.status === 'stun')
        chance *= 1 + (this.stat(this.sides[owner.side], 'stun_rate') + Math.max(0, -this.combatStat(this.opponent(owner), 'stun_resistance'))) / 100;
      const key = effect.roll_group ? `${owner.id}~${effect.roll_group}` : null;
      const cached = !!key && !!this.rollCache?.has(key);
      const p = Math.min(100, chance);
      const hit = cached ? this.rollCache!.get(key!)! : this.rng.chance(p);
      // A roll shared by a roll_group counts for each effect's rate, but only once for luck.
      this.trace.roll(owner.side, owner.id, owner.name, effectCategory(effect), 'chance', { p: p / 100, hit, fresh: !cached });
      if (key && this.rollCache) (this.rollCache === NO_ROLLS_YET ? (this.rollCache = new Map()) : this.rollCache).set(key, hit);
      if (!hit) return;
    }
    if (effect.cooldown_s !== undefined && this.tick < (this.readyAt.get(key) ?? 0)) return;
    const handler = HANDLERS[effect.action];
    if (!handler) {
      this.warnOnce(`${owner.name}: action "${effect.action}" isn't simulated yet.`);
      return;
    }
    if (effect.cooldown_s !== undefined) this.readyAt.set(key, this.tick + this.ticksFor(effect.cooldown_s));
    this.limitCounts.set(limitKey, (this.limitCounts.get(limitKey) ?? 0) + 1);
    this.rateCounts.set(key, (this.rateCounts.get(key) ?? 0) + 1);
    if (effect.action !== 'add_stat_pct' || (effect.trigger !== 'battle_start' && effect.trigger !== 'passive')) {
      if (this.reports[owner.id]) this.reports[owner.id]!.triggers++;
      this.trace.fire(owner.side, owner.id, owner.name, effectCategory(effect));
      this.logOn && this.emitLog({ type: 'effect', side: owner.side, source: owner.id, detail: `${owner.name}: ${effect.text ?? `${effect.trigger} → ${effect.action}`}` });
    }
    const scaled: ItemEffect =
      scale === 1 ? effect : { ...effect, amount: effect.amount !== undefined ? effect.amount * scale : undefined, stacks: effect.stacks !== undefined ? effect.stacks * scale : undefined };
    this.valueScale = scale;
    const prevAssist = this.assistItem;
    const prevNoBonus = this.noInflictBonus;
    const prevFlat = this.flatStacks;
    const prevCtx = this.traceCtx;
    this.traceCtx = { owner, category: effectCategory(effect) };
    this.assistItem = ev && ev !== owner && ev.side === owner.side && this.reports[ev.id] ? ev : null;
    this.noInflictBonus = effect.ignore_inflict_bonus ?? false;
    this.flatStacks = effect.stacks_flat ?? 0;
    try {
      handler(this, owner, scaled, index, depth, ev);
    } finally {
      this.valueScale = 1;
      this.traceCtx = prevCtx;
      this.assistItem = prevAssist;
      this.noInflictBonus = prevNoBonus;
      this.flatStacks = prevFlat;
    }
  }

  private conditionHolds(owner: CombatItem, cond: EffectCondition): boolean {
    return this.holdsFor(this.sides[owner.side], cond);
  }

  /** Check a condition from `self`'s point of view (who: enemy = the other side). */
  private holdsFor(self: Combatant, cond: EffectCondition): boolean {
    const c = cond.who === 'enemy' ? this.sides[other(self.side)] : self;
    if (cond.has_block !== undefined && cond.has_block !== c.block > 0) return false;
    if (cond.status !== undefined && stacksOf(c, cond.status) < (cond.min_stacks ?? 1)) return false;
    if (cond.no_status !== undefined && stacksOf(c, cond.no_status) > 0) return false;
    if (cond.hp_above_pct !== undefined && c.hp <= (c.maxHp * cond.hp_above_pct) / 100) return false;
    if (cond.hp_below_pct !== undefined && c.hp > (c.maxHp * cond.hp_below_pct) / 100) return false;
    if (cond.statuses_total && cond.statuses_total.statuses.reduce((n, s) => n + stacksOf(c, s), 0) < cond.statuses_total.min) return false;
    if (cond.status_over_foe_hp) {
      const foe = this.sides[other(c.side)];
      const foePct = (100 * Math.max(0, foe.hp)) / Math.max(1, foe.maxHp);
      const { status, factor } = cond.status_over_foe_hp;
      const stacks = stacksOf(c, status);
      if (stacks <= factor * foePct) return false;
      if (stacks <= factor * 100 && this.cfg.combat.invincible_counts_as_full_hp && this.invincibleNowOrLater(foe)) return false;
    }
    return true;
  }

  /** "Per [dot] X": distinct live items under the dots matching the filter; each counts once. */
  private perDot(owner: CombatItem, effect: ItemEffect): number {
    const f = effect.per_dot!;
    const live = new Set(this.sides[owner.side].items.map((i) => i.id));
    return owner.dotTargets.filter((id) => {
      const t = this.itemsById.get(id);
      return live.has(id) && t && this.matches(t, f);
    }).length;
  }

  /** Flesh Burst: + bonus × (Block removed in this trigger ÷ my max HP). */
  removedBlockBonus(owner: CombatItem, effect: ItemEffect): number {
    if (!effect.bonus_per_removed_block || this.removedBlock <= 0) return 0;
    const per = this.scaled(owner, effect.bonus_per_removed_block);
    return per === null ? 0 : (per * this.removedBlock) / Math.max(1, this.sides[owner.side].maxHp);
  }

  note(owner: CombatItem, text: string) {
    this.logOn && this.emitLog({ type: 'note', side: owner.side, source: owner.id, detail: `${owner.name}: ${text}` });
  }

  /** Per-battle limit counter: per item, or one shared by every copy of the item on that side (limit.shared). */
  private limitKey(it: CombatItem, effect: ItemEffect, index: number): string {
    return effect.limit?.shared ? `${it.side}:${it.itemId}#${index}` : `${it.id}#${index}`;
  }

  // ---------------------------------------------------------------- EffectApi

  own(item: CombatItem): Combatant {
    return this.sides[item.side];
  }

  opponent(item: CombatItem): Combatant {
    return this.sides[other(item.side)];
  }

  itemTargets(owner: CombatItem, effect: ItemEffect, ev?: CombatItem): CombatItem[] {
    const ids =
      effect.target === 'self_item'
        ? [owner.id]
        : effect.target === 'event_item'
          ? ev && ev.side === owner.side
            ? [ev.id]
            : []
          : effect.target === 'items_under_dots'
            ? owner.dotTargets
            : effect.target === 'all_items'
              ? this.sides[owner.side].items.map((i) => i.id)
              : [];
    const f = effect.filter;
    if (f?.rarity || f?.class) this.warnOnce(`${owner.name}: rarity / class filters aren't used in combat yet.`);
    const live = new Set(this.sides[owner.side].items.map((i) => i.id));
    const list = ids
      .filter((id) => live.has(id))
      .map((id) => this.itemsById.get(id))
      .filter((t): t is CombatItem => !!t)
      .filter((t) => !f || this.matches(t, f));
    if (f?.pick) {
      const one = this.pickOne(list, f.pick);
      return one ? [one] : [];
    }
    return list;
  }

  /**
   * strongest = highest damage per attack (base damage × hits × its damage bonus); fastest = shortest
   * cooldown right now. Ties: the first in bag order. Items without damage / a cooldown don't count.
   */
  private pickOne(list: CombatItem[], pick: 'strongest' | 'fastest'): CombatItem | null {
    let best: CombatItem | null = null;
    let bestV = 0;
    for (const it of list) {
      const cd = this.cooldownOf(it);
      const v = pick === 'strongest' ? (it.damage ? it.damage.base * it.hits * (1 + this.bonus(it, 'damage_pct') / 100) : 0) : Number.isFinite(cd) ? 1 / cd : 0;
      if (v > bestV) {
        best = it;
        bestV = v;
      }
    }
    return best;
  }

  /** Stacks an item used up as a cost (Spiral Spear's lethal save, Instant Freeze's 25 Freeze): per item and per side. */
  countSpent(owner: CombatItem, status: string, n: number) {
    if (n <= 0) return;
    this.trace.outcome(owner.side, owner.id, owner.name, 'spent', this.statusRef(status, owner.side), { amount: n });
    const rep = this.reports[owner.id];
    if (rep) rep.spent[status] = (rep.spent[status] ?? 0) + n;
    const side = this.moves[owner.side].spent;
    side[status] = (side[status] ?? 0) + n;
  }

  isBuff(status: string) {
    return this.defs.get(status)?.polarity === 'buff';
  }

  isStealable(status: string) {
    return this.defs.get(status)?.stealable !== false;
  }

  countMoves(owner: CombatItem, kind: 'cleansed' | 'removed' | 'stolen', list: { status?: string; stacks: number }[]) {
    const side = owner.side;
    const n = list.reduce((a, r) => a + r.stacks, 0);
    this.moves[side][kind] += n;
    for (const r of list) {
      if (r.status && r.stacks > 0) this.trace.outcome(side, owner.id, owner.name, kind, this.statusRef(r.status, kind === 'cleansed' ? side : other(side)), { amount: r.stacks });
    }
    const rep = this.reports[owner.id];
    if (rep) rep.moved = (rep.moved ?? 0) + n;
    if (kind === 'cleansed') return;
    for (const r of list) if (r.status) this.removedFromFoe[side][r.status] = (this.removedFromFoe[side][r.status] ?? 0) + r.stacks;
  }

  mostStacksOf(target: Combatant, ids: string[]): string | null {
    let best: string | null = null;
    for (const id of ids) if (stacksOf(target, id) > (best ? stacksOf(target, best) : 0)) best = id;
    return best;
  }

  /** The enemy's max HP for a value worked out from it (0 against a raid boss: immune to HP-based damage). */
  private foeHpFor(owner: CombatItem, c: Combatant): number {
    const foe = this.sides[other(c.side)];
    if (foe.immunities.has('hp_based')) {
      this.warnOnce(`${foe.name} is immune to damage based on its HP: ${owner.name}'s HP-based value counts as 0.`);
      return 0;
    }
    return foe.maxHp;
  }

  value(owner: CombatItem, effect: ItemEffect): number | null {
    const sv = typeof effect.value === 'string' ? owner.effectValues[effect.value] : effect.value;
    if (!sv) {
      this.warnOnce(`${owner.name}: effect value "${String(effect.value)}" not found in effect_values.`);
      return null;
    }
    const r = resolveRatio(sv, this.cfg.observations.display_rounding).ratio;
    const c = this.sides[owner.side];
    const stat = sv.scales_with === 'atk' ? this.atkOf(c) : sv.scales_with === 'hp' ? c.maxHp : sv.scales_with === 'enemy_hp' ? this.foeHpFor(owner, c) : null;
    if (r === null || stat === null) {
      this.warnOnce(`${owner.name}: can't work out the effect value (unknown ratio or scaling).`);
      return null;
    }
    const sp = effect.scale_per_status;
    const per = sp ? Math.min(sp.max ?? Infinity, stacksOf(sp.on === 'enemy' ? this.sides[other(c.side)] : c, sp.status)) : 1;
    return r * stat * this.valueScale * per;
  }

  /** A scaled value against the owner's basic stats (no per-dot scaling); null if unknown. */
  private scaled(owner: CombatItem, sv: ScaledValue): number | null {
    const r = resolveRatio(sv, this.cfg.observations.display_rounding).ratio;
    const c = this.sides[owner.side];
    const stat = sv.scales_with === 'atk' ? this.atkOf(c) : sv.scales_with === 'hp' ? c.maxHp : sv.scales_with === 'enemy_hp' ? this.foeHpFor(owner, c) : null;
    if (r === null || stat === null) {
      this.warnOnce(`${owner.name}: can't work out a threshold value (unknown ratio or scaling).`);
      return null;
    }
    return r * stat;
  }

  /** ATK including Total ATK % gained in battle. */
  private atkOf(c: Combatant): number {
    return c.atk * (1 + c.atkPct / 100);
  }

  eventAmount(): number {
    return this.lastEventAmount;
  }

  /**
   * Make a status act now: Burn / Poison damage the holder, Spike damages the holder's opponent, Vamp / Regen heal.
   * `repeated`: set off by status damage itself ("When Spike activates, … one more time"), so it can't set off another.
   */
  triggerStatus(owner: CombatItem, holder: Combatant, status: string, count: number, mult: number, noExtra = false, repeated = false) {
    const def = this.defs.get(status);
    if (!def) {
      this.warnOnce(`Unknown status "${status}".`);
      return;
    }
    // My items may trigger it more times (stat `<status>_extra_triggers`: Spine of Hatred). Hero skills aren't items.
    const extra = noExtra || owner.kind === 'skill' ? 0 : Math.max(0, Math.round(this.stat(this.sides[owner.side], `${status}_extra_triggers`)));
    const times = count + extra;
    // One activation after another; each uses the stacks there are at that moment.
    this.sequence(times, (i) => {
      const s = holder.statuses.get(status);
      if (!s || s.stacks <= 0) return 0;
      this.logOn && this.emitLog({ type: 'effect', side: owner.side, source: owner.id, detail: `${owner.name}: ${status} activates (${i + 1}/${times}, ${s.stacks} stacks${mult !== 1 ? ` ×${mult}` : ''})` });
      if (def.behaviour === 'damage_holder') return this.statusDamage(this.sides[s.inflicter], holder, status, s.stacks, mult, repeated);
      if (def.behaviour === 'damage_attacker') return this.statusDamage(holder, this.sides[other(holder.side)], status, s.stacks, mult, repeated);
      if (def.behaviour === 'heal_holder') {
        this.statusHeal(holder, status, s.stacks * mult);
        return 1;
      }
      this.warnOnce(`${owner.name}: ${status} has nothing to activate.`);
      return 0;
    });
  }

  multiplyStatus(owner: CombatItem, target: Combatant, status: string, pct: number, depth: number) {
    const s = target.statuses.get(status);
    if (!s) return;
    const n = Math.floor((s.stacks * pct) / 100 + 1e-9);
    if (n <= 0) return;
    addStacks(target, status, n, s.inflicter);
    this.logOn && this.emitLog({ type: 'status', side: owner.side, source: owner.id, target: target.side, status, amount: n, detail: `${owner.name}: ${status} on ${target.name} +${pct}% (+${n}, now ${stacksOf(target, status)})` });
    // They count as inflicted: Nature's Ring's 2.5x sets off Belladonna's Tear in one big hit (owner, 2026-12-29).
    this.emit('on_status_applied', owner.side, owner, depth, status, n);
  }

  addPlayerStat(owner: CombatItem, target: Combatant, stat: string, amount: number, durationS?: number) {
    if (!this.loadout.data.stats.has(stat)) this.warnOnce(`${owner.name}: unknown stat "${stat}".`);
    target.conditionalStats.push({ stat, amount, when: { who: 'self' }, label: owner.name, until: this.untilFor(durationS) });
    this.trace.outcome(owner.side, owner.id, owner.name, `player_stat:${stat}`, fighterRef(target), { amount, seconds: durationS });
    this.logOn && this.emitLog({ type: 'note', side: target.side, source: owner.id, detail: `${target.name}: ${stat} ${amount >= 0 ? '+' : ''}${amount}${durationS ? ` for ${durationS}s` : ''}` });
  }

  preventLethal(owner: CombatItem, key: string, status: string | undefined, stacks: number, growth: number, avoid = false) {
    if (!this.lethalCtx) {
      this.warnOnce(`${owner.name}: prevent_lethal only works with the on_lethal trigger.`);
      return;
    }
    const own = this.sides[owner.side];
    // Already saved by another on_lethal effect (e.g. Celestial Shield's Invincible): nothing to pay for.
    if (this.lethalSaved(owner.side)) return;
    const used = this.bumps.get(`lethal:${key}`) ?? 0;
    const cost = stacks + growth * used;
    if (status && cost > 0) {
      if (stacksOf(own, status) < cost) return;
      removeStacks(own, status, cost);
      this.countSpent(owner, status, cost);
    }
    this.bumps.set(`lethal:${key}`, used + 1);
    if (avoid) this.lethalCtx.avoid = true;
    else this.lethalCtx.toOne = true;
    this.logOn && this.emitLog({ type: 'effect', side: owner.side, source: owner.id, detail: `${owner.name}: consumes ${cost} ${status ?? ''} to ${avoid ? 'evade the attack' : 'survive'}` });
  }

  addSkillHits(item: CombatItem, amount: number) {
    if (!item.skill) {
      this.warnOnce(`${item.name}: add_skill_hits on an item without a skill.`);
      return;
    }
    item.skill.bonusHits += amount;
  }

  scaleSkillDamage(item: CombatItem, factor: number) {
    if (!item.skill?.damage) {
      this.warnOnce(`${item.name}: scale_skill_damage on an item without skill damage.`);
      return;
    }
    item.skill.damage = { ...item.skill.damage, base: item.skill.damage.base * factor };
  }

  addMaxHpPct(target: Combatant, amount: number, owner: CombatItem) {
    target.baseMaxHp ??= target.maxHp;
    const gain = (target.baseMaxHp * amount) / 100;
    target.maxHp += gain;
    if (target.hp > 0) target.hp += gain;
    target.stats.hp_pct = (target.stats.hp_pct ?? 0) + amount;
    this.logOn && this.emitLog({ type: 'note', side: target.side, source: owner.id, detail: `${target.name}: Max HP +${amount}% (+${Math.round(gain)}, now ${Math.round(target.maxHp)})` });
  }

  addAtkPct(target: Combatant, amount: number) {
    target.atkPct += amount;
    this.logOn && this.emitLog({ type: 'note', side: target.side, detail: `${target.name}: Total ATK +${amount}% (now +${target.atkPct}%)` });
  }

  /** "The enemy's most common debuff": the removable debuff with the most stacks (ties: random). */
  pickStatus(target: Combatant, _pick: NonNullable<ItemEffect['pick']>): string | null {
    let best: string[] = [];
    let most = 0;
    for (const [id, s] of target.statuses) {
      const d = this.defs.get(id);
      if (!d || d.polarity !== 'debuff' || d.removable === false || d.stacking === false || s.stacks <= 0) continue;
      if (s.stacks > most) {
        most = s.stacks;
        best = [id];
      } else if (s.stacks === most) best.push(id);
    }
    if (!best.length) return null;
    return best.length === 1 ? best[0]! : best[this.rng.int(best.length)]!;
  }

  /** Give back pct % of the cooldown, or of what's left of it (pct_of: remaining). */
  refund(item: CombatItem, pct: number, ofRemaining = false) {
    const share = ofRemaining ? (Math.max(0, 1 - item.progress) * pct) / 100 : pct / 100;
    const before = item.progress;
    // Past a full cooldown: the item goes off on the next tick and `advance` keeps the rest, like any leftover progress.
    item.progress = this.cfg.combat.refund_carries_over ? before + share : Math.min(1 - 1e-6, before + share);
    // Amount: % of a cooldown actually given back.
    this.ctxOutcome('cooldown', itemRef(item), { amount: 100 * (item.progress - before) });
  }

  /** A seeded random pick of `n` items (activate_item / attack with pick_random). */
  pickRandom(list: CombatItem[], n: number | undefined): CombatItem[] {
    return n === undefined ? list : this.rng.sample(list, n);
  }

  /** Roll an in-battle chance stat of a side (Ill Be Having That: steal instead of remove). */
  rollStat(side: Side, stat: string): boolean {
    const v = this.stat(this.sides[side], stat);
    if (v <= 0) return false;
    const by = this.traceCtx?.owner;
    return this.rolled(Math.min(100, v), side, by?.id ?? `stat:${stat}`, by?.name ?? stat, this.traceCtx?.category ?? `chance:${stat}`, 'chance');
  }

  addBonus(item: CombatItem, stat: ItemStatPct, amount: number, durationS?: number, untilHit?: boolean) {
    item.dynamic[stat] += amount;
    this.ctxOutcome(`stat:${stat}`, itemRef(item), { amount, seconds: durationS });
    if (untilHit) this.untilHit.push({ item, stat, amount });
    else if (durationS !== undefined) this.timedBonuses.push({ item, stat, amount, until: this.tick + this.ticksFor(durationS) });
  }

  /** Bonuses that last "until the next hit" end once the item hits or misses. */
  private endUntilHit(it: CombatItem) {
    for (let i = this.untilHit.length - 1; i >= 0; i--) {
      const b = this.untilHit[i]!;
      if (b.item !== it) continue;
      it.dynamic[b.stat] -= b.amount;
      this.untilHit.splice(i, 1);
    }
  }

  /** Whether an item's "Lose HP" was paid this time; one that wasn't doesn't count as an activation that raises the cost. */
  paid(owner: CombatItem, effect: ItemEffect, index: number, paid: boolean) {
    const key = `${owner.id}:${effect.trigger}`;
    if (paid) this.unpaid.delete(key);
    else {
      this.unpaid.add(key);
      if (effect.value_growth !== undefined) this.bumps.set(`growth:${owner.id}#${index}`, this.bumps.get(`growth:${owner.id}#${index}`)! - 1);
    }
  }

  growth(owner: CombatItem, effect: ItemEffect, index: number): number {
    const n = this.bump(`growth:${owner.id}#${index}`) - 1;
    const sv = typeof effect.value === 'string' ? owner.effectValues[effect.value] : effect.value;
    const c = this.sides[owner.side];
    const stat = sv?.scales_with === 'atk' ? this.atkOf(c) : sv?.scales_with === 'enemy_hp' ? this.foeHpFor(owner, c) : c.maxHp;
    return (effect.value_growth ?? 0) * stat * n;
  }

  addCombatStat(target: Combatant, stat: string, amount: number, durationS?: number) {
    this.ctxOutcome(`combat_stat:${stat}`, fighterRef(target), { amount, seconds: durationS });
    if (durationS === undefined) target.combatStats[stat] = (target.combatStats[stat] ?? 0) + amount;
    else target.timedStats.push({ stat, amount, until: this.tick + this.ticksFor(durationS) });
    this.logOn && this.emitLog({ type: 'note', side: target.side, detail: `${target.name}: ${stat} ${amount >= 0 ? '+' : ''}${amount}${durationS ? ` for ${durationS}s` : ''}` });
  }

  reduceHit(pct: number, owner: CombatItem) {
    if (!this.hitCtx) {
      this.warnOnce(`${owner.name}: reduce_hit_damage only works with the before_attacked trigger.`);
      return;
    }
    this.hitCtx.reductionPct += pct;
  }

  seal(item: CombatItem, durationS: number, by: CombatItem) {
    const prev = item.sealedUntil;
    item.sealedUntil = Math.max(item.sealedUntil, this.tick + this.ticksFor(durationS));
    this.trace.seal(by.side, by.id, by.name, itemRef(item), this.tick, prev, item.sealedUntil, this.tickS);
    this.logOn && this.emitLog({ type: 'status', side: by.side, source: by.id, item: item.id, detail: `${by.name}: seals ${item.name} for ${durationS}s` });
  }

  randomOpponentItems(owner: CombatItem, n: number): CombatItem[] {
    return this.rng.sample(this.opponent(owner).items, n);
  }

  /**
   * Remove random stacks (or whole statuses) of the matching statuses from a combatant. "Random"
   * goes through the seeded RNG. Returns what was removed.
   */
  removeStatuses(
    target: Combatant,
    match: { polarity?: 'buff' | 'debuff'; status?: string; steal?: boolean },
    count: number,
    unit: 'stacks' | 'statuses' | undefined,
    remover?: CombatItem,
  ): { status: string; stacks: number; timed: { stacks: number; until: number }[] }[] {
    const by = unit ?? this.cfg.combat.removal_unit;
    // Statuses that behave like stats (Heal Amount Reduction, Scream, Wish) can't be removed or stolen.
    const eligible = () =>
      [...target.statuses.keys()].filter(
        (id) => this.defs.get(id)?.removable !== false && !(match.steal && this.defs.get(id)?.stealable === false) && (match.status ? id === match.status : this.defs.get(id)?.polarity === match.polarity),
      );
    const removed = new Map<string, { stacks: number; timed: { stacks: number; until: number }[] }>();
    for (let i = 0; i < count; i++) {
      const pick = this.rng.pick(eligible());
      if (!pick) break;
      const r = removed.get(pick) ?? { stacks: 0, timed: [] };
      r.stacks += removeStacks(target, pick, by === 'statuses' ? Infinity : 1, r.timed);
      removed.set(pick, r);
    }
    const out = [...removed].map(([status, r]) => ({ status, ...r }));
    if (out.length) this.logOn && this.emitLog({ type: 'status', side: target.side, target: target.side, detail: `${target.name} loses ${out.map((r) => `${r.stacks} ${r.status}`).join(', ')}` });
    for (const r of out) this.emit('on_status_removed', other(target.side), remover, 0, r.status, r.stacks);
    return out;
  }

  /** Steal: the opponent loses the stacks and I gain them (SPEC §5.3). */
  giveStatuses(to: Combatant, list: { status: string; stacks: number; timed?: { stacks: number; until: number }[] }[]) {
    for (const r of list) {
      // Stolen stacks keep their remaining time; only the permanent ones stay for the whole battle.
      const timed = r.timed ?? [];
      const permanent = r.stacks - timed.reduce((a, t) => a + t.stacks, 0);
      const def = this.defs.get(r.status);
      if (def?.behaviour === 'stun' || def?.stacking === false) {
        const until = permanent > 0 ? undefined : Math.max(...timed.map((t) => t.until));
        setNonStacking(to, r.status, to.side, this.tick, until, 'longest');
        continue;
      }
      if (permanent > 0) addStacks(to, r.status, permanent, to.side);
      for (const t of timed) addStacks(to, r.status, t.stacks, to.side, t.until);
    }
    if (list.length) this.logOn && this.emitLog({ type: 'status', side: to.side, target: to.side, detail: `${to.name} gains ${list.map((r) => `${r.stacks} ${r.status}`).join(', ')}` });
  }

  /** Replace an item in place with another (an egg hatching). */
  transform(item: CombatItem, newItemId: string) {
    const def = this.loadout.data.items.get(newItemId);
    const lo = item.side === 'enemy' ? this.enemyLoadout : this.loadout;
    if (!def || !item.origin || !lo) {
      this.warnOnce(`${item.name}: can't transform into "${newItemId}".`);
      return;
    }
    const { bag, layout } = lo;
    const pre = item.side === 'enemy' ? this.enemyPrefixNow : '';
    const occupant = (c: Cell) => {
      const at = c.x >= 0 && c.y >= 0 && c.x < bag.width && c.y < bag.height ? layout.occupancy[c.y * bag.width + c.x]?.[0] : undefined;
      return at === undefined ? undefined : pre + at;
    };
    const next = combatItemFromDef(lo, this.sides[item.side], def as Item, item.id, item.origin, occupant);
    next.side = item.side;
    next.inflictMultiplier = item.inflictMultiplier;
    next.cooldownDeltaS = item.cooldownDeltaS;
    next.baseCooldown = withCooldownDelta(next.baseCooldown, item.cooldownDeltaS, lo.data.config!.timing.tick_seconds);
    const list = this.sides[item.side].items;
    const at = list.indexOf(item);
    if (at >= 0) list[at] = next;
    this.itemsById.set(item.id, next);
    // The hatched item keeps the id but has other effects: drop what was worked out for the old one. The
    // trigger lists are cached per items array, which is changed in place here, so an item that hatched after
    // something else had already activated never got its own On Activation effects (user, 2026-12-14).
    this.listenerCache = {};
    this.readsCache.delete(item.id);
    this.reports[item.id]!.name = `${item.name} → ${def.name}`;
    this.logOn && this.emitLog({ type: 'note', side: item.side, source: item.id, becomes: def.id, detail: `${item.name} becomes ${def.name}` });
  }

  bump(key: string): number {
    const n = (this.bumps.get(key) ?? 0) + 1;
    this.bumps.set(key, n);
    return n;
  }

  warnOnce(message: string) {
    this.warnings.add(message);
  }

  // ---------------------------------------------------------------- breakdown trace

  /** A seeded chance roll (pct 0–100) that also goes in the breakdown: who it helps, which item or status, what for. */
  private rolled(pct: number, side: Side, source: string, sourceName: string, category: string, kind: RollKind): boolean {
    const hit = this.rng.chance(pct);
    this.trace.roll(side, source, sourceName, category, kind, { p: pct / 100, hit });
    return hit;
  }

  /** An outcome of the item effect being run, when it's that kind of effect (an activation an effect set off isn't the effect's own). */
  private ctxOutcome(category: string, target: TargetRef, o: { amount?: number; seconds?: number }) {
    const ctx = this.traceCtx;
    if (ctx && ctx.category === category) this.trace.outcome(ctx.owner.side, ctx.owner.id, ctx.owner.name, category, target, o);
  }

  private statusName(id: string): string {
    return this.defs.get(id)?.name ?? id;
  }

  private statusRef(id: string, holder: Side): TargetRef {
    return { key: `status:${holder}:${id}`, name: this.statusName(id), side: holder, kind: 'status' };
  }

  // ---------------------------------------------------------------- output

  /** Callers write `this.logOn && this.emitLog(…)`, so a battle without a log never builds the text. */
  private emitLog(e: Omit<BattleEvent, 't'>) {
    this.log.push({ t: this.t, ...e });
  }

  /** Both sides as they are now, for the replay. */
  private frame(fight: number): BattleFrame {
    return { t: this.t, fight, events: this.log.length, player: this.frameSide(this.sides.player), enemy: this.frameSide(this.sides.enemy) };
  }

  private frameSide(c: Combatant): FrameSide {
    const side = frameSide(c, this.tick, this.frameBefore[c.side], (it) => this.itemNow(it));
    this.frameBefore[c.side] = side;
    return side;
  }

  /** An item's numbers at this moment, for the replay: its attack's, or its gear skill's when it has no attack. */
  private itemNow(it: CombatItem): ItemNow {
    const own = this.sides[it.side];
    const isSkill = !it.damage && !!it.skill?.damage;
    const src = isSkill ? it.skill! : it;
    const hits = !!src.damage;
    const timed = it.baseCooldown !== null && !it.schedule;
    const cooldown = timed ? this.cooldownOf(it) : it.skill?.intervalTicks ? it.skill.intervalTicks * this.tickS : Infinity;
    return {
      cooldown: Number.isFinite(cooldown) ? cooldown : null,
      hastePct: timed ? this.hasteOf(it) : null,
      damage: hits ? this.hitDamage(it, isSkill, 1, 1) : null,
      accuracy:
        hits && !src.alwaysHit && src.accuracy !== null
          ? src.accuracy + this.bonus(it, 'accuracy_pct') + statusPct(own, this.defs, 'accuracy_bonus') + this.berserk(own).accuracyPct + (this.stat(own, 'accuracy_bonus') - (own.stats.accuracy_bonus ?? 0))
          : null,
      critChancePct: hits ? Math.max(0, Math.min(this.cfg.combat.crit_rate_cap_pct ?? Infinity, src.critChancePct + this.bonus(it, 'crit_chance_pct') - this.stat(own, 'crit_rate_reduction'))) : null,
    };
  }

  private report(c: Combatant): CombatantReport {
    return {
      hp: c.hp,
      maxHp: c.maxHp,
      block: c.block,
      statuses: Object.fromEntries([...c.statuses].map(([k, v]) => [k, v.stacks])),
      damageDealt: this.dealt[c.side],
      damageTaken: this.taken[c.side],
    };
  }

  /** Invincible, or with an unused save from a killing blow that makes it Invincible (Celestial Shield). */
  private invincibleNowOrLater(c: Combatant): boolean {
    if (hasBehaviour(c, this.defs, 'invincible')) return true;
    return this.owners(c).some((it) =>
      it.effects.some(
        ({ effect, index }) =>
          effect.trigger === 'on_lethal' &&
          effect.limit &&
          effect.action === 'apply_status' &&
          this.defs.get(effect.status ?? '')?.behaviour === 'invincible' &&
          (this.limitCounts.get(this.limitKey(it, effect, index)) ?? 0) < effect.limit.per_battle,
      ),
    );
  }

  /** Once-per-battle saves from a killing blow (Celestial Shield's Invincible) a side hasn't used yet. */
  private lethalSavesLeft(c: Combatant): number {
    let n = 0;
    for (const it of this.owners(c)) {
      const saves = it.effects.filter(({ effect }) => effect.trigger === 'on_lethal' && effect.limit);
      if (saves.length && saves.some(({ effect, index }) => (this.limitCounts.get(this.limitKey(it, effect, index)) ?? 0) < effect.limit!.per_battle)) n++;
    }
    return n;
  }

  private result(): BattleResult {
    const duration = this.t;
    const won = this.fights.length === this.enemies.length && this.fights.every((f) => f.winner === 'player');
    const last = this.fights[this.fights.length - 1]!;
    return {
      mode: this.mode,
      fights: this.fights,
      winner: won ? 'player' : 'enemy',
      reason: last.reason,
      duration,
      player: this.report(this.sides.player),
      enemy: this.report(this.sides.enemy),
      items: this.reports,
      statusDamage: this.statusTotals,
      enemyStatusDamage: this.enemyStatusTotals,
      statusMoves: this.moves,
      lethalSavesLeft: { player: this.lethalSavesLeft(this.sides.player), enemy: this.lethalSavesLeft(this.sides.enemy) },
      dps: duration > 0 ? this.dealt.player / duration : 0,
      seed: this.opts.seed ?? 1,
      log: this.log,
      ...(this.frames ? { frames: this.frames } : {}),
      bags: this.bags,
      trace: this.trace.list(),
      warnings: [...this.warnings],
      ...(this.endless ? { endless: this.endless } : {}),
    };
  }
}
