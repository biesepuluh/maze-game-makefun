// Lantern Deep — static configuration: campaign levels, palette and tuning constants.
// One file, one job: every number the other modules share lives here.

export const VIEW = { width: 1280, height: 720, hudHeight: 66 };
export const BOARD = { x: 22, y: 84, width: 862, height: 614 };
export const PANEL = { x: 902, y: 84, width: 356, height: 614 };

// Each depth has its own palette, so a screenshot of one level never
// looks like another: teal damp, bright moss, sunken blue, ember orange,
// and the violet Heart. `decor` picks the wall dressing render.js draws.
export const LEVELS = [
  {
    name: 'The Damp Entry', size: 15, loops: 20, flasks: 3, sentries: 0, chalk: 6, spikes: 2, portals: 0,
    parSeconds: 75, oilDrain: 0.42, hue: 174,
    theme: { floorHue: 178, floorSat: 46, wallHue: 186, wallSat: 24, accentHue: 160, decor: 'drip' },
  },
  {
    name: 'Moss Galleries', size: 19, loops: 30, flasks: 4, sentries: 1, chalk: 8, spikes: 4, portals: 1,
    parSeconds: 115, oilDrain: 0.5, hue: 132,
    theme: { floorHue: 134, floorSat: 52, wallHue: 116, wallSat: 30, accentHue: 92, decor: 'moss' },
  },
  {
    name: 'The Sunken Vault', size: 23, loops: 42, flasks: 5, sentries: 2, chalk: 9, spikes: 6, portals: 1,
    parSeconds: 160, oilDrain: 0.56, hue: 205,
    theme: { floorHue: 208, floorSat: 52, wallHue: 218, wallSat: 30, accentHue: 190, decor: 'drip' },
  },
  {
    name: 'Ember Descent', size: 27, loops: 56, flasks: 6, sentries: 3, chalk: 10, spikes: 8, portals: 1,
    parSeconds: 215, oilDrain: 0.62, hue: 24,
    theme: { floorHue: 16, floorSat: 58, wallHue: 26, wallSat: 42, accentHue: 38, decor: 'ember' },
  },
  {
    name: 'Heart of the Deep', size: 31, loops: 72, flasks: 7, sentries: 4, chalk: 12, spikes: 10, portals: 2,
    parSeconds: 285, oilDrain: 0.68, hue: 268,
    theme: { floorHue: 272, floorSat: 50, wallHue: 260, wallSat: 34, accentHue: 300, decor: 'crystal' },
  },
];

export const COLORS = {
  ink: '#e8f0e9',
  dimInk: '#9db3a8',
  gold: '#ffc857',
  brass: '#e0a83e',
  oil: '#ffb347',
  danger: '#ff5a4e',
  panel: 'rgba(10, 22, 24, 0.88)',
  panelEdge: 'rgba(255, 200, 87, 0.35)',
  exploredFloor: '#2e6b5e',
  chalk: '#fff6d8',
  trail: '#ffd97a',
  exitGlow: '#7dffb0',
};

export const TUNING = {
  playerCellsPerSecond: 6.2,
  sentryCellsPerSecond: 1.55,
  lanternRadiusCells: 5.3,
  darkRadiusCells: 1.8,
  revealRadiusCells: 3.6,
  flaskOilBonus: 38,
  // Route-changing tools: a flare trades oil for map knowledge, chalk
  // marks a corridor so a junction never has to be solved twice.
  flareOilCost: 12,
  flareRevealRadiusCells: 7.6,
  flareLightSeconds: 2.8,
  sentryWarningRadiusCells: 6.5,
  sentryOilSpill: 25,
  sentryTimePenaltySeconds: 8,
  // v3 systems: rune portals teleport between paired rings, spike traps
  // cycle up/down, and a rescued firefly widens the lantern's light.
  portalCooldownSeconds: 3,
  spikeOilLoss: 10,
  spikeTimePenaltySeconds: 3,
  spikeCycleSeconds: 4,
  spikeUpSeconds: 2.6,
  fireflyLightBonusCells: 1.3,
  // v4 systems: the Warden boss awakens when the key is taken and hunts
  // by A*; Shadow Dash bursts through danger; a Relic Shrine grants one
  // of three run-changing buffs.
  wardenCellsPerSecond: 2.55,
  wardenRepathSeconds: 0.7,
  wardenOilSpill: 30,
  wardenTimePenaltySeconds: 10,
  dashCells: 3,
  dashCooldownSeconds: 3.5,
  shrineLightBonusCells: 1.1,
  shrineSpeedMultiplier: 1.28,
  scoreBase: 12000,
};

export function levelConfig(index) {
  if (index < LEVELS.length) return LEVELS[index];
  // Endless keeps growing past the campaign, capped so cells stay readable.
  const extra = index - LEVELS.length + 1;
  const hue = (268 + extra * 37) % 360;
  return {
    name: 'Endless Deep ' + extra,
    size: Math.min(39, 31 + extra * 2),
    loops: 72 + extra * 10,
    flasks: 7 + extra,
    sentries: Math.min(7, 4 + extra),
    chalk: 12 + extra,
    spikes: Math.min(16, 10 + extra * 2),
    portals: 2,
    parSeconds: 285 + extra * 45,
    oilDrain: Math.min(0.85, 0.68 + extra * 0.03),
    hue,
    theme: {
      floorHue: hue, floorSat: 50, wallHue: (hue + 348) % 360, wallSat: 32,
      accentHue: (hue + 32) % 360, decor: extra % 2 ? 'crystal' : 'ember',
    },
  };
}
