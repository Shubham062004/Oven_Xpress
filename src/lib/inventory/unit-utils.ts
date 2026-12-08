import { IngredientUnit } from '@prisma/client';

/**
 * Converts recipe ingredient quantities between compatible measurement units.
 */
export function convertRecipeQuantity(
  quantity: number,
  fromUnit: IngredientUnit | string,
  toUnit: IngredientUnit | string
): number {
  if (fromUnit === toUnit) return quantity;

  if (fromUnit === IngredientUnit.GRAM && toUnit === IngredientUnit.KG) {
    return quantity / 1000;
  }
  if (fromUnit === IngredientUnit.KG && toUnit === IngredientUnit.GRAM) {
    return quantity * 1000;
  }

  if (fromUnit === IngredientUnit.ML && toUnit === IngredientUnit.LITRE) {
    return quantity / 1000;
  }
  if (fromUnit === IngredientUnit.LITRE && toUnit === IngredientUnit.ML) {
    return quantity * 1000;
  }

  if (fromUnit === IngredientUnit.DOZEN && toUnit === IngredientUnit.PIECE) {
    return quantity * 12;
  }
  if (fromUnit === IngredientUnit.PIECE && toUnit === IngredientUnit.DOZEN) {
    return quantity / 12;
  }

  return quantity;
}
