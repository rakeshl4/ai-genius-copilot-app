import { useEffect, useRef } from 'react';
import { MILK_OPTIONS, type Cart, type CreateOrderResponse } from '@zava-brew/shared';
import { CupMark } from '../../components/brand/CupMark';
import { Button } from '../../components/ui/Button';
import { Price } from '../../components/ui/Price';
import './OrderConfirmation.css';

export interface OrderConfirmationProps {
  order: CreateOrderResponse;
  /** Cart names for the saved lines; quantities and milk come from the server. */
  lines: Cart;
  onReset: () => void;
}

export function OrderConfirmation({ order, lines, onReset }: OrderConfirmationProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  return (
    <main className="confirmation">
      <CupMark className="confirmation__cup" />
      <h1 ref={heading} tabIndex={-1} className="confirmation__heading">
        Thanks! You&rsquo;re number <span className="confirmation__number">#{order.number}</span>
      </h1>
      <p className="confirmation__total">
        That&rsquo;s <Price cents={order.totalCents} /> all up. Grab a seat and we&rsquo;ll call your number when it&rsquo;s ready at the bar.
      </p>
      {order.lines.length > 0 && (
        <ul className="confirmation__lines" aria-label="Your order">
          {order.lines.map((line) => (
            <li key={line.itemId}>
              <span className="confirmation__qty">{line.quantity} ×</span> {lines.find((item) => item.itemId === line.itemId)!.name}
              {line.milk !== null && <> — {MILK_OPTIONS.find((option) => option.value === line.milk)!.label} milk</>}
            </li>
          ))}
        </ul>
      )}
      <Button variant="primary" size="lg" onClick={onReset}>
        Start a new order
      </Button>
    </main>
  );
}
