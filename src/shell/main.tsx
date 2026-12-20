import React from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/tokens.css';
import './shell.css';
import { ShellApp } from './ShellApp';

createRoot(document.getElementById('root')!).render(<ShellApp />);
