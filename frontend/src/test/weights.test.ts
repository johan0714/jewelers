import { describe, expect, it } from 'vitest';
import {
  calculateItemWeights,
  calculateStoneGroupCarats,
  caratsToGrams,
  validateJewelryDraft,
} from '../utils/weights';
import { SEED_IDS } from '../database/dexie';

describe('Reglas críticas de pesos y piedras', () => {
  it('convierte quilates a gramos usando 1 ct = 0.2 g', () => {
    expect(caratsToGrams(1)).toBe(0.2);
    expect(caratsToGrams(2.5)).toBe(0.5);
    expect(caratsToGrams(0.75)).toBe(0.15);
  });

  it('calcula PER_STONE multiplicando por cantidad y GROUP_TOTAL sin doble multiplicación', () => {
    expect(
      calculateStoneGroupCarats({
        quantity: 10,
        weight_entry_mode: 'PER_STONE',
        weight_ct_value: 0.05,
      }),
    ).toBe(0.5);

    expect(
      calculateStoneGroupCarats({
        quantity: 10,
        weight_entry_mode: 'GROUP_TOTAL',
        weight_ct_value: 0.5,
      }),
    ).toBe(0.5);
  });

  it('suma múltiples composiciones metálicas y emite advertencia no bloqueante sin alterar valores', () => {
    const summary = calculateItemWeights(
      5.0,
      [{ net_metal_weight_g: 2.5 }, { net_metal_weight_g: 1.5 }],
      [{ quantity: 2, weight_entry_mode: 'PER_STONE', weight_ct_value: 0.5 }],
    );
    // 4.0 g metal + (1.0 ct * 0.2 = 0.2 g) = 4.2 g vs 5.0 g bruto -> diff 0.8 g > tol
    expect(summary.totalNetMetalG).toBe(4.0);
    expect(summary.totalStonesCt).toBe(1.0);
    expect(summary.totalStonesG).toBe(0.2);
    expect(summary.grossWeightG).toBe(5.0);
    expect(summary.hasWarning).toBe(true);
    expect(summary.warningMessage).toContain('tolerancia');
  });

  it('no dispara advertencia cuando los pesos están dentro de tolerancia', () => {
    const summary = calculateItemWeights(
      4.2,
      [{ net_metal_weight_g: 4.05 }],
      [{ quantity: 10, weight_entry_mode: 'PER_STONE', weight_ct_value: 0.075 }],
    );
    expect(summary.totalStonesCt).toBe(0.75);
    expect(summary.totalStonesG).toBe(0.15);
    expect(summary.expectedTotalG).toBe(4.2);
    expect(summary.hasWarning).toBe(false);
  });

  it('rechaza pesos negativos, tallas fuera de 3-16 y acabados incompatibles con el material', () => {
    const result = validateJewelryDraft(
      {
        code: 'ANI-01',
        category_id: SEED_IDS.CAT_ANILLO,
        gross_weight_g: -1,
        length_cm: null,
        width_mm: null,
        height_mm: null,
        diameter_mm: null,
        ring_size: 18,
        ring_size_system: 'US',
        observations: null,
        status: 'AVAILABLE',
        materials: [
          {
            material_id: SEED_IDS.MAT_ORO,
            purity_id: SEED_IDS.PUR_PLATA_925, // Incompatible purity
            finish_id: SEED_IDS.FIN_PLATA_BANO_DORADO, // Incompatible finish
            net_metal_weight_g: -0.5,
          },
        ],
        stones: [],
      },
      {
        purities: [
          {
            id: SEED_IDS.PUR_PLATA_925,
            material_id: SEED_IDS.MAT_PLATA,
            label: '925',
            is_active: true,
            version: 1,
            created_at: '',
            updated_at: '',
          },
        ],
        finishes: [
          {
            id: SEED_IDS.FIN_PLATA_BANO_DORADO,
            material_id: SEED_IDS.MAT_PLATA,
            name: 'Baño dorado',
            is_active: true,
            version: 1,
            created_at: '',
            updated_at: '',
          },
        ],
      },
    );

    expect(result.valid).toBe(false);
    expect(result.errors.gross_weight_g).toBeDefined();
    expect(result.errors.ring_size).toBeDefined();
    expect(result.errors.purity_0).toBeDefined();
    expect(result.errors.finish_0).toBeDefined();
    expect(result.errors.net_weight_0).toBeDefined();
  });
});
