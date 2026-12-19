export function formatDateLong(dateStr: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3) return dateStr;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return d.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatDateShort(dateStr: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3) return dateStr;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatTimestamp(ts: string | null | undefined): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function statusLabel(status: string): string {
  switch (status) {
    case 'full_time':
      return 'Full Time';
    case 'live':
      return 'Live';
    case 'scheduled':
      return 'Scheduled';
    case 'postponed':
      return 'Postponed';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status;
  }
}

export function categoryLabel(category: string): string {
  switch (category) {
    case 'tournament_news':
      return 'Tournament News';
    case 'fixture_announcements':
      return 'Fixture Update';
    case 'registration_updates':
      return 'Registration';
    case 'match_reports':
      return 'Match Report';
    case 'disciplinary_announcements':
      return 'Disciplinary';
    case 'awards':
      return 'Awards';
    case 'transfers':
      return 'Transfers';
    default:
      return 'Announcement';
  }
}

export function formatLabel(format: string): string {
  switch (format) {
    case 'round_robin_double':
      return 'Double Round-Robin';
    case 'round_robin_single':
      return 'Single Round-Robin';
    case 'group_knockout':
      return 'Group Stage & Knockout';
    default:
      return format;
  }
}
