import type {
  Category,
  JewelryItemDraft,
  JewelryMaterialDraft,
  JewelryStoneDraft,
  MaterialFinish,
  Purity,
} from '../types/domain';

export const CARAT_TO_GRAMS = 0.2;

export const DEFAULT_WEIGHT_TOLERANCE_ABS_G = 0.1;
export const DEFAULT_WEIGHT_TOLERANCE_PCT = 0.03;

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

export function roundDecimal(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Computes total carats for a stone record without double multiplication.
 * - PER_STONE: weight_ct_value * quantity
 * - GROUP_TOTAL: weight_ct_value (already represents the entire group)
 */
export function calculateStoneGroupCarats(
  stone: Pick<JewelryStoneDraft, 'quantity' | 'weight_entry_mode' | 'weight_ct_value'>,
): number {
  const safeWeight = Number.isFinite(stone.weight_ct_value) ? Math.max(0, stone.weight_ct_value) : 0;
  const safeQty = Number.isFinite(stone.quantity) ? Math.max(0, Math.floor(stone.quantity)) : 0;
  if (stone.weight_entry_mode === 'PER_STONE') {
    return roundDecimal(safeWeight * safeQty, 4);
  }
  return roundDecimal(safeWeight, 4);
}

export function caratsToGrams(carats: number): number {
  if (!Number.isFinite(carats) || carats <= 0) return 0;
  return roundDecimal(carats * CARAT_TO_GRAMS, 4);
}

export interface WeightCalculationSummary {
  grossWeightG: number;
  totalNetMetalG: number;
  totalStonesCt: number;
  totalStonesG: number;
  expectedTotalG: number;
  differenceG: number;
  toleranceG: number;
  hasWarning: boolean;
  warningMessage: string | null;
}

/**
 * Dynamically computes total metal net weight, stone weights (ct & g),
 * and produces a non-blocking consistency warning when gross weight diverges
 * from component sum beyond configurable tolerance. Never alters entered values.
 */
export function calculateItemWeights(
  grossWeightG: number,
  materials: Array<Pick<JewelryMaterialDraft, 'net_metal_weight_g'>>,
  stones: Array<Pick<JewelryStoneDraft, 'quantity' | 'weight_entry_mode' | 'weight_ct_value'>>,
  toleranceAbsG = DEFAULT_WEIGHT_TOLERANCE_ABS_G,
  tolerancePct = DEFAULT_WEIGHT_TOLERANCE_PCT,
): WeightCalculationSummary {
  const safeGross = Number.isFinite(grossWeightG) ? grossWeightG : 0;
  const totalNetMetalG = roundDecimal(
    materials.reduce((acc, m) => acc + (Number.isFinite(m.net_metal_weight_g) ? m.net_metal_weight_g : 0), 0),
    3,
  );
  const totalStonesCt = roundDecimal(
    stones.reduce((acc, s) => acc + calculateStoneGroupCarats(s), 0),
    4,
  );
  const totalStonesG = roundDecimal(caratsToGrams(totalStonesCt), 3);
  const expectedTotalG = roundDecimal(totalNetMetalG + totalStonesG, 3);
  const differenceG = roundDecimal(safeGross - expectedTotalG, 3);
  const toleranceG = roundDecimal(Math.max(toleranceAbsG, Math.abs(safeGross) * tolerancePct), 3);

  let hasWarning = false;
  let warningMessage: string | null = null;

  if (expectedTotalG > safeGross + 0.05) {
    hasWarning = true;
    warningMessage = `La suma de metal (${totalNetMetalG.toFixed(3)} g) y piedras (${totalStonesG.toFixed(3)} g) supera el peso bruto (${safeGross.toFixed(3)} g) en ${Math.abs(differenceG).toFixed(3)} g. Verifique los pesos; el sistema no corrige valores automáticamente.`;
  } else if (Math.abs(differenceG) > toleranceG) {
    hasWarning = true;
    warningMessage = `La diferencia entre el peso bruto (${safeGross.toFixed(3)} g) y la suma de componentes (${expectedTotalG.toFixed(3)} g) es de ${Math.abs(differenceG).toFixed(3)} g y supera la tolerancia configurada (${toleranceG.toFixed(2)} g).`;
  }

  return {
    grossWeightG: roundDecimal(safeGross, 3),
    totalNetMetalG,
    totalStonesCt,
    totalStonesG,
    expectedTotalG,
    differenceG,
    toleranceG,
    hasWarning,
    warningMessage,
  };
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function validateJewelryDraft(
  draft: JewelryItemDraft,
  context: {
    category?: Category;
    purities: Purity[];
    finishes: MaterialFinish[];
  },
): ValidationResult {
  const errors: Record<string, string> = {};
  const codeNorm = normalizeCode(draft.code);

  if (!codeNorm || codeNorm.length < 2) {
    errors.code = 'El código único es obligatorio (mínimo 2 caracteres).';
  } else if (codeNorm.length > 64) {
    errors.code = 'El código no puede superar 64 caracteres.';
  }

  if (!draft.category_id) {
    errors.category_id = 'Seleccione una categoría.';
  }

  if (!Number.isFinite(draft.gross_weight_g) || draft.gross_weight_g < 0) {
    errors.gross_weight_g = 'El peso bruto debe ser mayor o igual a 0.';
  }

  if (!draft.materials.length) {
    errors.materials = 'Debe registrar al menos una composición metálica.';
  } else {
    draft.materials.forEach((mat, idx) => {
      if (!mat.material_id) {
        errors[`material_${idx}`] = 'Seleccione un material.';
      }
      if (!mat.finish_id) {
        errors[`finish_${idx}`] = 'Seleccione un acabado.';
      } else {
        const finishObj = context.finishes.find((f) => f.id === mat.finish_id);
        if (finishObj && finishObj.material_id !== null && finishObj.material_id !== mat.material_id) {
          errors[`finish_${idx}`] = 'El acabado seleccionado no corresponde al material.';
        }
      }
      if (mat.purity_id) {
        const purityObj = context.purities.find((p) => p.id === mat.purity_id);
        if (purityObj && purityObj.material_id !== mat.material_id) {
          errors[`purity_${idx}`] = 'La pureza seleccionada no corresponde al material.';
        }
      }
      if (!Number.isFinite(mat.net_metal_weight_g) || mat.net_metal_weight_g < 0) {
        errors[`net_weight_${idx}`] = 'El peso neto del metal no puede ser negativo.';
      }
    });
  }

  draft.stones.forEach((stone, idx) => {
    if (!stone.stone_type_id) {
      errors[`stone_type_${idx}`] = 'Seleccione el tipo de piedra.';
    }
    if (!Number.isInteger(stone.quantity) || stone.quantity < 1) {
      errors[`stone_qty_${idx}`] = 'La cantidad de piedras debe ser un entero mayor o igual a 1.';
    }
    if (!Number.isFinite(stone.weight_ct_value) || stone.weight_ct_value < 0) {
      errors[`stone_weight_${idx}`] = 'El peso de piedras en quilates no puede ser negativo.';
    }
    for (const dimKey of ['length_mm', 'width_mm', 'diameter_mm', 'depth_mm'] as const) {
      const val = stone[dimKey];
      if (val !== null && (!Number.isFinite(val) || val <= 0)) {
        errors[`stone_${dimKey}_${idx}`] = 'Las dimensiones de piedra deben ser mayores a 0.';
      }
    }
  });

  if (draft.ring_size !== null) {
    if (!Number.isFinite(draft.ring_size) || draft.ring_size < 3 || draft.ring_size > 16) {
      errors.ring_size = 'La talla de anillo debe estar entre 3 y 16.';
    }
  }

  for (const dimKey of ['length_cm', 'width_mm', 'height_mm', 'diameter_mm'] as const) {
    const val = draft[dimKey];
    if (val !== null && (!Number.isFinite(val) || val <= 0)) {
      errors[dimKey] = 'La dimensión debe ser mayor a 0.';
    }
  }

  if (context.category && !context.category.dimension_config.ring_size && draft.ring_size !== null) {
    // Allow clearing silently only during form submission normalization, not weight auto-correction.
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
