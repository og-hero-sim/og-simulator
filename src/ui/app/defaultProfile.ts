/** An empty profile, for when there's no account yet. */
import type { Profile } from '../../engine/model';

export const DEFAULT_PROFILE: Profile = {
  basic_stats: { hp: '1M', atk: '100K', initial_block: 0 },
  detailed_stats: {},
  heroes: [],
  active_hero: null,
  gear: { weapon: null, shield: null, rings: [], gloves: [] },
  pets: [],
  owned_pets: [],
  artifacts: [],
  relics: [],
  aura: null,
  auras: [],
  skins: [],
  equipped_skins: [],
  skin_quests_done: [],
};
