/**
 * Pure domain helpers for Auto-86 out-of-stock menu disabling decisions.
 * Safe to unit-test with zero database dependencies.
 */

import { convertRecipeQuantity } from './unit-utils';

export interface AutoDisableDecisionInput {
  autoDisableEnabled: boolean;
  isActivelyTracked: boolean;
  remainingStock: number;
  singlePortionRequired: number;
}

export function shouldAutoDisableMenuItemForStockout({
  autoDisableEnabled,
  isActivelyTracked,
  remainingStock,
  singlePortionRequired,
}: AutoDisableDecisionInput): boolean {
  if (!autoDisableEnabled || !isActivelyTracked) {
    return false;
  }
  if (!Number.isFinite(singlePortionRequired) || singlePortionRequired <= 0) {
    return false;
  }
  return remainingStock < singlePortionRequired;
}

export interface RecipeStockoutLine {
  menuItemId: string;
  menuItemName: string;
  recipeQuantity: number;
  recipeUnit: string;
  ingredientBaseUnit: string;
  currentlyAvailable: boolean;
}

export interface StockoutDisabledCandidate {
  menuItemId: string;
  menuItemName: string;
  singlePortionRequired: number;
}

export function evaluateIngredientStockoutCandidates(params: {
  autoDisableEnabled: boolean;
  isActivelyTracked: boolean;
  remainingStock: number;
  recipeLines: RecipeStockoutLine[];
}): StockoutDisabledCandidate[] {
  if (!params.autoDisableEnabled || !params.isActivelyTracked) {
    return [];
  }

  // Aggregate per menu item in case a recipe has duplicate rows for the same ingredient
  const perItem = new Map<
    string,
    { menuItemName: string; singlePortionRequired: number; currentlyAvailable: boolean }
  >();

  for (const line of params.recipeLines) {
    const req = convertRecipeQuantity(
      line.recipeQuantity,
      line.recipeUnit,
      line.ingredientBaseUnit
    );
    const existing = perItem.get(line.menuItemId);
    if (existing) {
      existing.singlePortionRequired += req;
    } else {
      perItem.set(line.menuItemId, {
        menuItemName: line.menuItemName,
        singlePortionRequired: req,
        currentlyAvailable: line.currentlyAvailable,
      });
    }
  }

  const results: StockoutDisabledCandidate[] = [];
  for (const [menuItemId, entry] of perItem.entries()) {
    const roundedReq = Math.round(entry.singlePortionRequired * 1000) / 1000;
    if (
      entry.currentlyAvailable &&
      shouldAutoDisableMenuItemForStockout({
        autoDisableEnabled: params.autoDisableEnabled,
        isActivelyTracked: params.isActivelyTracked,
        remainingStock: params.remainingStock,
        singlePortionRequired: roundedReq,
      })
    ) {
      results.push({
        menuItemId,
        menuItemName: entry.menuItemName,
        singlePortionRequired: roundedReq,
      });
    }
  }

  return results;
}
