export const CACHE_TAGS = {
  branches: 'branches',
  menus: 'menus',
  branchMenu: (slug: string) => `menu:${slug.trim().toLowerCase()}`,
  homeHighlights: 'home-highlights',
  homeOffers: 'home-offers',
  settings: 'settings',
  branchSettings: (branchId: string) => `settings:${branchId}`,
} as const;

export function isDummyBuildDatabase(): boolean {
  const url = process.env.DATABASE_URL || '';
  return (
    process.env.NEXT_PHASE === 'phase-production-build' &&
    url.includes('@localhost:5432/dummy')
  );
}
