export const DISCIPLINE_CONFIG = {
  /** Duração da saída de emergência em minutos (centralizada para ajuste futuro) */
  EMERGENCY_EXIT_DURATION_MINUTES: 10,
  /** Limite máximo de saídas de emergência por ocorrência */
  EMERGENCY_EXIT_MAX_PER_OCCURRENCE: 1,
  /** Antecedência do lembrete prévio em minutos */
  REMINDER_LEAD_MINUTES: 10,
  /** Tolerância em minutos após o fim do dia para marcação tardia */
  LATE_GRACE_MINUTES: 0,
} as const;

export const DEFAULT_DISTRACTIONS: string[] = [
  'Instagram',
  'WhatsApp',
  'TikTok',
  'Facebook',
  'YouTube',
  'Jogos',
  'Navegadores',
  'WhatsApp Business',
  'Telegram',
];
