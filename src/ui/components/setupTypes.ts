/**
 * What a build is played with (SPEC §4.8): the hero, gear, pets and skins it brings (saved with the build), and
 * what's account-wide (the hero's blessings, pets' and skins' stars, HP / ATK / Block: saved in the account and
 * the same in every build). Its editors (HeroEditor, BlessingsEditor, GearEditor, PetsEditor, LinksEditor, SkinsEditor,
 * BuildStats) are used in the Build tab, for my build and for an enemy's (whose are its own); this is what they share.
 */
import type { Profile } from '../../engine/model';

export type OwnedHero = Profile['heroes'][number];
export type Update = (fn: (p: Profile) => void) => void;
