/**
 * Pictures from the official Overgeared Hero fan kit (data/assets/, © 5minlab, credited in the footer).
 * Only the folders the UI shows are bundled: hero portraits, class emblems, pets, skins, auras and status icons.
 * Entries name their picture with `icon:` (path relative to data/assets/, or images/… under data/ for wiki pictures).
 */
const files = import.meta.glob(
  [
    // The fighters of the battle animations: standing, attacking, defeated (heroes, and the clan boss).
    '../../data/assets/01_Character/Job/*/*/Origin/*_{Idle,Attack,Dead}.png',
    '../../data/assets/01_Character/Job/*/*/Origin/Anim/*_Idle_0001.png',
    '../../data/assets/01_Character/Job/*/*/Origin/Anim/*_Idle_Blink_0001.png',
    '../../data/assets/01_Character/Monster/*.png',
    '../../data/assets/07_UI/Icon/Stadium/T_UI_Icon_Stadium_BattleLog_Replay.png',
    '../../data/assets/01_Character/Job/JobIcon/*_Icon.png',
    '../../data/assets/01_Character/SkinItem/Middle/*.png',
    '../../data/assets/02_Pet/Middle/*.png',
    '../../data/assets/07_UI/Icon/AuraItem/T_UI_Icon_AuraItem_0?.png',
    '../../data/assets/07_UI/Icon/Job/*.png',
    // Status and stat icons (statuses' icon:, the Battle page's HP / ATK / Block, breakdown tabs).
    '../../data/assets/07_UI/Icon/TMPSpriteAssetMisc/T_UI_Icon_Status_*.png',
    // Item tags (kinds of builds on the ladder).
    '../../data/assets/07_UI/Icon/ItemTag/T_UI_Icon_ItemTag_{Magic,Pet}.png',
    '../../data/assets/07_UI/Icon/Aspect/*.png',
    '../../data/assets/07_UI/Icon/Star/T_UI_Icon_Star_12px.png',
    // The game's blue pet-cost gem (compact Pets box, user 2026-12-13).
    '../../data/assets/07_UI/Icon/T_UI_Icon_PetCost_7px.png',
    // The classes' Dragon Gems (blessings in the arena puzzle).
    '../../data/assets/07_UI/Icon/Dragon/T_UI_Icon_DragonGem_*_20px.png',
    // Hero skills (the hero window in Profile).
    '../../data/assets/07_UI/Icon/Skill/Character/*.png',
    // The sidebar's tools: Tutorial, Export / Import account, Settings.
    '../../data/assets/07_UI/Icon/T_UI_Icon_Collection.png',
    '../../data/assets/07_UI/Icon/T_UI_Icon_MailBig*.png',
    '../../data/assets/07_UI/Icon/T_UI_Icon_Setting.png',
    '../../data/assets/07_UI/Icon/T_UI_Icon_Copy.png',
    '../../data/assets/07_UI/Icon/T_UI_Icon_Trashcan(Close).png',
    // The sidebar's Profile, modes and their pages.
    '../../data/assets/07_UI/Icon/T_UI_Icon_{Job,ClanRaid,EndlessTower,TrainingSmall,Battle,Wrench}.png',
    '../../data/assets/07_UI/Icon/FundType/T_UI_Icon_FundType_Chapter.png',
    '../../data/assets/07_UI/Icon/LobbyBtn/T_UI_Icon_LobbyBtn_{Stadium,BagPackage_Bag,Dice,Leaderboard}.png',
    // Portraits the fan kit lacks, from the wiki (Bjorn, Erwen); their `icon:` starts with images/.
    '../../data/images/heroes/*.png',
    '../../data/images/skins/*.png',
    // Bjorn's and Erwen's skill pictures, from the wiki; the Double Up icon, redrawn from a player's in-game screenshot.
    '../../data/images/skills/*.png',
    '../../data/images/modes/*.png',
    // Artifacts and relics, cut from the user's in-game screenshots (2026-12-12).
    '../../data/images/artifacts/*.png',
    '../../data/images/relics/*.png',
    // Stat, effect and enemy trait icons from the wiki's Stats and Effects page (2026-12-12).
    '../../data/images/stats/*.png',
    // Empty-slot glyphs (gear, pet, skin, skill link) cut from the user's in-game screenshots (2026-12-13).
    '../../data/images/slots/*.png',
  ],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;

/** URL of a fan kit picture ('' when it isn't bundled). */
export function assetUrl(rel: string | undefined): string {
  if (!rel) return '';
  if (rel.startsWith('images/')) return files[`../../data/${rel}`] ?? '';
  return files[`../../data/assets/${rel.replace(/^data\/assets\//, '')}`] ?? '';
}

/** The class emblem: a stand-in for a hero with no portrait yet. */
export const classIcon = (cls: string): string => assetUrl(`07_UI/Icon/Job/T_UI_Icon_Job_${cls[0]!.toUpperCase()}${cls.slice(1)}.png`);

/** A hero's picture, or the class's icon for one without a picture. */
export const heroPic = (h: { icon?: string | undefined; class: string }): string => (h.icon ? assetUrl(h.icon) : classIcon(h.class));

/** A hero skill's own picture, as on the hero's page in the game; the hero's for one without (Discord suggestion, 2027-01-02: links showed the hero). */
export const skillPic = (h: { icon?: string | undefined; class: string; skills: readonly { id: string; icon?: string | undefined }[] }, skill: string): string => assetUrl(h.skills.find((s) => s.id === skill)?.icon) || heroPic(h);

/** A status / stat icon from the fan kit's battle icons (T_UI_Icon_Status_<name>.png). */
export const statusIcon = (name: string): string => assetUrl(`07_UI/Icon/TMPSpriteAssetMisc/T_UI_Icon_Status_${name}.png`);

/** An item tag's icon, as on the game's item details (T_UI_Icon_ItemTag_<name>.png). */
export const itemTagIcon = (name: string): string => assetUrl(`07_UI/Icon/ItemTag/T_UI_Icon_ItemTag_${name}.png`);

/** The Dragon Gem of a class: stands for the Dragon's Blessings. */
export const dragonGem = (cls: string): string => assetUrl(`07_UI/Icon/Dragon/T_UI_Icon_DragonGem_${cls[0]!.toUpperCase()}${cls.slice(1)}_20px.png`);

/** The game's own menu icons, for the sidebar's tools. */
export const menuIcon = (name: 'Collection' | 'MailBig(Close)' | 'MailBig(Open)' | 'Setting'): string => assetUrl(`07_UI/Icon/T_UI_Icon_${name}.png`);

/** The game's own icons for the sidebar's Profile, modes and pages. */
const NAV_ICONS = {
  profile: 'T_UI_Icon_Job.png',
  chapter: 'FundType/T_UI_Icon_FundType_Chapter.png',
  arena: 'LobbyBtn/T_UI_Icon_LobbyBtn_Stadium.png',
  raid: 'T_UI_Icon_ClanRaid.png',
  endless: 'T_UI_Icon_EndlessTower.png',
  double_up: 'images/modes/double_up.png',
  testing: 'T_UI_Icon_TrainingSmall.png',
  bag: 'LobbyBtn/T_UI_Icon_LobbyBtn_BagPackage_Bag.png',
  battle: 'T_UI_Icon_Battle.png',
  optimize: 'T_UI_Icon_Wrench.png',
  puzzle: 'LobbyBtn/T_UI_Icon_LobbyBtn_Dice.png',
} as const;
export const navIcon = (name: keyof typeof NAV_ICONS): string => assetUrl(NAV_ICONS[name].startsWith('images/') ? NAV_ICONS[name] : `07_UI/Icon/${NAV_ICONS[name]}`);

/** The game's copy icon and trash can (the Bag box's tools). */
export const copyIcon = (): string => assetUrl('07_UI/Icon/T_UI_Icon_Copy.png');
export const trashIcon = (): string => assetUrl('07_UI/Icon/T_UI_Icon_Trashcan(Close).png');

/** The game's coin. */
export const coinIcon = (): string => assetUrl('images/stats/coin.png');

/** The game's blue pet-cost gem: one per activation point. */
export const petCostIcon = (): string => assetUrl('07_UI/Icon/T_UI_Icon_PetCost_7px.png');

/** The game's replay icon (the battle animations' switch). */
export const replayIcon = (): string => assetUrl('07_UI/Icon/Stadium/T_UI_Icon_Stadium_BattleLog_Replay.png');

export type Pose = 'idle' | 'attack' | 'dead';
/** A hero's full drawing, found by its portrait's name (T_Char_Wizard_401_Icon); '' when the fan kit has none (Bjorn, Erwen). */
export function heroPose(icon: string | undefined, pose: Pose): string {
  const m = /T_Char_([A-Za-z]+)_(\d+)_Icon/.exec(icon ?? '');
  if (!m) return '';
  const base = `01_Character/Job/${m[1]}/${m[2]}/Origin/`;
  const name = `T_Char_${m[1]}_${m[2]}_`;
  const idle = [`${base}${name}Idle.png`, `${base}Anim/${name}Idle_0001.png`, `${base}Anim/${name}Idle_Blink_0001.png`];
  const list = pose === 'idle' ? idle : [`${base}${name}${pose === 'attack' ? 'Attack' : 'Dead'}.png`, ...idle];
  return list.map(assetUrl).find(Boolean) ?? '';
}
