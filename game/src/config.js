// Lantern Deep — static configuration: campaign levels, palette and tuning constants.
// One file, one job: every number the other modules share lives here.

export const VIEW = { width: 1280, height: 720, hudHeight: 66 };
export const BOARD = { x: 22, y: 84, width: 862, height: 614 };
export const PANEL = { x: 902, y: 84, width: 356, height: 614 };

export const LEVELS = [
  { name: 'The Damp Entry', size: 15, loops: 20, flasks: 3, sentries: 0, parSeconds: 75, oilDrain: 0.42, hue: 174 },
  { name: 'Moss Galleries', size: 19, loops: 30, flasks: 4, sentries: 1, parSeconds: 115, oilDrain: 0.5, hue: 142 },
  { name: 'The Sunken Vault', size: 23, loops: 42, flasks: 5, sentries: 2, parSeconds: 160, oilDrain: 0.56, hue: 205 },
  { name: 'Ember Descent', size: 27, loops: 56, flasks: 6, sentries: 3, parSeconds: 215, oilDrain: 0.62, hue: 24 },
  { name: 'Heart of the Deep', size: 31, loops: 72, flasks: 7, sentries: 4, parSeconds: 285, oilDrain: 0.68, hue: 268 },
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
  exploredFloor: '#274b4a',
  trail: '#ffd97a',
  exitGlow: '#7dffb0',
};

export const TUNING = {
  playerCellsPerSecond: 6.2,
  sentryCellsPerSecond: 1.55,
  lanternRadiusCells: 4.6,
  darkRadiusCells: 1.7,
  revealRadiusCells: 3.4,
  flaskOilBonus: 38,
  sentryOilSpill: 25,
  sentryTimePenaltySeconds: 8,
  scoreBase: 12000,
};

export function levelConfig(index) {
  if (index < LEVELS.length) return LEVELS[index];
  // Endless keeps growing past the campaign, capped so cells stay readable.
  const extra = index - LEVELS.length + 1;
  return {
    name: 'Endless Deep ' + extra,
    size: Math.min(39, 31 + extra * 2),
    loops: 72 + extra * 10,
    flasks: 7 + extra,
    sentries: Math.min(7, 4 + extra),
    parSeconds: 285 + extra * 45,
    oilDrain: Math.min(0.85, 0.68 + extra * 0.03),
    hue: (268 + extra * 37) % 360,
  };
}
