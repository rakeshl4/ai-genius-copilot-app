import { Wordmark } from '../components/brand/Wordmark';
import { CoffeeIllustration } from '../illustrations';
import './NotFound.css';

export function NotFound() {
  return (
    <main className="not-found">
      <Wordmark size="lg" />
      <CoffeeIllustration className="not-found__art" />
      <h1 className="not-found__title">Page not found</h1>
      <a className="not-found__link" href="/">
        Back to the kiosk
      </a>
    </main>
  );
}
