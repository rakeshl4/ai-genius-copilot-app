import { render, screen, within } from '@testing-library/react';
import { OrderConfirmation } from './OrderConfirmation';

it('shows saved quantities and milk rather than live cart selections', () => {
  render(
    <OrderConfirmation
      order={{
        id: 1, number: 12, totalCents: 1000,
        lines: [
          { itemId: 1, quantity: 2, milk: 'full-cream' },
          { itemId: 2, quantity: 1, milk: 'skim' },
          { itemId: 3, quantity: 1, milk: null },
        ],
      }}
      lines={[
        { itemId: 1, name: 'Drink A', quantity: 3, unitPriceCents: 200, milk: 'oat' },
        { itemId: 2, name: 'Drink B', quantity: 1, unitPriceCents: 200, milk: 'almond' },
        { itemId: 3, name: 'Drink C', quantity: 1, unitPriceCents: 200, milk: null },
      ]}
      onReset={vi.fn()}
    />,
  );

  const lines = within(screen.getByRole('list', { name: 'Your order' })).getAllByRole('listitem');
  expect(lines[0]).toHaveTextContent(/2 × Drink A.*Full cream milk/);
  expect(lines[1]).toHaveTextContent(/1 × Drink B.*Skim milk/);
  expect(lines[2]).toHaveTextContent(/1 × Drink C/);
  expect(lines[2]).not.toHaveTextContent(/milk/i);
  expect(screen.queryByText(/Oat milk|Almond milk/)).not.toBeInTheDocument();
});
