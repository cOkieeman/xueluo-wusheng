import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './design/tokens.css';
import './design/global.css';
import { App } from './App';
import { installDiagnosticInterceptors } from './platform/diagnosticLog';
import { AppErrorBoundary } from './shell/AppErrorBoundary';

installDiagnosticInterceptors();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
