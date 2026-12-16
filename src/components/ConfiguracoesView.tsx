import {
  ArrowLeft,
  Bell,
  Camera,
  CheckCircle2,
  Download,
  Plus,
  RotateCcw,
  ShieldAlert,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { DEFAULT_DISTRACTIONS, DISCIPLINE_CONFIG } from '../config/disciplineConfig';
import { useAvitta } from '../context/AvittaContext';
import {
  getCameraPermissionState,
  getNotificationPermissionState,
  PermissionVisualState,
  requestNotificationPermissionOnUserAction,
} from '../services/notificationsService';
import { usePWAInstall } from '../services/pwaInstall';
import { AvittaLogo } from './AvittaLogo';

function permissionLabel(state: PermissionVisualState): string {
  switch (state) {
    case 'granted':
      return 'Permitida';
    case 'denied':
      return 'Negada / Bloqueada';
    case 'prompt':
      return 'Não solicitada';
    case 'unsupported':
      return 'Indisponível neste navegador';
  }
}

interface LargeToggleProps {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

const LargeToggle: React.FC<LargeToggleProps> = ({
  id,
  label,
  description,
  checked,
  onChange,
}) => {
  return (
    <div className="flex items-center justify-between gap-4 py-1">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-sm font-semibold text-white cursor-pointer">
          {label}
        </label>
        {description && (
          <p className="text-xs text-[#C4CAD4] mt-0.5 leading-relaxed">
            {description}
          </p>
        )}
        <p className="text-[11px] font-semibold mt-1 text-[#D7FF3F]">
          Estado: {checked ? 'Ativado' : 'Desativado'}
        </p>
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-9 w-16 shrink-0 cursor-pointer rounded-full p-1 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-[#D7FF3F] ${
          checked ? 'bg-[#D7FF3F]' : 'bg-[#22252B] border border-[#4D5360]'
        }`}
      >
        <span
          className={`inline-block h-7 w-7 rounded-full transition-transform duration-200 ${
            checked
              ? 'translate-x-7 bg-[#111111]'
              : 'translate-x-0 bg-[#A8B0BC]'
          }`}
        />
      </button>
    </div>
  );
};

export const ConfiguracoesView: React.FC = () => {
  const {
    settings,
    updateSettings,
    setOverlay,
    clearAllData,
    removeExamples,
  } = useAvitta();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [notifState, setNotifState] = useState<PermissionVisualState>(() =>
    getNotificationPermissionState()
  );
  const [cameraState, setCameraState] = useState<PermissionVisualState>('prompt');
  const [cameraCheckNote, setCameraCheckNote] = useState<string | null>(null);
  const [newDistraction, setNewDistraction] = useState('');
  const [storageInfo, setStorageInfo] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearBusy, setClearBusy] = useState(false);

  useEffect(() => {
    void getCameraPermissionState().then(setCameraState);

    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      void navigator.storage
        .estimate()
        .then((est) => {
          if (est.usage !== undefined && est.quota !== undefined) {
            const usedMb = (est.usage / (1024 * 1024)).toFixed(1);
            const quotaMb = Math.round(est.quota / (1024 * 1024));
            setStorageInfo(`Uso local aproximado: ${usedMb} MB de ${quotaMb} MB disponíveis.`);
          }
        })
        .catch(() => {});
    }
  }, []);

  const handleRequestNotifications = async () => {
    const next = await requestNotificationPermissionOnUserAction();
    setNotifState(next);
  };

  const handleTestCamera = async () => {
    setCameraCheckNote(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraState('unsupported');
      setCameraCheckNote(
        'Acesso direto à câmera não suportado aqui. Você ainda pode usar o seletor de câmera do aparelho na Execução.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      for (const track of stream.getTracks()) track.stop();
      setCameraState('granted');
      setCameraCheckNote('Câmera verificada e liberada com sucesso.');
    } catch {
      const state = await getCameraPermissionState();
      setCameraState(state === 'granted' ? 'denied' : state);
      setCameraCheckNote(
        'Não foi possível acessar a câmera. Verifique as permissões do site no navegador.'
      );
    }
  };

  const handleAddDistraction = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newDistraction.trim();
    if (!trimmed) return;
    if (
      settings.distractions.some(
        (d) => d.toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      setNewDistraction('');
      return;
    }
    void updateSettings({
      distractions: [...settings.distractions, trimmed],
    });
    setNewDistraction('');
  };

  const handleRemoveDistraction = (name: string) => {
    void updateSettings({
      distractions: settings.distractions.filter((d) => d !== name),
    });
  };

  const handleRestoreDefaults = () => {
    void updateSettings({
      distractions: [...DEFAULT_DISTRACTIONS],
    });
  };

  const handleConfirmClearAll = async () => {
    if (clearBusy) return;
    setClearBusy(true);
    try {
      await clearAllData();
      setConfirmClearOpen(false);
      setOverlay(null);
    } finally {
      setClearBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 bg-[#111111] text-white flex flex-col overflow-hidden pt-safe pb-safe">
      <div className="border-b border-[#2A2D34] bg-[#181A1E] px-4 h-[54px] flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          onClick={() => setOverlay(null)}
          className="min-h-[44px] px-2 -ml-2 rounded-xl flex items-center gap-2 text-sm font-semibold text-white hover:bg-[#22252B]"
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          Voltar
        </button>
        <h1 className="font-display font-extrabold text-base text-white">
          Configurações
        </h1>
        <div className="w-10" aria-hidden="true" />
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="max-w-2xl mx-auto space-y-5 pb-10">
          {/* 1. Lembretes e Permissões */}
          <section className="bg-[#353941] rounded-3xl p-5 space-y-4">
            <h2 className="font-display font-extrabold text-base text-white">
              Lembretes e permissões
            </h2>

            <LargeToggle
              id="toggle-10min"
              label="Lembrete 10 minutos antes"
              description="Exibe aviso visual no aplicativo 10 min antes do horário programado."
              checked={settings.reminder10MinBeforeGlobal}
              onChange={(checked) =>
                void updateSettings({ reminder10MinBeforeGlobal: checked })
              }
            />

            <div className="border-t border-[#474C56]" />

            <LargeToggle
              id="toggle-attime"
              label="Lembrete no horário da tarefa"
              description="Destaca o compromisso quando chegar o momento de iniciar."
              checked={settings.reminderAtTimeGlobal}
              onChange={(checked) =>
                void updateSettings({ reminderAtTimeGlobal: checked })
              }
            />

            <div className="border-t border-[#474C56] pt-3 space-y-3">
              <div className="bg-[#22252B] rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white flex items-center gap-2">
                    <Bell className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                    Notificações do navegador
                  </span>
                  <span className="text-xs font-semibold text-[#D7FF3F]">
                    {permissionLabel(notifState)}
                  </span>
                </div>
                {notifState !== 'granted' && notifState !== 'unsupported' && (
                  <button
                    type="button"
                    onClick={() => void handleRequestNotifications()}
                    className="w-full min-h-[44px] rounded-xl bg-[#D7FF3F] text-[#111111] font-bold text-xs"
                  >
                    Ativar notificações do navegador
                  </button>
                )}
              </div>

              <div className="bg-[#22252B] rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white flex items-center gap-2">
                    <Camera className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                    Câmera do dispositivo
                  </span>
                  <span className="text-xs font-semibold text-[#D7FF3F]">
                    {permissionLabel(cameraState)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleTestCamera()}
                  className="w-full min-h-[44px] rounded-xl bg-[#353941] hover:bg-[#414650] text-white font-semibold text-xs"
                >
                  Verificar / solicitar câmera
                </button>
                {cameraCheckNote && (
                  <p className="text-[11px] text-[#C4CAD4]">{cameraCheckNote}</p>
                )}
              </div>

              <p className="text-xs text-[#C4CAD4] leading-relaxed">
                Limitação do PWA: sem servidor de Web Push ou ponte nativa, o
                navegador não garante alarmes exatos nem entrega de avisos com o
                aplicativo totalmente fechado. Ao abrir ou voltar ao AVITTA, os
                lembretes e pendências são recalculados na hora.
              </p>
            </div>
          </section>

          {/* 2. Modo Disciplina (Simulação) */}
          <section className="bg-[#353941] rounded-3xl p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="font-display font-extrabold text-base text-white">
                Modo Disciplina — ALMOST
              </h2>
              <p className="text-xs font-semibold text-[#D7FF3F]">
                Simulação — este PWA não bloqueia outros aplicativos
              </p>
            </div>

            <LargeToggle
              id="toggle-sim"
              label="Barreira simulada ativa"
              description={`Quando houver pendência no horário, a simulação intercepta distrações. Saídas de emergência (${DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES} min, ${DISCIPLINE_CONFIG.EMERGENCY_EXIT_MAX_PER_OCCURRENCE}x por ocorrência) ficam registradas no Histórico.`}
              checked={settings.disciplineSimulationEnabled}
              onChange={(checked) =>
                void updateSettings({ disciplineSimulationEnabled: checked })
              }
            />

            <div className="border-t border-[#474C56] pt-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">
                  Lista simulada de distrações ({settings.distractions.length})
                </span>
                <button
                  type="button"
                  onClick={handleRestoreDefaults}
                  className="min-h-[44px] px-2.5 rounded-xl text-xs font-semibold text-[#D7FF3F] hover:bg-[#22252B] flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Restaurar padrão
                </button>
              </div>

              {/* Removable Tags */}
              <div className="flex flex-wrap gap-2">
                {settings.distractions.map((item) => (
                  <span
                    key={item}
                    className="inline-flex items-center gap-1.5 bg-[#22252B] text-white text-xs font-medium pl-3 pr-1.5 py-1 rounded-xl border border-[#474C56]"
                  >
                    <span>{item}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveDistraction(item)}
                      aria-label={`Remover ${item}`}
                      className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-[#353941] text-[#C4CAD4] hover:text-white flex items-center justify-center"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>

              <form onSubmit={handleAddDistraction} className="flex gap-2">
                <input
                  type="text"
                  value={newDistraction}
                  onChange={(e) => setNewDistraction(e.target.value)}
                  placeholder="Adicionar distração (ex.: Threads)"
                  className="flex-1 min-h-[46px] rounded-xl bg-[#22252B] border border-[#474C56] focus:border-[#D7FF3F] focus:outline-none px-3.5 text-sm text-white placeholder:text-[#7B8494]"
                />
                <button
                  type="submit"
                  className="min-h-[46px] px-4 rounded-xl bg-[#D7FF3F] text-[#111111] font-bold text-xs flex items-center gap-1.5 shrink-0"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Adicionar
                </button>
              </form>

              <button
                type="button"
                onClick={() => setOverlay({ type: 'disciplina' })}
                className="w-full min-h-[46px] rounded-xl bg-[#22252B] hover:bg-[#2a2e36] text-[#D7FF3F] font-semibold text-xs flex items-center justify-center gap-2"
              >
                <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                Abrir tela de simulação do Modo Disciplina
              </button>
            </div>
          </section>

          {/* 3. Instalação no Celular (PWA) */}
          <section className="bg-[#353941] rounded-3xl p-5 space-y-4">
            <h2 className="font-display font-extrabold text-base text-white flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
              Instalação no celular (PWA)
            </h2>

            {isInstalled ? (
              <div className="bg-[#22252B] rounded-2xl p-3.5 flex items-center gap-2.5 text-xs text-[#D7FF3F] font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>AVITTA já está em execução como aplicativo instalado.</span>
              </div>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={() => void install()}
                className="w-full min-h-[48px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-bold text-sm flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                Instalar AVITTA na tela inicial
              </button>
            ) : (
              <p className="text-xs text-[#C4CAD4]">
                {isIOS
                  ? 'No iPhone, use o menu Compartilhar do Safari para instalar na Tela de Início.'
                  : 'Use o navegador em endereço HTTPS para habilitar o botão automático de instalação ou siga os passos abaixo.'}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-[#E2E6ED]">
              <div className="bg-[#22252B] rounded-2xl p-3.5 space-y-1.5">
                <p className="font-bold text-white">Android (Xiaomi / Chrome)</p>
                <p className="text-[#C4CAD4] leading-relaxed">
                  1. Abra o link HTTPS no Chrome.<br />
                  2. Toque no menu <strong>⋮</strong> no canto superior.<br />
                  3. Selecione <strong>Instalar aplicativo</strong> ou{' '}
                  <strong>Adicionar à tela inicial</strong>.
                </p>
              </div>
              <div className="bg-[#22252B] rounded-2xl p-3.5 space-y-1.5">
                <p className="font-bold text-white">iPhone (Safari)</p>
                <p className="text-[#C4CAD4] leading-relaxed">
                  1. Abra o link HTTPS no Safari.<br />
                  2. Toque em <strong>Compartilhar</strong> (ícone de seta para cima).<br />
                  3. Escolha <strong>Adicionar à Tela de Início</strong>.
                </p>
              </div>
            </div>
          </section>

          {/* 4. Privacidade e Dados Locais */}
          <section className="bg-[#353941] rounded-3xl p-5 space-y-3.5">
            <h2 className="font-display font-extrabold text-base text-white">
              Privacidade e dados locais
            </h2>
            <p className="text-xs text-[#E2E6ED] leading-relaxed">
              Todos os seus compromissos, fotos de evidência, cronômetros e
              histórico ficam armazenados exclusivamente no seu dispositivo
              (IndexedDB). Nenhuma informação é enviada a servidores, análises
              ou inteligência artificial.
            </p>
            <p className="text-xs text-amber-200 leading-relaxed">
              Aviso importante: limpar os dados do site ou o armazenamento do
              navegador apagará seus registros locais.
            </p>
            {storageInfo && (
              <p className="text-xs text-[#A8B0BC] tabular-nums">{storageInfo}</p>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              {settings.examplesActive && (
                <button
                  type="button"
                  onClick={() => void removeExamples()}
                  className="min-h-[46px] px-4 rounded-xl bg-[#22252B] hover:bg-[#2a2e36] text-white font-semibold text-xs"
                >
                  Remover exemplos opcionais
                </button>
              )}
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="min-h-[46px] px-4 rounded-xl bg-red-950/70 hover:bg-red-950 border border-red-400/50 text-red-200 font-semibold text-xs flex items-center justify-center gap-2"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                Apagar todos os dados locais
              </button>
            </div>
          </section>

          {/* 5. Sobre */}
          <section className="bg-[#353941] rounded-3xl p-5 space-y-3">
            <div className="flex items-center gap-3">
              <AvittaLogo size={42} />
              <div>
                <h2 className="font-display font-extrabold text-base text-white">
                  AVITTA
                </h2>
                <p className="text-xs font-semibold text-[#D7FF3F]">
                  Sua decisão. Sua ação.
                </p>
              </div>
            </div>
            <p className="text-sm font-semibold text-white">
              Uma criação de Ana Viana
            </p>
            <p className="text-xs text-[#C4CAD4] leading-relaxed">
              Versão PWA local-first construída com camadas isoladas de agenda,
              evidências, notificações e controle de restrição para futura
              evolução nativa em Capacitor, Kotlin e Swift.
            </p>
          </section>
        </div>
      </div>

      {/* Confirm Clear Local Data Modal */}
      {confirmClearOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-data-title"
        >
          <div className="w-full sm:max-w-md bg-[#1A1C21] border border-[#353941] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 pb-safe">
            <h3
              id="clear-data-title"
              className="font-display font-extrabold text-lg text-white"
            >
              Apagar todos os dados locais?
            </h3>
            <p className="text-xs text-[#C4CAD4] leading-relaxed">
              Esta ação removerá permanentemente todos os compromissos, fotos de
              evidência, histórico e preferências salvos neste navegador. Não há
              como desfazer.
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="flex-1 min-h-[46px] rounded-xl bg-[#22252B] text-white font-semibold text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={clearBusy}
                onClick={() => void handleConfirmClearAll()}
                className="flex-1 min-h-[46px] rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-sm disabled:opacity-60"
              >
                {clearBusy ? 'Apagando...' : 'Apagar tudo'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
