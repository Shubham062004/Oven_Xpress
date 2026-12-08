import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalizeAllergenTag,
  extractAvailableAllergens,
  getItemCanonicalAllergens,
  matchesAllergenExclusions,
} from '@/lib/customer/menu-utils';

test('canonicalizeAllergenTag normalizes synonyms consistently', () => {
  assert.equal(canonicalizeAllergenTag('wheat gluten'), 'Gluten');
  assert.equal(canonicalizeAllergenTag('Milk / Cheese'), 'Dairy');
  assert.equal(canonicalizeAllergenTag('Tree Nuts'), 'Nuts');
  assert.equal(canonicalizeAllergenTag('soya lecithin'), 'Soy');
  assert.equal(canonicalizeAllergenTag('sesame seeds'), 'Sesame');
});

test('getItemCanonicalAllergens merges allergens array with isEgg flag', () => {
  const tags = getItemCanonicalAllergens({
    allergens: ['Dairy', 'Wheat'],
    isEgg: true,
  });
  assert.deepEqual(tags, ['Dairy', 'Gluten', 'Egg']);
});

test('extractAvailableAllergens returns unique sorted allergen tags', () => {
  const available = extractAvailableAllergens([
    { allergens: ['Milk', 'Gluten'], isEgg: false },
    { allergens: ['Nuts'], isEgg: true },
    { allergens: ['Dairy'], isEgg: false },
  ]);
  assert.deepEqual(available, ['Dairy', 'Egg', 'Gluten', 'Nuts']);
});

test('matchesAllergenExclusions filters out dishes containing excluded allergens', () => {
  const dairyPizza = { allergens: ['Dairy', 'Gluten'], isEgg: false };
  const veganFries = { allergens: [], isEgg: false };
  const eggBrownie = { allergens: ['Gluten'], isEgg: true };

  assert.equal(matchesAllergenExclusions(dairyPizza, []), true);
  assert.equal(matchesAllergenExclusions(dairyPizza, ['Dairy']), false);
  assert.equal(matchesAllergenExclusions(dairyPizza, ['Nuts']), true);
  assert.equal(matchesAllergenExclusions(veganFries, ['Dairy', 'Gluten', 'Egg']), true);
  assert.equal(matchesAllergenExclusions(eggBrownie, ['Egg']), false);
});
