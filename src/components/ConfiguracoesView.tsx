import {
  Bell,
  Camera,
  CheckCircle2,
  Download,
  Edit3,
  FileUp,
  HelpCircle,
  Plus,
  RotateCcw,
  Shield,
  Smartphone,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { DEFAULT_DISTRACTIONS, DISCIPLINE_CONFIG } from '../config/disciplineConfig';
import { useAvitta } from '../context/AvittaContext';
import {
  ProfileValidationErrors,
  validateUserProfile,
} from '../domain/profileValidation';
import { formatDateBR, WEEKDAY_NAMES_SHORT } from '../domain/scheduleEngine';
import {
  isNativeAndroid,
  openNativeAccessibilitySettings,
} from '../services/nativeBlocker';
import {
  getCameraPermissionState,
  getNotificationPermissionStateAsync,
  PermissionVisualState,
  requestCameraPermissionOnUserAction,
  requestNotificationPermissionOnUserAction,
} from '../services/notificationsService';
import { usePWAInstall } from '../services/pwaInstall';
import type { RoutineSeries } from '../types/avitta';
import { AvittaLogo } from './AvittaLogo';
import { NativeBlockerCard } from './NativeBlockerCard';
import { TaskFormModal } from './TaskFormModal';

function permissionLabel(state: PermissionVisualState): string {
  switch (state) {
    case 'granted':
      return 'Autorizada';
    case 'denied':
      return 'Recusada no aparelho';
    case 'prompt':
      return 'Ainda não decidida';
    case 'unsupported':
      return 'Indisponível neste ambiente';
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
        <label
          htmlFor={id}
          className="block text-sm font-bold text-[#FFFFFF] cursor-pointer"
        >
          {label}
        </label>
        {description && (
          <p className="text-xs text-[#B8BEC8] mt-0.5 leading-relaxed">
            {description}
          </p>
        )}
        <p className="text-[11px] font-bold mt-1 text-[#D7FF3F]">
          {checked ? 'Ativado' : 'Desativado'}
        </p>
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-9 w-16 shrink-0 cursor-pointer rounded-full p-1 transition-colors ${
          checked ? 'bg-[#D7FF3F]' : 'bg-[#25282E] border border-[#4B515C]'
        }`}
      >
        <span
          className={`inline-block h-7 w-7 rounded-full transition-transform ${
            checked ? 'translate-x-7 bg-[#111111]' : 'translate-x-0 bg-[#8E95A2]'
          }`}
        />
      </button>
    </div>
  );
};

export const ConfiguracoesView: React.FC = () => {
  const {
    settings,
    series,
    standaloneReminders,
    updateSettings,
    saveUserProfile,
    setOverlay,
    clearAllData,
    removeExamples,
    loadOptionalExamples,
    toggleStandaloneReminder,
    deleteStandaloneReminder,
    nativeStatus,
    refreshNativeStatus,
  } = useAvitta();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isNative = isNativeAndroid();

  // Perfil local
  const [name, setName] = useState(settings.userProfile?.name ?? '');
  const [phone, setPhone] = useState(settings.userProfile?.phone ?? '');
  const [email, setEmail] = useState(settings.userProfile?.email ?? '');
  const [profileErrors, setProfileErrors] = useState<ProfileValidationErrors>({});
  const [profileSavedMsg, setProfileSavedMsg] = useState(false);

  const [notifState, setNotifState] = useState<PermissionVisualState>('prompt');
  const [cameraState, setCameraState] = useState<PermissionVisualState>('prompt');
  const [newDistraction, setNewDistraction] = useState('');
  const [storageInfo, setStorageInfo] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearBusy, setClearBusy] = useState(false);
  const [editingSeries, setEditingSeries] = useState<RoutineSeries | null>(null);

  useEffect(() => {
    void getNotificationPermissionStateAsync().then(setNotifState);
    void getCameraPermissionState().then(setCameraState);

    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      void navigator.storage
        .estimate()
        .then((est) => {
          if (est.usage !== undefined && est.quota !== undefined) {
            const usedMb = (est.usage / (1024 * 1024)).toFixed(1);
            const quotaMb = Math.round(est.quota / (1024 * 1024));
            setStorageInfo(`Espaço local usado: ${usedMb} MB de ${quotaMb} MB.`);
          }
        })
        .catch(() => {});
    }
  }, [nativeStatus]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSavedMsg(false);
    const errs = validateUserProfile({ name, phone, email });
    setProfileErrors(errs);
    if (Object.keys(errs).length > 0) return;

    await saveUserProfile({
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      updatedAt: Date.now(),
    });
    setProfileSavedMsg(true);
    window.setTimeout(() => setProfileSavedMsg(false), 3000);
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

  const handleRemoveDistraction = (appName: string) => {
    void updateSettings({
      distractions: settings.distractions.filter((d) => d !== appName),
    });
  };

  const handleConfirmClearAll = async () => {
    if (clearBusy) return;
    setClearBusy(true);
    try {
      await clearAllData();
      setConfirmClearOpen(false);
    } finally {
      setClearBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display font-extrabold text-2xl text-[#FFFFFF] tracking-tight">
          Ajustes
        </h1>
        <p className="text-xs text-[#B8BEC8] mt-0.5">
          Perfil local, permissões, aplicativos de pausa, lembretes e importação
        </p>
      </div>

      {/* 1. Perfil local */}
      <section className="bg-[#353941] rounded-3xl p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <User className="w-5 h-5 text-[#D7FF3F]" aria-hidden="true" />
          <div>
            <h2 className="font-display font-extrabold text-base text-[#FFFFFF]">
              Seu perfil neste aparelho
            </h2>
            <p className="text-xs text-[#B8BEC8]">
              Fica salvo apenas neste celular · não cria conta online
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveProfile} noValidate className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="cfg-name" className="text-xs font-bold text-[#FFFFFF]">
              Nome
            </label>
            <input
              id="cfg-name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[48px] rounded-2xl bg-[#25282E] border border-[#4B515C] focus:border-[#D7FF3F] focus:outline-none px-3.5 text-sm text-[#FFFFFF]"
            />
            {profileErrors.name && (
              <p className="text-xs text-red-300">{profileErrors.name}</p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="cfg-phone" className="text-xs font-bold text-[#FFFFFF]">
                Telefone
              </label>
              <input
                id="cfg-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full min-h-[48px] rounded-2xl bg-[#25282E] border border-[#4B515C] focus:border-[#D7FF3F] focus:outline-none px-3.5 text-sm text-[#FFFFFF]"
              />
              {profileErrors.phone && (
                <p className="text-xs text-red-300">{profileErrors.phone}</p>
              )}
            </div>

            <div className="space-y-1">
              <label htmlFor="cfg-email" className="text-xs font-bold text-[#FFFFFF]">
                E-mail
              </label>
              <input
                id="cfg-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full min-h-[48px] rounded-2xl bg-[#25282E] border border-[#4B515C] focus:border-[#D7FF3F] focus:outline-none px-3.5 text-sm text-[#FFFFFF]"
              />
              {profileErrors.email && (
                <p className="text-xs text-red-300">{profileErrors.email}</p>
              )}
            </div>
          </div>

          <button
            type="submit"
            className="w-full min-h-[48px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm"
          >
            Salvar alterações do perfil
          </button>

          {profileSavedMsg && (
            <p className="text-xs font-bold text-[#D7FF3F] text-center">
              Perfil atualizado neste celular.
            </p>
          )}
        </form>
      </section>

      {/* 2. Permissões e Lembretes */}
      <section className="bg-[#353941] rounded-3xl p-5 space-y-4">
        <h2 className="font-display font-extrabold text-base text-[#FFFFFF]">
          Lembretes e permissões
        </h2>

        <LargeToggle
          id="toggle-10min"
          label="Lembrete 10 minutos antes"
          description="Aviso antes do horário de cada compromisso."
          checked={settings.reminder10MinBeforeGlobal}
          onChange={(checked) =>
            void updateSettings({ reminder10MinBeforeGlobal: checked })
          }
        />

        <div className="border-t border-[#454A54]" />

        <LargeToggle
          id="toggle-attime"
          label="Lembrete no horário da tarefa"
          description="Destaca o compromisso na hora exata de começar."
          checked={settings.reminderAtTimeGlobal}
          onChange={(checked) =>
            void updateSettings({ reminderAtTimeGlobal: checked })
          }
        />

        <div className="border-t border-[#454A54] pt-3 space-y-3">
          <div className="bg-[#25282E] rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#FFFFFF] flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                Notificações
              </span>
              <span className="text-xs font-bold text-[#D7FF3F]">
                {permissionLabel(notifState)}
              </span>
            </div>
            {notifState !== 'granted' && notifState !== 'unsupported' && (
              <button
                type="button"
                onClick={async () => {
                  setNotifState(await requestNotificationPermissionOnUserAction());
                  if (isNative) void refreshNativeStatus();
                }}
                className="w-full min-h-[48px] rounded-xl bg-[#D7FF3F] text-[#111111] font-extrabold text-xs"
              >
                Autorizar notificações
              </button>
            )}
          </div>

          <div className="bg-[#25282E] rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#FFFFFF] flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                Câmera para provas
              </span>
              <span className="text-xs font-bold text-[#D7FF3F]">
                {permissionLabel(cameraState)}
              </span>
            </div>
            {cameraState !== 'granted' && cameraState !== 'unsupported' && (
              <button
                type="button"
                onClick={async () => {
                  setCameraState(await requestCameraPermissionOnUserAction());
                  if (isNative) void refreshNativeStatus();
                }}
                className="w-full min-h-[48px] rounded-xl bg-[#353941] text-[#FFFFFF] font-bold text-xs"
              >
                Solicitar permissão de câmera
              </button>
            )}
          </div>

          {isNative && (
            <div className="bg-[#25282E] rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#FFFFFF] flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                  Acessibilidade (bloqueio)
                </span>
                <span className="text-xs font-bold text-[#D7FF3F]">
                  {nativeStatus?.serviceEnabled ? 'Autorizada' : 'Pendente'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void openNativeAccessibilitySettings()}
                  className="min-h-[48px] rounded-xl bg-[#D7FF3F] text-[#111111] font-extrabold text-xs"
                >
                  Abrir Acessibilidade
                </button>
                <button
                  type="button"
                  onClick={() => setOverlay({ type: 'xiaomi_guide' })}
                  className="min-h-[48px] rounded-xl bg-[#353941] text-[#FFFFFF] font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <HelpCircle className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                  Guia Xiaomi 12 Lite
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 3. Apps selecionados e Disciplina */}
      <section className="bg-[#353941] rounded-3xl p-5 space-y-4">
        <div className="space-y-1">
          <h2 className="font-display font-extrabold text-base text-[#FFFFFF]">
            Bloqueio voluntário e aplicativos
          </h2>
          <p className="text-xs text-[#B8BEC8]">
            {isNative
              ? 'Pausa voluntária pela Acessibilidade do Android'
              : 'No navegador, apenas simulação visual para testar o fluxo'}
          </p>
        </div>

        <NativeBlockerCard
          onOpenXiaomiGuide={() => setOverlay({ type: 'xiaomi_guide' })}
        />

        <LargeToggle
          id="toggle-sim"
          label="Barreira voluntária ativa"
          description={`Pausa os aplicativos abaixo durante pendências vencidas. Saídas de emergência duram ${DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES} min (1x por ocorrência).`}
          checked={settings.disciplineSimulationEnabled}
          onChange={(checked) =>
            void updateSettings({ disciplineSimulationEnabled: checked })
          }
        />

        <div className="border-t border-[#454A54] pt-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#FFFFFF]">
              Apps escolhidos ({settings.distractions.length})
            </span>
            <button
              type="button"
              onClick={() =>
                void updateSettings({ distractions: [...DEFAULT_DISTRACTIONS] })
              }
              className="min-h-[44px] px-2.5 rounded-xl text-xs font-bold text-[#D7FF3F] flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Restaurar padrão
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {settings.distractions.map((item) => (
              <span
                key={item}
                className="inline-flex items-center gap-1.5 bg-[#25282E] text-[#FFFFFF] text-xs font-semibold pl-3 pr-1.5 py-1 rounded-xl"
              >
                <span>{item}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveDistraction(item)}
                  aria-label={`Remover ${item}`}
                  className="min-h-[36px] min-w-[36px] rounded-lg text-[#B8BEC8] hover:text-red-300 flex items-center justify-center"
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
              placeholder="Adicionar app (ex.: Threads)"
              className="flex-1 min-h-[48px] rounded-2xl bg-[#25282E] border border-[#4B515C] focus:border-[#D7FF3F] focus:outline-none px-3.5 text-sm text-[#FFFFFF] placeholder:text-[#8E95A2]"
            />
            <button
              type="submit"
              className="min-h-[48px] px-4 rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-xs flex items-center gap-1.5 shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Adicionar
            </button>
          </form>
        </div>
      </section>

      {/* 4. Importação local .ics, Séries e Lembretes avulsos */}
      <section className="bg-[#353941] rounded-3xl p-5 space-y-4">
        <h2 className="font-display font-extrabold text-base text-[#FFFFFF]">
          Agenda, importação e séries
        </h2>

        <button
          type="button"
          onClick={() => setOverlay({ type: 'ics_import' })}
          className="w-full min-h-[50px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm flex items-center justify-center gap-2"
        >
          <FileUp className="w-4 h-4" aria-hidden="true" />
          Importar agenda local (.ics)
        </button>

        {standaloneReminders.length > 0 && (
          <div className="space-y-2 pt-1">
            <p className="text-xs font-bold text-[#B8BEC8]">
              Lembretes avulsos ({standaloneReminders.length})
            </p>
            {standaloneReminders.map((rem) => (
              <div
                key={rem.id}
                className="rounded-2xl bg-[#25282E] px-3.5 py-2.5 flex items-center justify-between gap-2"
              >
                <button
                  type="button"
                  onClick={() => void toggleStandaloneReminder(rem.id)}
                  className="text-left min-w-0 flex-1 min-h-[44px] flex flex-col justify-center"
                >
                  <span
                    className={`text-xs font-bold truncate ${
                      rem.enabled ? 'text-[#FFFFFF]' : 'text-[#8E95A2] line-through'
                    }`}
                  >
                    {rem.title}
                  </span>
                  <span className="text-[11px] text-[#B8BEC8] tabular-nums">
                    {formatDateBR(rem.dateKey)} às {rem.time} ·{' '}
                    {rem.enabled ? 'Ativo' : 'Pausado'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void deleteStandaloneReminder(rem.id)}
                  aria-label={`Excluir ${rem.title}`}
                  className="min-w-[44px] min-h-[44px] rounded-xl text-[#B8BEC8] hover:text-red-300 flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="border-t border-[#454A54] pt-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#B8BEC8]">
              Séries e compromissos salvos ({series.length})
            </p>
            {settings.examplesActive ? (
              <button
                type="button"
                onClick={() => void removeExamples()}
                className="text-xs font-bold text-red-300 min-h-[36px] px-2"
              >
                Remover exemplos
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void loadOptionalExamples()}
                className="text-xs font-bold text-[#D7FF3F] flex items-center gap-1 min-h-[36px] px-2"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                Carregar exemplos
              </button>
            )}
          </div>

          {series.length === 0 ? (
            <p className="text-xs text-[#8E95A2]">Nenhuma série cadastrada ainda.</p>
          ) : (
            <div className="space-y-2">
              {series.map((s) => (
                <div
                  key={s.id}
                  className="rounded-2xl bg-[#25282E] p-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#FFFFFF] truncate">
                      {s.title}
                    </p>
                    <p className="text-[11px] text-[#B8BEC8] tabular-nums">
                      {s.time} ·{' '}
                      {s.recurrenceType === 'once'
                        ? `Única (${formatDateBR(s.startDate)})`
                        : s.recurrenceType === 'daily'
                        ? 'Diária'
                        : `Semanal (${s.weekdays
                            .map((d) => WEEKDAY_NAMES_SHORT[d])
                            .join(', ')})`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingSeries(s)}
                    aria-label={`Editar série ${s.title}`}
                    className="min-w-[44px] min-h-[44px] rounded-xl bg-[#353941] text-[#D7FF3F] flex items-center justify-center shrink-0"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 5. Instalação no celular (oculta dentro do APK Android) */}
      {!isNative && (
        <section className="bg-[#353941] rounded-3xl p-5 space-y-4">
          <h2 className="font-display font-extrabold text-base text-[#FFFFFF] flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
            Usar como aplicativo no celular
          </h2>

          {isInstalled ? (
            <div className="bg-[#25282E] rounded-2xl p-3.5 flex items-center gap-2.5 text-xs text-[#D7FF3F] font-bold">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>AVITTA já está em execução instalado na tela inicial.</span>
            </div>
          ) : isInstallable ? (
            <button
              type="button"
              onClick={() => void install()}
              className="w-full min-h-[48px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Adicionar à tela inicial
            </button>
          ) : (
            <p className="text-xs text-[#B8BEC8] leading-relaxed">
              {isIOS
                ? 'No iPhone, toque em Compartilhar no Safari e escolha “Adicionar à Tela de Início”.'
                : 'No Chrome do Android, abra o menu (⋮) e toque em “Instalar aplicativo” ou “Adicionar à tela inicial”.'}
            </p>
          )}
        </section>
      )}

      {/* 6. Privacidade, Sobre o AVITTA e Apagar tudo */}
      <section className="bg-[#353941] rounded-3xl p-5 space-y-4">
        <div className="flex items-center gap-3">
          <AvittaLogo size={44} />
          <div>
            <h2 className="font-display font-extrabold text-base text-[#FFFFFF]">
              Sobre o AVITTA
            </h2>
            <p className="text-xs font-bold text-[#D7FF3F]">
              Sua decisão. Sua ação.
            </p>
          </div>
        </div>

        <div className="space-y-2 text-xs text-[#B8BEC8] leading-relaxed">
          <p className="text-sm font-bold text-[#FFFFFF]">
            Uma criação de Ana Viana · Versão 1.0.2
          </p>
          <p>
            O AVITTA ajuda você a cumprir o que decidiu fazer. Não basta lembrar: na hora marcada, o compromisso ganha foco, pede uma foto de comprovação e registra sua evolução de verdade.
          </p>
          <p>
            Todos os seus compromissos, fotos, perfil e histórico ficam guardados apenas neste aparelho. Nenhuma informação é enviada a servidores ou compartilhada com terceiros.
          </p>
          {storageInfo && (
            <p className="text-[#8E95A2] tabular-nums">{storageInfo}</p>
          )}
        </div>

        <button
          type="button"
          onClick={() => setConfirmClearOpen(true)}
          className="w-full min-h-[48px] px-4 rounded-2xl bg-red-950/60 border border-red-400/50 text-red-200 font-bold text-xs flex items-center justify-center gap-2"
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
          Apagar todos os dados locais
        </button>
      </section>

      {editingSeries && (
        <TaskFormModal
          editingSeries={editingSeries}
          onClose={() => setEditingSeries(null)}
        />
      )}

      {/* Modal confirmar apagar todos os dados */}
      {confirmClearOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-data-title"
        >
          <div className="w-full sm:max-w-md bg-[#111111] border border-[#353941] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 pb-safe text-[#FFFFFF]">
            <h3
              id="clear-data-title"
              className="font-display font-extrabold text-lg text-[#FFFFFF]"
            >
              Apagar todos os dados locais?
            </h3>
            <p className="text-xs text-[#B8BEC8] leading-relaxed">
              Esta ação apaga compromissos, fotos de evidência, lembretes, perfil e preferências deste aparelho, cancela todos os avisos agendados e desliga o bloqueio. Não é possível desfazer.
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="flex-1 min-h-[48px] rounded-2xl bg-[#353941] text-[#FFFFFF] font-semibold text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={clearBusy}
                onClick={() => void handleConfirmClearAll()}
                className="flex-1 min-h-[48px] rounded-2xl bg-red-600 text-white font-extrabold text-sm disabled:opacity-60"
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
