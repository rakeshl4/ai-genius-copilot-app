import { render, screen, within } from '@testing-library/react';
import App from './App';

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.pushState({}, '', '/');
});

describe('App routing', () => {
  it('renders the kiosk shell at /', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ coffee: [{ id: 1, name: 'Flat white', category: 'coffee', description: 'Silky', priceCents: 450, available: true }] }))));
    window.history.pushState({}, '', '/');
    render(<App />);

    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Zava Brew' })).toBeInTheDocument();

    expect(await screen.findByRole('tab', { name: 'Coffee' })).toBeInTheDocument();

    const cart = screen.getByRole('complementary', { name: 'Your order' });
    expect(within(cart).getByText('$0.00')).toBeInTheDocument();
    expect(within(cart).getByRole('button', { name: 'Place order' })).toBeDisabled();
  });

  it('renders the barista board at /board', () => {
    window.history.pushState({}, '', '/board');
    render(<App />);

    expect(screen.getByRole('heading', { level: 1, name: /barista board/i })).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Your order' })).not.toBeInTheDocument();
  });

  it('treats a trailing slash on /board/ as the board', () => {
    window.history.pushState({}, '', '/board/');
    render(<App />);

    expect(screen.getByRole('heading', { level: 1, name: /barista board/i })).toBeInTheDocument();
  });

  it('shows a not found screen with a link back to the kiosk for unknown addresses', () => {
    window.history.pushState({}, '', '/bord');
    render(<App />);

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/');
    expect(screen.queryByRole('complementary', { name: 'Your order' })).not.toBeInTheDocument();
  });
});
