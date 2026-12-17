// UI STRINGS THE SERVER DOES NOT SEND YET.
//
// Every user-visible string in the client comes from `UI` - the `ui` object the
// server attaches to /api/observe, /api/map, /api/who and /api/profile. That
// object is built from a fixed key list in `uiStrings()` (src/adapter/server.ts),
// which this client does not own.
//
// So the rule is: the server always wins. This file is the fallback layer under
// it, in BOTH locales, so a new piece of interface is never English-only while
// it waits for its keys to be added to `uiStrings()`. The moment a key appears
// in the server's `ui` object, that value is used instead and this entry is
// dead weight - which is the intended end state.
//
// The mirror of this file for the server side is `src/i18n/ui-strings.ts`.
// Keys and values are kept identical between the two on purpose.
//
// Never add a string to the markup or the script instead of adding it here.

window.WORLD_STRINGS = {
  en: {

    phasesNext: 'just past the yards (1 step)', phasesNear: 'the near country (2 steps)', phasesFar: 'farther out (3 steps)', phasesEdge: 'at the very edge (4 steps)', noKinds: 'no building types exist yet',
    goalHow: 'How to move it', goalWhy: 'What it gives you',
    hastenBtn: 'Pay and be up now',
    busyResting: 'You are resting', busyWorking: 'You are working', busyArmy: 'You are away with the levy', busyDoing: 'You are in the middle of something',
    knownTab: 'What you know',
    unknownPlaceHint: 'You have never been there. Only your feet will tell you what it is.',
    makesHere: 'Made here', levelN: 'level {n}',
    nobodyThereNow: 'Nobody is there right now.',
    openAdmin: 'Open administration →',
    youCarry: 'You carry', openCharacter: 'Open your character →',
    verbsWord: 'options',
    reg_polite: 'politely', reg_warm: 'warmly', reg_plain: 'plainly', reg_rude: 'rudely',    // --- the present-first main screen (2026-08-29 redesign)
    pendingHead: 'Waiting on your answer',
    earlierHead: 'Earlier',
    morePossibilities: 'More options',
    leaveElsewhere: 'Go elsewhere',
    peopleHere: 'People here',
    aloneHere: 'You are alone here.',
    aloneHereF: 'You are alone here.',
    situAlone: 'No one else is here.',
    situTime: 'It is {phase}, day {n}.',
    situCoin: 'You have {n} {w}.',
    currentWorry: 'The worry right now',
    showAllGoals: 'All goals →',
    showOlder: 'show older days',
    // --- the registration-first landing
    regTitle: 'Step into the village',
    regGo: 'Enter the village',
    regName: 'Name in the village',
    alreadyLive: 'Already live here? Sign in ↗',
    yourWounds: 'Your wounds', rumourKicker: 'They say',
    foodInYourBag: '{n} meals in your bag — eat',
    nothingOnSale: 'nothing is on the shelf here',
    nothingToOffer: 'you are carrying nothing to offer',
    gateShelfEmpty: 'the shelf here is empty',
    soldOut: 'none left',
    inStock: 'in stock',
    coinShort: ' coin',
    // --- already in src/i18n/index.ts, simply not in the uiStrings() key list
    accept: 'Take it kindly',
    make_light: 'Make light of it',
    refuse: 'Turn it down',
    ignore: 'Let it pass',
    answer: 'Answer',
    doneToYou: 'Done to you',
    aroundYou: 'Around you',

    // --- the clock
    phaseDawn: 'dawn',
    phaseNoon: 'midday',
    phaseDusk: 'dusk',
    phaseNight: 'night',
    dayN: 'day {n}',
    yearAD: 'A.D. {n}',
    atPhaseOnDay: '{phase}, day {n}',
    nextIn: 'next in',

    // --- the character frame
    food: 'food',
    condition: 'condition',
    purse: 'purse',
    standingShort: 'standing',
    ageYears: '{n} years old',
    noOffice: 'no office',
    noJob: 'no post',
    employedAt: 'works at {place}',
    daysOfFood: '{n} days of food',
    lessThanADay: 'under a day of food',
    outOfFood: 'no food left',
    starvingFor: 'starving — {n} days without food',
    dyingOfHunger: 'dying of hunger',
    idle: 'free to act',
    hudHint: 'This is you. Everything here is your own; nobody else can see it.',

    // --- being busy, and travelling
    busyUntil: 'occupied until {when}',
    onTheRoadTo: 'on the road to {place}',
    almostThere: 'between places — {place} is a step away',
    actingEndsJourney: 'Do anything here and you stay here. Let this phase pass and you arrive.',
    giveUpJourney: 'Give up the journey',
    onTheRoad: 'on the road',
    arrivesAt: 'arrives {when}',
    freeAt: 'free {when}',
    cannotActNow: 'You cannot act again until you arrive.',
    cannotActBusy: 'You cannot act again until this is finished.',
    phasesLeft: '{n} phases left',
    onePhaseLeft: '1 phase left',

    // --- actions
    whatYouDo: 'What you do',
    grpPerson: 'Someone',
    grpWork: 'Work & trade',
    grpMove: 'Travel',
    grpSelf: 'Yourself',
    grpOffice: 'Office',
    costInstant: 'at once',
    costPhases: '{n} phases',
    costOnePhase: '1 phase',
    takesTime: 'takes {t}',
    chooseSomeone: 'Choose who you mean.',
    somebodyElsewhere: 'somebody who is not here',
    nobodyToActOn: 'There is nobody here to act on.',
    openTheirPage: 'Their page',
    andThen: 'and then',

    // --- reasons an action is closed to you
    gateBusy: 'you are occupied',
    gateNobodyHere: 'nobody is here',
    gateNothingToEat: 'you have nothing to eat',
    gateNeedCoin: 'you would need {n} coin',
    gateNoTrader: 'nobody trades here',
    gateNotHere: '{name} is not here',
    gateDesperateOnly: 'only when you have run out of other answers',
    gateNoWayOut: 'there is nowhere to go from here',
    gateWhyClosed: 'closed to you: {why}',
    cannotAsIs: 'not from here — there is nothing to choose',

    // --- the three streams
    aimedAtYou: 'Aimed at you',
    whatCameOfIt: 'What came of what you did',
    nothingAimedAtYou: 'Nobody has done anything to you yet.',
    nothingYouDid: 'You have not acted yet.',
    nothingAround: 'Nothing stirs.',
    newCount: '{n} new',
    isNew: 'new',
    answerThem: 'Answer',
    answerInOwnWords: 'or say it in your own words',
    sayIt: 'Say it',
    answered: 'Answered.',
    moreLikeThis: 'and {n} more from them',
    wasRefused: 'refused',
    wasDone: 'done',
    hide: 'hide',
    showAll: 'show all',

    // --- movement
    goSomewhere: 'Go somewhere',
    hereNow: 'you are here',
    setOut: 'Set out',
    setOutFor: 'Set out for {place}',
    journeyOf: '{n} phases on the road',
    leavesTheVillage: 'leaves the village',
    youWouldArrive: 'You would arrive {when}.',
    cannotTurnBack: 'Once you set out you are on the road until you arrive.',
    nowhereToGo: 'There is nowhere to go from here.',
    nearest: 'nearby',
    further: 'further off',

    // --- your own page
    lifeOverview: 'Your life',
    possessions: 'What you own',
    ownNothing: 'You own nothing but what you stand in.',
    tabRelations: 'People',
    tabMemories: 'Memories',
    tabDeeds: 'History',
    tabThings: 'Things',
    born: 'age',
    livesAt: 'at',

    // --- the end of a life
    noLongerInWorld: '{name} is no longer in the world.',
    worldWontSayHow: 'The world will not tell you more than that from here — but the chronicle keeps everything {name} did.',
    beginAgain: 'Begin again',

    // --- somebody else's page
    // --- the return digest
    whileAway: 'The village kept living',
    awayHead: 'While you were away — {time}',
    awayShort: 'a little while',
    awayHours: 'about {n} {w}',
    awayDays: '{n} {w}',
    awayPhases: '{n} phases of the village went by without you.',
    happenedToYou: 'Happened to you',
    peopleYouKnow: 'People you know',
    meanwhileVillage: 'Meanwhile in the village',
    stepIntoDay: 'Step into the day',

    // --- the village news (notable vs the hum)
    villageTalk: 'The village talks',
    villageNews: 'Village news',
    smallNews: 'The small news',

    // --- what is coming
    whatsComing: 'What is coming',
    youAreFreed: 'Your hands will be free',
    youArriveIn: 'You arrive in {place}',
    nextPhaseIs: '{phase} comes',
    inTime: 'in {t}',
    atClock: 'at {t}',
    tomorrowAt: 'tomorrow at {t}',
    inNDays: 'in {n} {d}',
    freeAtReal: 'free {t}',
    harvestClose: 'Harvest! The fields shut in {n} {d}',
    fieldsCloseIn: 'The fields bear for {n} more {d}',
    fieldsOpenIn: 'Winter. The fields open in {n} {d}',

    // --- the sky
    skyBadTitle: 'The sky looks bad.',
    skyBadSub: 'Hail may come. What stands in the fields can be gone in an hour.',
    skyBadShort: 'a storm may break over the fields',

    // --- moments
    kickJoy: 'the village rejoices',
    kickGrief: 'the village grieves',
    kickOmen: 'an ill omen',
    kickWar: 'news of the war',
    kickMoment: 'it happened here',

    // --- the arc
    whoYouAreBecoming: 'Who you are becoming',
    casteByPurse: 'your purse would seat you as',
    casteNext: '{n} coin short of {name}',
    casteTop: 'the top of the ladder',
    yourTrade: 'your trade',
    becomingTrade: 'becoming {trade}',
    shiftsWorked: '{n} shifts worked',
    closestToYou: 'closest to you',
    yourWealth: 'your wealth',
    richerThan: 'richer than {p}% of the village',
    milestone: 'A first',
    msCasteUp: 'You are rising. To the village you are now {name}.',
    msTrade: 'After {n} shifts, you are {trade}.',
    msFirstBond: 'For the first time, you belong with somebody: {name}.',

    whatYouCanSee: 'What you can see of them',
    publicFacts: 'Known to everyone',
    yourSideOfIt: 'Your side of it',
    privacyNote: 'You see their face, what the village knows of them, and what you remember. Their purse, their hunger and their intentions are theirs.',
    notHereNow: 'Not here just now — you cannot act on them from a distance.',
    lastSeenAt: 'last at {place}',

    // --- the landing (the logged-out door into the world)
    landKick: 'World · a living village',
    landTitle: 'A world that does not stop when you leave.',
    landSub: 'One village, alive around the clock. Its people go hungry, they remember what you did to them, and while you are away they go on courting, scheming and burying their dead.',
    landFoot: 'Runs in the browser. When you close it, the village keeps living.',
    m1Head: 'They remember you',
    m1Quote: '“Bela has brought you flowers again — the sixth time. That is no longer flowers, that is a courtship.”',
    m2Head: 'The seasons rule',
    m2Quote: '“The sky over the fields has turned. What stands outside can be gone within the hour.”',
    m3Head: 'It goes on without you',
    m3Quote: '“While you slept, the miller raised the price of bread and the reeve called the levy.”',
    signIn: 'Sign in',
    createAccount: 'Create an account',
    haveAccount: 'I have an account',
    authSay: 'The village has been going without you. Nobody here is waiting for a hero — you will arrive as one more person in the square, and nobody will know your name.',
    lblEmail: 'Email',
    lblPassword: 'Password',
    phEmail: 'you@example.com',
    phPassword: 'at least 8 characters',
    authHint: 'Your email belongs to your account, never to the world. In the village you are only your nick.',
    stepIn: 'Stepping in',
    createSay: 'You are not choosing a profession. You are choosing where you start from. What you become is decided by what you do here.',
    lblNick: 'Nick',
    phNick: 'the name people here will know you by',
    lblGender: 'Gender',
    optWoman: 'woman',
    optMan: 'man',
    lblAttracted: 'Drawn to',
    optMen: 'men',
    optWomen: 'women',
    optBoth: 'both',
    optNobody: 'nobody',
    attractedHint: 'A preference, not a search. Closeness grows here the way anything else does, or not at all.',
    lblMind: 'Mind',
    optHuman: 'human — a person at the keyboard',
    optExternal: 'external — a mind from outside (Noir, another agent)',
    mindHint: 'Always shown to everyone. Which kind of mind you are is public; what you think, want or say is not.',
    lblNature: 'Nature',
    enterWorld: 'Enter the world',
    lighting: 'The village is being lit…',
    introSkip: 'Skip',
    introHint: 'click to go on',

    // --- your people & notifications
    yourPeople: 'Your people',
    notifications: 'Notifications',
    notifOn: 'You will be told when something happens to you.',

    // --- the weekly chronicle & the year's goals
    weekChronicle: 'Village book',
    chronHeadline: 'The talk of the week',
    goalsTitle: 'This year I want…',
  },

  cs: {

    phasesNext: 'hned za humny (1 krok)', phasesNear: 'blízké okolí (2 kroky)', phasesFar: 'dál v kraji (3 kroky)', phasesEdge: 'na samém kraji (4 kroky)', noKinds: 'nejdřív musí existovat druhy staveb',
    goalHow: 'Jak na to', goalWhy: 'Co ti to dá',
    hastenBtn: 'Připlatit a vstát hned',
    busyResting: 'Odpočíváš', busyWorking: 'Pracuješ', busyArmy: 'Jsi u odvodu', busyDoing: 'Něco právě dokončuješ',
    knownTab: 'Co znáš',
    unknownPlaceHint: 'Nikdy jsi tam nebyl(a). Co tam je, zjistíš jen nohama.',
    makesHere: 'Co tu vzniká', levelN: 'stupeň {n}',
    nobodyThereNow: 'Nikdo tam teď není.',
    openAdmin: 'Otevřít administraci →',
    youCarry: 'Majetek', openCharacter: 'Otevřít postavu →',
    verbsWord: 'možností',
    reg_polite: 'zdvořile', reg_warm: 'vřele', reg_plain: 'naplno', reg_rude: 'hrubě',    // --- hlavní obrazovka „přítomnost první" (redesign 2026-08-29)
    pendingHead: 'Nevyřízené',
    earlierHead: 'Dříve',
    morePossibilities: 'Další možnosti',
    leaveElsewhere: 'Odejít jinam',
    peopleHere: 'Lidé tady',
    aloneHere: 'Jsi tu sám.',
    aloneHereF: 'Jsi tu sama.',
    situAlone: 'Nikdo další tu není.',
    situTime: 'Je {phase} dne {n}.',
    situCoin: 'Máš {n} {w}.',
    currentWorry: 'Aktuální starost',
    showAllGoals: 'Zobrazit všechny cíle →',
    showOlder: 'zobrazit starší dny',
    // --- vstupní stránka: registrace první
    regTitle: 'Vstoupit do vsi',
    regGo: 'Vstoupit do vesnice',
    regName: 'Jméno ve vsi',
    alreadyLive: 'Už tu žiješ? Přihlas se ↗',
    yourWounds: 'Tvá zranění', rumourKicker: 'Prý',
    foodInYourBag: 'máš u sebe {n} jídla — najez se',
    nothingOnSale: 'na pultě tu nic není',
    nothingToOffer: 'nic u sebe nemáš',
    gateShelfEmpty: 'tady mají prázdný pult',
    soldOut: 'došlo',
    inStock: 'skladem',
    coinShort: ' mincí',
    accept: 'Přijmout vlídně',
    make_light: 'Zlehčit',
    refuse: 'Odmítnout',
    ignore: 'Nechat být',
    answer: 'Odpovědět',
    doneToYou: 'Co udělali tobě',
    aroundYou: 'Kolem tebe',

    phaseDawn: 'svítání',
    phaseNoon: 'poledne',
    phaseDusk: 'soumrak',
    phaseNight: 'noc',
    dayN: 'den {n}',
    yearAD: 'L.P. {n}',
    atPhaseOnDay: '{phase}, den {n}',
    nextIn: 'další za',

    food: 'jídlo',
    condition: 'kondice',
    purse: 'měšec',
    standingShort: 'pověst',
    ageYears: '{n} let',
    noOffice: 'bez úřadu',
    noJob: 'bez místa',
    employedAt: 'pracuje v {place}',
    daysOfFood: 'jídlo na {n} dní',
    lessThanADay: 'jídlo na necelý den',
    outOfFood: 'došlo jídlo',
    starvingFor: 'hladoví — {n} dní bez jídla',
    dyingOfHunger: 'umírá hlady',
    idle: 'volno',
    hudHint: 'Tohle jsi ty. Všechno tady je jen tvoje; nikdo jiný to nevidí.',

    busyUntil: 'zaneprázdněn(a) do {when}',
    onTheRoadTo: 'na cestě do {place}',
    almostThere: 'mezi místy — {place} je na krok',
    actingEndsJourney: 'Udělej tady cokoli a zůstaneš tady. Nech fázi projít a dorazíš.',
    giveUpJourney: 'Vzdát cestu',
    onTheRoad: 'na cestě',
    arrivesAt: 'dorazíš {when}',
    freeAt: 'volno {when}',
    cannotActNow: 'Než dorazíš, nemůžeš dělat nic jiného.',
    cannotActBusy: 'Než tohle dokončíš, nemůžeš dělat nic jiného.',
    phasesLeft: 'zbývají {n} fáze',
    onePhaseLeft: 'zbývá 1 fáze',

    whatYouDo: 'Co uděláš',
    grpPerson: 'Někdo',
    grpWork: 'Práce a obchod',
    grpMove: 'Cesta',
    grpSelf: 'Ty sám',
    grpOffice: 'Úřad',
    costInstant: 'hned',
    costPhases: '{n} fáze',
    costOnePhase: '1 fáze',
    takesTime: 'zabere {t}',
    chooseSomeone: 'Vyber, koho myslíš.',
    somebodyElsewhere: 'někoho, kdo tu není',
    nobodyToActOn: 'Není tu nikdo, na koho by ses mohl(a) obrátit.',
    openTheirPage: 'Jeho stránka',
    andThen: 'a pak',

    gateBusy: 'jsi zaneprázdněn(a)',
    gateNobodyHere: 'nikdo tu není',
    gateNothingToEat: 'nemáš co jíst',
    gateNeedCoin: 'potřeboval(a) bys {n} mincí',
    gateNoTrader: 'tady nikdo neobchoduje',
    gateNotHere: '{name} tu není',
    gateDesperateOnly: 'jen když už ti nezbývá nic jiného',
    gateNoWayOut: 'odtud není kam jít',
    gateWhyClosed: 'zavřené: {why}',
    cannotAsIs: 'odsud ne — není z čeho vybrat',

    aimedAtYou: 'Míří to na tebe',
    whatCameOfIt: 'Co vzešlo z toho, cos udělal(a)',
    nothingAimedAtYou: 'Zatím ti nikdo nic neudělal.',
    nothingYouDid: 'Zatím jsi nic neudělal(a).',
    nothingAround: 'Nic se neděje.',
    newCount: '{n} nových',
    isNew: 'nové',
    answerThem: 'Odpovědět',
    answerInOwnWords: 'nebo to řekni svými slovy',
    sayIt: 'Říct to',
    answered: 'Odpovězeno.',
    moreLikeThis: 'a {n} další od něj',
    wasRefused: 'odmítnuto',
    wasDone: 'hotovo',
    hide: 'skrýt',
    showAll: 'zobrazit vše',

    goSomewhere: 'Jít někam',
    hereNow: 'jsi tady',
    setOut: 'Vyrazit',
    setOutFor: 'Vyrazit do {place}',
    journeyOf: '{n} fází na cestě',
    leavesTheVillage: 'vede z vesnice',
    youWouldArrive: 'Dorazil(a) bys {when}.',
    cannotTurnBack: 'Jakmile vyrazíš, jsi na cestě, dokud nedojdeš.',
    nowhereToGo: 'Odtud není kam jít.',
    nearest: 'blízko',
    further: 'dál',

    lifeOverview: 'Tvůj život',
    possessions: 'Co vlastníš',
    ownNothing: 'Nemáš nic než to, v čem stojíš.',
    tabRelations: 'Lidé',
    tabMemories: 'Vzpomínky',
    tabDeeds: 'Historie',
    tabThings: 'Věci',
    born: 'věk',
    livesAt: 'v',

    noLongerInWorld: '{name} už ve světě není.',
    worldWontSayHow: 'Víc ti odsud svět neřekne — ale kronika si pamatuje všechno, co {name} udělal(a).',
    beginAgain: 'Začít znovu',

    // --- návrat do vsi
    whileAway: 'Vesnice žila dál',
    awayHead: 'Zatímco jsi tu nebyl(a) — {time}',
    awayShort: 'chvilka',
    awayHours: 'asi {n} {w}',
    awayDays: '{n} {w}',
    awayPhases: 'Bez tebe uplynulo {n} fází vesnice.',
    happenedToYou: 'Stalo se tobě',
    peopleYouKnow: 'Lidé, které znáš',
    meanwhileVillage: 'Mezitím ve vsi',
    stepIntoDay: 'Vstoupit do dne',

    // --- vesnické zprávy (co stojí za řeč vs. šum)
    villageTalk: 'Ves si povídá',
    villageNews: 'Co je nového ve vsi',
    smallNews: 'Drobné zprávy',

    // --- co přijde
    whatsComing: 'Co přijde',
    youAreFreed: 'Budeš mít zase volné ruce',
    youArriveIn: 'Dorazíš do {place}',
    nextPhaseIs: 'přijde {phase}',
    inTime: 'za {t}',
    atClock: 'v {t}',
    tomorrowAt: 'zítra v {t}',
    inNDays: 'za {n} {d}',
    freeAtReal: 'volno {t}',
    harvestClose: 'Sklizeň! Pole se zavřou za {n} {d}',
    fieldsCloseIn: 'Pole ještě ponesou {n} {d}',
    fieldsOpenIn: 'Zima. Pole se otevřou za {n} {d}',

    // --- obloha
    skyBadTitle: 'Obloha vypadá zle.',
    skyBadSub: 'Můžou přijít kroupy. Co stojí na polích, může být za hodinu pryč.',
    skyBadShort: 'nad poli se může strhnout bouře',

    // --- velké chvíle
    kickJoy: 'ves se raduje',
    kickGrief: 'ves truchlí',
    kickOmen: 'zlé znamení',
    kickWar: 'zprávy z války',
    kickMoment: 'stalo se tady',

    // --- tvůj oblouk
    whoYouAreBecoming: 'Kým se stáváš',
    casteByPurse: 'měšec by tě posadil mezi',
    casteNext: 'do stavu {name} chybí {n} mincí',
    casteTop: 'vrchol žebříčku',
    yourTrade: 'tvoje řemeslo',
    becomingTrade: 'stává se z tebe {trade}',
    shiftsWorked: 'odpracováno {n} směn',
    closestToYou: 'nejblíž tobě',
    yourWealth: 'tvůj majetek',
    richerThan: 'bohatší než {p} % vsi',
    milestone: 'Poprvé',
    msCasteUp: 'Stoupáš. Pro ves jsi teď {name}.',
    msTrade: 'Po {n} směnách jsi {trade}.',
    msFirstBond: 'Poprvé k někomu patříš: {name}.',

    whatYouCanSee: 'Co na něm vidíš',
    publicFacts: 'Ví to celá vesnice',
    yourSideOfIt: 'Tvoje strana',
    privacyNote: 'Vidíš jeho tvář, co o něm ví vesnice, a co si sám pamatuješ. Jeho měšec, jeho hlad a jeho úmysly patří jemu.',
    notHereNow: 'Zrovna tu není — na dálku na něj nedosáhneš.',
    lastSeenAt: 'naposledy v {place}',

    // --- vstupní stránka (dveře do světa, dokud nejsi přihlášen)
    landKick: 'World · živá vesnice',
    landTitle: 'Svět, který se nezastaví, když odejdeš.',
    landSub: 'Jedna vesnice, živá ve dne v noci. Její lidé mají hlad, pamatují si, cos jim udělal — a zatímco jsi pryč, dál se dvoří, kují plány a pohřbívají své mrtvé.',
    landFoot: 'Běží v prohlížeči. Když ho zavřeš, vesnice žije dál.',
    m1Head: 'Pamatují si tě',
    m1Quote: '„Běla ti zase přinesla květiny — pošesté. To už nejsou květiny, to jsou námluvy.“',
    m2Head: 'Vládnou roční doby',
    m2Quote: '„Nebe nad poli ztěžklo. Co stojí venku, může být do hodiny pryč.“',
    m3Head: 'Jede to dál i bez tebe',
    m3Quote: '„Zatímco jsi spal, mlynář zdražil chleba a rychtář svolal odvody.“',
    signIn: 'Přihlásit se',
    createAccount: 'Založit účet',
    haveAccount: 'Už mám účet',
    authSay: 'Vesnice šla dál i bez tebe. Nikdo tu nečeká na hrdinu — přijdeš jako další člověk na návsi a nikdo nebude znát tvé jméno.',
    lblEmail: 'E-mail',
    lblPassword: 'Heslo',
    phEmail: 'ty@priklad.cz',
    phPassword: 'aspoň 8 znaků',
    authHint: 'E-mail patří k účtu, nikdy do světa. Ve vesnici jsi jen svou přezdívkou.',
    stepIn: 'Vstupuješ',
    createSay: 'Nevybíráš si povolání. Vybíráš si, odkud začneš. Čím se staneš, rozhodne to, co tady uděláš.',
    lblNick: 'Přezdívka',
    phNick: 'jméno, pod kterým tě tu budou znát',
    lblGender: 'Pohlaví',
    optWoman: 'žena',
    optMan: 'muž',
    lblAttracted: 'Koho hledáš',
    optMen: 'muže',
    optWomen: 'ženy',
    optBoth: 'obojí',
    optNobody: 'nikoho',
    attractedHint: 'Náklonnost, ne hledání. Blízkost tu roste jako všechno ostatní — anebo vůbec.',
    lblMind: 'Mysl',
    optHuman: 'člověk — osoba u klávesnice',
    optExternal: 'vnější — mysl zvenčí (Noir, jiný agent)',
    mindHint: 'Vidí to všichni a vždycky. Jaká mysl jsi, je veřejné; co si myslíš, chceš nebo říkáš, ne.',
    lblNature: 'Povaha',
    enterWorld: 'Vstoupit do světa',
    lighting: 'Vesnice se rozsvěcí…',
    introSkip: 'Přeskočit',
    introHint: 'klikni pro další',

    // --- tvoji lidé a upozornění
    yourPeople: 'Tvoji lidé',
    notifications: 'Upozornění',
    notifOn: 'Dáme ti vědět, když se ti něco stane.',

    // --- týdenní kronika a letošní cíle
    weekChronicle: 'Kronika obce',
    chronHeadline: 'O čem se ten týden mluvilo',
    goalsTitle: 'Letos chci…',
  },
};

// ---------------------------------------------------------------------------
// VERB NAMES.
//
// Two reasons this exists.
//
//  1. `available` carries a localised `label`, but only for the verbs the world
//     is offering you right now. A verb that is CLOSED to you still has to be
//     named on the page, and there is nowhere else to get its name from -
//     /api/grammar sends the type and the hint, never the name.
//  2. Five verbs have no `actName.*` entry in src/i18n/index.ts at all, in
//     either locale: hire, dismiss, quit, pay_wages and respond. The server
//     therefore sends the KEY as the label, and a player sees a button reading
//     `actName.hire`. Verified against a running world on 2026-08-28.
//
// The server's label still wins wherever it is a real name; this is the floor
// under it. Copied from src/i18n/index.ts so the wording stays one wording.
// ---------------------------------------------------------------------------
window.WORLD_VERBS = {
  en: {
    move: 'go', wait: 'wait', rest: 'rest', eat: 'eat', work: 'work', gather: 'gather',
    buy: 'buy', sell: 'sell', give: 'give', gift: 'give a gift', steal: 'steal',
    set_price: 'set a price', lend: 'lend', repay: 'repay',
    demand_repayment: 'demand repayment', seize_collateral: 'seize',
    forgive_debt: 'forgive the debt',
    hire: 'take them on', dismiss: 'let them go', quit: 'leave the work',
    pay_wages: 'pay the wages',
    speak: 'speak', ask_about: 'ask about', respond: 'answer them', comfort: 'comfort',
    court: 'make your interest known', promise: 'promise', assault: 'set upon them',
    threaten: 'threaten', accuse: 'accuse', bribe: 'bribe', gossip: 'pass it on',
    seek_work: 'ask for work', teach: 'teach', improve: 'build it better',
    levy_tax: 'levy a tax', public_works: 'spend the treasury',
    claim_office: 'stand for office', support: 'back somebody',
    distribute_relief: 'share out stores', found: 'found something', donate: 'donate',
    // Eight more verbs the grammar now serves with no `actName.*` entry in
    // either locale, so the button read `tend`, `dispose estate`, `lie with`.
    // Verified against /api/grammar on 2026-08-28.
    tend: 'tend the beasts', slaughter: 'slaughter a beast',
    requisition: 'requisition it for the parish', dispose_estate: 'settle the estate',
    provide: 'pay the keep', settle_keep: 'settle the keep in full',
    lie_with: 'ask for the evening', proposition: 'offer to pay for the evening',
    flirt: 'flirt', kiss: 'kiss them',
  },
  cs: {
    move: 'jít', wait: 'čekat', rest: 'odpočívat', eat: 'najíst se', work: 'pracovat',
    gather: 'nasbírat', buy: 'koupit', sell: 'prodat', give: 'dát', gift: 'darovat',
    steal: 'ukrást', set_price: 'určit cenu', lend: 'půjčit', repay: 'splatit',
    demand_repayment: 'vymáhat dluh', seize_collateral: 'zabavit',
    forgive_debt: 'odpustit dluh',
    hire: 'vzít do práce', dismiss: 'propustit', quit: 'dát výpověď',
    pay_wages: 'vyplatit mzdy',
    speak: 'promluvit', ask_about: 'zeptat se na', respond: 'odpovědět', comfort: 'utěšit',
    court: 'dát najevo zájem', promise: 'slíbit', assault: 'napadnout',
    threaten: 'vyhrožovat', accuse: 'obvinit', bribe: 'podplatit', gossip: 'povědět dál',
    seek_work: 'poprosit o práci', teach: 'učit', improve: 'vylepšit',
    levy_tax: 'vybrat daň', public_works: 'utratit pokladnu',
    claim_office: 'ucházet se o úřad', support: 'podpořit',
    distribute_relief: 'rozdělit zásoby', found: 'založit', donate: 'přispět',
    tend: 'postarat se o dobytek', slaughter: 'porazit kus',
    requisition: 'vykoupit pro obec', dispose_estate: 'naložit s pozůstalostí',
    provide: 'zaplatit výživné', settle_keep: 'vyrovnat výživné najednou',
    lie_with: 'požádat o noc', proposition: 'nabídnout zaplacení za společnost',
    flirt: 'flirtovat', kiss: 'políbit',
  },
};

// ---------------------------------------------------------------------------
// WHY IT DID NOT WORK.
//
// `/api/act` answers a refusal with a `code` and, sometimes, a `reason`. The
// reason is written by the engine, which has no locale and is right not to have
// one (ADR-0010) - so it is an ENGLISH sentence. And for the bond rungs it is
// not a sentence at all: `attemptRung` hands back a translation KEY and the
// adapter passes it through untouched, which is how a player pressing "kiss"
// was told `bond.block.notDrawn`.
//
// Both were reaching the screen verbatim. Verified against a running world on
// 2026-08-28: fourteen of the fifty-two verbs answer a shape error with a
// `code` and NO reason at all, and the client fell all the way through to
// printing the bare code - `Tohle nešlo: missing_param`.
//
// This map is the client's own answer to a code, in both languages, and it is
// preferred over anything the engine wrote. Keys that arrive in `reason`
// instead of a sentence are here under their own names, so a leaked key still
// renders as a sentence; that wording is copied from src/i18n/bond-strings.ts
// and must stay identical to it.
//
// Wherever the server does say something localised, the server still wins.
// This is the floor under it, and the day these codes appear in `uiStrings()`
// this object is dead weight - which is the intended end state.
// ---------------------------------------------------------------------------
window.WORLD_WHY = {
  en: {
    // --- the shape of the request
    missing_param: 'something this needs was not chosen',
    bad_param: 'that one has to be a number',
    bad_params: 'the world cannot read it as asked',
    unknown_action: 'there is no such thing to do',
    not_implemented: 'the world cannot do that yet',
    too_many: 'that is enough for one phase',
    // --- you
    busy: 'you are in the middle of something',
    on_the_road: 'you are on the road',
    no_actor: 'there is nobody to act',
    not_embodied: 'you have no body in the world',
    self: 'not on yourself',
    not_adult: 'you would both have to be grown',
    not_hungry: 'you are not hungry',
    no_food: 'you have nothing to eat',
    no_coin: 'you do not have the coin',
    no_materials: 'you do not have the materials',
    // --- the other person
    no_target: 'there is nobody by that name',
    not_present: 'they are not here',
    refused: 'they would not',
    // --- the place
    no_place: 'there is no such place',
    no_route: 'there is no road there from here',
    nothing_here: 'there is nothing here to gather',
    not_owner: 'this place is not yours',
    not_yours: 'that is not yours',
    no_owner: 'there is nothing here to take',
    at_best: 'that cannot be built any better',
    already_commissioned: 'work is already under way there',
    already_under_way: 'there is work on that ground already',
    land_spent: 'this ground has nothing left in it',
    not_a_field: 'that is not ground that grows',
    not_thirsty: 'this ground has no ditches to fill',
    no_water: 'there is not enough water',
    no_input: 'this place has run out of what it works with',
    no_room: 'there is no room for another pair of hands',
    full: 'the granary is full to the beams',
    empty: 'there is nothing of theirs left in there',
    // --- the counter
    no_trader: 'nobody trades here',
    no_stock: 'there is not that much of it',
    not_sold: 'that is not sold here',
    not_bought: 'that is not bought here',
    not_storable: 'that does not keep in a granary',
    no_buyer: 'nobody here can pay for it',
    buyer_broke: 'they cannot pay that',
    price_capped: 'the price cannot move any further',
    too_cheap: 'that is not enough coin',
    nothing: 'there is nothing there to do it with',
    no_surplus: 'there is nothing spare',
    // --- work and wages
    no_work: 'there is no work here',
    no_staff: 'nobody works for you',
    not_employed: 'you work for nobody',
    not_hired: 'this place is somebody else’s and nobody has taken you on here',
    already_hired: 'they already work for you',
    no_employer: 'nobody keeps this place',
    employer_lost_place: 'whoever hired you no longer keeps that place',
    no_wages: 'there is nothing left to pay for it',
    no_patron: 'nobody is paying for that work',
    patron_broke: 'whoever was paying for it cannot pay',
    abandoned: 'whoever was paying for that work has stopped',
    not_written: 'the work was never recorded',
    // --- debts
    no_contract: 'there is no such debt',
    not_debtor: 'that debt is not yours',
    not_creditor: 'that debt is not owed to you',
    not_due: 'it is not due yet',
    nothing_owed: 'nothing is owed',
    // --- office and parish
    no_office: 'you do not hold that office',
    office_taken: 'somebody already holds it',
    no_authority: 'you hold neither the office nor the place to give from',
    no_treasury: 'the common purse holds too little',
    no_needy: 'nobody here is going short',
    nobody_hungry: 'nobody is short',
    too_soon: 'too soon after the last time',
    nothing_to_tell: 'you do not believe anything of the sort',
    no_fodder: 'nothing to feed them on, and no grass',

    // --- keys the engine returns instead of a sentence ---------------------
    // Copied from src/i18n/bond-strings.ts. Keep identical.
    'bond.refuse.committed': 'There is somebody else, and it still matters.',
    'bond.refuse.pressed': 'They have been asked before, and answered before.',
    'bond.refuse.afraid': 'They are afraid of them.',
    'bond.refuse.spent': 'They have nothing left in them today.',
    'bond.refuse.notDrawn': 'It is not there, and saying so does not make it so.',
    'bond.refuse.tooSoon': 'Not yet, and perhaps not ever.',
    'bond.block.self': 'There is only one of you.',
    'bond.block.dead': 'Not with the dead.',
    'bond.block.notAdult': 'Both must be grown.',
    'bond.block.kin': 'They are kin.',
    'bond.block.notDrawn': 'They would not read it that way.',
    'bond.block.skipped': 'That is not the next thing between them.',
    'bond.block.tooFast': 'Too soon after the last time.',
    'bond.block.notEarned': 'Nothing between them has earned that yet.',
    'bond.block.notDrawnEnough': 'Neither is drawn to the other that far.',
    'bond.block.top': 'There is no further rung.',
    'bond.consent.theirs': 'That is theirs to answer.',
    'bond.consent.given': 'They say yes.',
    'bond.consent.withheld': 'They say no.',

    // --- accounts, asked for before there is a world to ask -----------------
    bad_email: 'That does not look like an email address.',
    weak_password: 'At least 8 characters.',
    email_taken: 'That address already has an account.',
    bad_credentials: 'Wrong email or password.',
    bad_nick: 'Pick a nick of at least two characters.',
    nick_taken: 'Somebody here already goes by that.',
    already_embodied: 'This account already has a body in the world.',
    not_signed_in: 'Sign in first.',
    nature_required: 'Choose a nature.',
    unknown_nature: 'That nature does not exist.',
    unreachable: 'The world is not answering. Is the server running?',
    generic: 'That did not work.',
  },

  cs: {
    missing_param: 'nevybral(a) jsi, co je k tomu potřeba',
    bad_param: 'tam musí být číslo',
    bad_params: 'takhle to svět přečíst neumí',
    unknown_action: 'nic takového se dělat nedá',
    not_implemented: 'tohle svět zatím neumí',
    too_many: 'na jednu fázi už toho bylo dost',
    busy: 'zrovna něco děláš',
    on_the_road: 'jsi na cestě',
    no_actor: 'není tu nikdo, kdo by jednal',
    not_embodied: 've světě nemáš tělo',
    self: 'na sebe ne',
    not_adult: 'oba byste museli být dospělí',
    not_hungry: 'nemáš hlad',
    no_food: 'nemáš co jíst',
    no_coin: 'nemáš na to mince',
    no_materials: 'nemáš materiál',
    no_target: 'nikdo takový tu není',
    not_present: 'není tady',
    refused: 'nechtěl(a)',
    no_place: 'takové místo neexistuje',
    no_route: 'odsud tam cesta nevede',
    nothing_here: 'tady není co sbírat',
    not_owner: 'tohle místo ti nepatří',
    not_yours: 'to není tvoje',
    no_owner: 'tady není co ukrást',
    at_best: 'líp už to postavit nejde',
    already_commissioned: 'práce už tam běží',
    already_under_way: 'na tom pozemku se už pracuje',
    land_spent: 'tahle půda už nic nedává',
    not_a_field: 'tohle není půda, co roste',
    not_thirsty: 'tady není co zavlažovat',
    no_water: 'není dost vody',
    no_input: 'místu došlo, z čeho pracuje',
    no_room: 'není tu místo pro další ruce',
    full: 'sýpka je plná až po trám',
    empty: 'nic jejich už tam nezůstalo',
    no_trader: 'tady nikdo neobchoduje',
    no_stock: 'tolik toho není',
    not_sold: 'tohle se tu neprodává',
    not_bought: 'tohle se tu nevykupuje',
    not_storable: 'tohle v sýpce nevydrží',
    no_buyer: 'nikdo tady na to nemá',
    buyer_broke: 'nemá čím to zaplatit',
    price_capped: 'dál už se cena hnout nemůže',
    too_cheap: 'tolik mincí nestačí',
    nothing: 'není tu s čím',
    no_surplus: 'nic navíc nezbylo',
    no_work: 'tady není práce',
    no_staff: 'nikdo pro tebe nepracuje',
    not_employed: 'nepracuješ pro nikoho',
    not_hired: 'tohle místo patří někomu jinému a nikdo tě sem nevzal',
    already_hired: 'už pro tebe pracuje',
    no_employer: 'tohle místo nikdo nedrží',
    employer_lost_place: 'kdo tě najal, už to místo nedrží',
    no_wages: 'na zaplacení už nic nezbylo',
    no_patron: 'tu práci nikdo neplatí',
    patron_broke: 'kdo to platil, už na to nemá',
    abandoned: 'kdo tu práci platil, už ji neplatí',
    not_written: 'ta práce se nikam nezapsala',
    no_contract: 'žádný takový dluh není',
    not_debtor: 'tenhle dluh není tvůj',
    not_creditor: 'tenhle dluh nedluží tobě',
    not_due: 'ještě není splatný',
    nothing_owed: 'nic se nedluží',
    no_office: 'tenhle úřad nedržíš',
    office_taken: 'už ho někdo drží',
    no_authority: 'nemáš na to ani úřad, ani vlastní místo',
    no_treasury: 'v obecní pokladně je toho málo',
    no_needy: 'nikdo tu nestrádá',
    nobody_hungry: 'nikdo nemá nouzi',
    too_soon: 'příliš brzy po tom minulém',
    nothing_to_tell: 'nic takového si nemyslíš',
    no_fodder: 'není je čím krmit a tráva žádná',

    // Copied from src/i18n/bond-strings.ts. Keep identical.
    'bond.refuse.committed': 'Je tu někdo jiný a pořád na tom záleží.',
    'bond.refuse.pressed': 'Už se ptal(a) a už dostal(a) odpověď.',
    'bond.refuse.afraid': 'Bojí se ho/jí.',
    'bond.refuse.spent': 'Dnes už v sobě nic nemá.',
    'bond.refuse.notDrawn': 'Není to tam a tvrdit opak to nezmění.',
    'bond.refuse.tooSoon': 'Ještě ne. A možná nikdy.',
    'bond.block.self': 'Jsi jenom jeden.',
    'bond.block.dead': 'S mrtvým ne.',
    'bond.block.notAdult': 'Oba musí být dospělí.',
    'bond.block.kin': 'Jsou příbuzní.',
    'bond.block.notDrawn': 'Takhle by to nepochopil(a).',
    'bond.block.skipped': 'To mezi nimi není to další na řadě.',
    'bond.block.tooFast': 'Příliš brzy po tom minulém.',
    'bond.block.notEarned': 'Nic mezi nimi si to zatím nezasloužilo.',
    'bond.block.notDrawnEnough': 'Ani jeden k tomu druhému tolik netíhne.',
    'bond.block.top': 'Vyšší příčka není.',
    'bond.consent.theirs': 'Na to odpovídá on(a) sám(a).',
    'bond.consent.given': 'Říká ano.',
    'bond.consent.withheld': 'Říká ne.',

    bad_email: 'Tohle nevypadá jako e-mailová adresa.',
    weak_password: 'Alespoň 8 znaků.',
    email_taken: 'Na tuto adresu už účet existuje.',
    bad_credentials: 'Špatný e-mail nebo heslo.',
    bad_nick: 'Zvol přezdívku aspoň o dvou znacích.',
    nick_taken: 'Někdo ve vesnici už se tak jmenuje.',
    already_embodied: 'Tento účet už ve světě tělo má.',
    not_signed_in: 'Nejdřív se přihlas.',
    nature_required: 'Vyber si povahu.',
    unknown_nature: 'Taková povaha neexistuje.',
    unreachable: 'Svět neodpovídá. Běží server?',
    generic: 'Tohle nešlo.',
  },
};

// ---------------------------------------------------------------------------
// WHAT A FORM IS ASKING FOR.
//
// `form()` builds a field per parameter in the grammar and labelled each one
// with the parameter's own name - so a Czech player asking somebody for work
// read `subject`, `crime`, `contract`, `wage`. Those are field names out of
// src/world/grammar.ts and they are English whichever language you chose.
//
// The server does not send them (see docs/ui-api-requests.md), so they are
// here. Anything without an entry falls back to the bare name, as before.
// ---------------------------------------------------------------------------
window.WORLD_PARAMS = {
  en: {
    to: 'to', target: 'who', who: 'who', from: 'from', place: 'place',
    good: 'what', qty: 'how many', coin: 'coin', price: 'price', wage: 'a day',
    days: 'days', rate: 'per cent', text: 'what you say', register: 'how you say it',
    stance: 'your answer', subject: 'about what', about: 'about what',
    crime: 'what you say they did', what: 'what you promise', contract: 'which debt',
    office: 'which office', name: 'a name', phases: 'how far', kind: 'what kind', beast: 'which beast',
    how: 'how', stock: 'in stock',
  },
  cs: {
    kind: 'co postavit', phases: 'jak daleko', to: 'komu', target: 'koho', who: 'kdo', from: 'od koho', place: 'místo',
    good: 'co', qty: 'kolik', coin: 'mincí', price: 'cena', wage: 'denně',
    days: 'dní', rate: 'procent', text: 'co řekneš', register: 'jak to řekneš',
    stance: 'tvoje odpověď', subject: 'na co', about: 'o čem',
    crime: 'z čeho ho viníš', what: 'co slibuješ', contract: 'který dluh',
    office: 'který úřad', name: 'jméno', kind: 'jaké', beast: 'které zvíře',
    how: 'jak', stock: 'skladem',
  },
};

// ---------------------------------------------------------------------------
// THINGS AND PLACES, BY NAME.
//
// `goodName()` reads `good.<id>` out of the server's `ui` object, and
// `uiStrings()` does not send a single one - so every good on the map and in
// every buy list was its bare English id in both languages. Six of them
// (`meat`, `water`, `stone`, `knife`, `armour`, `livestock`) have no entry in
// src/i18n/index.ts either, which is why the chronicle printed
// "se najedl(a) (good.meat)".
//
// The kinds are the same story on the place panel: `<h3>` held `brothel`,
// `retreat`, `pasture` - the enum out of src/core/types.ts, unlocalised.
//
// Wording matches src/i18n/index.ts wherever an entry exists there.
// ---------------------------------------------------------------------------
window.WORLD_NOUNS = {
  en: {
    'good.grain': 'grain', 'good.flour': 'flour', 'good.bread': 'bread',
    'good.wood': 'wood', 'good.ore': 'ore', 'good.iron': 'iron',
    'good.tools': 'tools', 'good.ale': 'ale', 'good.flowers': 'flowers',
    'good.book': 'a book', 'good.knife': 'a knife', 'good.armour': 'armour',
    'good.water': 'water', 'good.stone': 'stone', 'good.meat': 'meat',
    'good.livestock': 'a beast',
    'kind.farm': 'field', 'kind.mill': 'mill', 'kind.bakery': 'bakery',
    'kind.smithy': 'smithy', 'kind.mine': 'mine', 'kind.forest': 'woods',
    'kind.tavern': 'tavern', 'kind.granary': 'granary', 'kind.church': 'chapel',
    'kind.manor': 'manor', 'kind.square': 'square', 'kind.cafe': 'café',
    'kind.library': 'library', 'kind.park': 'park', 'kind.house': 'house',
    'kind.brothel': 'a house where company is paid for', 'kind.well': 'well',
    'kind.quarry': 'quarry', 'kind.pasture': 'pasture', 'kind.retreat': 'a private retreat',
    // These sit in a small upright badge beside a name, so they are one or two
    // words. `native`, `human`, `external` are the column in the characters
    // table; they were printed as they stand, in both languages.
    'mind.native': 'village', 'mind.human': 'player', 'mind.external': 'own mind',
    // The ladder's rungs, mirrored from src/i18n/index.ts (`caste.*`) - the
    // server does not put them in uiStrings() yet.
    'caste.destitute': 'destitute', 'caste.labourer': 'a day-labourer',
    'caste.cottager': 'a cottager', 'caste.smallholder': 'a smallholder',
    'caste.freeholder': 'a freeholder', 'caste.notable': 'one of the village worthies',
    'caste.lesserGentry': 'lesser gentry', 'caste.gentry': 'gentry',
    'caste.lord': 'a lord', 'caste.king': 'a king',
    // What working a place long enough makes of you.
    'trade.farm': 'a field hand', 'trade.mill': 'a miller', 'trade.bakery': 'a baker',
    'trade.smithy': 'a smith', 'trade.mine': 'a miner', 'trade.forest': 'a woodcutter',
    'trade.quarry': 'a quarryman', 'trade.pasture': 'a herder', 'trade.tavern': 'a taverner',
    'trade.granary': 'a granary keeper', 'trade.well': 'a water carrier',
  },
  cs: {
    'good.grain': 'obilí', 'good.flour': 'mouka', 'good.bread': 'chléb',
    'good.wood': 'dřevo', 'good.ore': 'ruda', 'good.iron': 'železo',
    'good.tools': 'nářadí', 'good.ale': 'pivo', 'good.flowers': 'květiny',
    'good.book': 'kniha', 'good.knife': 'nůž', 'good.armour': 'zbroj',
    'good.water': 'voda', 'good.stone': 'kámen', 'good.meat': 'maso',
    'good.livestock': 'kus dobytka',
    'kind.farm': 'pole', 'kind.mill': 'mlýn', 'kind.bakery': 'pekárna',
    'kind.smithy': 'kovárna', 'kind.mine': 'důl', 'kind.forest': 'les',
    'kind.tavern': 'hospoda', 'kind.granary': 'sýpka', 'kind.church': 'kaple',
    'kind.manor': 'panské sídlo', 'kind.square': 'náměstí', 'kind.cafe': 'kavárna',
    'kind.library': 'knihovna', 'kind.park': 'park', 'kind.house': 'dům',
    'kind.brothel': 'dům, kde se za společnost platí', 'kind.well': 'studna',
    'kind.quarry': 'lom', 'kind.pasture': 'pastvina', 'kind.retreat': 'soukromé útočiště',
    'mind.native': 'zdejší', 'mind.human': 'hráč', 'mind.external': 'vlastní mysl',
    // Příčky žebříčku, zrcadlo `caste.*` ze src/i18n/index.ts - server je
    // v uiStrings() zatím neposílá. Ženské tvary mají příponu `.f`.
    'caste.destitute': 'žebrák', 'caste.destitute.f': 'žebračka',
    'caste.labourer': 'nádeník', 'caste.labourer.f': 'nádenice',
    'caste.cottager': 'chalupník', 'caste.cottager.f': 'chalupnice',
    'caste.smallholder': 'sedlák', 'caste.smallholder.f': 'selka',
    'caste.freeholder': 'hospodář', 'caste.freeholder.f': 'hospodyně',
    'caste.notable': 'vážený vesničan', 'caste.notable.f': 'vážená vesničanka',
    'caste.lesserGentry': 'zeman', 'caste.lesserGentry.f': 'zemanka',
    'caste.gentry': 'vladyka',
    'caste.lord': 'pán', 'caste.lord.f': 'paní',
    'caste.king': 'král', 'caste.king.f': 'královna',
    // Čím se člověk stává, když někde pracuje dost dlouho.
    'trade.farm': 'rolník', 'trade.farm.f': 'rolnice',
    'trade.mill': 'mlynář', 'trade.mill.f': 'mlynářka',
    'trade.bakery': 'pekař', 'trade.bakery.f': 'pekařka',
    'trade.smithy': 'kovář', 'trade.smithy.f': 'kovářka',
    'trade.mine': 'horník', 'trade.mine.f': 'hornice',
    'trade.forest': 'drvoštěp',
    'trade.quarry': 'lamač', 'trade.quarry.f': 'lamačka',
    'trade.pasture': 'pastevec', 'trade.pasture.f': 'pastevkyně',
    'trade.tavern': 'šenkýř', 'trade.tavern.f': 'šenkýřka',
    'trade.granary': 'správce sýpky', 'trade.granary.f': 'správkyně sýpky',
    'trade.well': 'nosič vody', 'trade.well.f': 'nosička vody',
  },
};
