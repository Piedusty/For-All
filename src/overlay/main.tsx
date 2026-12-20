import React from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/tokens.css';
import './overlay.css';
import { OverlayApp } from './OverlayApp';

createRoot(document.getElementById('root')!).render(<OverlayApp />);
