import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  FileUp,
  Info,
  X,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { useAvitta } from '../context/AvittaContext';
import { IcsParseResult, ParsedIcsEvent, parseIcsCalendar } from '../domain/icsParser';
import { formatDateBR, WEEKDAY_NAMES_SHORT } from '../domain/scheduleEngine';

interface IcsImportModalProps {
  onClose: () => void;
}

interface SelectableIcsRow {
  parsed: ParsedIcsEvent;
  selected: boolean;
  mode: 'task' | 'reminder';
  isDuplicate: boolean;
}

export const IcsImportModal: React.FC<IcsImportModalProps> = ({ onClose }) => {
  const { series, importIcsItems } = useAvitta();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fileName, setFileName] = useState<string | null>(null);
  const [parseResult, setParseResult] = useState<IcsParseResult | null>(null);
  const [rows, setRows] = useState<SelectableIcsRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [summaryMsg, setSummaryMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [secretUrl, setSecretUrl] = useState('');
  const [loadingUrl, setLoadingUrl] = useState(false);

  const applyParsed = (content: string) => {
    const parsed = parseIcsCalendar(content);
    setParseResult(parsed);
    setRows(parsed.events.map((ev) => {
      const isDup = Boolean(ev.uid && existingUids.has(ev.uid));
      return { parsed: ev, selected: !isDup, mode: 'task' as const, isDuplicate: isDup };
    }));
  };

  const handleSecretUrl = async () => {
    const url = secretUrl.trim();
    setErrorMsg(null); setSummaryMsg(null);
    let parsedUrl: URL;
    try { parsedUrl = new URL(url); } catch { setErrorMsg('Cole o endereço secreto completo da sua agenda.'); return; }
    if (parsedUrl.protocol !== 'https:' || !parsedUrl.pathname.endsWith('.ics')) {
      setErrorMsg('Esse endereço não parece o endereço secreto no formato iCal. Confira e tente de novo.'); return;
    }
    setLoadingUrl(true);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('Não foi possível ler a agenda por esse endereço.');
      const content = await res.text();
      if (!content.includes('BEGIN:VCALENDAR')) throw new Error('Esse endereço não retornou uma agenda válida.');
      // O link secreto fica somente neste aparelho, para atualizar depois.
      try { localStorage.setItem('avitta-secret-ical-url', url); } catch { /* sem armazenamento */ }
      setFileName('Agenda do Google (link secreto)');
      applyParsed(content);
    } catch {
      setErrorMsg('O navegador não conseguiu ler esse endereço direto. Tente de novo; se continuar, importe o arquivo .ics abaixo.');
    } finally { setLoadingUrl(false); }
  };

  const existingUids = useMemo(
    () => new Set(series.map((s) => s.icsUid).filter((u): u is string => Boolean(u))),
    [series]
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setSummaryMsg(null);
    setFileName(file.name);

    try {
      const content = await file.text();
      applyParsed(content);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível ler o arquivo .ics.'
      );
    }
  };

  const toggleRowSelected = (idx: number) => {
    setRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, selected: !row.selected } : row))
    );
  };

  const setRowMode = (idx: number, mode: 'task' | 'reminder') => {
    setRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, mode } : row))
    );
  };

  const selectedCount = rows.filter((r) => r.selected).length;

  const handleImport = async () => {
    const chosen = rows
      .filter((r) => r.selected)
      .map((r) => ({ parsed: r.parsed, mode: r.mode }));
    if (chosen.length === 0 || importing) return;

    setImporting(true);
    setErrorMsg(null);
    try {
      const res = await importIcsItems(chosen);
      setSummaryMsg(
        `Importação concluída: ${res.importedTasks} compromisso(s) com foto, ${res.importedReminders} lembrete(s) avulso(s)${
          res.skippedDuplicates > 0
            ? `, ${res.skippedDuplicates} duplicado(s) ignorado(s)`
            : ''
        }.`
      );
      setRows((prev) =>
        prev.map((r) =>
          r.selected && r.mode === 'task'
            ? { ...r, selected: false, isDuplicate: true }
            : { ...r, selected: false }
        )
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao gravar itens importados.'
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ics-import-title"
    >
      <div className="w-full sm:max-w-xl max-h-[92dvh] flex flex-col overflow-hidden bg-[#111111] border border-[#353941] rounded-t-3xl sm:rounded-3xl text-[#FFFFFF]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#353941] shrink-0">
          <div>
            <h2
              id="ics-import-title"
              className="font-display font-extrabold text-lg text-[#FFFFFF]"
            >
              Conectar minha agenda
            </h2>
            <p className="text-xs text-[#B8BEC8]">
              Somente leitura · não altera sua agenda
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar importação"
            className="min-h-[48px] min-w-[48px] rounded-2xl bg-[#353941] text-[#FFFFFF] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 pb-safe">
          <div className="rounded-2xl bg-[#353941] p-3.5 flex items-start gap-2.5 text-xs text-[#B8BEC8]">
            <Info className="w-4 h-4 text-[#D7FF3F] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              Cole o <b>endereço secreto</b> da sua agenda do Google e o AVITTA lê seus compromissos, somente leitura. Para copiar: abra <b>calendar.google.com</b>, toque na engrenagem, depois em <b>Configurações</b>, clique no nome do seu calendário, role até <b>Integrar agenda</b> e copie o <b>Endereço secreto no formato iCal</b>. Esse link é como uma senha da agenda: não compartilhe com ninguém. Ele fica guardado somente neste aparelho.
            </p>
          </div>

          <div className="space-y-2">
            <label htmlFor="secret-ical-url" className="text-xs font-bold text-[#FFFFFF]">Endereço secreto da agenda</label>
            <input id="secret-ical-url" type="url" inputMode="url" autoComplete="off" value={secretUrl} onChange={(e) => setSecretUrl(e.target.value)} placeholder="Cole aqui o endereço secreto" className="w-full min-h-[52px] rounded-2xl bg-[#25282E] border border-[#353941] px-4 text-sm text-[#FFFFFF] placeholder:text-[#8E95A2]" />
            <button type="button" disabled={loadingUrl || !secretUrl.trim()} onClick={() => void handleSecretUrl()} className="w-full min-h-[52px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm disabled:opacity-50">
              {loadingUrl ? 'Lendo sua agenda...' : 'Ler minha agenda'}
            </button>
            <p className="text-[11px] text-[#8E95A2]">Ou, se preferir, importe um arquivo .ics:</p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".ics,text/calendar"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full min-h-[52px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm flex items-center justify-center gap-2"
          >
            <FileUp className="w-5 h-5" aria-hidden="true" />
            {fileName ? `Trocar arquivo (${fileName})` : 'Escolher arquivo .ics'}
          </button>

          {errorMsg && (
            <p role="alert" className="text-xs text-red-300 font-semibold">
              {errorMsg}
            </p>
          )}

          {summaryMsg && (
            <div className="rounded-2xl bg-[#D7FF3F]/15 border border-[#D7FF3F]/60 p-3.5 flex items-start gap-2.5 text-xs text-[#D7FF3F]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="font-bold">{summaryMsg}</span>
            </div>
          )}

          {parseResult && (
            <>
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#B8BEC8]">
                  Eventos encontrados ({rows.length})
                </h3>

                {rows.length === 0 ? (
                  <p className="text-xs text-[#8E95A2] bg-[#353941] rounded-2xl p-4">
                    Nenhum evento compatível encontrado neste arquivo.
                  </p>
                ) : (
                  rows.map((row, idx) => {
                    const ev = row.parsed;
                    return (
                      <div
                        key={`${ev.uid}_${idx}`}
                        className="rounded-2xl bg-[#353941] p-3.5 space-y-2.5"
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={() => toggleRowSelected(idx)}
                            aria-label={`Selecionar ${ev.summary}`}
                            className="w-5 h-5 mt-0.5 accent-[#D7FF3F]"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
                              <span className="font-extrabold text-[#D7FF3F] flex items-center gap-1">
                                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                                {formatDateBR(ev.startDate)} · {ev.time}
                              </span>
                              <span className="text-[#B8BEC8]">
                                · {ev.durationMinutes} min
                              </span>
                              {ev.recurrenceType === 'daily' && (
                                <span className="text-[#FFFFFF]">· Diária</span>
                              )}
                              {ev.recurrenceType === 'weekly' && (
                                <span className="text-[#FFFFFF]">
                                  · Semanal (
                                  {ev.weekdays
                                    .map((d) => WEEKDAY_NAMES_SHORT[d])
                                    .join(', ')}
                                  )
                                </span>
                              )}
                              {row.isDuplicate && (
                                <span className="px-2 py-0.5 rounded-lg bg-[#25282E] text-amber-300 text-[10px] font-bold">
                                  Já importado
                                </span>
                              )}
                            </div>

                            <p className="font-display font-bold text-sm text-[#FFFFFF]">
                              {ev.summary}
                            </p>

                            {(ev.tzInfo || ev.exdates.length > 0) && (
                              <p className="text-[11px] text-[#B8BEC8]">
                                {ev.tzInfo ? `${ev.tzInfo} ` : ''}
                                {ev.exdates.length > 0
                                  ? `· ${ev.exdates.length} exceção(ões) preservada(s)`
                                  : ''}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pl-8">
                          <button
                            type="button"
                            onClick={() => setRowMode(idx, 'task')}
                            className={`min-h-[40px] px-2.5 rounded-xl text-[11px] font-bold ${
                              row.mode === 'task'
                                ? 'bg-[#D7FF3F] text-[#111111]'
                                : 'bg-[#25282E] text-[#FFFFFF]'
                            }`}
                          >
                            Compromisso (foto)
                          </button>
                          <button
                            type="button"
                            onClick={() => setRowMode(idx, 'reminder')}
                            className={`min-h-[40px] px-2.5 rounded-xl text-[11px] font-bold ${
                              row.mode === 'reminder'
                                ? 'bg-[#D7FF3F] text-[#111111]'
                                : 'bg-[#25282E] text-[#FFFFFF]'
                            }`}
                          >
                            Lembrete avulso
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {parseResult.incompatible.length > 0 && (
                <div className="rounded-2xl bg-amber-950/40 border border-amber-400/40 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Itens incompatíveis ({parseResult.incompatible.length}) — não importados
                  </div>
                  <div className="space-y-1 text-xs text-[#B8BEC8]">
                    {parseResult.incompatible.map((inc, i) => (
                      <p key={i}>
                        • <strong className="text-[#FFFFFF]">{inc.summary}</strong>:{' '}
                        {inc.reason}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="p-4 border-t border-[#353941] flex items-center gap-3 bg-[#111111] pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[48px] rounded-2xl bg-[#353941] text-[#FFFFFF] font-semibold text-sm"
          >
            Fechar
          </button>
          <button
            type="button"
            disabled={selectedCount === 0 || importing}
            onClick={() => void handleImport()}
            className="flex-1 min-h-[48px] rounded-2xl bg-[#D7FF3F] text-[#111111] font-extrabold text-sm disabled:opacity-50"
          >
            {importing ? 'Importando...' : `Importar (${selectedCount})`}
          </button>
        </div>
      </div>
    </div>
  );
};
