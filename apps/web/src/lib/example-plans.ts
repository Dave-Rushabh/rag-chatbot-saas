/**
 * For the public page, which does not call the API. The real plans are in the database. A test
 * checks that both are the same.
 */
export const EXAMPLE_PLANS = [
  { name: 'Free', credits: 100, days: 14, rupees: 0 },
  { name: 'Starter', credits: 1000, days: 30, rupees: 999 },
  { name: 'Growth', credits: 5000, days: 30, rupees: 3999 },
  { name: 'Business', credits: 20000, days: 30, rupees: 14999 },
];
