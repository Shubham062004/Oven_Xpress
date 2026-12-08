import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateIngredientStockoutCandidates,
  shouldAutoDisableMenuItemForStockout,
} from '../src/lib/inventory/auto-86-utils';

describe('Auto-86 out-of-stock protection rules', () => {
  it('triggers stockout auto-disable when remaining tracked stock falls below 1 portion BOM need', () => {
    const disabled = evaluateIngredientStockoutCandidates({
      autoDisableEnabled: true,
      isActivelyTracked: true,
      remainingStock: 0.12, // 0.12 KG remaining
      recipeLines: [
        {
          menuItemId: 'item-pizza-margherita',
          menuItemName: 'Classic Margherita Pizza',
          recipeQuantity: 150, // 150 GRAM = 0.15 KG required per portion
          recipeUnit: 'GRAM',
          ingredientBaseUnit: 'KG',
          currentlyAvailable: true,
        },
        {
          menuItemId: 'item-fries',
          menuItemName: 'Loaded Cheese Fries',
          recipeQuantity: 80, // 80 GRAM = 0.08 KG required -> still enough!
          recipeUnit: 'GRAM',
          ingredientBaseUnit: 'KG',
          currentlyAvailable: true,
        },
      ],
    });

    assert.equal(disabled.length, 1);
    assert.equal(disabled[0].menuItemId, 'item-pizza-margherita');
    assert.equal(disabled[0].singlePortionRequired, 0.15);
  });

  it('respects INVENTORY_AUTO_DISABLE_MENU_ON_STOCKOUT setting toggle cleanly', () => {
    assert.equal(
      shouldAutoDisableMenuItemForStockout({
        autoDisableEnabled: false,
        isActivelyTracked: true,
        remainingStock: 0,
        singlePortionRequired: 0.2,
      }),
      false
    );

    const disabledWhenSettingOff = evaluateIngredientStockoutCandidates({
      autoDisableEnabled: false,
      isActivelyTracked: true,
      remainingStock: 0,
      recipeLines: [
        {
          menuItemId: 'item-pizza',
          menuItemName: 'Margherita',
          recipeQuantity: 200,
          recipeUnit: 'GRAM',
          ingredientBaseUnit: 'KG',
          currentlyAvailable: true,
        },
      ],
    });
    assert.equal(disabledWhenSettingOff.length, 0);
  });

  it('ignores untracked ingredients (minimumStock=0 and no opening stock) and already-disabled items', () => {
    assert.equal(
      shouldAutoDisableMenuItemForStockout({
        autoDisableEnabled: true,
        isActivelyTracked: false,
        remainingStock: 0,
        singlePortionRequired: 1,
      }),
      false
    );

    const alreadyOff = evaluateIngredientStockoutCandidates({
      autoDisableEnabled: true,
      isActivelyTracked: true,
      remainingStock: 0,
      recipeLines: [
        {
          menuItemId: 'item-already-86',
          menuItemName: 'Paneer Burger',
          recipeQuantity: 1,
          recipeUnit: 'PIECE',
          ingredientBaseUnit: 'PIECE',
          currentlyAvailable: false,
        },
      ],
    });
    assert.equal(alreadyOff.length, 0);
  });
});
