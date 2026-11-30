'use client';

import * as React from 'react';
import { MapPin, Globe2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AVAILABILITY_LABEL, type Availability, type LeaderCard, type SpecialtyTag } from '@/lib/leaders/types';

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
}

export function LeaderAvatar({ leader, size = 56 }: { leader: Pick<LeaderCard, 'full_name' | 'photo_url'>; size?: number }) {
  return leader.photo_url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={leader.photo_url} alt={leader.full_name} width={size} height={size} loading="lazy" className="shrink-0 rounded-full object-cover ring-2 ring-border/60" style={{ width: size, height: size }} />
  ) : (
    <div className="flex shrink-0 items-center justify-center rounded-full bg-primary/15 font-display font-bold text-primary ring-2 ring-border/60" style={{ width: size, height: size, fontSize: size / 3 }}>
      {initials(leader.full_name)}
    </div>
  );
}

export function SpecialtyChip({ s }: { s: SpecialtyTag }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold text-foreground/90" style={{ borderColor: `${s.color}66`, backgroundColor: `${s.color}22` }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: s.color }} />
      {s.name}
    </span>
  );
}

const AV_STYLE: Record<Availability, string> = {
  available: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-500',
  one_left: 'border-amber-500/30 bg-amber-500/15 text-amber-500',
  full: 'border-rose-500/30 bg-rose-500/15 text-rose-500',
};

export function AvailabilityPill({ value }: { value: Availability }) {
  return <span className={cn('inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold', AV_STYLE[value])}>{AVAILABILITY_LABEL[value]}</span>;
}

export function LocationLine({ leader }: { leader: Pick<LeaderCard, 'city' | 'country' | 'location_status'> }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      {leader.location_status === 'egypt' ? <MapPin className="h-3 w-3" /> : <Globe2 className="h-3 w-3" />}
      {[leader.city, leader.country].filter(Boolean).join(', ')} · {leader.location_status === 'egypt' ? 'Egypt' : 'Abroad'}
    </span>
  );
}

export function occupationLine(l: LeaderCard): string {
  const work = [l.job_title, l.employer].filter(Boolean).join(' @ ');
  const study = [l.major, l.university].filter(Boolean).join(' · ');
  if (l.current_status === 'both') return [work, study].filter(Boolean).join(' / ') || 'Studying & working';
  if (l.current_status === 'working') return work || 'Working';
  if (l.current_status === 'studying') return study || 'Studying';
  return work || study || '—';
}

export type AttendanceType = 'full_camp' | 'weekender' | 'partial';
export const ATTENDANCE_LABEL: Record<AttendanceType, string> = { full_camp: 'Full camp', weekender: 'Weekender', partial: 'Partial' };
const ATT_STYLE: Record<AttendanceType, string> = {
  full_camp: 'border-teal-500/30 bg-teal-500/15 text-teal-500',
  weekender: 'border-violet-500/30 bg-violet-500/15 text-violet-400',
  partial: 'border-sky-500/30 bg-sky-500/15 text-sky-500',
};
const shortDate = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** "Weekender · 12 Jun – 14 Jun" pill; renders nothing for rows that predate attendance tracking. */
export function AttendanceBadge({ type, start, end }: { type?: string | null; start?: string | null; end?: string | null }) {
  if (!type || !(type in ATTENDANCE_LABEL)) return null;
  const t = type as AttendanceType;
  const dates = start && end ? (start === end ? shortDate(start) : `${shortDate(start)} – ${shortDate(end)}`) : '';
  return <span className={cn('inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold', ATT_STYLE[t])}>{ATTENDANCE_LABEL[t]}{dates ? ` · ${dates}` : ''}</span>;
}
