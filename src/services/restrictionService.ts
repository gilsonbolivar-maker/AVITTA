import { DISCIPLINE_CONFIG } from '../config/disciplineConfig';
import type { AppSettings, ResolvedOccurrence } from '../types/avitta';

export interface RestrictionEvaluation {
  isSimulation: true;
  barrierActive: boolean;
  blockingOccurrences: ResolvedOccurrence[];
  exemptedByEmergencyExit: ResolvedOccurrence[];
  reasonText: string;
}

/**
 * Interface isolada para futura integração nativa com Capacitor, Kotlin (UsageStatsManager / Accessibility)
 * e Swift (FamilyControls / ScreenTime API).
 */
export interface RestrictionController {
  readonly mode: 'pwa_simulation' | 'native_android' | 'native_ios';
  evaluateRestriction(
    pendingOccurrences: ResolvedOccurrence[],
    settings: AppSettings,
    nowMs?: number
  ): RestrictionEvaluation;
  simulateDistractionOpen(
    appName: string,
    pendingOccurrences: ResolvedOccurrence[],
    settings: AppSettings,
    nowMs?: number
  ): {
    blocked: boolean;
    appName: string;
    evaluation: RestrictionEvaluation;
  };
}

export class PwaSimulatedRestrictionController implements RestrictionController {
  readonly mode = 'pwa_simulation' as const;

  evaluateRestriction(
    pendingOccurrences: ResolvedOccurrence[],
    settings: AppSettings,
    nowMs = Date.now()
  ): RestrictionEvaluation {
    if (!settings.disciplineSimulationEnabled) {
      return {
        isSimulation: true,
        barrierActive: false,
        blockingOccurrences: [],
        exemptedByEmergencyExit: [],
        reasonText: 'Barreira simulada desativada nas Configurações.',
      };
    }

    const duePending = pendingOccurrences.filter((o) => o.isDueNow && o.status !== 'completed');

    const exemptedByEmergencyExit: ResolvedOccurrence[] = [];
    const blockingOccurrences: ResolvedOccurrence[] = [];

    for (const occ of duePending) {
      if (
        occ.emergencyExitUsed &&
        occ.emergencyExitUntil &&
        nowMs < occ.emergencyExitUntil
      ) {
        exemptedByEmergencyExit.push(occ);
      } else {
        blockingOccurrences.push(occ);
      }
    }

    const barrierActive = blockingOccurrences.length > 0;

    return {
      isSimulation: true,
      barrierActive,
      blockingOccurrences,
      exemptedByEmergencyExit,
      reasonText: barrierActive
        ? `${blockingOccurrences.length} ${
            blockingOccurrences.length === 1 ? 'pendência ativa' : 'pendências ativas'
          } aguardando início ou conclusão.`
        : exemptedByEmergencyExit.length > 0
        ? `Saída de emergência temporária (${DISCIPLINE_CONFIG.EMERGENCY_EXIT_DURATION_MINUTES} min) em andamento.`
        : 'Nenhuma pendência vencida no momento.',
    };
  }

  simulateDistractionOpen(
    appName: string,
    pendingOccurrences: ResolvedOccurrence[],
    settings: AppSettings,
    nowMs = Date.now()
  ) {
    const evaluation = this.evaluateRestriction(pendingOccurrences, settings, nowMs);
    return {
      blocked: evaluation.barrierActive,
      appName,
      evaluation,
    };
  }
}

export const restrictionController: RestrictionController =
  new PwaSimulatedRestrictionController();
