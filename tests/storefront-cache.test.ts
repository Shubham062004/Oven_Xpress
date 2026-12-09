import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CACHE_TAGS, isDummyBuildDatabase } from '../src/lib/customer/cache-tags';
import {
  buildRuntimeDatabaseUrl,
  isRetryableDbConnectionError,
} from '../src/lib/db/connection-utils';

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

  it('adds Neon-safe connect_timeout and pool_timeout defaults without overriding existing params', () => {
    const base = 'postgresql://user:pass@ep-test-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require';
    const enriched = buildRuntimeDatabaseUrl(base);
    assert.ok(enriched?.includes('sslmode=require'));
    assert.ok(enriched?.includes('connect_timeout=20'));
    assert.ok(enriched?.includes('pool_timeout=20'));

    const custom = `${base}&connect_timeout=45&pool_timeout=30`;
    assert.equal(buildRuntimeDatabaseUrl(custom), custom);
    assert.equal(buildRuntimeDatabaseUrl(undefined), undefined);
  });

  it('distinguishes retryable connection failures from non-connection Prisma errors', () => {
    assert.equal(
      isRetryableDbConnectionError({ name: 'PrismaClientInitializationError', message: 'connect failed' }),
      true
    );
    assert.equal(
      isRetryableDbConnectionError({ code: 'P1001', message: "Can't reach database server" }),
      true
    );
    assert.equal(
      isRetryableDbConnectionError({ code: 'P2002', message: 'Unique constraint failed' }),
      false
    );
  });
});
