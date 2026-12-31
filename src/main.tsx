import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ConnectPage, readConnectRequest } from './components/ConnectPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import './index.css';
import { applyTheme, storedTheme } from './theme';
import { applyRouteFromLocation } from './store/route';

applyTheme(storedTheme());
// An app such as Claude asking to use this account gets a page of its own.
const connect = readConnectRequest();
// Open on the page named in the address, so a refresh stays put.
if (!connect) applyRouteFromLocation();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      {connect ? <ConnectPage request={connect} /> : <App />}
    </ErrorBoundary>
  </StrictMode>,
);
