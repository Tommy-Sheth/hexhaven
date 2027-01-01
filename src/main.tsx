import '@fontsource-variable/fraunces/opsz.css';
import '@fontsource-variable/bitter';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import {lazy, Suspense} from 'react';
import {createRoot} from 'react-dom/client';
import './index.css';

// ?table = the shared screen, ?hand=1 = a phone at that table, ?room=CODE = a remote player's own device
const query = new URLSearchParams(location.search);
const App = lazy(() => import('./App.tsx'));
const Table = lazy(() => import('./table/Table.tsx'));
const Phone = lazy(() => import('./table/Phone.tsx'));

createRoot(document.getElementById('root')!).render(
  <Suspense fallback={null}>
    {query.has('table') ? <Table /> : query.get('room') ? <Phone table={query.has('hand')} /> : <App />}
  </Suspense>,
);
