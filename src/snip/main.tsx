import React from 'react';
import { createRoot } from 'react-dom/client';
import './snip.css';
import { SnipWindowApp } from './SnipWindowApp';

createRoot(document.getElementById('root')!).render(<SnipWindowApp />);
