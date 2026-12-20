import type { Language } from '@rag/shared';

/**
 * Compares an English answer with its translation, without AI: numbers, times, email and web
 * addresses, days of the week and months must be the same. A real model once translated
 * "closed every Monday" into Arabic as "closed every Sunday", and this stops it.
 *
 * It cannot see other mistakes, such as a missing "not".
 */
export function hasSameFacts(answer: string, translation: string, language: Language): boolean {
  const same = (one: (string | number)[], two: (string | number)[]) =>
    one.join('|') === two.join('|');
  return (
    same(digitsIn(answer), digitsIn(translation)) &&
    same(addressesIn(answer), addressesIn(translation)) &&
    same(namesIn(answer, DAYS.en), namesIn(translation, DAYS[language])) &&
    same(namesIn(answer, MONTHS.en), namesIn(translation, MONTHS[language]))
  );
}

/** Languages write 1,200 also as 1.200, 1 200 or ١٢٠٠, so only the digits are compared. */
const digitsIn = (text: string) =>
  (
    text
      .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
      .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966))
      .match(/\d+(?:[.,:٬٫\u00a0\u202f' h]\d+)*/g) ?? []
  )
    .map((number) => number.replace(/\D/g, ''))
    .sort();

const addressesIn = (text: string) =>
  (text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+|https?:\/\/[\w./?=&%-]+/g) ?? []).sort();

/** The positions of the names that are in the text: 0 for Monday or January. */
const namesIn = (text: string, names: RegExp[]) =>
  names.flatMap((name, position) => (name.test(text) ? [position] : []));

/**
 * The start of each word is enough, because its end changes: "Montag" and "montags". Arabic puts
 * small words in front, so there the name can also be inside a longer word.
 */
const list = (names: string, flags = 'iu') =>
  names.split(' ').map((name) => new RegExp(`(?<!\\p{L})(?:${name})`, flags));
const arabic = (names: string) => names.split(' ').map((name) => new RegExp(name, 'u'));

const DAYS: Record<Language, RegExp[]> = {
  en: list('monday tuesday wednesday thursday friday saturday sunday'),
  ar: arabic('ثنين ثلاثاء [أا]ربعاء خميس جمعة سبت(?!مبر) ال[أا]حد'),
  es: list('lunes martes mi[ée]rcoles jueves viernes s[áa]bado domingo'),
  fr: list('lundi mardi mercredi jeudi vendredi samedi dimanche'),
  de: list('montag dienstag mittwoch donnerstag freitag samstag|sonnabend sonntag'),
  it: list('luned[ìi] marted[ìi] mercoled[ìi] gioved[ìi] venerd[ìi] sabat[oi] domenic'),
  pt: list('segunda ter[çc]a quarta quinta sexta s[áa]bado domingo'),
  hi: list('सोमवार मंगलवार बुधवार गुर[ुू]वार|बृहस्पतिवार|वीरवार शुक्रवार शनिवार रविवार|इतवार'),
  ru: list('понедельник вторник сред[ауые](?!\\p{L})|средам четверг пятниц суббот воскресен'),
};

const MONTHS: Record<Language, RegExp[]> = {
  // With a capital letter, because "may" and "march" are also ordinary words.
  en: list(
    'January February March April May(?!\\p{L}) June July August September October November December',
    'u',
  ),
  ar: arabic(
    'يناير فبراير مارس [أا]بريل مايو يونيو|يونيه يوليو|يوليه [أا]غسطس سبتمبر [أا]كتوبر نوفمبر ديسمبر',
  ),
  es: list(
    'enero febrero marzo abril mayo(?!\\p{L}) junio julio agosto sep?tiembre octubre noviembre diciembre',
  ),
  fr: list(
    'janvier f[ée]vrier mars(?!\\p{L}) avril mai(?!\\p{L}) juin juillet ao[ûu]t septembre octobre novembre d[ée]cembre',
  ),
  de: list(
    'januar|jänner februar märz april mai(?!\\p{L}) juni juli august september oktober november dezember',
  ),
  it: list(
    'gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre',
  ),
  pt: list(
    'janeiro fevereiro março abril maio(?!\\p{L}) junho julho agosto setembro outubro novembro dezembro',
  ),
  hi: list(
    'जनवरी फ़?रवरी मार्च अप्रैल मई जून जुलाई अगस्त सित(?:ंबर|म्बर) अक्[टत]ू नव(?:ंबर|म्बर) दिस(?:ंबर|म्बर)',
  ),
  ru: list('январ феврал март апрел ма[йяюе](?!\\p{L}) июн июл август сентябр октябр ноябр декабр'),
};
