import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  TEST_MENU_ITEM_PREFIX,
  filterPublicCustomerMenuItems,
  isHiddenTestMenuItem,
} from '../src/lib/customer/menu-utils';

describe('Task 0.1 — Customer menu visibility and test-item filter regression', () => {
  it('never excludes dishes containing "ca" / "CA" such as Focaccia or Lava Cake', () => {
    const seededDishes = [
      { id: '1', name: 'Artisan Sourdough & Herb Focaccia Loaf' },
      { id: '2', name: 'Hot Chocolate Lava Cake' },
      { id: '3', name: 'Caramel Cold Coffee' },
      { id: '4', name: 'CASHEW Paneer Melt' },
      { id: '5', name: 'Americano Iced' },
    ];

    const visible = filterPublicCustomerMenuItems(seededDishes);
    assert.equal(visible.length, seededDishes.length);
    assert.deepEqual(
      visible.map((d) => d.name),
      seededDishes.map((d) => d.name)
    );
  });

  it('hides only items with isTest=true or the explicit "[Test]" prefix', () => {
    const mixedItems = [
      { id: '1', name: 'Hot Chocolate Lava Cake', isTest: false },
      { id: '2', name: 'Artisan Sourdough & Herb Focaccia Loaf' },
      { id: '3', name: `${TEST_MENU_ITEM_PREFIX} Automated Fixture Pizza` },
      { id: '4', name: '  [test] lowercase fixture burger  ' },
      { id: '5', name: 'Explicit Flagged Item', isTest: true },
      { id: '6', name: 'Chef Taste Test Special' },
    ];

    assert.equal(isHiddenTestMenuItem(mixedItems[0]), false);
    assert.equal(isHiddenTestMenuItem(mixedItems[2]), true);
    assert.equal(isHiddenTestMenuItem(mixedItems[3]), true);
    assert.equal(isHiddenTestMenuItem(mixedItems[4]), true);
    assert.equal(isHiddenTestMenuItem(mixedItems[5]), false);

    const visible = filterPublicCustomerMenuItems(mixedItems);
    assert.deepEqual(
      visible.map((i) => i.id),
      ['1', '2', '6']
    );
  });

  it('ensures menu-service.ts never reintroduces substring "CA" / "CB" exclusion filters', () => {
    const serviceSource = fs.readFileSync(
      path.join(process.cwd(), 'src/lib/customer/menu-service.ts'),
      'utf8'
    );

    assert.equal(/contains:\s*['"]CA['"]/i.test(serviceSource), false);
    assert.equal(/contains:\s*['"]CB['"]/i.test(serviceSource), false);
    assert.equal(serviceSource.includes('TEST_MENU_ITEM_PREFIX'), true);
    assert.equal(serviceSource.includes('filterPublicCustomerMenuItems'), true);
  });
});
