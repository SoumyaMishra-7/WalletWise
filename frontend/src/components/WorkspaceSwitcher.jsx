import React from 'react';
import { GraduationCap, BriefcaseBusiness, ChevronDown } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

export default function WorkspaceSwitcher() {
  const { mode, setMode, isCorporate } = useWorkspace();
  const Icon = isCorporate ? BriefcaseBusiness : GraduationCap;

  return (
    <div className="workspace-toolbar">
      <div className="workspace-toolbar-note">
        <span className="workspace-indicator" aria-hidden="true" />
        <span>{isCorporate ? 'Professional finance workspace' : 'Your campus finance workspace'}</span>
      </div>
      <div className="workspace-select-wrap">
        <Icon size={18} aria-hidden="true" />
        <label className="workspace-visually-hidden" htmlFor="workspace-mode">Dashboard workspace</label>
        <select id="workspace-mode" value={mode} onChange={(event) => setMode(event.target.value)}>
          <option value="student">Student Mode</option>
          <option value="corporate">Corporate Mode</option>
        </select>
        <ChevronDown size={16} className="workspace-chevron" aria-hidden="true" />
      </div>
    </div>
  );
}
