import { difficultyOf } from './levels.js';

export const ACHIEVEMENTS = [
  { id: 'first-win', icon: '💧', name: 'First Pour', desc: 'Win your first level', test: (p) => p.stats.won >= 1 },
  { id: 'wins-10', icon: '🌊', name: 'Getting Warm', desc: 'Win 10 levels', test: (p) => p.stats.won >= 10 },
  { id: 'wins-100', icon: '🏆', name: 'Liquid Legend', desc: 'Win 100 levels', test: (p) => p.stats.won >= 100 },
  { id: 'wins-500', icon: '👑', name: 'Grand Alchemist', desc: 'Win 500 levels', test: (p) => p.stats.won >= 500 },
  {
    id: 'expert-win',
    icon: '🔮',
    name: 'Expert Mind',
    desc: 'Win an Expert level',
    test: (p) => Object.keys(p.completed).some((n) => difficultyOf(Number(n)).id === 'expert'),
  },
  { id: 'perfect', icon: '🎯', name: 'Flawless', desc: 'Win a level in par moves or fewer', test: (p) => p.stats.perfect >= 1 },
  { id: 'no-undo', icon: '🧭', name: 'No Take-Backs', desc: 'Win a level without using Undo', test: (p) => p.stats.cleanWins >= 1 },
  { id: 'hint-free-10', icon: '🧠', name: 'Clear Vision', desc: 'Win 10 levels without hints', test: (p) => p.stats.hintFreeWins >= 10 },
  { id: 'quick-current', icon: '⚡', name: 'Quick Current', desc: 'Win a level in under 60 seconds', test: (p) => p.stats.fastWins >= 1 },
  { id: 'daily-1', icon: '📅', name: 'Daily Habit', desc: 'Complete a daily challenge', test: (p) => p.stats.dailiesDone >= 1 },
  { id: 'streak-7', icon: '🔥', name: 'Week of Water', desc: 'Complete dailies 7 days in a row', test: (p) => p.stats.bestStreak >= 7 },
  { id: 'level-100', icon: '🚩', name: 'Century', desc: 'Reach level 100', test: (p) => p.highest >= 101 },
  { id: 'level-1000', icon: '🌠', name: 'Thousand Pours', desc: 'Reach level 1000', test: (p) => p.highest >= 1001 },
];
