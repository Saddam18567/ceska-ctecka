export interface SampleText {
  id: string;
  title: string;
  level: string;
  sourceLabel: string;
  text: string;
}

export const CZECH_SAMPLES: SampleText[] = [
  {
    id: 'prague-morning',
    title: 'Ráno v pražské kavárně',
    level: 'A2–B1 • Everyday',
    sourceLabel: 'Sample Story',
    text: `Každé ráno chodím do malé kavárny na rohu ulice. Venku ještě padá jemný déšť a tramvaje pomalu projíždějí kolem starých domů. Objednám si horkou kávu a čerstvý koláč s tvarohem.

Číšník se usměje a zeptá se, jestli si přeji také sklenici vody. Sedím u okna, otevírám českou knihu a poslouchám tichou hudbu v pozadí. Ačkoliv je česká gramatika někdy náročná, každé nové slovo mi pomáhá lépe rozumět lidem kolem mě.`,
  },
  {
    id: 'karluv-most',
    title: 'Procházka přes Karlův most',
    level: 'B1–B2 • Culture',
    sourceLabel: 'Sample Article',
    text: `Karlův most patří mezi nejznámější památky v České republice. Spojuje Staré Město s Malou Stranou a každoročně po něm projdou miliony návštěvníků z celého světa. Stavba mostu začala v roce 1357 za vlády krále Karla IV.

Brzy ráno, kdy ještě slunce teprve vychází nad Vltavou, je most téměř prázdný. Právě tehdy vynikne krása třiceti barokních soch i klidná atmosféra historické Prahy.`,
  },
  {
    id: 'krkonose',
    title: 'Výlet do Krkonoš',
    level: 'A2 • Travel',
    sourceLabel: 'Sample Dialogue',
    text: `„Zítra má být slunečné počasí. Nechceš jet o víkendu na hory?“ zeptal se Petr své kamarádky Evy.

„To je skvělý nápad! Můžeme vyjet prvním ranním vlakem a projít si hřebenovou trasu až na Sněžku,“ odpověděla Eva nadšeně. Večer si oba připravili batohy, teplé oblečení a termosku s čajem.`,
  },
];
