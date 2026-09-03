// STRINGS FOR THE LADDER, JEALOUSY AND WHAT FOLLOWS.
//
// A separate file for one reason: `src/i18n/index.ts` is one long dictionary
// that several people edit at once, and merging two thousand-line literals is
// how translations get lost. These are spread into it - see the wiring request
// in `docs/bond-api-requests.md`:
//
//   import { BOND_EN, BOND_CS } from './bond-strings.ts';
//   const en: Dict = { ...BOND_EN, /* existing keys */ };
//   const cs: Dict = { ...BOND_CS, /* existing keys */ };
//
// TONE. The world does not depict the act and these lines must not either.
// Every one of them names something that a person standing in the room could
// have seen, or something a person could later be asked about. Where the world
// has nothing to show, the line says nothing rather than inventing.

type Dict = Record<string, string>;

export const BOND_EN: Dict = {
  // --- the ladder, as it appears in the record ----------------------------
  'ev.rung.asked': '{actor} asks something of {target} with a look, and waits.',
  'ev.rung.flirt': '{actor} and {target} make rather a lot of nothing in particular.',
  'ev.rung.court': '{actor} courts {target}, and {target} does not look away.',
  'ev.rung.kiss': '{actor} and {target} kiss.',
  // Deliberately the least descriptive line in the file.
  'ev.rung.intimacy': '{actor} and {target} are not seen again that evening.',
  'ev.rung.refused': '{target} turns {actor} down.',
  'ev.rung.refusedAgain': '{target} turns {actor} down again, and less kindly.',

  // --- what the world can say about why -----------------------------------
  'bond.willing': 'willing',
  'say.refuse.tooSoon': '„Slow down. I have known you for what, a day or two?“',
  'say.refuse.notDrawn': '„No offence. I just do not think of you that way.“',
  'say.refuse.committed': '„There is somebody. And you know it.“',
  'say.refuse.pressed': '„I have answered you already. Asking again will not change it.“',
  'say.refuse.afraid': '„Leave me be… please.“',
  'say.refuse.spent': '„Not today. I can barely stand on my feet.“',
  'say.refuse.theirs': '„Give me a moment to think about that.“',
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

  // --- consent, for a mind that brought its own ---------------------------
  'bond.consent.theirs': 'That is theirs to answer.',
  'bond.consent.given': 'They say yes.',
  'bond.consent.withheld': 'They say no.',

  // --- what the world may offer -------------------------------------------
  'bond.offer.flirt': 'Make rather a lot of nothing in particular.',
  'bond.offer.court': 'Court them, and mean it where anyone can see.',
  'bond.offer.kiss': 'Kiss them.',
  'bond.offer.intimacy': 'Ask for the evening.',
  'bond.rung.flirt': 'It landed.',
  'bond.rung.court': 'It was taken as it was meant.',
  'bond.rung.kiss': 'They kissed.',
  'bond.rung.intimacy': 'They were not seen again that evening.',

  // --- action hints --------------------------------------------------------
  'act.flirt': 'Say something you could take back tomorrow. Both have to want it.',
  'act.kiss': 'Kiss them. Only where courting has already gone somewhere, and only if they want it too.',
  'act.intimacy': 'Ask for the evening. Two adults, both willing, and the world does not follow you in.',
  'actName.flirt': 'flirted',
  'actName.kiss': 'kissed them',
  'actName.intimacy': 'spent the evening',

  // --- what follows --------------------------------------------------------
  'ev.regret': '{actor} would rather not think about last night.',
  'bond.regret.betrayed': 'There was somebody who had a right to expect better.',
  'bond.regret.tooFar': 'It went further than they meant it to.',
  'ev.secretKept': 'There is something {actor} is not saying.',
  'bond.secret.betrayal': 'Somebody would be destroyed by this.',
  'bond.secret.regret': 'It is not a thing to say out loud.',
  'ev.jealousy': '{actor} watches {target} and says nothing.',
  'ev.jealousyOpen': '{actor} has words for {target} about {rival}.',
  'ev.unfaithful': 'It is said in the village that {actor} has not been faithful to {target}.',
  'ev.bondStrengthened': 'Whatever is between {actor} and {target} has hardened into something.',
  'ev.conceived': '{actor} is with child.',
  'ev.gossipCarried': '{actor} tells {target} what was seen.',

  'bond.rep.unfaithful': 'unfaithful, and seen to be',
  'bond.rep.refusedInPublic': 'turned down where people could hear it',

  // --- how somebody appears to you, once there is something between you ----
  'imp.flirtation': 'someone you have been circling',
  'imp.courting': 'someone you are courting',
  'imp.kissed': 'someone you have kissed',
  'imp.intimate': 'someone you have been with',

  // --- memories ------------------------------------------------------------
  'mem.wasRefused': '{other} turned me down.',
  'mem.refusedThem': 'I turned {other} down.',
  'mem.kissed': '{other} and I kissed.',
  'mem.theNight': 'The evening with {other}.',
  'mem.sawThem': 'I saw {a} and {b} together.',
  'mem.betrayed': '{other} was with somebody else.',

  // --- the interface -------------------------------------------------------
  'ui.bond.asked': '{other} is asking.',
  'ui.bond.yes': 'Yes',
  'ui.bond.no': 'No',
  'ui.bond.notYours': 'Nobody answers this for you.',
  'ui.bond.between': 'Where you have got to',
  'ui.bond.rung.none': 'nothing, yet',
  'ui.bond.rung.flirt': 'a flirtation',
  'ui.bond.rung.court': 'a courtship',
  'ui.bond.rung.kiss': 'a kiss',
  'ui.bond.rung.intimacy': 'an evening',
};

export const BOND_CS: Dict = {
  'ev.rung.asked': '{actor} se {target} na něco ptá pohledem — a čeká.',
  'ev.rung.flirt': '{actor} a {target} spolu dlouho mluví o ničem.',
  'ev.rung.court': '{actor} se uchází o {target} a {target} neuhýbá pohledem.',
  'ev.rung.kiss': '{actor} a {target} se políbili.',
  'ev.rung.intimacy': '{actor} a {target} už toho večera nikdo neviděl.',
  'ev.rung.refused': '{target} dal(a) {actor} košem.',
  'ev.rung.refusedAgain': '{target} dal(a) {actor} košem znovu, a méně vlídně.',

  'bond.willing': 'chce',
  'say.refuse.tooSoon': '„Zpomal trochu. Vždyť tě znám sotva pár dní.“',
  'say.refuse.notDrawn': '„Nezlob se… ale takhle na tebe nemyslím.“',
  'say.refuse.committed': '„Mám někoho. A ty to víš.“',
  'say.refuse.pressed': '„Už jsem ti odpověděl(a). Ptaním dokola se to nezmění.“',
  'say.refuse.afraid': '„Nech mě být… prosím.“',
  'say.refuse.spent': '„Dnes ne. Sotva se držím na nohou.“',
  'say.refuse.theirs': '„Nech mi chvilku, ať si to rozmyslím.“',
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

  'bond.offer.flirt': 'Řekni něco, co jde zítra vzít zpátky.',
  'bond.offer.court': 'Uchazuj se o ni/o něj tak, aby to bylo vidět.',
  'bond.offer.kiss': 'Polib ji/ho.',
  'bond.offer.intimacy': 'Požádej o ten večer.',
  'bond.rung.flirt': 'Sedlo to.',
  'bond.rung.court': 'Vzal(a) to tak, jak to bylo myšleno.',
  'bond.rung.kiss': 'Políbili se.',
  'bond.rung.intimacy': 'Toho večera je už nikdo neviděl.',

  'act.flirt': 'Řekni něco, co jde zítra vzít zpátky. Musí to chtít oba.',
  'act.kiss': 'Polib ji/ho. Jen když už uchazení někam došlo — a jen když to chce taky.',
  'act.intimacy': 'Požádej o ten večer. Dva dospělí, oba chtějí, a svět s vámi dovnitř nejde.',
  'actName.flirt': 'dát najevo zájem',
  'actName.kiss': 'políbil(a) ji/ho',
  'actName.intimacy': 'strávil(a) večer',

  'ev.regret': '{actor} by na včerejší večer radši nemyslel(a).',
  'bond.regret.betrayed': 'Byl tu někdo, kdo měl právo čekat něco lepšího.',
  'bond.regret.tooFar': 'Zašlo to dál, než chtěl(a).',
  'ev.secretKept': 'Něco {actor} neříká.',
  'bond.secret.betrayal': 'Někoho by to zničilo.',
  'bond.secret.regret': 'Není to nic, co by se říkalo nahlas.',
  'ev.jealousy': '{actor} sleduje {target} a nic neříká.',
  'ev.jealousyOpen': '{actor} má na {target} pár slov ohledně {rival}.',
  'ev.unfaithful': 'Ve vsi se povídá, že {actor} nebyl(a) {target} věrný(á).',
  'ev.bondStrengthened': 'To, co je mezi {actor} a {target}, ztvrdlo v něco skutečného.',
  'ev.conceived': '{actor} čeká dítě.',
  'ev.gossipCarried': '{actor} vypráví {target}, co se vidělo.',

  'bond.rep.unfaithful': 'nevěrný(á), a viděli to',
  'bond.rep.refusedInPublic': 'dostal(a) košem tak, že to bylo slyšet',

  'imp.flirtation': 'někdo, kolem koho chodíš',
  'imp.courting': 'někdo, o koho se ucházíš',
  'imp.kissed': 'někdo, koho jsi líbal(a)',
  'imp.intimate': 'někdo, s kým jsi byl(a)',

  'mem.wasRefused': '{other} mi dal(a) košem.',
  'mem.refusedThem': 'Dal(a) jsem {other} košem.',
  'mem.kissed': 'S {other} jsme se políbili.',
  'mem.theNight': 'Ten večer s {other}.',
  'mem.sawThem': 'Viděl(a) jsem {a} a {b} spolu.',
  'mem.betrayed': '{other} byl(a) s někým jiným.',

  'ui.bond.asked': '{other} se ptá.',
  'ui.bond.yes': 'Ano',
  'ui.bond.no': 'Ne',
  'ui.bond.notYours': 'Za tebe na tohle nikdo neodpovídá.',
  'ui.bond.between': 'Kam jste došli',
  'ui.bond.rung.none': 'zatím nic',
  'ui.bond.rung.flirt': 'flirt',
  'ui.bond.rung.court': 'námluvy',
  'ui.bond.rung.kiss': 'polibek',
  'ui.bond.rung.intimacy': 'večer',
};

/** Every key this file defines, so a test can prove both locales cover them. */
export const BOND_KEYS: string[] = Object.keys(BOND_EN);
