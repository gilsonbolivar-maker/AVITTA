import { ShieldAlert, ShieldCheck, ShieldOff, Smartphone } from 'lucide-react';
import React from 'react';
import { useAvitta } from '../context/AvittaContext';
import {
  isNativeAndroid,
  openNativeAccessibilitySettings,
} from '../services/nativeBlocker';

interface NativeBlockerCardProps {
  onOpenXiaomiGuide?: () => void;
}

/**
 * Exibe os 5 estados reais da barreira:
 * 1) Bloqueio em vigor
 * 2) Serviço autorizado · aguardando horário
 * 3) Desligado nos Ajustes / Disciplina
 * 4) Falta autorização de Acessibilidade
 * 5) Indisponível no navegador (modo simulação)
 */
export const NativeBlockerCard: React.FC<NativeBlockerCardProps> = ({
  onOpenXiaomiGuide,
}) => {
  const { settings, nativeStatus, restrictionEval, updateSettings } = useAvitta();
  const isNative = isNativeAndroid();

  if (!isNative) {
    return (
      <div className="rounded-3xl bg-[#353941] border border-[#454A54] p-4 space-y-2">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#25282E] flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5 text-[#B8BEC8]" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <span className="inline-block px-2 py-0.5 rounded-lg bg-[#25282E] text-[11px] font-bold text-[#B8BEC8]">
              Indisponível (navegador — modo simulação)
            </span>
            <p className="text-sm font-bold text-[#FFFFFF]">
              Bloqueio real funciona apenas no app Android
            </p>
            <p className="text-xs text-[#B8BEC8] leading-relaxed">
              No navegador, o Modo Disciplina roda apenas como simulação visual para testes.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const serviceEnabled = nativeStatus?.serviceEnabled ?? false;

  // Estado 4: Falta autorização de Acessibilidade
  if (!serviceEnabled) {
    return (
      <div className="rounded-3xl bg-[#353941] border border-amber-400/50 p-4 space-y-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-950/60 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-amber-300" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <span className="inline-block px-2 py-0.5 rounded-lg bg-amber-950/60 text-[11px] font-bold text-amber-200">
              Falta autorização de Acessibilidade
            </span>
            <p className="text-sm font-bold text-[#FFFFFF]">
              Acessibilidade do AVITTA ainda não autorizada
            </p>
            <p className="text-xs text-[#B8BEC8] leading-relaxed">
              Para pausar os aplicativos escolhidos no horário dos compromissos, autorize o serviço “AVITTA — Bloqueio de distrações” nas configurações do Android.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={() => void openNativeAccessibilitySettings()}
            className="flex-1 min-h-[48px] px-4 rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-xs"
          >
            Abrir Acessibilidade
          </button>
          {onOpenXiaomiGuide && (
            <button
              type="button"
              onClick={onOpenXiaomiGuide}
              className="min-h-[48px] px-4 rounded-2xl bg-[#25282E] text-[#FFFFFF] font-bold text-xs"
            >
              Guia Xiaomi 12 Lite
            </button>
          )}
        </div>
      </div>
    );
  }

  // Estado 3: Desligado voluntariamente
  if (!settings.disciplineSimulationEnabled) {
    return (
      <div className="rounded-3xl bg-[#353941] border border-[#454A54] p-4 space-y-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#25282E] flex items-center justify-center shrink-0">
            <ShieldOff className="w-5 h-5 text-[#B8BEC8]" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <span className="inline-block px-2 py-0.5 rounded-lg bg-[#25282E] text-[11px] font-bold text-[#B8BEC8]">
              Desligado voluntariamente
            </span>
            <p className="text-sm font-bold text-[#FFFFFF]">
              Acessibilidade autorizada, mas barreira desligada
            </p>
            <p className="text-xs text-[#B8BEC8] leading-relaxed">
              Você escolheu manter o bloqueio pausado. Ligue a chave abaixo quando quiser que o AVITTA pause distrações nos horários marcados.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void updateSettings({ disciplineSimulationEnabled: true })}
          className="w-full min-h-[48px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-xs"
        >
          Ligar barreira voluntária
        </button>
      </div>
    );
  }

  // Estado 1 vs Estado 2: Bloqueio em vigor vs Aguardando horário
  const isBlockingNow =
    restrictionEval.barrierActive && settings.distractions.length > 0;

  return (
    <div
      className={`rounded-3xl bg-[#353941] border p-4 space-y-2 ${
        isBlockingNow ? 'border-[#D7FF3F]' : 'border-[#454A54]'
      }`}
    >
      <div className="flex items-start gap-3">
        <div
          className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
            isBlockingNow
              ? 'bg-[#D7FF3F] text-[#111111]'
              : 'bg-[#25282E] text-[#D7FF3F]'
          }`}
        >
          <ShieldCheck className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <span
            className={`inline-block px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold ${
              isBlockingNow
                ? 'bg-[#D7FF3F] text-[#111111]'
                : 'bg-[#25282E] text-[#D7FF3F]'
            }`}
          >
            {isBlockingNow
              ? 'Bloqueio em vigor agora'
              : 'Serviço autorizado · aguardando horário'}
          </span>
          <p className="text-sm font-bold text-[#FFFFFF]">
            {isBlockingNow
              ? `${settings.distractions.length} app(s) pausado(s) por pendência ativa`
              : settings.distractions.length === 0
              ? 'Nenhum app escolhido para pausar'
              : 'Tudo pronto para entrar em ação no próximo horário'}
          </p>
          <p className="text-xs text-[#B8BEC8] leading-relaxed">
            Chamadas, emergência, Configurações e o AVITTA permanecem sempre liberados. Não lemos conteúdo de tela nem guardamos histórico de uso.
          </p>
        </div>
      </div>
    </div>
  );
};
