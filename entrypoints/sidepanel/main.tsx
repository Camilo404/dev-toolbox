import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from '@/shared/ui';
import '@/assets/global.css';

const root = document.getElementById('root');
if (!root) throw new Error('Falta el elemento #root en sidepanel/index.html.');

ReactDOM.createRoot(root).render(<React.StrictMode><ErrorBoundary><App/></ErrorBoundary></React.StrictMode>);
