export const TUTOR_PROFILES = [
  { id: 'bulan', name: 'Bulan' },
  { id: 'haliya', name: 'Haliya' },
];

export function getTutorProfile(id) {
  return TUTOR_PROFILES.find(profile => profile.id === id) ?? TUTOR_PROFILES[0];
}
