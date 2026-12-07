'use client';

import { useState, useTransition, useRef } from 'react';
import { Loader2, Plus, Trash2, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';

import { createMenuItem, updateMenuItem } from '@/lib/menu/item-actions';
import { createMenuItemSchema, MENU_ALLERGENS } from '@/lib/validations/menu';
import type {
  CategoryItem,
  MenuItemDetailItem,
  MenuItemVariant,
  MenuItemAddOn,
} from '@/lib/menu/types';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface MenuItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item?: MenuItemDetailItem | null;
  categories: CategoryItem[];
  onSuccess: () => void;
}

interface MenuItemFormState {
  name: string;
  description: string;
  categoryId: string;
  price: number;
  preparationTimeMinutes: number;
  imageUrl: string;
  isVeg: boolean;
  isEgg: boolean;
  isJain: boolean;
  spiceLevel: number;
  allergens: string[];
  calories: number | null;
  isBestseller: boolean;
  isAvailable: boolean;
  variants: MenuItemVariant[];
  addOns: MenuItemAddOn[];
  status: 'ACTIVE' | 'INACTIVE';
}

export function MenuItemDialog({
  open,
  onOpenChange,
  item,
  categories,
  onSuccess,
}: MenuItemDialogProps) {
  const isEditing = !!item;
  const [isPending, startTransition] = useTransition();
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const buildInitialState = (source?: MenuItemDetailItem | null): MenuItemFormState => {
    if (source) {
      return {
        name: source.name,
        description: source.description ?? '',
        categoryId: source.categoryId,
        price: Math.round(source.price),
        preparationTimeMinutes: source.preparationTimeMinutes,
        imageUrl: source.imageUrl ?? '',
        isVeg: source.isVeg ?? true,
        isEgg: source.isEgg ?? false,
        isJain: source.isJain ?? false,
        spiceLevel: source.spiceLevel ?? 0,
        allergens: source.allergens ?? [],
        calories: source.calories ?? null,
        isBestseller: source.isBestseller ?? false,
        isAvailable: source.isAvailable ?? true,
        variants: source.variants ?? [],
        addOns: source.addOns ?? [],
        status: source.status,
      };
    }

    return {
      name: '',
      description: '',
      categoryId: categories.length > 0 ? categories[0].id : '',
      price: 199,
      preparationTimeMinutes: 15,
      imageUrl: '',
      isVeg: true,
      isEgg: false,
      isJain: false,
      spiceLevel: 1,
      allergens: [],
      calories: null,
      isBestseller: false,
      isAvailable: true,
      variants: [],
      addOns: [],
      status: 'ACTIVE',
    };
  };

  const [formData, setFormData] = useState<MenuItemFormState>(() => buildInitialState(item));
  const [prevItem, setPrevItem] = useState<MenuItemDetailItem | null | undefined>(item);
  const [prevOpen, setPrevOpen] = useState(open);

  if (item !== prevItem || open !== prevOpen) {
    setPrevItem(item);
    setPrevOpen(open);
    setFormData(buildInitialState(item));
    setFieldErrors({});
    setFormError(null);
  }

  const updateField = <K extends keyof MenuItemFormState>(
    field: K,
    value: MenuItemFormState[K]
  ) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const toggleAllergen = (allergen: string) => {
    setFormData((prev) => {
      const exists = prev.allergens.includes(allergen);
      return {
        ...prev,
        allergens: exists
          ? prev.allergens.filter((a) => a !== allergen)
          : [...prev.allergens, allergen],
      };
    });
  };

  const addVariantRow = () => {
    setFormData((prev) => ({
      ...prev,
      variants: [
        ...prev.variants,
        {
          id: `var-${Date.now()}-${prev.variants.length + 1}`,
          name: prev.variants.length === 0 ? 'Small' : prev.variants.length === 1 ? 'Medium' : 'Large',
          price: prev.price || 199,
          isDefault: prev.variants.length === 0,
        },
      ],
    }));
  };

  const addAddOnRow = () => {
    setFormData((prev) => ({
      ...prev,
      addOns: [
        ...prev.addOns,
        {
          id: `addon-${Date.now()}-${prev.addOns.length + 1}`,
          name: '',
          price: 30,
          isVeg: true,
        },
      ],
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const payload = {
      ...formData,
      price: Math.round(formData.price),
      variants: formData.variants.filter((v) => v.name.trim().length > 0),
      addOns: formData.addOns.filter((a) => a.name.trim().length > 0),
    };

    const parsed = createMenuItemSchema.safeParse(payload);
    if (!parsed.success) {
      const errors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0]?.toString() ?? '_form';
        if (!errors[key]) errors[key] = [];
        errors[key].push(issue.message);
      }
      setFieldErrors(errors);
      return;
    }

    startTransition(async () => {
      const result = isEditing
        ? await updateMenuItem(item.id, parsed.data)
        : await createMenuItem(parsed.data);

      if (result.success) {
        toast.success(
          isEditing
            ? `Menu item "${formData.name}" updated successfully.`
            : `Menu item "${formData.name}" created successfully.`
        );
        onOpenChange(false);
        onSuccess();
      } else {
        if (result.fieldErrors) {
          setFieldErrors(result.fieldErrors);
        }
        setFormError(result.error ?? 'An unexpected error occurred.');
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={(val) => !isPending && onOpenChange(val)}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>
              {isEditing ? 'Edit Menu Item' : 'New Menu Item'}
            </DialogTitle>
            <DialogDescription>
              {isEditing
                ? 'Update dish metadata, whole-rupee pricing, dietary indicators, variants, and add-ons.'
                : 'Create a new dish or beverage. Branch availability will be initialized automatically.'}
            </DialogDescription>
          </DialogHeader>

          {formError && (
            <div className="mt-3 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
              {formError}
            </div>
          )}

          <div className="space-y-4 py-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="item-name">
                  Item Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="item-name"
                  placeholder="e.g. Classic Margherita"
                  value={formData.name}
                  onChange={(e) => updateField('name', e.target.value)}
                  disabled={isPending}
                />
                {fieldErrors.name && (
                  <p className="text-xs text-destructive">{fieldErrors.name[0]}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="item-category">
                  Category <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={formData.categoryId}
                  onValueChange={(val) => {
                    if (val) updateField('categoryId', val);
                  }}
                  disabled={isPending || categories.length === 0}
                >
                  <SelectTrigger id="item-category">
                    <SelectValue placeholder="Select Category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.categoryId && (
                  <p className="text-xs text-destructive">{fieldErrors.categoryId[0]}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="item-price">
                  Base Price (₹) <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="item-price"
                  type="number"
                  step="1"
                  min="1"
                  placeholder="199"
                  value={formData.price || ''}
                  onChange={(e) => updateField('price', parseInt(e.target.value, 10) || 0)}
                  disabled={isPending}
                />
                {fieldErrors.price && (
                  <p className="text-xs text-destructive">{fieldErrors.price[0]}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="item-prep">Prep Time (mins)</Label>
                <Input
                  id="item-prep"
                  type="number"
                  min="0"
                  max="720"
                  value={formData.preparationTimeMinutes}
                  onChange={(e) =>
                    updateField('preparationTimeMinutes', parseInt(e.target.value, 10) || 0)
                  }
                  disabled={isPending}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="item-calories">Calories (kcal)</Label>
                <Input
                  id="item-calories"
                  type="number"
                  min="0"
                  placeholder="e.g. 420"
                  value={formData.calories ?? ''}
                  onChange={(e) =>
                    updateField(
                      'calories',
                      e.target.value === '' ? null : parseInt(e.target.value, 10) || 0
                    )
                  }
                  disabled={isPending}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="item-desc">Description</Label>
                <Input
                  id="item-desc"
                  placeholder="Fresh crust, toppings, and flavor highlights"
                  value={formData.description}
                  onChange={(e) => updateField('description', e.target.value)}
                  disabled={isPending}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="item-image">Dish Image URL or Upload</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="item-image"
                    placeholder="/images/menu/margherita-pizza.png"
                    value={formData.imageUrl}
                    onChange={(e) => updateField('imageUrl', e.target.value)}
                    disabled={isPending || isUploadingImage}
                  />
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setIsUploadingImage(true);
                      try {
                        const fd = new FormData();
                        fd.append('file', file);
                        const res = await fetch('/api/uploads/menu', {
                          method: 'POST',
                          body: fd,
                        });
                        const payload = await res.json();
                        if (payload.success && payload.url) {
                          updateField('imageUrl', payload.url);
                          toast.success('Dish image uploaded.');
                        } else {
                          toast.error(payload.error || 'Image upload failed');
                        }
                      } catch {
                        toast.error('Network error during upload.');
                      } finally {
                        setIsUploadingImage(false);
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isPending || isUploadingImage}
                    onClick={() => fileInputRef.current?.click()}
                    className="shrink-0 gap-1.5"
                  >
                    {isUploadingImage ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <UploadCloud className="size-3.5" />
                    )}
                    <span>Upload</span>
                  </Button>
                </div>
              </div>
            </div>

            {/* Dietary, Spice & Status */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-lg border border-border p-3 bg-muted/20">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.isVeg}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    updateField('isVeg', checked);
                    if (!checked) updateField('isJain', false);
                  }}
                />
                Vegetarian (Veg)
              </label>

              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.isEgg}
                  onChange={(e) => updateField('isEgg', e.target.checked)}
                />
                Contains Egg
              </label>

              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.isJain}
                  disabled={!formData.isVeg}
                  onChange={(e) => updateField('isJain', e.target.checked)}
                />
                Jain Option Available
              </label>

              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.isBestseller}
                  onChange={(e) => updateField('isBestseller', e.target.checked)}
                />
                Bestseller (Homepage)
              </label>

              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.isAvailable}
                  onChange={(e) => updateField('isAvailable', e.target.checked)}
                />
                In Stock Globally
              </label>

              <div className="space-y-1">
                <Label htmlFor="item-spice" className="text-[11px]">
                  Spice Level (0–3)
                </Label>
                <Select
                  value={String(formData.spiceLevel)}
                  onValueChange={(val) => updateField('spiceLevel', Number(val ?? 0))}
                  disabled={isPending}
                >
                  <SelectTrigger id="item-spice" className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">0 - None / Mildest</SelectItem>
                    <SelectItem value="1">1 - Mild</SelectItem>
                    <SelectItem value="2">2 - Medium</SelectItem>
                    <SelectItem value="3">3 - Spicy Hot</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Allergens */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Allergens</Label>
              <div className="flex flex-wrap gap-2">
                {MENU_ALLERGENS.map((allergen) => {
                  const selected = formData.allergens.includes(allergen);
                  return (
                    <button
                      key={allergen}
                      type="button"
                      onClick={() => toggleAllergen(allergen)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                        selected
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background text-muted-foreground border-border hover:bg-muted'
                      }`}
                    >
                      {allergen}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Variants (Sizes) */}
            <div className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Variants (Sizes & Prices)</Label>
                <Button type="button" variant="outline" size="sm" onClick={addVariantRow} className="h-7 text-xs gap-1">
                  <Plus className="h-3 w-3" /> Add Variant
                </Button>
              </div>
              {formData.variants.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">No variants configured; base price applies.</p>
              ) : (
                <div className="space-y-2">
                  {formData.variants.map((v, idx) => (
                    <div key={v.id} className="flex items-center gap-2">
                      <Input
                        placeholder="e.g. Medium"
                        value={v.name}
                        onChange={(e) => {
                          const next = [...formData.variants];
                          next[idx] = { ...next[idx], name: e.target.value };
                          updateField('variants', next);
                        }}
                        className="h-8 text-xs"
                      />
                      <Input
                        type="number"
                        step="1"
                        min="1"
                        placeholder="₹ Price"
                        value={v.price || ''}
                        onChange={(e) => {
                          const next = [...formData.variants];
                          next[idx] = { ...next[idx], price: parseInt(e.target.value, 10) || 0 };
                          updateField('variants', next);
                        }}
                        className="h-8 w-28 text-xs font-mono"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          updateField(
                            'variants',
                            formData.variants.filter((_, i) => i !== idx)
                          )
                        }
                        className="h-8 w-8 text-destructive"
                        aria-label="Remove variant"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Add-ons */}
            <div className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Optional Add-ons (Toppings / Dips)</Label>
                <Button type="button" variant="outline" size="sm" onClick={addAddOnRow} className="h-7 text-xs gap-1">
                  <Plus className="h-3 w-3" /> Add Add-on
                </Button>
              </div>
              {formData.addOns.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">No add-ons configured.</p>
              ) : (
                <div className="space-y-2">
                  {formData.addOns.map((addon, idx) => (
                    <div key={addon.id} className="flex items-center gap-2">
                      <Input
                        placeholder="e.g. Extra Mozzarella"
                        value={addon.name}
                        onChange={(e) => {
                          const next = [...formData.addOns];
                          next[idx] = { ...next[idx], name: e.target.value };
                          updateField('addOns', next);
                        }}
                        className="h-8 text-xs"
                      />
                      <Input
                        type="number"
                        step="1"
                        min="0"
                        placeholder="₹"
                        value={addon.price}
                        onChange={(e) => {
                          const next = [...formData.addOns];
                          next[idx] = { ...next[idx], price: parseInt(e.target.value, 10) || 0 };
                          updateField('addOns', next);
                        }}
                        className="h-8 w-24 text-xs font-mono"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          updateField(
                            'addOns',
                            formData.addOns.filter((_, i) => i !== idx)
                          )
                        }
                        className="h-8 w-8 text-destructive"
                        aria-label="Remove add-on"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="item-status">Status</Label>
              <Select
                value={formData.status}
                onValueChange={(val) => {
                  if (val) updateField('status', val as 'ACTIVE' | 'INACTIVE');
                }}
                disabled={isPending}
              >
                <SelectTrigger id="item-status">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">Active</SelectItem>
                  <SelectItem value="INACTIVE">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEditing ? 'Save Changes' : 'Create Item'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
