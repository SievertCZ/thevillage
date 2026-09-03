// CHROME STRINGS FOR THE PLAYER CLIENT.
//
// `uiStrings()` in `src/adapter/server.ts` builds the `ui` object the client
// receives from a fixed key list. Every string the interface shows has to be in
// that list or the client has nothing to display in Czech.
//
// This file is the client's half of that contract, written by whoever owns
// `public/index.html`, so that new interface work never has to edit
// `src/i18n/index.ts` (owned elsewhere) to be translated. It is a plain data
// module with no imports and no behaviour.
//
// TO ADOPT IT - two edits, both in files this client does not own:
//
//   1. src/i18n/index.ts
//        import { UI_EXTRA } from './ui-strings.ts';
//        const en: Dict = { ...UI_EXTRA.en, /* existing entries */ };
//        const cs: Dict = { ...UI_EXTRA.cs, /* existing entries */ };
//      (spread FIRST, so any key already defined there keeps winning)
//
//   2. src/adapter/server.ts, in uiStrings():
//        const keys = [ ...UI_EXTRA_KEYS, /* the existing list */ ];
//
// Until then the client falls back to `public/ui-strings.js`, which carries the
// identical keys and values in both locales. Keep the two files in step.
//
// Note also: `ui.accept`, `ui.make_light`, `ui.refuse`, `ui.ignore`,
// `ui.answer`, `ui.doneToYou` and `ui.aroundYou` ALREADY exist in
// `src/i18n/index.ts` in both locales but are missing from the `uiStrings()`
// key list, so they never reach the client. Adding those seven names to the
// list costs nothing and is worth doing on its own.

/** The bare names, without the `ui.` prefix, for the `uiStrings()` key list. */
export const UI_EXTRA_KEYS: string[] = [
  'accept', 'make_light', 'refuse', 'ignore', 'answer', 'doneToYou', 'aroundYou',
  'phaseDawn', 'phaseNoon', 'phaseDusk', 'phaseNight', 'dayN', 'yearAD', 'atPhaseOnDay', 'nextIn',
  'food', 'condition', 'purse', 'standingShort', 'ageYears', 'noOffice', 'noJob',
  'employedAt', 'daysOfFood', 'lessThanADay', 'outOfFood', 'starvingFor',
  'dyingOfHunger', 'idle', 'hudHint',
  'busyUntil', 'onTheRoadTo', 'onTheRoad', 'almostThere', 'actingEndsJourney',
  'giveUpJourney', 'arrivesAt', 'freeAt', 'cannotActNow',
  'cannotActBusy', 'phasesLeft', 'onePhaseLeft',
  'whatYouDo', 'grpPerson', 'grpWork', 'grpMove', 'grpSelf', 'grpOffice',
  'costInstant', 'costPhases', 'costOnePhase', 'takesTime', 'chooseSomeone',
  'nobodyToActOn', 'somebodyElsewhere', 'openTheirPage', 'andThen',
  'gateBusy', 'gateNobodyHere', 'gateNothingToEat', 'gateNeedCoin', 'gateNoTrader',
  'gateNotHere', 'gateDesperateOnly', 'gateNoWayOut', 'gateWhyClosed',
  'aimedAtYou', 'whatCameOfIt', 'nothingAimedAtYou', 'nothingYouDid', 'nothingAround',
  'newCount', 'isNew', 'answerThem', 'answerInOwnWords', 'sayIt', 'answered',
  'wasRefused', 'wasDone', 'hide', 'showAll', 'moreLikeThis',
  'goSomewhere', 'hereNow', 'setOut', 'setOutFor', 'journeyOf', 'leavesTheVillage',
  'youWouldArrive', 'cannotTurnBack', 'nowhereToGo', 'nearest', 'further',
  'lifeOverview', 'possessions', 'ownNothing', 'tabRelations', 'tabMemories',
  'tabDeeds', 'tabThings', 'born', 'livesAt',
  'noLongerInWorld', 'worldWontSayHow', 'beginAgain',
  'whatYouCanSee', 'publicFacts', 'yourSideOfIt', 'privacyNote', 'notHereNow',
  'lastSeenAt',
];

export const UI_EXTRA: { en: Record<string, string>; cs: Record<string, string> } = {
  en: {
    'ui.phaseDawn': 'dawn',
    'ui.phaseNoon': 'midday',
    'ui.phaseDusk': 'dusk',
    'ui.phaseNight': 'night',
    'ui.dayN': 'day {n}',
    'ui.yearAD': 'A.D. {n}',
    'ui.atPhaseOnDay': '{phase}, day {n}',
    'ui.nextIn': 'next in',

    'ui.food': 'food',
    'ui.condition': 'condition',
    'ui.purse': 'purse',
    'ui.standingShort': 'standing',
    'ui.ageYears': '{n} years old',
    'ui.noOffice': 'no office',
    'ui.noJob': 'no post',
    'ui.employedAt': 'works at {place}',
    'ui.daysOfFood': '{n} days of food',
    'ui.lessThanADay': 'under a day of food',
    'ui.outOfFood': 'no food left',
    'ui.starvingFor': 'starving — {n} days without food',
    'ui.dyingOfHunger': 'dying of hunger',
    'ui.idle': 'free to act',
    'ui.hudHint': 'This is you. Everything here is your own; nobody else can see it.',

    'ui.busyUntil': 'occupied until {when}',
    'ui.onTheRoadTo': 'on the road to {place}',
    'ui.almostThere': 'between places — {place} is a step away',
    'ui.actingEndsJourney': 'Do anything here and you stay here. Let this phase pass and you arrive.',
    'ui.giveUpJourney': 'Give up the journey',
    'ui.onTheRoad': 'on the road',
    'ui.arrivesAt': 'arrives {when}',
    'ui.freeAt': 'free {when}',
    'ui.cannotActNow': 'You cannot act again until you arrive.',
    'ui.cannotActBusy': 'You cannot act again until this is finished.',
    'ui.phasesLeft': '{n} phases left',
    'ui.onePhaseLeft': '1 phase left',

    'ui.whatYouDo': 'What you do',
    'ui.grpPerson': 'Someone',
    'ui.grpWork': 'Work & trade',
    'ui.grpMove': 'Travel',
    'ui.grpSelf': 'Yourself',
    'ui.grpOffice': 'Office',
    'ui.costInstant': 'at once',
    'ui.costPhases': '{n} phases',
    'ui.costOnePhase': '1 phase',
    'ui.takesTime': 'takes {t}',
    'ui.chooseSomeone': 'Choose who you mean.',
    'ui.nobodyToActOn': 'There is nobody here to act on.',
    'ui.somebodyElsewhere': 'somebody who is not here',
    'ui.openTheirPage': 'Their page',
    'ui.andThen': 'and then',

    'ui.gateBusy': 'you are occupied',
    'ui.gateNobodyHere': 'nobody is here',
    'ui.gateNothingToEat': 'you have nothing to eat',
    'ui.gateNeedCoin': 'you would need {n} coin',
    'ui.gateNoTrader': 'nobody trades here',
    'ui.gateNotHere': '{name} is not here',
    'ui.gateDesperateOnly': 'only when you have run out of other answers',
    'ui.gateNoWayOut': 'there is nowhere to go from here',
    'ui.gateWhyClosed': 'closed to you: {why}',

    'ui.aimedAtYou': 'Aimed at you',
    'ui.whatCameOfIt': 'What came of what you did',
    'ui.nothingAimedAtYou': 'Nobody has done anything to you yet.',
    'ui.nothingYouDid': 'You have not acted yet.',
    'ui.nothingAround': 'Nothing stirs.',
    'ui.newCount': '{n} new',
    'ui.isNew': 'new',
    'ui.answerThem': 'Answer',
    'ui.answerInOwnWords': 'or say it in your own words',
    'ui.sayIt': 'Say it',
    'ui.answered': 'Answered.',
    'ui.moreLikeThis': 'and {n} more from them',
    'ui.wasRefused': 'refused',
    'ui.wasDone': 'done',
    'ui.hide': 'hide',
    'ui.showAll': 'show all',

    'ui.goSomewhere': 'Go somewhere',
    'ui.hereNow': 'you are here',
    'ui.setOut': 'Set out',
    'ui.setOutFor': 'Set out for {place}',
    'ui.journeyOf': '{n} phases on the road',
    'ui.leavesTheVillage': 'leaves the village',
    'ui.youWouldArrive': 'You would arrive {when}.',
    'ui.cannotTurnBack': 'Once you set out you are on the road until you arrive.',
    'ui.nowhereToGo': 'There is nowhere to go from here.',
    'ui.nearest': 'nearby',
    'ui.further': 'further off',

    'ui.lifeOverview': 'Your life',
    'ui.possessions': 'What you own',
    'ui.ownNothing': 'You own nothing but what you stand in.',
    'ui.tabRelations': 'People',
    'ui.tabMemories': 'Memories',
    'ui.tabDeeds': 'History',
    'ui.tabThings': 'Things',
    'ui.born': 'age',
    'ui.livesAt': 'at',

    'ui.noLongerInWorld': '{name} is no longer in the world.',
    'ui.worldWontSayHow':
      'The world will not tell you more than that from here — but the chronicle keeps everything {name} did.',
    'ui.beginAgain': 'Begin again',
    'ui.whatYouCanSee': 'What you can see of them',
    'ui.publicFacts': 'Known to everyone',
    'ui.yourSideOfIt': 'Your side of it',
    'ui.privacyNote':
      'You see their face, what the village knows of them, and what you remember. Their purse, their hunger and their intentions are theirs.',
    'ui.notHereNow': 'Not here just now — you cannot act on them from a distance.',
    'ui.lastSeenAt': 'last at {place}',
  },

  cs: {
    'ui.phaseDawn': 'svítání',
    'ui.phaseNoon': 'poledne',
    'ui.phaseDusk': 'soumrak',
    'ui.phaseNight': 'noc',
    'ui.dayN': 'den {n}',
    'ui.yearAD': 'L.P. {n}',
    'ui.atPhaseOnDay': '{phase}, den {n}',
    'ui.nextIn': 'další za',

    'ui.food': 'jídlo',
    'ui.condition': 'kondice',
    'ui.purse': 'měšec',
    'ui.standingShort': 'pověst',
    'ui.ageYears': '{n} let',
    'ui.noOffice': 'bez úřadu',
    'ui.noJob': 'bez místa',
    'ui.employedAt': 'pracuje v {place}',
    'ui.daysOfFood': 'jídlo na {n} dní',
    'ui.lessThanADay': 'jídlo na necelý den',
    'ui.outOfFood': 'došlo jídlo',
    'ui.starvingFor': 'hladoví — {n} dní bez jídla',
    'ui.dyingOfHunger': 'umírá hlady',
    'ui.idle': 'volno',
    'ui.hudHint': 'Tohle jsi ty. Všechno tady je jen tvoje; nikdo jiný to nevidí.',

    'ui.busyUntil': 'zaneprázdněn(a) do {when}',
    'ui.onTheRoadTo': 'na cestě do {place}',
    'ui.almostThere': 'mezi místy — {place} je na krok',
    'ui.actingEndsJourney': 'Udělej tady cokoli a zůstaneš tady. Nech fázi projít a dorazíš.',
    'ui.giveUpJourney': 'Vzdát cestu',
    'ui.onTheRoad': 'na cestě',
    'ui.arrivesAt': 'dorazíš {when}',
    'ui.freeAt': 'volno {when}',
    'ui.cannotActNow': 'Než dorazíš, nemůžeš dělat nic jiného.',
    'ui.cannotActBusy': 'Než tohle dokončíš, nemůžeš dělat nic jiného.',
    'ui.phasesLeft': 'zbývají {n} fáze',
    'ui.onePhaseLeft': 'zbývá 1 fáze',

    'ui.whatYouDo': 'Co uděláš',
    'ui.grpPerson': 'Někdo',
    'ui.grpWork': 'Práce a obchod',
    'ui.grpMove': 'Cesta',
    'ui.grpSelf': 'Ty sám',
    'ui.grpOffice': 'Úřad',
    'ui.costInstant': 'hned',
    'ui.costPhases': '{n} fáze',
    'ui.costOnePhase': '1 fáze',
    'ui.takesTime': 'zabere {t}',
    'ui.chooseSomeone': 'Vyber, koho myslíš.',
    'ui.nobodyToActOn': 'Není tu nikdo, na koho by ses mohl(a) obrátit.',
    'ui.somebodyElsewhere': 'někoho, kdo tu není',
    'ui.openTheirPage': 'Jeho stránka',
    'ui.andThen': 'a pak',

    'ui.gateBusy': 'jsi zaneprázdněn(a)',
    'ui.gateNobodyHere': 'nikdo tu není',
    'ui.gateNothingToEat': 'nemáš co jíst',
    'ui.gateNeedCoin': 'potřeboval(a) bys {n} mincí',
    'ui.gateNoTrader': 'tady nikdo neobchoduje',
    'ui.gateNotHere': '{name} tu není',
    'ui.gateDesperateOnly': 'jen když už ti nezbývá nic jiného',
    'ui.gateNoWayOut': 'odtud není kam jít',
    'ui.gateWhyClosed': 'zavřené: {why}',

    'ui.aimedAtYou': 'Míří to na tebe',
    'ui.whatCameOfIt': 'Co vzešlo z toho, cos udělal(a)',
    'ui.nothingAimedAtYou': 'Zatím ti nikdo nic neudělal.',
    'ui.nothingYouDid': 'Zatím jsi nic neudělal(a).',
    'ui.nothingAround': 'Nic se neděje.',
    'ui.newCount': '{n} nových',
    'ui.isNew': 'nové',
    'ui.answerThem': 'Odpovědět',
    'ui.answerInOwnWords': 'nebo to řekni svými slovy',
    'ui.sayIt': 'Říct to',
    'ui.answered': 'Odpovězeno.',
    'ui.moreLikeThis': 'a {n} další od něj',
    'ui.wasRefused': 'odmítnuto',
    'ui.wasDone': 'hotovo',
    'ui.hide': 'skrýt',
    'ui.showAll': 'zobrazit vše',

    'ui.goSomewhere': 'Jít někam',
    'ui.hereNow': 'jsi tady',
    'ui.setOut': 'Vyrazit',
    'ui.setOutFor': 'Vyrazit do {place}',
    'ui.journeyOf': '{n} fází na cestě',
    'ui.leavesTheVillage': 'vede z vesnice',
    'ui.youWouldArrive': 'Dorazil(a) bys {when}.',
    'ui.cannotTurnBack': 'Jakmile vyrazíš, jsi na cestě, dokud nedojdeš.',
    'ui.nowhereToGo': 'Odtud není kam jít.',
    'ui.nearest': 'blízko',
    'ui.further': 'dál',

    'ui.lifeOverview': 'Tvůj život',
    'ui.possessions': 'Co vlastníš',
    'ui.ownNothing': 'Nemáš nic než to, v čem stojíš.',
    'ui.tabRelations': 'Lidé',
    'ui.tabMemories': 'Vzpomínky',
    'ui.tabDeeds': 'Historie',
    'ui.tabThings': 'Věci',
    'ui.born': 'věk',
    'ui.livesAt': 'v',

    'ui.noLongerInWorld': '{name} už ve světě není.',
    'ui.worldWontSayHow':
      'Víc ti odsud svět neřekne — ale kronika si pamatuje všechno, co {name} udělal(a).',
    'ui.beginAgain': 'Začít znovu',
    'ui.whatYouCanSee': 'Co na něm vidíš',
    'ui.publicFacts': 'Ví to celá vesnice',
    'ui.yourSideOfIt': 'Tvoje strana',
    'ui.privacyNote':
      'Vidíš jeho tvář, co o něm ví vesnice, a co si sám pamatuješ. Jeho měšec, jeho hlad a jeho úmysly patří jemu.',
    'ui.notHereNow': 'Zrovna tu není — na dálku na něj nedosáhneš.',
    'ui.lastSeenAt': 'naposledy v {place}',
  },
};
