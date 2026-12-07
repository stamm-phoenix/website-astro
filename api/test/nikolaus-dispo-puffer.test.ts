import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateDispo, solveDispo } from '../lib/nikolaus-dispo';
import type { DispoProblem } from '../lib/nikolaus-dispo';

/**
 * Team A is near visit 2, which follows right after visit 1 with no slack at all; team B is a
 * few minutes further away but has time to spare.
 */
function tight(): DispoProblem {
  return {
    stops: [
      { id: '1', slotStart: 1020, slotEnd: 1050, duration: 25 },
      { id: '2', slotStart: 1050, slotEnd: 1080, duration: 15 },
      { id: '3', slotStart: 1020, slotEnd: 1050, duration: 15 },
    ],
    teams: ['A', 'B'],
    travel: [
      [0, 5, 7, 5],
      [5, 0, 5, 9],
      [7, 5, 0, 8],
      [5, 9, 8, 0],
    ],
    fixed: { '1': 'A', '3': 'B' },
  };
}

test('a visit right after another one costs the missing slack', () => {
  const problem = tight();
  // A arrives exactly at 17:30, B ten minutes early
  const withA = evaluateDispo(problem, { A: ['1', '2'], B: ['3'] });
  const withB = evaluateDispo(problem, { A: ['1'], B: ['3', '2'] });
  assert.equal(withA.routes[0].stops[1].arrival, 1050);
  assert.equal(withB.routes[1].stops[1].arrival, 1043);
  // A drives 5 + 5 + 7 = 17 and misses all 5 minutes of slack; B drives 5 + 8 + 7 = 20 and has 7
  // Fair share: 55 minutes of visits and 15 to reach them, split over two teams, plus 5 back
  const work = (minutes: number): number => 0.005 * Math.max(0, minutes - (70 / 2 + 5)) ** 2;
  assert.equal(withA.routes[0].cost, 17 + 5 + work(17 + 40));
  assert.equal(withB.routes[1].cost, 20 + work(20 + 30));
});

test('the team with slack gets the visit, even with a little more driving', () => {
  const result = solveDispo(tight());
  assert.deepEqual(result, { A: ['1'], B: ['3', '2'] });
});

test('the first visit of a team needs no slack: the team leaves the base in time', () => {
  const problem: DispoProblem = {
    stops: [{ id: '1', slotStart: 1020, slotEnd: 1050, duration: 15 }],
    teams: ['A'],
    travel: [
      [0, 10],
      [10, 0],
    ],
  };
  const route = evaluateDispo(problem, { A: ['1'] }).routes[0];
  assert.equal(route.cost, 20 + 0.005 * Math.max(0, 35 - (25 + 10)) ** 2);
});

test('three minutes of slack cost the two that are missing', () => {
  const problem: DispoProblem = {
    stops: [
      { id: '1', slotStart: 1020, slotEnd: 1050, duration: 20 },
      { id: '2', slotStart: 1050, slotEnd: 1080, duration: 10 },
    ],
    teams: ['A'],
    travel: [
      [0, 5, 5],
      [5, 0, 7],
      [5, 7, 0],
    ],
  };
  const route = evaluateDispo(problem, { A: ['1', '2'] }).routes[0];
  // Visit 1 ends at 17:20, the drive takes 7 minutes: arrival 17:27, three minutes early
  assert.equal(route.stops[1].arrival, 1047);
  // Fair share: 30 minutes of visits and 10 to reach them, plus 5 back = 45; work 17 + 30
  assert.equal(route.cost, 17 + 2 + 0.005 * (47 - 45) ** 2);
});

test('after a checked-off visit the next one needs slack too', () => {
  const problem: DispoProblem = {
    stops: [
      { id: '1', slotStart: 1020, slotEnd: 1050, duration: 20 },
      { id: '2', slotStart: 1050, slotEnd: 1080, duration: 10 },
    ],
    teams: ['A'],
    travel: [
      [0, 5, 5],
      [5, 0, 7],
      [5, 7, 0],
    ],
    // The team left visit 1 at 17:25: with the 7-minute drive it arrives at 17:32
    done: { '1': { team: 'A', leftAt: 1045 } },
  };
  const plan = evaluateDispo(problem, { A: ['1', '2'] });
  const stop = plan.routes[0].stops[1];
  assert.equal(stop.arrival, 1052);
  assert.equal(stop.lateInSlot, 2);
  // Late, so all 5 minutes of slack are missing; the checked-off visit itself costs nothing more.
  // Fair share 45 as above, work 5 + 20 + 7 + 10 + 5 = 47
  assert.equal(plan.cost, 7 + 5 + 2 * 3 + 5 + 0.005 * (47 - 45) ** 2);
  assert.equal(solveDispo(problem).A.join(), '1,2');
});
