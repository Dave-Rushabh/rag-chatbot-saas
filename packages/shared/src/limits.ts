/** One place for the limits that the API, worker and website share. */
export const LIMITS = {
  fileBytes: 8 * 1024 * 1024,
  pages: 200,
  characters: 1_000_000,
  documentsPerOwner: 20,
  questionCharacters: 500,
  uploadsPerHour: 20,
  questionsPerMinute: 10,
  questionsPerDay: 200,
} as const;
