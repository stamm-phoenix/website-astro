import { minutesToTime } from './nikolausDispo';
import { legSummary } from './nikolausDispoMap';
import type { DispoMapLeg, DispoMapStop, DispoMapTeam } from './nikolausDispoMap';
import { slotLabel } from './nikolausMaps';

/** From so many minutes after the start of the booked slot a visit is worth a note. */
export const NOTABLE_LATE_IN_SLOT = 10;

function line(text: string, className = ''): HTMLElement {
  const element = document.createElement('div');
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

/** The tooltip of a visit on the Dispo map. */
export function stopTooltip(stop: DispoMapStop): HTMLElement {
  const { booking } = stop;
  const element = document.createElement('div');
  element.className = 'dispo-tip';
  element.append(
    line(`Team ${stop.team} · ${stop.number}. Besuch`, 'dispo-tip-muted'),
    line(`${minutesToTime(stop.start)} Familie ${booking.familyName}`, 'dispo-tip-title'),
    line(`${booking.street}, ${booking.postalCode} ${booking.city}`),
    line(
      `Gebucht ${slotLabel(booking.slotKey)} · ${booking.childrenCount} ${
        booking.childrenCount === 1 ? 'Kind' : 'Kinder'
      } · ca. ${stop.end - stop.start} Min${booking.withKrampus ? ' · mit Krampus' : ''}`
    )
  );
  for (const conflict of stop.conflicts) {
    element.append(
      line(
        `⚠ ${conflict.name} – nicht zu Familien mit „${conflict.tags.join('“, „')}“`,
        'dispo-tip-danger'
      )
    );
  }
  if (stop.lateAfterSlot > 0) {
    element.append(
      line(
        `⚠ ${Math.round(stop.lateAfterSlot)} Min nach Ende des gebuchten Termins`,
        'dispo-tip-danger'
      )
    );
  } else if (stop.lateInSlot >= NOTABLE_LATE_IN_SLOT) {
    element.append(line(`${Math.round(stop.lateInSlot)} Min nach Beginn des gebuchten Termins`));
  }
  if (booking.location?.approximate) element.append(line('Nur der Ort wurde gefunden'));
  if (stop.fixed) element.append(line('Team festgehalten'));
  if (stop.visited) element.append(line('✓ Besucht'));
  return element;
}

/** The tooltip of a drive between two visits. */
export function legTooltip(team: DispoMapTeam, leg: DispoMapLeg): HTMLElement {
  const tip = document.createElement('div');
  tip.className = 'dispo-tip';
  tip.append(
    line(`Team ${team.name} · Fahrt`, 'dispo-tip-muted'),
    line(`${leg.from} → ${leg.to}`, 'dispo-tip-title'),
    line(legSummary(leg, team.kmAlongRoads))
  );
  return tip;
}

/** The marker of a visit: a small numbered dot inside a target of at least 44px. */
export function markerElements(
  stop: DispoMapStop,
  color: string
): { target: HTMLElement; icon: HTMLElement } {
  const target = document.createElement('span');
  target.className = 'dispo-marker-target';
  const icon = document.createElement('span');
  target.append(icon);
  icon.className = 'dispo-marker';
  if (stop.lateAfterSlot > 0 || stop.conflicts.length > 0) icon.classList.add('is-late');
  if (stop.visited) icon.classList.add('is-visited');
  icon.style.background = color;
  icon.textContent = String(stop.number);
  return { target, icon };
}

/** Visits and the course of the drives, which may leave the area of the visits. */
export function routePoints(team: DispoMapTeam): [number, number][] {
  return [...team.stops.map((stop) => stop.position), ...team.legs.flatMap((leg) => leg.points)];
}
