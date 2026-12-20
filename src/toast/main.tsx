import React from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/tokens.css';
import './toast.css';
import { ToastApp } from './ToastApp';

createRoot(document.getElementById('root')!).render(<ToastApp />);
