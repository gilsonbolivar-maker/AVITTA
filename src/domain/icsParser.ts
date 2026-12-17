import type { RecurrenceType } from '../types/avitta';
import { addDaysToKey, toLocalDateKey } from './scheduleEngine';

export interface ParsedIcsEvent {
  uid: string;
  summary: string;
  description?: string;
  startDate: string; // YYYY-MM-DD (local)
  time: string; // HH:mm (24h local)
  durationMinutes: number;
  recurrenceType: RecurrenceType;
  weekdays: number[];
  endDate?: string; // YYYY-MM-DD if UNTIL present
  exdates: string[]; // YYYY-MM-DD excluded occurrences
  tzInfo?: string;
}

export interface IncompatibleIcsItem {
  summary: string;
  reason: string;
}

export interface IcsParseResult {
  events: ParsedIcsEvent[];
  incompatible: IncompatibleIcsItem[];
}

const ICS_DAY_MAP: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

function unescapeIcsText(val: string): string {
  return val
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function unfoldIcsLines(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  const unfolded: string[] = [];
  for (const line of lines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
  }
  return unfolded;
}

function convertZoneWallTimeToLocal(
  y: number,
  m: number,
  d: number,
  hh: number,
  mm: number,
  tzid: string
): Date | null {
  try {
    // Approximate offset by formatting UTC timestamp in target IANA TZID
    const utcGuess = Date.UTC(y, m - 1, d, hh, mm, 0);
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tzid,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(
      fmt.formatToParts(new Date(utcGuess)).map((p) => [p.type, p.value])
    );
    const zYear = Number(parts.year);
    const zMonth = Number(parts.month);
    const zDay = Number(parts.day);
    const zHour = Number(parts.hour === '24' ? '0' : parts.hour);
    const zMin = Number(parts.minute);
    const zAsUtc = Date.UTC(zYear, zMonth - 1, zDay, zHour, zMin, 0);
    const diff = utcGuess - zAsUtc;
    return new Date(utcGuess + diff);
  } catch {
    return null;
  }
}

function parseIcsDateTime(
  rawProp: string
): { dateKey: string; timeStr: string; timestampMs: number; tzNote?: string } | null {
  const colonIdx = rawProp.indexOf(':');
  if (colonIdx === -1) return null;
  const header = rawProp.slice(0, colonIdx).toUpperCase();
  const value = rawProp.slice(colonIdx + 1).trim();

  // VALUE=DATE or YYYYMMDD
  const dateOnlyMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (dateOnlyMatch) {
    const y = Number(dateOnlyMatch[1]);
    const m = Number(dateOnlyMatch[2]);
    const d = Number(dateOnlyMatch[3]);
    const local = new Date(y, m - 1, d, 9, 0, 0, 0);
    return {
      dateKey: `${dateOnlyMatch[1]}-${dateOnlyMatch[2]}-${dateOnlyMatch[3]}`,
      timeStr: '09:00',
      timestampMs: local.getTime(),
      tzNote: 'Dia inteiro (09:00 local)',
    };
  }

  const dtMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(value);
  if (!dtMatch) return null;
  const y = Number(dtMatch[1]);
  const m = Number(dtMatch[2]);
  const d = Number(dtMatch[3]);
  const hh = Number(dtMatch[4]);
  const mm = Number(dtMatch[5]);
  const isUtc = Boolean(dtMatch[7]);

  if (isUtc) {
    const dt = new Date(Date.UTC(y, m - 1, d, hh, mm, 0));
    return {
      dateKey: toLocalDateKey(dt),
      timeStr: `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`,
      timestampMs: dt.getTime(),
      tzNote: 'UTC convertido ao fuso local',
    };
  }

  const tzMatch = /TZID=([^;:]+)/i.exec(header);
  if (tzMatch) {
    const tzid = tzMatch[1];
    const converted = convertZoneWallTimeToLocal(y, m, d, hh, mm, tzid);
    if (converted) {
      return {
        dateKey: toLocalDateKey(converted),
        timeStr: `${String(converted.getHours()).padStart(2, '0')}:${String(converted.getMinutes()).padStart(2, '0')}`,
        timestampMs: converted.getTime(),
        tzNote: `Fuso ${tzid}`,
      };
    }
  }

  const local = new Date(y, m - 1, d, hh, mm, 0, 0);
  return {
    dateKey: toLocalDateKey(local),
    timeStr: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
    timestampMs: local.getTime(),
  };
}

function parseIsoDurationMinutes(val: string): number | null {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/i.exec(val.trim());
  if (!m) return null;
  const days = Number(m[1] || 0);
  const hours = Number(m[2] || 0);
  const mins = Number(m[3] || 0);
  const total = days * 1440 + hours * 60 + mins;
  return total > 0 ? Math.min(720, total) : null;
}

export function parseIcsCalendar(rawContent: string): IcsParseResult {
  const lines = unfoldIcsLines(rawContent);
  const events: ParsedIcsEvent[] = [];
  const incompatible: IncompatibleIcsItem[] = [];

  let inEvent = false;
  let props: string[] = [];

  const flushEvent = () => {
    let uid = '';
    let summary = '';
    let description = '';
    let dtStartLine = '';
    let dtEndLine = '';
    let durationLine = '';
    let rruleLine = '';
    const exdateLines: string[] = [];

    for (const line of props) {
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;
      const keyPart = line.slice(0, colonIdx).split(';')[0].toUpperCase();
      const val = line.slice(colonIdx + 1);

      if (keyPart === 'UID') uid = val.trim();
      else if (keyPart === 'SUMMARY') summary = unescapeIcsText(val);
      else if (keyPart === 'DESCRIPTION') description = unescapeIcsText(val);
      else if (keyPart === 'DTSTART') dtStartLine = line;
      else if (keyPart === 'DTEND') dtEndLine = line;
      else if (keyPart === 'DURATION') durationLine = val.trim();
      else if (keyPart === 'RRULE') rruleLine = val.trim();
      else if (keyPart === 'EXDATE') exdateLines.push(line);
    }

    const label = summary || '(Sem título)';
    if (!dtStartLine) {
      incompatible.push({ summary: label, reason: 'Evento sem data/hora inicial (DTSTART).' });
      return;
    }

    const startParsed = parseIcsDateTime(dtStartLine);
    if (!startParsed) {
      incompatible.push({ summary: label, reason: 'Formato de data/hora inicial não suportado.' });
      return;
    }

    let durationMinutes = 30;
    if (dtEndLine) {
      const endParsed = parseIcsDateTime(dtEndLine);
      if (endParsed && endParsed.timestampMs > startParsed.timestampMs) {
        const diffMin = Math.round((endParsed.timestampMs - startParsed.timestampMs) / 60_000);
        durationMinutes = Math.max(1, Math.min(720, diffMin));
      }
    } else if (durationLine) {
      const parsedDur = parseIsoDurationMinutes(durationLine);
      if (parsedDur) durationMinutes = parsedDur;
    }

    let recurrenceType: RecurrenceType = 'once';
    let weekdays: number[] = [];
    let endDate: string | undefined;

    if (rruleLine) {
      const parts = Object.fromEntries(
        rruleLine.split(';').map((seg) => {
          const [k, v] = seg.split('=');
          return [(k || '').toUpperCase(), (v || '').toUpperCase()];
        })
      );
      const freq = parts.FREQ;
      const interval = parts.INTERVAL ? Number(parts.INTERVAL) : 1;

      if (interval > 1) {
        incompatible.push({
          summary: label,
          reason: `Recorrência com intervalo (${interval}) não é suportada automaticamente.`,
        });
        return;
      }

      if (freq === 'DAILY') {
        recurrenceType = 'daily';
        weekdays = [0, 1, 2, 3, 4, 5, 6];
      } else if (freq === 'WEEKLY') {
        recurrenceType = 'weekly';
        if (parts.BYDAY) {
          const parsedDays = parts.BYDAY.split(',')
            .map((token) => ICS_DAY_MAP[token.slice(-2)])
            .filter((n) => n !== undefined);
          weekdays = Array.from(new Set(parsedDays)).sort((a, b) => a - b);
        } else {
          const [y, m, d] = startParsed.dateKey.split('-').map(Number);
          weekdays = [new Date(y, m - 1, d).getDay()];
        }
      } else {
        incompatible.push({
          summary: label,
          reason: `Frequência de repetição (${freq || 'desconhecida'}) não suportada — importe manualmente se necessário.`,
        });
        return;
      }

      if (parts.UNTIL) {
        const untilParsed = parseIcsDateTime(`DTSTART:${parts.UNTIL}`);
        if (untilParsed) {
          endDate = untilParsed.dateKey;
        }
      } else if (parts.COUNT) {
        const count = Math.max(1, Number(parts.COUNT));
        if (recurrenceType === 'daily') {
          endDate = addDaysToKey(startParsed.dateKey, count - 1);
        } else if (recurrenceType === 'weekly' && weekdays.length > 0) {
          // Approximate endDate covering `count` matching occurrences
          let cursor = startParsed.dateKey;
          let hits = 0;
          for (let i = 0; i < 400; i++) {
            const [y, m, d] = cursor.split('-').map(Number);
            if (weekdays.includes(new Date(y, m - 1, d).getDay())) {
              hits++;
              if (hits >= count) {
                endDate = cursor;
                break;
              }
            }
            cursor = addDaysToKey(cursor, 1);
          }
        }
      }
    }

    const exdates: string[] = [];
    for (const exLine of exdateLines) {
      const cIdx = exLine.indexOf(':');
      if (cIdx === -1) continue;
      const head = exLine.slice(0, cIdx);
      const rawVals = exLine.slice(cIdx + 1).split(',');
      for (const rv of rawVals) {
        const p = parseIcsDateTime(`${head}:${rv.trim()}`);
        if (p) exdates.push(p.dateKey);
      }
    }

    const effectiveUid =
      uid || `${summary.toLowerCase()}_${startParsed.dateKey}_${startParsed.timeStr}`;

    events.push({
      uid: effectiveUid,
      summary: label,
      description: description || undefined,
      startDate: startParsed.dateKey,
      time: startParsed.timeStr,
      durationMinutes,
      recurrenceType,
      weekdays,
      endDate,
      exdates: Array.from(new Set(exdates)),
      tzInfo: startParsed.tzNote,
    });
  };

  for (const line of lines) {
    const upper = line.trim().toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      inEvent = true;
      props = [];
    } else if (upper === 'END:VEVENT') {
      if (inEvent) {
        flushEvent();
      }
      inEvent = false;
      props = [];
    } else if (inEvent) {
      props.push(line);
    }
  }

  return { events, incompatible };
}
