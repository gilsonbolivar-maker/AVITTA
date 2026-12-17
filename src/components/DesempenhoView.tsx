import { Info } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useAvitta } from '../context/AvittaContext';
import { computePerformanceStats } from '../domain/scheduleEngine';

export const DesempenhoView: React.FC = () => {
  const { series, occurrences, nowMs } = useAvitta();
  const [periodDays, setPeriodDays] = useState<7 | 30>(7);

  const stats = useMemo(
    () => computePerformanceStats(series, occurrences, periodDays, nowMs),
    [series, occurrences, periodDays, nowMs]
  );

  const maxWeekTotal = useMemo(() => {
    let max = 1;
    for (const d of stats.weekMonToSun) {
      const sum = d.completedOnTime + d.completedLate + d.pending;
      if (sum > max) max = sum;
    }
    return max;
  }, [stats.weekMonToSun]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-extrabold text-2xl text-[#FFFFFF] tracking-tight">
            Minha evolução
          </h1>
          <p className="text-xs text-[#B8BEC8] mt-0.5">
            Números reais calculados apenas com seus registros locais
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#353941] rounded-2xl w-full sm:w-56">
          <button
            type="button"
            onClick={() => setPeriodDays(7)}
            className={`min-h-[44px] rounded-xl text-xs font-extrabold transition-colors ${
              periodDays === 7
                ? 'bg-[#D7FF3F] text-[#111111]'
                : 'text-[#B8BEC8] hover:text-[#FFFFFF]'
            }`}
          >
            7 dias
          </button>
          <button
            type="button"
            onClick={() => setPeriodDays(30)}
            className={`min-h-[44px] rounded-xl text-xs font-extrabold transition-colors ${
              periodDays === 30
                ? 'bg-[#D7FF3F] text-[#111111]'
                : 'text-[#B8BEC8] hover:text-[#FFFFFF]'
            }`}
          >
            30 dias
          </button>
        </div>
      </div>

      {/* Percentual em destaque */}
      <section className="rounded-3xl bg-[#353941] border border-[#454A54] p-5 flex items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="text-xs font-bold uppercase tracking-wider text-[#B8BEC8]">
            Taxa de cumprimento ({periodDays} dias)
          </span>
          <p className="font-display font-extrabold text-4xl sm:text-5xl text-[#D7FF3F] tabular-nums leading-none">
            {stats.completionRatePercent}%
          </p>
          <p className="text-xs text-[#FFFFFF] tabular-nums pt-1">
            {stats.completedTotal} de {stats.totalOccurrences} compromissos concluídos
          </p>
        </div>
        <div className="w-20 h-20 rounded-full border-4 border-[#D7FF3F] bg-[#25282E] flex flex-col items-center justify-center shrink-0">
          <span className="font-display font-extrabold text-lg text-[#FFFFFF] tabular-nums">
            {stats.completedTotal}/{stats.totalOccurrences}
          </span>
        </div>
      </section>

      {/* 6 Indicadores principais */}
      <section
        aria-label="Seis indicadores de evolução"
        className="grid grid-cols-2 lg:grid-cols-3 gap-3"
      >
        <div className="bg-[#353941] rounded-2xl p-4 space-y-1">
          <span className="text-xs text-[#B8BEC8]">Total registradas</span>
          <p className="font-display font-extrabold text-3xl text-[#FFFFFF] tabular-nums">
            {stats.totalOccurrences}
          </p>
          <p className="text-[11px] text-[#8E95A2]">
            Nos últimos {periodDays} dias
          </p>
        </div>

        <div className="bg-[#353941] rounded-2xl p-4 space-y-1">
          <span className="text-xs text-[#B8BEC8]">Concluídas</span>
          <p className="font-display font-extrabold text-3xl text-[#D7FF3F] tabular-nums">
            {stats.completedTotal}
          </p>
          <p className="text-[11px] text-[#8E95A2] tabular-nums">
            {stats.completedOnTime} no dia · {stats.completedLate} tardia(s)
          </p>
        </div>

        <div className="bg-[#353941] rounded-2xl p-4 space-y-1">
          <span className="text-xs text-[#B8BEC8]">Atrasadas não cumpridas</span>
          <p className="font-display font-extrabold text-3xl text-red-300 tabular-nums">
            {stats.overdueNotCompleted}
          </p>
          <p className="text-[11px] text-[#8E95A2]">
            Aguardando conclusão ou troca
          </p>
        </div>

        <div className="bg-[#353941] rounded-2xl p-4 space-y-1">
          <span className="text-xs text-[#B8BEC8]">Dias de constância</span>
          <p className="font-display font-extrabold text-3xl text-[#D7FF3F] tabular-nums">
            {stats.streakDays}
          </p>
          <p className="text-[11px] text-[#8E95A2]">
            Dias seguidos cumprindo tarefas
          </p>
        </div>

        <div className="bg-[#353941] rounded-2xl p-4 space-y-1">
          <span className="text-xs text-[#B8BEC8]">Concluídas hoje</span>
          <p className="font-display font-extrabold text-3xl text-[#FFFFFF] tabular-nums">
            {stats.completedToday}
          </p>
          <p className="text-[11px] text-[#8E95A2]">
            Com foto confirmada hoje
          </p>
        </div>

        <div className="bg-[#353941] rounded-2xl p-4 space-y-1">
          <span className="text-xs text-[#B8BEC8]">Ativas na rotina</span>
          <p className="font-display font-extrabold text-3xl text-[#FFFFFF] tabular-nums">
            {stats.activeSeriesCount}
          </p>
          <p className="text-[11px] text-[#8E95A2]">
            Compromissos ou séries em vigor
          </p>
        </div>
      </section>

      {/* Gráfico semanal de Segunda a Domingo com valores e dia atual destacado */}
      <section className="bg-[#353941] rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-extrabold text-base text-[#FFFFFF]">
              Semana atual (Segunda a Domingo)
            </h2>
            <p className="text-xs text-[#B8BEC8]">
              Valores por dia com o dia atual destacado
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#B8BEC8]">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#D7FF3F]" aria-hidden="true" />
              No dia
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-300" aria-hidden="true" />
              Tardia
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#4B515C]" aria-hidden="true" />
              Pendente / atrasada
            </span>
          </div>
        </div>

        <div className="grid grid-cols-7 items-end gap-2 h-52 pt-4">
          {stats.weekMonToSun.map((day) => {
            const total = day.total;
            const heightPct =
              total > 0 ? Math.max(12, Math.round((total / maxWeekTotal) * 100)) : 6;
            const onTimePct = total > 0 ? (day.completedOnTime / total) * 100 : 0;
            const latePct = total > 0 ? (day.completedLate / total) * 100 : 0;
            const pendingPct = total > 0 ? (day.pending / total) * 100 : 0;

            return (
              <div
                key={day.dateKey}
                className={`h-full flex flex-col items-center justify-end gap-1 rounded-2xl px-1 py-1.5 ${
                  day.isToday ? 'bg-[#25282E] border border-[#D7FF3F]' : ''
                }`}
                title={`${day.weekdayShort} (${day.dateKey}): ${day.completedOnTime} no dia, ${day.completedLate} tardia(s), ${day.pending} pendente(s)`}
              >
                <span className="text-[11px] font-extrabold text-[#FFFFFF] tabular-nums">
                  {total}
                </span>
                <div className="w-full flex-1 flex items-end justify-center">
                  <div
                    className="w-full max-w-[28px] rounded-t-lg overflow-hidden flex flex-col-reverse bg-[#25282E]"
                    style={{ height: `${heightPct}%` }}
                  >
                    {total === 0 ? (
                      <div className="w-full h-full bg-[#25282E]" />
                    ) : (
                      <>
                        {onTimePct > 0 && (
                          <div
                            className="w-full bg-[#D7FF3F]"
                            style={{ height: `${onTimePct}%` }}
                          />
                        )}
                        {latePct > 0 && (
                          <div
                            className="w-full bg-amber-300"
                            style={{ height: `${latePct}%` }}
                          />
                        )}
                        {pendingPct > 0 && (
                          <div
                            className="w-full bg-[#4B515C]"
                            style={{ height: `${pendingPct}%` }}
                          />
                        )}
                      </>
                    )}
                  </div>
                </div>
                <span
                  className={`text-[11px] tabular-nums whitespace-nowrap ${
                    day.isToday
                      ? 'font-extrabold text-[#D7FF3F]'
                      : 'font-semibold text-[#B8BEC8]'
                  }`}
                >
                  {day.weekdayShort}
                </span>
                <span className="text-[10px] text-[#8E95A2] tabular-nums leading-none">
                  {day.dayNumber}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Critérios transparentes */}
      <section className="bg-[#353941] border border-[#454A54] rounded-3xl p-4 flex items-start gap-3">
        <Info className="w-5 h-5 text-[#D7FF3F] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1.5 text-xs text-[#B8BEC8] leading-relaxed">
          <p className="font-bold text-[#FFFFFF]">Critérios de cálculo</p>
          <p>
            Cada compromisso conta uma única vez. O percentual divide as ocorrências concluídas pelo total registrado nos últimos {periodDays} dias, arredondado para o inteiro mais próximo ({stats.completedTotal} de {stats.totalOccurrences} = {stats.completionRatePercent}%).
          </p>
          <p>
            Compromissos futuros ainda no prazo não contam como atrasados. Conclusões feitas depois do dia ou horário contam uma vez como concluídas e recebem marcação de tardias. Lembretes avulsos não entram nos cálculos da Evolução.
          </p>
        </div>
      </section>
    </div>
  );
};
