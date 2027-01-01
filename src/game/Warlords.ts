/**
 * SCORCHLINE — Warlord Boss Roster & Dirty Trick Definitions
 * Maps all 10 routes across 4 iconic wasteland Warlords with painted portraits,
 * 1-line threats, signature rigs, and active combat dirty tricks.
 */

import type { WarlordDef, WarlordId } from '../core/types';

export const WARLORDS: readonly WarlordDef[] = [
  {
    id: 'salt_king_boone',
    name: 'SALT-KING BOONE',
    title: 'Lord of the Crusted Flats',
    threatLine: 'Taste my salt before your eyes shut.',
    portraitPath: './assets/portraits/salt_king_boone.jpg',
    rigId: 'twin_axle_muscle',
    trickType: 'salt_blind',
    region: 'USA',
  },
  {
    id: 'slick_vance',
    name: 'SLICK VANCE',
    title: 'The Tar-Pit Preacher',
    threatLine: 'Burn slow. I own the blacktop.',
    portraitPath: './assets/portraits/slick_vance.jpg',
    rigId: 'war_hauler',
    trickType: 'oil_slick',
    region: 'USA',
  },
  {
    id: 'klara_ironjaw',
    name: 'KLARA IRONJAW',
    title: 'Ruhrbahn Breaker',
    threatLine: 'My flares mark where your bones cool.',
    portraitPath: './assets/portraits/klara_ironjaw.jpg',
    rigId: 'autobahn_interceptor',
    trickType: 'flare_mines',
    region: 'Europe',
  },
  {
    id: 'raja_bhairav',
    name: 'RAJA BHAIRAV',
    title: 'Monsoon Executioner',
    threatLine: 'The gale takes the weak. I take the rest.',
    portraitPath: './assets/portraits/raja_bhairav.jpg',
    rigId: 'kala_bhairav',
    trickType: 'smoke_ram',
    region: 'India',
  },
];

export const WARLORD_BY_ID: Readonly<Record<WarlordId, WarlordDef>> = {
  salt_king_boone: WARLORDS[0]!,
  slick_vance: WARLORDS[1]!,
  klara_ironjaw: WARLORDS[2]!,
  raja_bhairav: WARLORDS[3]!,
};

export const ROUTE_TO_WARLORD_ID: Readonly<Record<string, WarlordId>> = {
  usa_mojave_bloodway: 'salt_king_boone',
  usa_bonneville_rust: 'salt_king_boone',
  usa_hoover_dam: 'salt_king_boone',
  usa_red_mesa_gorge: 'salt_king_boone',
  usa_route66_boneyard: 'slick_vance',
  usa_detroit_foundry: 'slick_vance',
  usa_texas_scrapway: 'slick_vance',
  eu_ruhrbahn_zero: 'klara_ironjaw',
  eu_alpine_fracture: 'klara_ironjaw',
  in_thar_monsoon: 'raja_bhairav',
};

export function getWarlordById(id: WarlordId): WarlordDef {
  return WARLORD_BY_ID[id];
}

export function getWarlordForRoute(routeId: string): WarlordDef {
  const wid = ROUTE_TO_WARLORD_ID[routeId] ?? 'salt_king_boone';
  return WARLORD_BY_ID[wid];
}
