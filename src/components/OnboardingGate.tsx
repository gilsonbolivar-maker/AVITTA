import { ArrowRight, Sparkles, CalendarPlus } from 'lucide-react';
import React, { useState } from 'react';
import { useAvitta } from '../context/AvittaContext';
import { AvittaLogo } from './AvittaLogo';

export const OnboardingGate: React.FC = () => {
  const { chooseOnboarding } = useAvitta();
  const [busy, setBusy] = useState(false);

  const handleSelect = async (choice: 'empty' | 'examples') => {
    if (busy) return;
    setBusy(true);
    try {
      await chooseOnboarding(choice);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#111111] text-white flex flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-md space-y-8">
        <div className="flex flex-col items-center text-center space-y-4">
          <AvittaLogo size={72} />
          <div className="space-y-1.5">
            <h1 className="font-display font-extrabold text-3xl tracking-tight text-white">
              AVITTA
            </h1>
            <p className="text-base font-medium text-[#D7FF3F]">
              Sua decisão. Sua ação.
            </p>
          </div>
          <p className="text-sm text-[#C4CAD4] leading-relaxed max-w-sm">
            Agende seus compromissos, receba lembretes no aparelho, inicie a
            atividade e registre sua evidência local. Tudo fica salvo apenas no
            seu dispositivo.
          </p>
        </div>

        <div className="bg-[#353941] rounded-3xl p-5 space-y-4">
          <h2 className="font-display font-extrabold text-lg text-white">
            Como deseja começar?
          </h2>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSelect('empty')}
            className="w-full min-h-[54px] rounded-2xl bg-[#D7FF3F] hover:bg-[#c8f030] text-[#111111] font-bold text-sm px-4 py-3.5 flex items-center justify-between gap-3 active:scale-[0.99] transition-transform disabled:opacity-60"
          >
            <span className="flex items-center gap-3 text-left">
              <CalendarPlus className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>
                <span className="block font-bold">Começar com agenda vazia</span>
                <span className="block text-xs font-medium text-[#22252B]">
                  Ideal para testar sua rotina real desde o primeiro item
                </span>
              </span>
            </span>
            <ArrowRight className="w-5 h-5 shrink-0" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSelect('examples')}
            className="w-full min-h-[54px] rounded-2xl bg-[#22252B] hover:bg-[#2a2e36] text-white font-semibold text-sm px-4 py-3.5 flex items-center justify-between gap-3 active:scale-[0.99] transition-transform disabled:opacity-60"
          >
            <span className="flex items-center gap-3 text-left">
              <Sparkles className="w-5 h-5 text-[#D7FF3F] shrink-0" aria-hidden="true" />
              <span>
                <span className="block font-semibold">
                  Carregar exemplos opcionais
                </span>
                <span className="block text-xs text-[#A8B0BC]">
                  Marcados como exemplo e removíveis a qualquer momento
                </span>
              </span>
            </span>
            <ArrowRight className="w-5 h-5 text-[#A8B0BC] shrink-0" aria-hidden="true" />
          </button>
        </div>

        <p className="text-center text-xs text-[#A8B0BC]">
          Uma criação de Ana Viana · Uso local sem cadastro
        </p>
      </div>
    </div>
  );
};
