import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import { normalizeWorkspace } from '../utils/workspaceMetrics';
import './workspace.css';

const WorkspaceContext = createContext(null);
const getKey = (user) => {
  const id = user?._id || user?.id || user?.email;
  return id ? 'walletwise-workspace:' + id : null;
};

const readMode = (key) => {
  if (!key) return 'student';
  try {
    return normalizeWorkspace(window.localStorage.getItem(key));
  } catch {
    return 'student';
  }
};

export const WorkspaceProvider = ({ children }) => {
  const { user } = useAuth();
  const key = getKey(user);
  const [selection, setSelection] = useState(() => ({ key, mode: readMode(key) }));
  const mode = selection.key === key ? selection.mode : readMode(key);

  const setMode = useCallback((value) => {
    const next = normalizeWorkspace(value);
    setSelection({ key, mode: next });
    if (key) {
      try {
        window.localStorage.setItem(key, next);
      } catch {
        // The current session still works when browser storage is unavailable.
      }
    }
  }, [key]);

  useEffect(() => {
    if (key) document.body.dataset.workspaceMode = mode;
    return () => { delete document.body.dataset.workspaceMode; };
  }, [key, mode]);

  return (
    <WorkspaceContext.Provider value={{ mode, setMode, isCorporate: mode === 'corporate' }}>
      {children}
    </WorkspaceContext.Provider>
  );
};

export const useWorkspace = () => useContext(WorkspaceContext) || {
  mode: 'student',
  isCorporate: false,
  setMode: () => {},
};
