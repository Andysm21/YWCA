export type LeaderGender = 'female' | 'male';
export type LeaderLocation = 'egypt' | 'abroad';
export type LeaderOccupation = 'studying' | 'working' | 'both';
export type LeaderProfileStatus = 'active' | 'inactive' | 'archived';
export type Availability = 'available' | 'one_left' | 'full';

export type SpecialtyTag = { id: string; name: string; color: string };

export type LeaderCard = {
  id: string;
  leader_number: string;
  full_name: string;
  photo_url: string | null;
  age: number;
  gender: LeaderGender;
  phone: string;
  date_of_birth: string;
  city: string | null;
  country: string;
  location_status: LeaderLocation;
  current_status: LeaderOccupation | null;
  university: string | null;
  faculty: string | null;
  major: string | null;
  employer: string | null;
  job_title: string | null;
  additional_details: string | null;
  profile_status: LeaderProfileStatus;
  specialties: SpecialtyTag[];
  total_camps: number;
  total_seasons: number;
  last_assigned_at: string | null;
  camp_types: string[];
  season_ids: string[];
  season_count: number; // active assignments in the selected season (0..2+)
  availability: Availability;
  created_at: string;
};

export type LeaderSummary = {
  totalActive: number;
  availableForSeason: number;
  oneAssignment: number;
  fullyBooked: number;
  inactive: number;
};

export type SeasonOption = { id: string; label: string; status: string };

export function availabilityFor(count: number): Availability {
  return count <= 0 ? 'available' : count === 1 ? 'one_left' : 'full';
}

export const AVAILABILITY_LABEL: Record<Availability, string> = {
  available: 'Available · 0/2',
  one_left: 'One slot left · 1/2',
  full: 'Fully booked · 2/2',
};

export function ageFromDob(dob: string, now = new Date()): number {
  const d = new Date(dob);
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  const m = now.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < d.getUTCDate())) age -= 1;
  return age;
}

/** Same rules as the SQL normalize_phone(): digits only, 00 prefix dropped, Egyptian 01x -> 201x. */
export function normalizePhone(p: string): string {
  const d = (p ?? '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('0') && d.length === 11) return '2' + d;
  return d;
}
