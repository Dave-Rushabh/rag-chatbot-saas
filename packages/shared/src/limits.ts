/** One place for the limits that the API, worker and website share. */
export const LIMITS = {
  fileBytes: 8 * 1024 * 1024,
  pages: 200,
  characters: 1_000_000,
  documentsPerOwner: 20,
  questionCharacters: 500,
  /** Earlier questions that are sent along, so that a follow-up makes sense. */
  historyTurns: 3,
  historyAnswerCharacters: 1_000,
  uploadsPerHour: 20,
  questionsPerMinute: 10,
  questionsPerDay: 200,
  sitesPerOwner: 10,
  activeKeysPerOwner: 5,
  /** Different websites in the list of copied script tags. */
  blockedSitesPerOwner: 50,
  logoBytes: 100 * 1024,
  /** Limits for visitors of a customer's website. "Address" is the network address. */
  visitor: {
    sessionMinutes: 15,
    sessionsPerAddressPerHour: 60,
    questionsPerSessionPerMinute: 6,
    questionsPerAddressPerMinute: 12,
    questionsPerAddressPerDay: 100,
    blockedReportsPerAddressPerHour: 20,
  },
} as const;
