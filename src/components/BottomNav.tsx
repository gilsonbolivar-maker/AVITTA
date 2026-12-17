import {
  BarChart3,
  History,
  Home,
  Plus,
  Shield,
  SlidersHorizontal,
} from 'lucide-react';
import React from 'react';
import { useAvitta } from '../context/AvittaContext';
import type { AppTab } from '../types/avitta';

interface BottomNavProps {
  onOpenNewTask: () => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ onOpenNewTask }) => {
  const { activeTab, setActiveTab } = useAvitta();

  const renderTab = (
    id: AppTab,
    label: string,
    Icon: React.ComponentType<{ className?: string }>
  ) => {
    const isActive = activeTab === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => setActiveTab(id)}
        aria-current={isActive ? 'page' : undefined}
        className={`min-h-[52px] h-full flex flex-col items-center justify-center gap-0.5 px-0.5 transition-colors ${
          isActive ? 'text-[#D7FF3F]' : 'text-[#B8BEC8] hover:text-[#FFFFFF]'
        }`}
      >
        <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
        <span
          className={`text-[10px] sm:text-[11px] leading-tight text-center max-w-full truncate ${
            isActive ? 'font-extrabold' : 'font-medium'
          }`}
        >
          {label}
        </span>
      </button>
    );
  };

  return (
    <nav
      aria-label="Navegação principal"
      className="fixed bottom-0 left-0 right-0 z-40 bg-[#181A1F]/95 backdrop-blur-md border-t border-[#353941] pb-safe"
    >
      <div className="max-w-5xl mx-auto grid grid-cols-6 items-end h-[66px] px-1">
        {renderTab('hoje', 'Início', Home)}
        {renderTab('disciplina', 'Disciplina', Shield)}

        <div className="flex flex-col items-center justify-end pb-1">
          <button
            type="button"
            onClick={onOpenNewTask}
            aria-label="Nova tarefa"
            className="-mt-4 w-[52px] h-[52px] min-w-[48px] min-h-[48px] rounded-full bg-[#D7FF3F] text-[#111111] shadow-lg shadow-black/50 border-4 border-[#111111] flex items-center justify-center active:scale-95 transition-transform"
          >
            <Plus className="w-6 h-6 stroke-[2.75]" aria-hidden="true" />
          </button>
          <span className="text-[10px] sm:text-[11px] font-bold text-[#D7FF3F] leading-tight mt-0.5">
            + Nova
          </span>
        </div>

        {renderTab('evolucao', 'Evolução', BarChart3)}
        {renderTab('historico', 'Histórico', History)}
        {renderTab('ajustes', 'Ajustes', SlidersHorizontal)}
      </div>
    </nav>
  );
};
