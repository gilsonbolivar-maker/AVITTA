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

  const maxDailyTotal = useMemo(() => {
    let max = 1;
    for (const d of stats.dailyBreakdown) {
      const sum = d.completedOnTime + d.completedLate + d.pending;
      if (sum > max) max = sum;
    }
    return max;
  }, [stats.dailyBreakdown]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-extrabold text-2xl text-white tracking-tight">
            Desempenho
          </h1>
          <p className="text-xs text-[#A8B0BC] mt-0.5">
            Dados reais registrados neste dispositivo
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#22252B] rounded-2xl w-full sm:w-56">
          <button
            type="button"
            onClick={() => setPeriodDays(7)}
            className={`min-h-[44px] rounded-xl text-xs font-bold transition-colors ${
              periodDays === 7
                ? 'bg-[#D7FF3F] text-[#111111]'
                : 'text-[#C4CAD4] hover:text-white'
            }`}
          >
            7 dias
          </button>
          <button
            type="button"
            onClick={() => setPeriodDays(30)}
            className={`min-h-[44px] rounded-xl text-xs font-bold transition-colors ${
              periodDays === 30
                ? 'bg-[#D7FF3F] text-[#111111]'
                : 'text-[#C4CAD4] hover:text-white'
            }`}
          >
            30 dias
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#353941] rounded-2xl p-4 space-y-1">
          <span className="text-xs text-[#C4CAD4]">Cumprimento</span>
          <p className="font-display font-extrabold text-3xl text-[#D7FF3F] tabular-nums">
            {stats.completionRatePercent}%
          </p>
          <p className="text-[11px] text-[#A8B0BC] tabular-nums">
            {stats.completedTotal} de {stats.totalOccurrences} ocorrências
          </p>
        </div>

        <div className="bg-[#353941] rounded-2xl p-4 space-y-1">
          <span className="text-xs text-[#C4CAD4]">Concluídas</span>
          <p className="font-display font-extrabold text-3xl text-white tabular-nums">
            {stats.completedTotal}
          </p>
          <p className="text-[11px] text-[#A8B0BC] tabular-nums">
            {stats.completedOnTime} no dia · {stats.completedLate} tardia(s)
          </p>
        </div>

        <div className="bg-[#353941] rounded-2xl p-4 space-y-1">
          <span className="text-xs text-[#C4CAD4]">Pendentes / atrasadas</span>
          <p className="font-display font-extrabold text-3xl text-white tabular-nums">
            {stats.pendingNotCompleted}
          </p>
          <p className="text-[11px] text-[#A8B0BC]">
            Sem apagar pendências anteriores
          </p>
        </div>

        <div className="bg-[#353941] rounded-2xl p-4 space-y-1">
          <span className="text-xs text-[#C4CAD4]">Adiamentos</span>
          <p className="font-display font-extrabold text-3xl text-white tabular-nums">
            {stats.totalReschedules}
          </p>
          <p className="text-[11px] text-[#A8B0BC] tabular-nums">
            Em {stats.rescheduledOccurrences} ocorrência(s)
          </p>
        </div>
      </div>

      {/* Bar Chart */}
      <section className="bg-[#353941] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="font-display font-extrabold text-base text-white">
            Evolução dos últimos {periodDays} dias
          </h2>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#C4CAD4]">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#D7FF3F]" aria-hidden="true" />
              No dia
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" aria-hidden="true" />
              Tardia
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#5B6270]" aria-hidden="true" />
              Pendente
            </span>
          </div>
        </div>

        {stats.totalOccurrences === 0 ? (
          <div className="py-10 text-center text-xs text-[#A8B0BC]">
            Ainda não há ocorrências programadas neste período de {periodDays} dias.
          </div>
        ) : (
          <div className="pt-2">
            <div
              className={`grid items-end gap-1.5 h-44 ${
                periodDays === 7 ? 'grid-cols-7' : 'grid-cols-15 sm:grid-cols-30'
              }`}
              style={
                periodDays === 30
                  ? { gridTemplateColumns: 'repeat(30, minmax(0, 1fr))' }
                  : undefined
              }
            >
              {stats.dailyBreakdown.map((day) => {
                const total =
                  day.completedOnTime + day.completedLate + day.pending;
                const heightPct =
                  total > 0 ? Math.max(8, Math.round((total / maxDailyTotal) * 100)) : 4;
                const onTimePct =
                  total > 0 ? (day.completedOnTime / total) * 100 : 0;
                const latePct =
                  total > 0 ? (day.completedLate / total) * 100 : 0;
                const pendingPct = total > 0 ? (day.pending / total) * 100 : 0;

                return (
                  <div
                    key={day.dateKey}
                    className="h-full flex flex-col items-center justify-end gap-1.5"
                    title={`${day.label}: ${day.completedOnTime} no dia, ${day.completedLate} tardia(s), ${day.pending} pendente(s), ${day.rescheduled} reagendada(s)`}
                  >
                    <div
                      className="w-full max-w-[26px] rounded-t-md overflow-hidden flex flex-col-reverse bg-[#22252B]"
                      style={{ height: `${heightPct}%` }}
                    >
                      {total === 0 ? (
                        <div className="w-full h-full bg-[#22252B]" />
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
                              className="w-full bg-amber-400"
                              style={{ height: `${latePct}%` }}
                            />
                          )}
                          {pendingPct > 0 && (
                            <div
                              className="w-full bg-[#5B6270]"
                              style={{ height: `${pendingPct}%` }}
                            />
                          )}
                        </>
                      )}
                    </div>
                    {periodDays === 7 && (
                      <span className="text-[10px] text-[#C4CAD4] tabular-nums whitespace-nowrap">
                        {day.label}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            {periodDays === 30 && (
              <div className="flex justify-between text-[10px] text-[#A8B0BC] pt-2 tabular-nums">
                <span>{stats.dailyBreakdown[0]?.label}</span>
                <span>
                  {stats.dailyBreakdown[Math.floor(stats.dailyBreakdown.length / 2)]?.label}
                </span>
                <span>
                  {stats.dailyBreakdown[stats.dailyBreakdown.length - 1]?.label}
                </span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Transparent Calculation Explanation */}
      <section className="bg-[#22252B] rounded-2xl p-4 flex items-start gap-3">
        <Info className="w-5 h-5 text-[#D7FF3F] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1.5 text-xs text-[#C4CAD4] leading-relaxed">
          <p className="font-bold text-white">Como os percentuais são calculados</p>
          <p>
            A taxa de cumprimento divide o total de ocorrências concluídas (no
            dia ou tardias) pelo total de ocorrências programadas nos últimos{' '}
            {periodDays} dias ({stats.completedTotal} ÷ {stats.totalOccurrences} ={' '}
            {stats.completionRatePercent}%).
          </p>
          <p>
            Reagendamentos atualizam a ocorrência existente em vez de criar uma
            tarefa extra. Pendências de dias anteriores permanecem visíveis até
            serem concluídas (registradas como tardias) ou reagendadas.
          </p>
        </div>
      </section>
    </div>
  );
};
