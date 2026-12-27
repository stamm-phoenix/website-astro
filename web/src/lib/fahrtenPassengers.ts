import type { Auto, FahrtPerson } from './fahrtenPlan';

interface Family {
  remaining: number;
  byTier: Map<number, Passenger[]>;
}

interface Passenger {
  person: FahrtPerson;
  order: number;
  tier: number;
  family: Family | undefined;
  seated: boolean;
}

function addToTier(byTier: Map<number, Passenger[]>, passenger: Passenger): void {
  const group = byTier.get(passenger.tier);
  if (group) group.push(passenger);
  else byTier.set(passenger.tier, [passenger]);
}

/** Queues are built in reverse input order. Each ineligible entry is discarded once. */
function firstEligible(queue: Passenger[], needsSibling = false): Passenger | undefined {
  while (queue.length > 0) {
    const passenger = queue[queue.length - 1];
    if (!passenger.seated && (!needsSibling || (passenger.family?.remaining ?? 0) > 1)) {
      return passenger;
    }
    queue.pop();
  }
  return undefined;
}

export function fillPassengerSeats(
  autos: Auto[],
  remaining: FahrtPerson[],
  tierOf: (person: FahrtPerson) => number,
  familyOf: (person: FahrtPerson) => string
): FahrtPerson[] {
  const families = new Map<string, Family>();
  const byTier = new Map<number, Passenger[]>();
  const withSiblingsByTier = new Map<number, Passenger[]>();
  const passengers = remaining.map((person, order): Passenger => {
    const name = familyOf(person);
    let family = families.get(name);
    if (name && !family) {
      family = { remaining: 0, byTier: new Map() };
      families.set(name, family);
    }
    if (family) family.remaining++;
    return { person, order, tier: tierOf(person), family, seated: false };
  });
  for (let index = passengers.length - 1; index >= 0; index--) {
    const passenger = passengers[index];
    addToTier(byTier, passenger);
    if (!passenger.family) continue;
    addToTier(passenger.family.byTier, passenger);
    if (passenger.family.remaining > 1) addToTier(withSiblingsByTier, passenger);
  }

  let unseated = passengers.length;
  for (const auto of autos) {
    if (unseated === 0) break;
    if (auto.mitfahrende.length >= auto.plaetze - 1) continue;
    const inCarFamilies = new Set<Family>();
    const tierCounts = new Map<number, number>();
    const driverTier = tierOf(auto.fahrer);
    const driverFamily = families.get(familyOf(auto.fahrer));
    if (driverFamily) inCarFamilies.add(driverFamily);

    const addCompany = (tier: number, family: Family | undefined): void => {
      tierCounts.set(tier, (tierCounts.get(tier) ?? 0) + 1);
      if (family && family.remaining > 0) inCarFamilies.add(family);
    };
    for (const person of auto.mitfahrende) {
      addCompany(tierOf(person), families.get(familyOf(person)));
    }

    while (unseated > 0 && auto.mitfahrende.length < auto.plaetze - 1) {
      let dominantTier: number | undefined;
      let dominantCount = 0;
      // Map order breaks ties in favor of the tier seated earliest.
      for (const [tier, count] of tierCounts) {
        if (count > dominantCount) {
          dominantTier = tier;
          dominantCount = count;
        }
      }

      // A queue head can only be outranked by a head with an extra bonus.
      const candidates: Passenger[] = [];
      const addCandidate = (queue: Passenger[], needsSibling = false): void => {
        const candidate = firstEligible(queue, needsSibling);
        if (candidate) candidates.push(candidate);
      };
      for (const queue of byTier.values()) addCandidate(queue);
      for (const queue of withSiblingsByTier.values()) addCandidate(queue, true);
      for (const family of inCarFamilies) {
        for (const queue of family.byTier.values()) addCandidate(queue);
      }

      let passenger: Passenger | undefined;
      let bestScore = Number.NEGATIVE_INFINITY;
      const siblingBonus = auto.mitfahrende.length === 0 ? 18 : 10;
      for (const candidate of candidates) {
        const { tier, family } = candidate;
        let score = tier === driverTier ? 50 : -12;
        if (tier === dominantTier) score += tier === driverTier ? 12 : 4;
        if (family && inCarFamilies.has(family)) score += 100;
        if (family && family.remaining > 1) score += siblingBonus;
        if (
          !passenger ||
          score > bestScore ||
          (score === bestScore && candidate.order < passenger.order)
        ) {
          passenger = candidate;
          bestScore = score;
        }
      }
      if (!passenger) break;
      passenger.seated = true;
      if (passenger.family && --passenger.family.remaining === 0) {
        inCarFamilies.delete(passenger.family);
      }
      auto.mitfahrende.push(passenger.person);
      addCompany(passenger.tier, passenger.family);
      unseated--;
    }
  }

  return passengers.filter((passenger) => !passenger.seated).map((passenger) => passenger.person);
}
