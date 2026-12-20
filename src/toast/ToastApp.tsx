import React, { useEffect, useState } from 'react';
import { AppState } from '../../shared/types';
import { IconClose } from '../shared/Icons';
import { useThemeVars } from '../shared/useThemeVars';

export const ToastApp: React.FC = () => {
  const [state, setState] = useState<AppState | null>(null);

  useEffect(() => {
    window.forAll.getState().then(setState);
    return window.forAll.onStateChanged(setState);
  }, []);

  useThemeVars(
    state?.settings.theme,
    state?.settings.themeAppearance,
    state?.systemPrefersDark ?? true,
    state?.settings.animations ?? true,
    state?.settings.lowEndMode ?? false
  );

  if (!state?.toast) return null;
  const { toast } = state;

  return (
    <div className={`float-toast ${toast.tone}`}>
      <span className="float-toast-dot" />
      <span className="float-toast-msg">{toast.message}</span>
      {toast.actionLabel && toast.actionUrl && (
        <button
          className="float-toast-action"
          onClick={() => {
            window.forAll.openInChrome(toast.actionUrl!);
            window.forAll.dismissToast();
          }}
        >
          {toast.actionLabel}
        </button>
      )}
      <button
        className="float-toast-close"
        title="Dismiss"
        onClick={() => window.forAll.dismissToast()}
      >
        <IconClose size={11} />
      </button>
    </div>
  );
};
