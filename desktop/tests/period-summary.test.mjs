// Fuseau fixé avant tout calcul de date : la fenêtre traverse le passage à l'heure d'hiver (1er novembre 2026).
process.env.TZ = 'America/Toronto';

import test from 'node:test';
import assert from 'node:assert/strict';
import { axisMax, harnessName, summaryDays } from '../src/period-summary.ts';

const window = {
  // Minuit à Toronto, comme la fenêtre que l'app demande : du 20 octobre au 19 novembre exclu.
  start_date: new Date(2026, 9, 20).toISOString(),
  end_date: new Date(2026, 10, 19).toISOString(),
};

test('le bilan compte 30 jours du calendrier de ce Mac, changement d’heure compris', () => {
  const days = summaryDays({ ...window, hours: [] });
  assert.equal(days.length, 30);
  assert.deepEqual(
    [days[0].day.getDate(), days[0].day.getMonth(), days.at(-1).day.getDate()],
    [20, 9, 18],
  );
  assert.ok(days.every((d) => d.day.getHours() === 0 && d.total === 0));
});

test('les heures UTC tombent dans le jour local, les heures hors fenêtre sont ignorées', () => {
  const days = summaryDays({
    ...window,
    hours: [
      // 2 novembre 3 h UTC = 1er novembre 22 h à Toronto (heure d'hiver).
      { time: '2026-11-02T03:00:00Z', world: 2, experience: 1, observation: 0 },
      { time: '2026-11-01T15:00:00Z', world: 0, experience: 0, observation: 4 },
      // 20 octobre 3 h UTC = 19 octobre 23 h : la veille de la fenêtre.
      { time: '2026-10-20T03:00:00Z', world: 9, experience: 0, observation: 0 },
      { time: '2026-11-19T05:00:00Z', world: 9, experience: 0, observation: 0 },
    ],
  });
  const first = days.find((d) => d.day.getMonth() === 10 && d.day.getDate() === 1);
  assert.deepEqual(
    {
      world: first.world,
      experience: first.experience,
      observation: first.observation,
      total: first.total,
    },
    { world: 2, experience: 1, observation: 4, total: 7 },
  );
  assert.equal(
    days.reduce((sum, d) => sum + d.total, 0),
    7,
  );
});

test('une fenêtre illisible ne donne aucun jour', () => {
  assert.deepEqual(summaryDays({ start_date: 'x', end_date: window.end_date, hours: [] }), []);
});

test('le haut de l’axe est rond et sa moitié entière', () => {
  assert.deepEqual(
    [0, 1, 2, 9, 63, 412, 1000, 4873].map(axisMax),
    [2, 2, 2, 10, 64, 420, 1000, 5000],
  );
});

test('les agents de code connus ont leur nom, les autres gardent leur id', () => {
  assert.equal(harnessName('claude-code'), 'Claude Code');
  assert.equal(harnessName('mon-agent'), 'mon-agent');
});
