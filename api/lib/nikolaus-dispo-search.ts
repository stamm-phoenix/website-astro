/**
 * The search of the Dispo (`nikolaus-dispo.ts`): a greedy first solution, local improvement by
 * moving, exchanging and swapping visits, and several seeded restarts with a few random shakes
 * each. Shared with the web frontend like the Dispo itself, so it stays free of Node/browser
 * specific APIs.
 */
import { allowedTeams } from './nikolaus-dispo-teams';
import { live, routeCost } from './nikolaus-dispo-route';
import type { TeamStart } from './nikolaus-dispo-route';
import type { DispoProblem } from './nikolaus-dispo';

const RESTARTS = 8;
const PERTURBATIONS = 15;
const RANDOM_SEED = 20261206;

/** Deterministic pseudo random numbers (mulberry32), so every run gives the same plan. */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cheapest position to insert a stop into a route, with the resulting route cost. */
export function bestInsertion(
  order: number[],
  index: number,
  problem: DispoProblem,
  start: TeamStart
): { position: number; cost: number } {
  let best = { position: 0, cost: Infinity };
  for (let position = 0; position <= order.length; position++) {
    const cost = routeCost(order, problem, start, -1, index, position);
    if (cost < best.cost) best = { position, cost };
  }
  return best;
}

/** Builds a first solution: visits in chronological order, each to the cheapest team. */
function construct(problem: DispoProblem, random: () => number, noise: number): number[][] {
  const { starts, isDone } = live(problem);
  const routes: number[][] = problem.teams.map(() => []);
  const order = problem.stops
    .map((stop, index) => ({ index, key: stop.slotStart + random() * noise }))
    .filter((entry) => !isDone[entry.index])
    .sort((a, b) => a.key - b.key)
    .map((entry) => entry.index);

  for (const index of order) {
    let best = { team: -1, position: 0, delta: Infinity };
    for (const team of allowedTeams(problem, index)) {
      const before = routeCost(routes[team], problem, starts[team]);
      const insertion = bestInsertion(routes[team], index, problem, starts[team]);
      // Noise lets restarts explore other distributions
      const delta = insertion.cost - before + random() * noise;
      if (delta < best.delta) best = { team, position: insertion.position, delta };
    }
    routes[best.team].splice(best.position, 0, index);
  }
  return routes;
}

/** Improves a solution by moving and swapping visits until nothing gets cheaper. */
function improve(routes: number[][], problem: DispoProblem): number[][] {
  const { starts } = live(problem);
  const costs = routes.map((order, t) => routeCost(order, problem, starts[t]));
  const EPSILON = 1e-9;
  let improved = true;

  while (improved) {
    improved = false;

    // Move one visit to another position (in the same or another team)
    for (let from = 0; from < routes.length && !improved; from++) {
      for (let i = 0; i < routes[from].length && !improved; i++) {
        const index = routes[from][i];
        const remaining = routes[from].filter((_, k) => k !== i);
        const remainingCost = routeCost(remaining, problem, starts[from]);
        for (const to of allowedTeams(problem, index)) {
          const base = to === from ? remaining : routes[to];
          const insertion = bestInsertion(base, index, problem, starts[to]);
          const newCost = to === from ? insertion.cost : remainingCost + insertion.cost;
          const oldCost = to === from ? costs[from] : costs[from] + costs[to];
          if (newCost < oldCost - EPSILON) {
            const inserted = [...base];
            inserted.splice(insertion.position, 0, index);
            if (to === from) {
              routes[from] = inserted;
              costs[from] = insertion.cost;
            } else {
              routes[from] = remaining;
              routes[to] = inserted;
              costs[from] = remainingCost;
              costs[to] = insertion.cost;
            }
            improved = true;
            break;
          }
        }
      }
    }
    if (improved) continue;

    // Exchange the rest of the evening between two teams, e.g. after an overlong visit
    for (let a = 0; a < routes.length && !improved; a++) {
      for (let b = a + 1; b < routes.length && !improved; b++) {
        for (let i = 0; i <= routes[a].length && !improved; i++) {
          for (let j = 0; j <= routes[b].length && !improved; j++) {
            const tailA = routes[a].slice(i);
            const tailB = routes[b].slice(j);
            if (tailA.length === 0 && tailB.length === 0) continue;
            if (tailA.some((index) => !allowedTeams(problem, index).includes(b))) continue;
            if (tailB.some((index) => !allowedTeams(problem, index).includes(a))) continue;
            const newA = [...routes[a].slice(0, i), ...tailB];
            const newB = [...routes[b].slice(0, j), ...tailA];
            const costA = routeCost(newA, problem, starts[a]);
            const costB = routeCost(newB, problem, starts[b]);
            if (costA + costB < costs[a] + costs[b] - EPSILON) {
              routes[a] = newA;
              routes[b] = newB;
              costs[a] = costA;
              costs[b] = costB;
              improved = true;
            }
          }
        }
      }
    }
    if (improved) continue;

    // Swap two visits of different teams (each keeps the other's position)
    for (let a = 0; a < routes.length && !improved; a++) {
      for (let b = a + 1; b < routes.length && !improved; b++) {
        for (let i = 0; i < routes[a].length && !improved; i++) {
          for (let j = 0; j < routes[b].length && !improved; j++) {
            const ia = routes[a][i];
            const ib = routes[b][j];
            if (!allowedTeams(problem, ia).includes(b)) continue;
            if (!allowedTeams(problem, ib).includes(a)) continue;
            const newA = [...routes[a]];
            const newB = [...routes[b]];
            newA[i] = ib;
            newB[j] = ia;
            const costA = routeCost(newA, problem, starts[a]);
            const costB = routeCost(newB, problem, starts[b]);
            if (costA + costB < costs[a] + costs[b] - EPSILON) {
              routes[a] = newA;
              routes[b] = newB;
              costs[a] = costA;
              costs[b] = costB;
              improved = true;
            }
          }
        }
      }
    }
  }
  return routes;
}

/** Moves a few random visits to random teams, to leave a local optimum. */
function perturb(routes: number[][], problem: DispoProblem, random: () => number): number[][] {
  const { starts } = live(problem);
  const next = routes.map((order) => [...order]);
  const moves = 2 + Math.floor(random() * 3);
  for (let m = 0; m < moves; m++) {
    const from = Math.floor(random() * next.length);
    if (next[from].length === 0) continue;
    const i = Math.floor(random() * next[from].length);
    const index = next[from][i];
    const teams = allowedTeams(problem, index);
    const to = teams[Math.floor(random() * teams.length)];
    next[from].splice(i, 1);
    next[to].splice(bestInsertion(next[to], index, problem, starts[to]).position, 0, index);
  }
  return next;
}

function totalCost(routes: number[][], problem: DispoProblem): number {
  const { starts } = live(problem);
  return routes.reduce((sum, order, t) => sum + routeCost(order, problem, starts[t]), 0);
}

/**
 * Searches the routes of the open stops of every team with as little driving and delay as
 * possible, spreading the work evenly over the teams where that costs little.
 */
export function searchRoutes(problem: DispoProblem): number[][] {
    const random = createRandom(RANDOM_SEED);
    let best: number[][] = problem.teams.map(() => []);
    let bestCost = Infinity;

    for (let run = 0; run < RESTARTS; run++) {
      // The first run is purely greedy; later runs start from more and more randomised solutions
      const noise = run === 0 ? 0 : 5 + run * 2;
      let current = improve(construct(problem, random, noise), problem);
      let currentCost = totalCost(current, problem);
      // Iterated local search: shake the solution a little and keep it if it got cheaper
      for (let step = 0; step < PERTURBATIONS; step++) {
        const candidate = improve(perturb(current, problem, random), problem);
        const candidateCost = totalCost(candidate, problem);
        if (candidateCost < currentCost) {
          current = candidate;
          currentCost = candidateCost;
        }
      }
      if (currentCost < bestCost) {
        best = current;
        bestCost = currentCost;
      }
    }
  return best;
}
