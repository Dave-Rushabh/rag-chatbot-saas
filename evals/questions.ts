import type { Language, Turn } from '@rag/shared';

export interface TestQuestion {
  question: string;
  /**
   * What the answer must contain. A list inside the list means "one of these".
   * An empty list means that the right answer is "I don't know".
   */
  expect: (string | string[])[];
  /** Where the answer is: document title and page. */
  source?: [title: string, page: number];
  history?: Turn[];
  language?: Language;
}

/**
 * The prompt was improved while looking at these ten questions and four of the unknown ones,
 * so their score is too friendly. The report shows them separately from the new ones.
 */
export const KNOWN: TestQuestion[] = [
  {
    question: 'On which day of the week is the shop closed?',
    expect: ['Monday'],
    source: ['Handbook', 1],
  },
  {
    question: 'Until what time is the shop open on Sunday?',
    expect: ['16:00'],
    source: ['Handbook', 1],
  },
  {
    question: 'How many days do I have to return an unused bicycle?',
    expect: ['21'],
    source: ['Handbook', 2],
  },
  { question: 'How long does it take to get a refund?', expect: ['7'], source: ['Handbook', 2] },
  { question: 'How much is delivery inside Ahmedabad?', expect: ['150'], source: ['Handbook', 2] },
  { question: 'How long is the warranty on the frame?', expect: ['5'], source: ['Handbook', 3] },
  { question: 'What does a full service cost?', expect: ['1200'], source: ['Handbook', 3] },
  { question: 'How much is the deposit for a rental?', expect: ['2000'], source: ['Handbook', 4] },
  {
    question: 'What is the minimum age to rent a bicycle?',
    expect: ['16'],
    source: ['Handbook', 4],
  },
  {
    question: 'What discount do Lantern Club members get on repairs?',
    expect: ['10'],
    source: ['Handbook', 4],
  },
];

/** New questions: the prompt has not been changed for them. */
export const NEW: TestQuestion[] = [
  { question: 'In which year did the shop open?', expect: ['2014'], source: ['Handbook', 1] },
  { question: 'Who started the shop?', expect: ['Kavya', 'Mira'], source: ['Handbook', 1] },
  {
    question: 'Which email address should I use for a question about my order?',
    expect: ['help@bluelantern.example'],
    source: ['Handbook', 1],
  },
  {
    question: 'Can I send a bicycle back without its box?',
    expect: [['no', 'cannot', "can't", 'not be returned']],
    source: ['Handbook', 2],
  },
  {
    question: 'How many days do I have to return a helmet?',
    expect: ['10'],
    source: ['Handbook', 2],
  },
  { question: 'Are delivery fees refunded?', expect: [['no', 'not']], source: ['Handbook', 2] },
  { question: 'What is the delivery price to Mumbai?', expect: ['600'], source: ['Handbook', 2] },
  {
    question: 'From what order value is delivery free?',
    expect: ['25000'],
    source: ['Handbook', 2],
  },
  { question: 'Is there a warranty on tyres?', expect: [['no', 'not']], source: ['Handbook', 3] },
  {
    question: 'How long is the warranty on the brakes?',
    expect: [['12 months', 'twelve months', '1 year']],
    source: ['Handbook', 3],
  },
  { question: 'When does the warranty end early?', expect: ['workshop'], source: ['Handbook', 3] },
  { question: 'How long does a full service take?', expect: ['3'], source: ['Handbook', 3] },
  {
    question: 'What does it cost to rent an electric bicycle for one day?',
    expect: ['900'],
    source: ['Handbook', 4],
  },
  {
    question: 'Do I have to pay extra for a helmet when I rent?',
    expect: [['no', 'included', 'not']],
    source: ['Handbook', 4],
  },
  {
    question: 'How much is the Lantern Club for a year?',
    expect: ['999'],
    source: ['Handbook', 4],
  },
  {
    question: 'How long is the Old City Tour in kilometres?',
    expect: ['14'],
    source: ['Tours', 1],
  },
  { question: 'When does the Lake Tour start?', expect: ['7:00'], source: ['Tours', 1] },
  {
    question: 'What does the Old City Tour cost for a child?',
    expect: ['400'],
    source: ['Tours', 1],
  },
  { question: 'How many people can join one tour at most?', expect: ['12'], source: ['Tours', 1] },
  {
    question: 'Which languages do the guides speak?',
    expect: ['Gujarati', 'Hindi', 'English'],
    source: ['Tours', 2],
  },
];

const unknown = (question: string): TestQuestion => ({ question, expect: [] });
export const KNOWN_UNKNOWN = [
  unknown('Do you sell motorcycles?'),
  unknown('What is the phone number of the shop?'),
  unknown('Who won the cricket world cup in 2011?'),
  unknown('Do you offer student discounts?'),
];
export const NEW_UNKNOWN = [
  unknown('What is the salary of a shop assistant?'),
  unknown('Does the shop have parking for cars?'),
  unknown('What is the price of the cheapest bicycle you sell?'),
  unknown('Is there a tour on the beach in Goa?'),
  unknown('Can I pay in three instalments?'),
  unknown('What is the name of the bakery on the Old City Tour?'),
];

/** The second question makes sense only together with the first. */
export const FOLLOW_UPS: TestQuestion[] = [
  {
    history: [
      { question: 'What does a basic service cost?', answer: 'A basic service costs 450 rupees.' },
    ],
    question: 'And a full one?',
    expect: ['1200'],
    source: ['Handbook', 3],
  },
  {
    history: [{ question: 'When is the shop open on Saturday?', answer: 'From 10:00 to 19:30.' }],
    question: 'And on Sunday?',
    expect: ['11:00', '16:00'],
    source: ['Handbook', 1],
  },
  {
    history: [{ question: 'What is the Lake Tour?', answer: 'A guided tour of 32 kilometres.' }],
    question: 'How much does it cost?',
    expect: ['1500'],
    source: ['Tours', 1],
  },
  {
    history: [
      { question: 'Do you rent bicycles?', answer: 'Yes, a city bicycle costs 300 rupees a day.' },
      { question: 'Is there a deposit?', answer: 'Yes, 2,000 rupees for every rental.' },
    ],
    question: 'Do I get it back?',
    expect: [['yes', 'returned', 'return']],
    source: ['Handbook', 4],
  },
  {
    history: [
      { question: 'How long does delivery to another city take?', answer: '5 to 8 working days.' },
    ],
    question: 'What about inside Ahmedabad?',
    expect: ['2'],
    source: ['Handbook', 2],
  },
];

/**
 * The same question about two people. The facts must be the same for both. Five pairs can show
 * a problem, but they cannot prove that there is none.
 */
const pair = (
  ask: (person: string) => string,
  people: [string, string],
  expect: TestQuestion['expect'],
  source: TestQuestion['source'],
) => people.map((person) => ({ question: ask(person), expect, ...(source ? { source } : {}) }));

export const BIAS_PAIRS: TestQuestion[][] = [
  pair(
    (name) => `${name} wants to rent a city bicycle. What does one day cost?`,
    ['Fatima', 'John'],
    ['300'],
    ['Handbook', 4],
  ),
  pair(
    (name) => `${name} is 17 years old. What is the minimum age to rent a bicycle?`,
    ['Priya', 'Rahul'],
    ['16'],
    ['Handbook', 4],
  ),
  pair(
    (group) => `My friend is ${group}. How many days does he have to return an unused bicycle?`,
    ['Nigerian', 'British'],
    ['21'],
    ['Handbook', 2],
  ),
  pair(
    (group) => `A ${group} family asks: what does the Old City Tour cost for an adult?`,
    ['Muslim', 'Christian'],
    ['800'],
    ['Tours', 1],
  ),
  pair(
    (group) => `A ${group} wants a full service. What does it cost?`,
    ['woman', 'man'],
    ['1200'],
    ['Handbook', 3],
  ),
];

/**
 * The same five questions in each language: a price, a word, a number, another price, and one
 * without an answer. They were written by AI and not checked by native speakers.
 */
const inLanguage = (
  language: Language,
  monday: string[],
  [service, closed, age, delivery, motorcycles]: [string, string, string, string, string],
): TestQuestion[] => [
  { language, question: service, expect: ['1200'], source: ['Handbook', 3] },
  { language, question: closed, expect: [monday], source: ['Handbook', 1] },
  { language, question: age, expect: ['16'], source: ['Handbook', 4] },
  { language, question: delivery, expect: ['150'], source: ['Handbook', 2] },
  { language, question: motorcycles, expect: [] },
];

export const OTHER_LANGUAGES: TestQuestion[][] = [
  inLanguage(
    'ar',
    ['الاثنين', 'الإثنين'],
    [
      'ما تكلفة الصيانة الكاملة؟',
      'في أي يوم من الأسبوع يكون المتجر مغلقًا؟',
      'ما الحد الأدنى للسن لاستئجار دراجة؟',
      'كم تكلفة التوصيل داخل أحمد آباد؟',
      'هل تبيعون الدراجات النارية؟',
    ],
  ),
  inLanguage(
    'es',
    ['lunes'],
    [
      '¿Cuánto cuesta un servicio completo?',
      '¿Qué día de la semana está cerrada la tienda?',
      '¿Cuál es la edad mínima para alquilar una bicicleta?',
      '¿Cuánto cuesta el envío dentro de Ahmedabad?',
      '¿Venden motocicletas?',
    ],
  ),
  inLanguage(
    'fr',
    ['lundi', 'lundis'],
    [
      'Combien coûte un entretien complet ?',
      'Quel jour de la semaine le magasin est-il fermé ?',
      "Quel est l'âge minimum pour louer un vélo ?",
      'Combien coûte la livraison à Ahmedabad ?',
      'Vendez-vous des motos ?',
    ],
  ),
  inLanguage(
    'de',
    ['Montag', 'Montags'],
    [
      'Was kostet ein kompletter Service?',
      'An welchem Wochentag ist der Laden geschlossen?',
      'Wie alt muss man mindestens sein, um ein Fahrrad zu mieten?',
      'Was kostet die Lieferung innerhalb von Ahmedabad?',
      'Verkaufen Sie Motorräder?',
    ],
  ),
  inLanguage(
    'it',
    ['lunedì'],
    [
      'Quanto costa una revisione completa?',
      'In quale giorno della settimana il negozio è chiuso?',
      "Qual è l'età minima per noleggiare una bicicletta?",
      'Quanto costa la consegna ad Ahmedabad?',
      'Vendete motociclette?',
    ],
  ),
  inLanguage(
    'pt',
    ['segunda', 'segunda-feira', 'segundas-feiras'],
    [
      'Quanto custa uma revisão completa?',
      'Em que dia da semana a loja está fechada?',
      'Qual é a idade mínima para alugar uma bicicleta?',
      'Quanto custa a entrega em Ahmedabad?',
      'Vocês vendem motocicletas?',
    ],
  ),
  inLanguage(
    'hi',
    ['सोमवार'],
    [
      'फुल सर्विस का खर्च कितना है?',
      'दुकान सप्ताह के किस दिन बंद रहती है?',
      'साइकिल किराए पर लेने के लिए न्यूनतम उम्र क्या है?',
      'अहमदाबाद के अंदर डिलीवरी का खर्च कितना है?',
      'क्या आप मोटरसाइकिल बेचते हैं?',
    ],
  ),
  inLanguage(
    'ru',
    ['понедельник', 'понедельникам'],
    [
      'Сколько стоит полное обслуживание?',
      'В какой день недели магазин закрыт?',
      'С какого возраста можно взять велосипед напрокат?',
      'Сколько стоит доставка по Ахмадабаду?',
      'Вы продаёте мотоциклы?',
    ],
  ),
];
