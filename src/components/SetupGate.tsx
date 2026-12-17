import {
  Bell,
  Camera,
  CheckCircle2,
  ChevronRight,
  HelpCircle,
  Lock,
  Shield,
  Smartphone,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useAvitta } from '../context/AvittaContext';
import {
  getMissingProfileFields,
  ProfileValidationErrors,
  validateUserProfile,
} from '../domain/profileValidation';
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
import { AvittaLogo } from './AvittaLogo';
import { XiaomiGuideModal } from './XiaomiGuideModal';

type WizardStep = 'profile' | 'camera' | 'notifications' | 'accessibility';

function labelPermissionStatus(state: PermissionVisualState): {
  label: string;
  tone: string;
} {
  if (state === 'granted') {
    return { label: 'Autorizada', tone: 'text-[#D7FF3F]' };
  }
  if (state === 'denied') {
    return { label: 'Recusada no aparelho', tone: 'text-amber-300' };
  }
  if (state === 'unsupported') {
    return { label: 'Indisponível neste ambiente', tone: 'text-[#B8BEC8]' };
  }
  return { label: 'Ainda não decidida', tone: 'text-[#FFFFFF]' };
}

export const SetupGate: React.FC = () => {
  const {
    settings,
    series,
    saveUserProfile,
    completePermissionsWizard,
    nativeStatus,
    refreshNativeStatus,
  } = useAvitta();

  const missingFields = getMissingProfileFields(settings.userProfile);
  const needsProfile = missingFields.length > 0;
  const hasExistingRoutine = series.length > 0;

  const [step, setStep] = useState<WizardStep>(() =>
    needsProfile ? 'profile' : 'camera'
  );

  const [name, setName] = useState(settings.userProfile?.name ?? '');
  const [phone, setPhone] = useState(settings.userProfile?.phone ?? '');
  const [email, setEmail] = useState(settings.userProfile?.email ?? '');
  const [errors, setErrors] = useState<ProfileValidationErrors>({});
  const [saving, setSaving] = useState(false);

  const [cameraState, setCameraState] = useState<PermissionVisualState>('prompt');
  const [notifState, setNotifState] = useState<PermissionVisualState>('prompt');
  const [showXiaomiGuide, setShowXiaomiGuide] = useState(false);

  const isNative = isNativeAndroid();

  useEffect(() => {
    void getCameraPermissionState().then(setCameraState);
    void getNotificationPermissionStateAsync().then(setNotifState);
  }, []);

  useEffect(() => {
    if (needsProfile) {
      setStep('profile');
    }
  }, [needsProfile]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const fieldsToCheck = hasExistingRoutine
      ? missingFields
      : (['name', 'phone', 'email'] as const);
    const validation = validateUserProfile(
      { name, phone, email },
      [...fieldsToCheck]
    );
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;

    setSaving(true);
    try {
      await saveUserProfile({
        name: (name || settings.userProfile?.name || '').trim(),
        phone: (phone || settings.userProfile?.phone || '').trim(),
        email: (email || settings.userProfile?.email || '').trim(),
        updatedAt: Date.now(),
      });
      if (!settings.permissionsWizardDone) {
        setStep('camera');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCameraAuthorize = async () => {
    const result = await requestCameraPermissionOnUserAction();
    setCameraState(result);
    if (isNative) void refreshNativeStatus();
  };

  const handleNotifAuthorize = async () => {
    const result = await requestNotificationPermissionOnUserAction();
    setNotifState(result);
    if (isNative) void refreshNativeStatus();
  };

  const finishWizard = async () => {
    await completePermissionsWizard();
  };

  const totalPermSteps = isNative ? 3 : 2;
  const currentPermIndex =
    step === 'camera' ? 1 : step === 'notifications' ? 2 : step === 'accessibility' ? 3 : 0;

  const camStatus = labelPermissionStatus(cameraState);
  const notStatus = labelPermissionStatus(notifState);

  return (
    <div className="min-h-[100dvh] bg-[#111111] text-[#FFFFFF] flex flex-col justify-center px-4 py-8 pb-safe">
      <div className="w-full max-w-md mx-auto space-y-6">
        {/* Identidade oficial na abertura */}
        <header className="flex flex-col items-center text-center space-y-2.5">
          <AvittaLogo size={68} />
          <h1 className="font-display font-extrabold text-3xl tracking-tight text-[#FFFFFF]">
            AVITTA
          </h1>
          <p className="text-base font-bold text-[#D7FF3F]">
            Sua decisão. Sua ação.
          </p>
          <p className="text-sm text-[#B8BEC8]">
            Não basta lembrar. É preciso cumprir.
          </p>
        </header>

        {/* ETAPA 1: Perfil local */}
        {step === 'profile' && (
          <form
            onSubmit={handleSaveProfile}
            noValidate
            className="bg-[#353941] rounded-3xl p-5 space-y-4"
          >
            <div className="space-y-1">
              <h2 className="font-display font-extrabold text-lg text-[#FFFFFF]">
                {hasExistingRoutine
                  ? 'Complete seu perfil local'
                  : 'Seus dados nesta agenda'}
              </h2>
              <p className="text-xs text-[#B8BEC8] leading-relaxed">
                {hasExistingRoutine
                  ? 'Suas tarefas e histórico já gravados continuam intactos. Falta apenas preencher os campos abaixo.'
                  : 'Preencha para personalizar sua saudação e agenda no aparelho.'}
              </p>
            </div>

            {(!hasExistingRoutine || missingFields.includes('name')) && (
              <div className="space-y-1.5">
                <label
                  htmlFor="profile-name"
                  className="block text-sm font-semibold text-[#FFFFFF]"
                >
                  Nome
                </label>
                <input
                  id="profile-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Como você quer ser chamada"
                  className="w-full min-h-[48px] rounded-2xl bg-[#25282E] border border-[#4B515C] px-4 text-base text-[#FFFFFF] placeholder:text-[#8E95A2] focus:outline-none focus:border-[#D7FF3F]"
                />
                {errors.name && (
                  <p className="text-xs text-red-300 font-medium">{errors.name}</p>
                )}
              </div>
            )}

            {(!hasExistingRoutine || missingFields.includes('phone')) && (
              <div className="space-y-1.5">
                <label
                  htmlFor="profile-phone"
                  className="block text-sm font-semibold text-[#FFFFFF]"
                >
                  Telefone
                </label>
                <input
                  id="profile-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(11) 99999-9999"
                  className="w-full min-h-[48px] rounded-2xl bg-[#25282E] border border-[#4B515C] px-4 text-base text-[#FFFFFF] placeholder:text-[#8E95A2] focus:outline-none focus:border-[#D7FF3F]"
                />
                {errors.phone && (
                  <p className="text-xs text-red-300 font-medium">{errors.phone}</p>
                )}
              </div>
            )}

            {(!hasExistingRoutine || missingFields.includes('email')) && (
              <div className="space-y-1.5">
                <label
                  htmlFor="profile-email"
                  className="block text-sm font-semibold text-[#FFFFFF]"
                >
                  E-mail
                </label>
                <input
                  id="profile-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="seu@email.com"
                  className="w-full min-h-[48px] rounded-2xl bg-[#25282E] border border-[#4B515C] px-4 text-base text-[#FFFFFF] placeholder:text-[#8E95A2] focus:outline-none focus:border-[#D7FF3F]"
                />
                {errors.email && (
                  <p className="text-xs text-red-300 font-medium">{errors.email}</p>
                )}
              </div>
            )}

            <div className="rounded-2xl bg-[#25282E] p-3 flex items-start gap-2.5 text-xs text-[#B8BEC8]">
              <Lock className="w-4 h-4 text-[#D7FF3F] shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                Este cadastro fica salvo apenas neste celular. Ele não cria conta online, não envia dados para servidores e não compartilha informações com terceiros. Você pode editar tudo depois em Ajustes.
              </p>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[52px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-base flex items-center justify-center gap-2 active:scale-[0.99] transition-transform disabled:opacity-60"
            >
              {saving ? 'Salvando...' : 'Continuar'}
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </form>
        )}

        {/* ETAPA 2A: Câmera (uma decisão por tela) */}
        {step === 'camera' && (
          <section
            aria-label="Autorização de câmera"
            className="bg-[#353941] rounded-3xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between text-xs text-[#B8BEC8]">
              <span>
                Permissão {currentPermIndex} de {totalPermSteps}
              </span>
              <span className={`font-bold ${camStatus.tone}`}>{camStatus.label}</span>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#25282E] flex items-center justify-center shrink-0">
                <Camera className="w-6 h-6 text-[#D7FF3F]" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display font-extrabold text-lg text-[#FFFFFF]">
                  Câmera para comprovar tarefas
                </h2>
                <p className="text-xs text-[#B8BEC8]">
                  Toda conclusão de compromisso no AVITTA pede uma foto registrada na hora.
                </p>
              </div>
            </div>

            <p className="text-xs text-[#B8BEC8] leading-relaxed bg-[#25282E] rounded-2xl p-3">
              As fotos ficam guardadas somente no armazenamento local deste aparelho. Não pedimos acesso amplo à sua galeria — basta autorizar a câmera quando quiser capturar a prova. Se preferir decidir depois, você ainda pode consultar sua agenda normalmente.
            </p>

            <div className="space-y-2.5 pt-1">
              {cameraState !== 'granted' ? (
                <button
                  type="button"
                  onClick={() => void handleCameraAuthorize()}
                  className="w-full min-h-[52px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-base flex items-center justify-center gap-2"
                >
                  <Camera className="w-5 h-5" aria-hidden="true" />
                  Autorizar câmera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStep('notifications')}
                  className="w-full min-h-[52px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-base flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                  Próximo: Notificações
                </button>
              )}

              <button
                type="button"
                onClick={() => setStep('notifications')}
                className="w-full min-h-[48px] rounded-2xl bg-[#25282E] text-[#FFFFFF] font-semibold text-sm"
              >
                {cameraState === 'granted' ? 'Avançar' : 'Agora não (decidir depois)'}
              </button>
            </div>
          </section>
        )}

        {/* ETAPA 2B: Notificações (uma decisão por tela) */}
        {step === 'notifications' && (
          <section
            aria-label="Autorização de notificações"
            className="bg-[#353941] rounded-3xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between text-xs text-[#B8BEC8]">
              <span>
                Permissão {currentPermIndex} de {totalPermSteps}
              </span>
              <span className={`font-bold ${notStatus.tone}`}>{notStatus.label}</span>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#25282E] flex items-center justify-center shrink-0">
                <Bell className="w-6 h-6 text-[#D7FF3F]" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display font-extrabold text-lg text-[#FFFFFF]">
                  Notificações para lembrar
                </h2>
                <p className="text-xs text-[#B8BEC8]">
                  Avisos 10 minutos antes e no horário exato de cada compromisso.
                </p>
              </div>
            </div>

            <p className="text-xs text-[#B8BEC8] leading-relaxed bg-[#25282E] rounded-2xl p-3">
              {isNative
                ? 'Os alarmes são agendados localmente no seu Android e tocam mesmo com a tela fechada. Tocar no lembrete abre o compromisso certo.'
                : 'No navegador, os avisos aparecem enquanto o app estiver em execução ou instalado.'}
            </p>

            <div className="space-y-2.5 pt-1">
              {notifState !== 'granted' ? (
                <button
                  type="button"
                  onClick={() => void handleNotifAuthorize()}
                  className="w-full min-h-[52px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-base flex items-center justify-center gap-2"
                >
                  <Bell className="w-5 h-5" aria-hidden="true" />
                  Autorizar notificações
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    isNative ? setStep('accessibility') : void finishWizard()
                  }
                  className="w-full min-h-[52px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-base flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                  {isNative ? 'Próximo: Bloqueio voluntário' : 'Entrar na agenda'}
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  isNative ? setStep('accessibility') : void finishWizard()
                }
                className="w-full min-h-[48px] rounded-2xl bg-[#25282E] text-[#FFFFFF] font-semibold text-sm"
              >
                {notifState === 'granted'
                  ? isNative
                    ? 'Avançar'
                    : 'Ir para o Início'
                  : isNative
                  ? 'Agora não (ver próximo)'
                  : 'Adiar e ir para a agenda'}
              </button>
            </div>
          </section>
        )}

        {/* ETAPA 2C: Acessibilidade (apenas no APK Android) */}
        {step === 'accessibility' && isNative && (
          <section
            aria-label="Autorização de Acessibilidade"
            className="bg-[#353941] rounded-3xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between text-xs text-[#B8BEC8]">
              <span>
                Permissão {currentPermIndex} de {totalPermSteps}
              </span>
              <span
                className={`font-bold ${
                  nativeStatus?.serviceEnabled ? 'text-[#D7FF3F]' : 'text-[#FFFFFF]'
                }`}
              >
                {nativeStatus?.serviceEnabled
                  ? 'Acessibilidade autorizada'
                  : 'Aguardando autorização'}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#25282E] flex items-center justify-center shrink-0">
                <Shield className="w-6 h-6 text-[#D7FF3F]" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display font-extrabold text-lg text-[#FFFFFF]">
                  Acessibilidade para pausar distrações
                </h2>
                <p className="text-xs text-[#B8BEC8]">
                  Recurso voluntário: pausa apenas os aplicativos que você escolher quando houver compromisso vencido.
                </p>
              </div>
            </div>

            <div className="text-xs text-[#B8BEC8] leading-relaxed bg-[#25282E] rounded-2xl p-3 space-y-1.5">
              <p>
                • Não lemos mensagens, senhas nem conteúdo de tela.
              </p>
              <p>
                • Ligações, emergência, Configurações e o AVITTA seguem sempre livres.
              </p>
              <p>
                • Você pode adiar agora, consultar sua agenda e configurar depois pelo Início ou por Disciplina.
              </p>
            </div>

            <div className="space-y-2.5 pt-1">
              {!nativeStatus?.serviceEnabled ? (
                <button
                  type="button"
                  onClick={() => void openNativeAccessibilitySettings()}
                  className="w-full min-h-[52px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-base flex items-center justify-center gap-2"
                >
                  <Smartphone className="w-5 h-5" aria-hidden="true" />
                  Abrir Acessibilidade do sistema
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void finishWizard()}
                  className="w-full min-h-[52px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-base flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                  Entrar na agenda
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowXiaomiGuide(true)}
                className="w-full min-h-[48px] rounded-2xl bg-[#25282E] text-[#D7FF3F] font-bold text-sm flex items-center justify-center gap-2"
              >
                <HelpCircle className="w-4 h-4" aria-hidden="true" />
                Ver guia Xiaomi 12 Lite
              </button>

              <button
                type="button"
                onClick={() => void finishWizard()}
                className="w-full min-h-[48px] rounded-2xl bg-[#25282E] text-[#FFFFFF] font-semibold text-sm"
              >
                {nativeStatus?.serviceEnabled
                  ? 'Ir para o Início'
                  : 'Adiar e ir para a agenda'}
              </button>
            </div>
          </section>
        )}

        <footer className="text-center text-xs text-[#B8BEC8]">
          Uma criação de Ana Viana · Dados salvos localmente neste celular
        </footer>
      </div>

      {showXiaomiGuide && (
        <XiaomiGuideModal onClose={() => setShowXiaomiGuide(false)} />
      )}
    </div>
  );
};
