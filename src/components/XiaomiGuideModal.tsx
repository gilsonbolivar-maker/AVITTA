import {
  AlertTriangle,
  BatteryCharging,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
  Zap,
} from 'lucide-react';
import React, { useState } from 'react';
import { useAvitta } from '../context/AvittaContext';
import {
  isNativeAndroid,
  openNativeAccessibilitySettings,
  openNativeAppSettings,
  openNativeAutostartSettings,
  openNativeBatterySettings,
} from '../services/nativeBlocker';

interface XiaomiGuideModalProps {
  onClose: () => void;
}

export const XiaomiGuideModal: React.FC<XiaomiGuideModalProps> = ({ onClose }) => {
  const { nativeStatus, refreshNativeStatus, updateSettings } = useAvitta();
  const [checking, setChecking] = useState(false);
  const [autostartHint, setAutostartHint] = useState<string | null>(null);
  const isNative = isNativeAndroid();

  const handleRecheck = async () => {
    setChecking(true);
    try {
      await refreshNativeStatus();
    } finally {
      setChecking(false);
    }
  };

  const handleOpenAutostart = async () => {
    const opened = await openNativeAutostartSettings();
    if (opened === 'app_settings') {
      setAutostartHint(
        'O atalho direto de Início automático não foi aceito por esta versão da MIUI/HyperOS. Abrimos os detalhes do AVITTA — procure "Início automático" ou "Autostart".'
      );
    } else {
      setAutostartHint(null);
    }
  };

  const handleDeclineBlocking = async () => {
    await updateSettings({
      disciplineSimulationEnabled: false,
      xiaomiGuideDismissed: true,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="xiaomi-guide-title"
    >
      <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-[#111111] border border-[#353941] rounded-t-3xl sm:rounded-3xl text-[#FFFFFF] p-5 pb-safe space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#353941] flex items-center justify-center shrink-0">
              <Smartphone className="w-6 h-6 text-[#D7FF3F]" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="xiaomi-guide-title"
                className="font-display font-extrabold text-lg text-[#FFFFFF]"
              >
                Guia Xiaomi 12 Lite (MIUI / HyperOS)
              </h2>
              <p className="text-xs text-[#B8BEC8]">
                Passos opcionais para o bloqueio voluntário funcionar de forma estável no aparelho.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar guia Xiaomi"
            className="min-w-[48px] min-h-[48px] rounded-2xl bg-[#353941] flex items-center justify-center text-[#FFFFFF]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Painel de verificação ao vivo */}
        <div className="rounded-2xl bg-[#353941] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#B8BEC8]">
              Estado verificado no aparelho
            </span>
            <button
              type="button"
              onClick={() => void handleRecheck()}
              className="min-h-[40px] px-3 rounded-xl bg-[#25282E] text-xs font-bold text-[#D7FF3F] flex items-center gap-1.5"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Verificar agora
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-xl bg-[#25282E] p-3 flex items-center gap-2">
              {nativeStatus?.serviceEnabled ? (
                <CheckCircle2 className="w-4 h-4 text-[#D7FF3F] shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
              )}
              <div>
                <p className="font-bold text-[#FFFFFF]">Acessibilidade</p>
                <p className="text-[#B8BEC8]">
                  {isNative
                    ? nativeStatus?.serviceEnabled
                      ? 'Autorizada'
                      : 'Pendente'
                    : 'Apenas no APK Android'}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-[#25282E] p-3 flex items-center gap-2">
              {nativeStatus?.ignoringBatteryOptimizations ? (
                <CheckCircle2 className="w-4 h-4 text-[#D7FF3F] shrink-0" />
              ) : (
                <BatteryCharging className="w-4 h-4 text-amber-300 shrink-0" />
              )}
              <div>
                <p className="font-bold text-[#FFFFFF]">Bateria livre</p>
                <p className="text-[#B8BEC8]">
                  {isNative
                    ? nativeStatus?.ignoringBatteryOptimizations
                      ? 'Sem restrições'
                      : 'Pode suspender'
                    : 'Apenas no APK Android'}
                </p>
              </div>
            </div>
          </div>

          {nativeStatus?.manufacturer && (
            <p className="text-[11px] text-[#B8BEC8]">
              Aparelho detectado: {nativeStatus.manufacturer} {nativeStatus.model} (Android SDK{' '}
              {nativeStatus.androidSdkInt})
            </p>
          )}
        </div>

        {/* Passo 1 */}
        <div className="rounded-2xl bg-[#353941] p-4 space-y-3">
          <div className="flex items-start gap-3">
            <span className="w-7 h-7 rounded-full bg-[#D7FF3F] text-[#111111] font-extrabold text-sm flex items-center justify-center shrink-0">
              1
            </span>
            <div className="space-y-1 flex-1">
              <h3 className="font-display font-bold text-sm text-[#FFFFFF]">
                Se aparecer “Configuração restrita” ao instalar via APK
              </h3>
              <p className="text-xs text-[#B8BEC8] leading-relaxed">
                Em Android 13/14 da Xiaomi, arquivos APK instalados manualmente bloqueiam o botão de Acessibilidade na primeira tentativa.
              </p>
              <div className="rounded-xl bg-[#25282E] p-3 text-xs text-[#FFFFFF] space-y-1">
                <p className="font-semibold text-[#D7FF3F]">Caminho ilustrativo no sistema:</p>
                <p>Configurações → Apps → Gerenciar apps → AVITTA → Menu (⋮) → Permitir configurações restritas.</p>
                <p className="text-[11px] text-[#B8BEC8]">
                  Nota: os rótulos exatos podem variar conforme a versão da MIUI ou HyperOS.
                </p>
              </div>
            </div>
          </div>
          {isNative && (
            <button
              type="button"
              onClick={() => void openNativeAppSettings()}
              className="w-full min-h-[48px] rounded-xl bg-[#25282E] hover:bg-[#1E2126] text-[#D7FF3F] font-bold text-sm flex items-center justify-center gap-2"
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              Abrir detalhes do AVITTA
            </button>
          )}
        </div>

        {/* Passo 2 */}
        <div className="rounded-2xl bg-[#353941] p-4 space-y-3">
          <div className="flex items-start gap-3">
            <span className="w-7 h-7 rounded-full bg-[#D7FF3F] text-[#111111] font-extrabold text-sm flex items-center justify-center shrink-0">
              2
            </span>
            <div className="space-y-1 flex-1">
              <h3 className="font-display font-bold text-sm text-[#FFFFFF]">
                Autorizar o serviço de Acessibilidade do AVITTA
              </h3>
              <p className="text-xs text-[#B8BEC8] leading-relaxed">
                Entre em Apps baixados / Serviços transferidos por download, selecione <b>AVITTA</b> e ative a chave principal.
              </p>
            </div>
          </div>
          {isNative && (
            <button
              type="button"
              onClick={() => void openNativeAccessibilitySettings()}
              className="w-full min-h-[48px] rounded-xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm flex items-center justify-center gap-2"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              Abrir Acessibilidade do sistema
            </button>
          )}
        </div>

        {/* Passo 3 */}
        <div className="rounded-2xl bg-[#353941] p-4 space-y-3">
          <div className="flex items-start gap-3">
            <span className="w-7 h-7 rounded-full bg-[#D7FF3F] text-[#111111] font-extrabold text-sm flex items-center justify-center shrink-0">
              3
            </span>
            <div className="space-y-1 flex-1">
              <h3 className="font-display font-bold text-sm text-[#FFFFFF]">
                Início automático e Economia de bateria
              </h3>
              <p className="text-xs text-[#B8BEC8] leading-relaxed">
                A Xiaomi encerra apps em segundo plano para poupar bateria. Para manter lembretes e bloqueios ativos mesmo com a tela fechada:
              </p>
              <ul className="text-xs text-[#FFFFFF] list-disc pl-4 space-y-1">
                <li>Ative <b>Início automático em segundo plano</b> para o AVITTA.</li>
                <li>Em Economia de bateria, selecione <b>Sem restrições</b>.</li>
              </ul>
            </div>
          </div>

          {autostartHint && (
            <p className="text-xs text-amber-200 bg-[#25282E] rounded-xl p-2.5">
              {autostartHint}
            </p>
          )}

          {isNative && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleOpenAutostart()}
                className="min-h-[48px] px-3 rounded-xl bg-[#25282E] text-[#FFFFFF] font-bold text-xs flex items-center justify-center gap-2"
              >
                <Zap className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                Início automático
              </button>
              <button
                type="button"
                onClick={() => void openNativeBatterySettings()}
                className="min-h-[48px] px-3 rounded-xl bg-[#25282E] text-[#FFFFFF] font-bold text-xs flex items-center justify-center gap-2"
              >
                <BatteryCharging className="w-4 h-4 text-[#D7FF3F]" aria-hidden="true" />
                Economia de bateria
              </button>
            </div>
          )}
        </div>

        {/* Riscos, transparência e recusa voluntária */}
        <div className="rounded-2xl bg-[#25282E] border border-[#353941] p-4 space-y-2">
          <p className="text-xs font-bold text-[#FFFFFF]">Transparência e limites</p>
          <p className="text-xs text-[#B8BEC8] leading-relaxed">
            O AVITTA não promete bloqueio absoluto: o usuário pode desativar a Acessibilidade pelo sistema ou recusar este recurso a qualquer momento. O serviço não lê textos, senhas nem salva histórico de aplicativos abertos; apenas detecta se um dos apps escolhidos entrou em foco enquanto há compromisso vencido. Chamadas, emergência, configurações e o próprio AVITTA seguem sempre liberados.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[48px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm"
          >
            Concluir leitura
          </button>
          <button
            type="button"
            onClick={() => void handleDeclineBlocking()}
            className="min-h-[48px] px-4 rounded-2xl bg-[#353941] text-[#FFFFFF] font-semibold text-sm"
          >
            Recusar bloqueio
          </button>
        </div>
      </div>
    </div>
  );
};
