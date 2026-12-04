import React from 'react';
import ReactDOM from 'react-dom/client';
// 100% offline locally bundled fonts — zero CDN requests (Latin subsets for compact portable build)
import '@fontsource/silkscreen/latin-400.css';
import '@fontsource/silkscreen/latin-700.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-700.css';
import '@fontsource/dotgothic16/latin-400.css';

import './styles/tokens.css';
import './styles/hardware.css';
import './styles/editor.css';
import { App } from './App';
import { ErrorBoundary } from './components/chrome/ErrorBoundary';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
