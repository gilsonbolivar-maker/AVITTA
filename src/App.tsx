import React, { useState } from 'react';
import { AvittaLogo } from './components/AvittaLogo';
import { BottomNav } from './components/BottomNav';
import { ConfiguracoesView } from './components/ConfiguracoesView';
import { DesempenhoView } from './components/DesempenhoView';
import { DisciplinaView } from './components/DisciplinaView';
import { ExecucaoView } from './components/ExecucaoView';
import { Header } from './components/Header';
import { HistoricoView } from './components/HistoricoView';
import { HojeView } from './components/HojeView';
import { IcsImportModal } from './components/IcsImportModal';
import { QuickTaskModal } from './components/QuickTaskModal';
import { ReminderBanner } from './components/ReminderBanner';
import { SetupGate } from './components/SetupGate';
import { TaskFormModal } from './components/TaskFormModal';
import { XiaomiGuideModal } from './components/XiaomiGuideModal';
import { AvittaProvider, useAvitta } from './context/AvittaContext';
import { isProfileComplete } from './domain/profileValidation';

const AvittaShell: React.FC = () => {
  const {
    isLoading,
    loadError,
    settings,
    activeTab,
    overlay,
    setOverlay,
    selectedDate,
    completionFeedback,
    dismissCompletionFeedback,
  } = useAvitta();

  const [createMode, setCreateMode] = useState<'none' | 'quick' | 'full'>('none');

  if (isLoading) {
    return (
      <div className="min-h-[100dvh] bg-[#111111] text-[#FFFFFF] flex flex-col items-center justify-center p-6 text-center space-y-3">
        <AvittaLogo size={64} />
        <p className="font-display font-extrabold text-2xl text-[#FFFFFF]">AVITTA</p>
        <p className="text-sm font-bold text-[#D7FF3F]">Sua decisão. Sua ação.</p>
        <p className="text-xs text-[#B8BEC8]">Não basta lembrar. É preciso cumprir.</p>
        <p className="text-xs text-[#8E95A2] pt-2">Carregando sua agenda local...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-[100dvh] bg-[#111111] text-[#FFFFFF] flex flex-col items-center justify-center p-6 text-center space-y-3">
        <p className="font-display font-extrabold text-xl text-[#FFFFFF]">
          Erro ao abrir o armazenamento local
        </p>
        <p className="text-xs text-red-300 max-w-md">{loadError}</p>
      </div>
    );
  }

  const needsSetup =
    !isProfileComplete(settings.userProfile) || !settings.permissionsWizardDone;

  if (needsSetup) {
    return <SetupGate />;
  }

  return (
    <div className="min-h-[100dvh] bg-[#111111] text-[#FFFFFF] flex flex-col">
      <Header />
      <ReminderBanner />

      {completionFeedback && (
        <div
          role="status"
          aria-live="polite"
          className="max-w-5xl w-full mx-auto px-4 pt-3"
        >
          <div className="rounded-2xl bg-[#D7FF3F] text-[#111111] px-4 py-3 flex items-center justify-between gap-3">
            <span className="font-display font-extrabold text-sm">
              {completionFeedback.message}
            </span>
            <button
              type="button"
              onClick={dismissCompletionFeedback}
              className="text-xs font-bold underline underline-offset-2 shrink-0 min-h-[36px] px-2"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 pt-5 pb-32">
        {activeTab === 'hoje' && (
          <HojeView onOpenQuickCreate={() => setCreateMode('quick')} />
        )}
        {activeTab === 'disciplina' && <DisciplinaView />}
        {activeTab === 'evolucao' && <DesempenhoView />}
        {activeTab === 'historico' && <HistoricoView />}
        {activeTab === 'ajustes' && <ConfiguracoesView />}
      </main>

      <BottomNav onOpenNewTask={() => setCreateMode('quick')} />

      {createMode === 'quick' && (
        <QuickTaskModal
          defaultDateKey={selectedDate}
          onClose={() => setCreateMode('none')}
          onOpenFullForm={() => setCreateMode('full')}
        />
      )}

      {createMode === 'full' && (
        <TaskFormModal
          defaultDateKey={selectedDate}
          onClose={() => setCreateMode('none')}
        />
      )}

      {overlay?.type === 'execucao' && (
        <ExecucaoView occurrenceId={overlay.occurrenceId} />
      )}

      {overlay?.type === 'xiaomi_guide' && (
        <XiaomiGuideModal onClose={() => setOverlay(null)} />
      )}

      {overlay?.type === 'ics_import' && (
        <IcsImportModal onClose={() => setOverlay(null)} />
      )}
    </div>
  );
};

export default function App() {
  return (
    <AvittaProvider>
      <AvittaShell />
    </AvittaProvider>
  );
}
