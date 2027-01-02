import { Board } from './pages/Board';
import { Kiosk } from './pages/Kiosk';
import { NotFound } from './pages/NotFound';

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/board') return <Board />;
  if (path === '/') return <Kiosk />;
  return <NotFound />;
}
