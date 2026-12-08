import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CACHE_TAGS, isDummyBuildDatabase } from '../src/lib/customer/cache-tags';

describe('Storefront cache tags & build DB helper', () => {
  it('generates canonical lowercase branch menu tags', () => {
    assert.equal(CACHE_TAGS.branches, 'branches');
    assert.equal(CACHE_TAGS.menus, 'menus');
    assert.equal(CACHE_TAGS.homeHighlights, 'home-highlights');
    assert.equal(CACHE_TAGS.homeOffers, 'home-offers');
    assert.equal(CACHE_TAGS.settings, 'settings');
    assert.equal(CACHE_TAGS.branchMenu('FS-LPU'), 'menu:fs-lpu');
    assert.equal(CACHE_TAGS.branchMenu('  fs-lpu  '), 'menu:fs-lpu');
    assert.equal(CACHE_TAGS.branchSettings('b123'), 'settings:b123');
  });

  it('only activates isDummyBuildDatabase during phase-production-build with dummy URL', () => {
    const prevPhase = process.env.NEXT_PHASE;
    const prevUrl = process.env.DATABASE_URL;

    try {
      process.env.NEXT_PHASE = 'phase-production-build';
      process.env.DATABASE_URL = 'postgresql://dummy:dummy@localhost:5432/dummy';
      assert.equal(isDummyBuildDatabase(), true);

      process.env.DATABASE_URL = 'postgresql://user:pass@ep-real.neon.tech/neondb';
      assert.equal(isDummyBuildDatabase(), false);

      process.env.NEXT_PHASE = '';
      process.env.DATABASE_URL = 'postgresql://dummy:dummy@localhost:5432/dummy';
      assert.equal(isDummyBuildDatabase(), false);
    } finally {
      process.env.NEXT_PHASE = prevPhase;
      process.env.DATABASE_URL = prevUrl;
    }
  });
});
