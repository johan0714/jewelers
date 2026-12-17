import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppProvider } from '../app/AppContext';
import { JewelryFormPage } from '../modules/inventory/JewelryFormPage';
import { SEED_IDS } from '../database/dexie';

describe('Formulario de prenda — dimensiones condicionales y advertencia de pesos', () => {
  it('muestra talla de anillo solo para Anillo y largo (cm) solo para Cadena', async () => {
    render(
      <MemoryRouter initialEntries={['/inventario/nuevo']}>
        <AppProvider>
          <Routes>
            <Route path="/inventario/nuevo" element={<JewelryFormPage />} />
          </Routes>
        </AppProvider>
      </MemoryRouter>,
    );

    const categorySelect = await screen.findByLabelText(/Categoría/i);

    // Select Anillo
    fireEvent.change(categorySelect, { target: { value: SEED_IDS.CAT_ANILLO } });
    await waitFor(() => {
      expect(screen.getByLabelText(/Talla de anillo/i)).toBeInTheDocument();
      expect(screen.queryByLabelText(/Largo \(cm\)/i)).not.toBeInTheDocument();
    });

    // Switch to Cadena / Collar
    fireEvent.change(categorySelect, { target: { value: SEED_IDS.CAT_CADENA } });
    await waitFor(() => {
      expect(screen.getByLabelText(/Largo \(cm\)/i)).toBeInTheDocument();
      expect(screen.queryByLabelText(/Talla de anillo/i)).not.toBeInTheDocument();
    });
  });
});
