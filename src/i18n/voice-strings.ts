// VOICE STRINGS - what the village says when no model answers.
//
// The complaint that started this layer was that every ambient line in the
// world was the same sentence about sacks going to the granary. The answer is
// not only "put a language model behind it": a model that is down, slow, or
// switched off must not take the village back to one sentence. So the
// deterministic floor is built first and built properly, and the model is an
// improvement on a floor that already reads differently in every building.
//
// Two rules hold here exactly as they hold above:
//
//   - No line states a number. Not a price, not a quantity, not a purse.
//   - No line asserts a fact the caller did not establish from world state.
//     `vc.amb.bakery.busy` is only ever selected when the bakery actually
//     holds bread; the key is chosen by facts, never by taste.
//
// Selection among the variants of a key is by `pickBy`, which hashes a
// content key (place id, tick, character id) rather than rolling a die. Two
// runs of the same world therefore produce the same prose, and the variation
// is real variation - it moves with the place, the hour and the person - not
// noise.
//
// This file is additive. `src/i18n/index.ts` is untouched; `vt` looks here
// first and delegates anything it does not know to `t`.

import type { Locale } from '../core/types.ts';
import { t } from './index.ts';
import { pickBy } from '../agent/llm.ts';

type Dict = Record<string, string>;

// ---------------------------------------------------------------------------
// English
// ---------------------------------------------------------------------------

const en: Dict = {
  // --- ambient: a place, as it actually stands ----------------------------
  //
  // `.busy` is chosen when the place has people in it or goods on the counter;
  // `.still` when it does not. Both are facts the caller checked.
  'vc.amb.farm.busy.0': 'Someone is stooped over the near rows; the rest of the field runs out flat to the hedge.',
  'vc.amb.farm.busy.1': 'The furrows are walked over and the soil turned. Somebody has been at this since first light.',
  'vc.amb.farm.still.0': 'The field lies open and nobody is in it.',
  'vc.amb.farm.still.1': 'Wind moves across the rows and there is no one to see it.',
  'vc.amb.mill.busy.0': 'The stones are turning and the whole floor is white with dust.',
  'vc.amb.mill.busy.1': 'Grain goes in above and comes out as flour below, and the noise makes conversation an effort.',
  'vc.amb.mill.still.0': 'The stones are still. Flour dust hangs where nobody has disturbed it.',
  'vc.amb.mill.still.1': 'The wheel is stopped and the mill is quiet enough to hear the water.',
  'vc.amb.bakery.busy.0': 'The oven has been going and the smell of it reaches the door.',
  'vc.amb.bakery.busy.1': 'There are loaves out on the board, still warm enough to see it.',
  'vc.amb.bakery.still.0': 'The oven is cold and the board is bare.',
  'vc.amb.bakery.still.1': 'Nothing on the counter, and no fire under the oven.',
  'vc.amb.smithy.busy.0': 'The fire is up and something is being worked on the anvil.',
  'vc.amb.smithy.busy.1': 'Hammer on iron, at a steady pace, over and over.',
  'vc.amb.smithy.still.0': 'The forge is banked and the tools are hung up.',
  'vc.amb.smithy.still.1': 'Cold iron and cold ash. Nobody has struck anything here today.',
  'vc.amb.mine.busy.0': 'Voices come up out of the dark and buckets go down.',
  'vc.amb.mine.busy.1': 'Broken stone is heaped by the mouth and the rope is taut.',
  'vc.amb.mine.still.0': 'The shaft stands open and gives back nothing.',
  'vc.amb.mine.still.1': 'The rope hangs slack. Nobody has gone down.',
  'vc.amb.forest.busy.0': 'Somebody is working among the trees; you hear it before you see it.',
  'vc.amb.forest.busy.1': 'Fresh cut wood is stacked where the path bends.',
  'vc.amb.forest.still.0': 'The trees stand close and the path goes in under them.',
  'vc.amb.forest.still.1': 'Nothing here but the wood, and it is going nowhere.',
  'vc.amb.tavern.busy.0': 'The room is full and everyone is talking over everyone else.',
  'vc.amb.tavern.busy.1': 'Benches drawn up, cups down, and an argument going somewhere at the back.',
  'vc.amb.tavern.still.0': 'Empty benches, and the fire kept low for the sake of it.',
  'vc.amb.tavern.still.1': 'Nobody drinking. The room waits for the evening.',
  'vc.amb.granary.busy.0': 'The doors are open and there is grain being moved.',
  'vc.amb.granary.busy.1': 'Sacks are stacked to the beams and somebody is counting them by eye.',
  'vc.amb.granary.still.0': 'The doors are shut and the floor is swept.',
  'vc.amb.granary.still.1': 'Whatever is in there, nobody is taking it out today.',
  'vc.amb.church.busy.0': 'People are here, and they are keeping their voices down.',
  'vc.amb.church.busy.1': 'Somebody is sitting near the front and has been for a while.',
  'vc.amb.church.still.0': 'Empty, and colder than outside.',
  'vc.amb.church.still.1': 'Nobody here at all, which is its own kind of quiet.',
  'vc.amb.manor.busy.0': 'There is business being done here and you are not part of it.',
  'vc.amb.manor.busy.1': 'People come and go through the front, and none of them hurry.',
  'vc.amb.manor.still.0': 'The house is shut up and the yard is empty.',
  'vc.amb.manor.still.1': 'Nothing moves at the manor. That is usually deliberate.',
  'vc.amb.square.busy.0': 'The square has people crossing it in every direction.',
  'vc.amb.square.busy.1': 'Two conversations going and somebody waiting on a third.',
  'vc.amb.square.still.0': 'The square is empty and the stones are wet.',
  'vc.amb.square.still.1': 'Nobody crossing. You can hear your own steps.',
  'vc.amb.cafe.busy.0': 'Cups on the tables, and nobody in a hurry to leave.',
  'vc.amb.cafe.busy.1': 'Somebody has been sitting here long enough to have stopped pretending to work.',
  'vc.amb.cafe.still.0': 'Chairs pushed in, tables wiped, nobody here.',
  'vc.amb.cafe.still.1': 'The room is empty and smells faintly of yesterday.',
  'vc.amb.library.busy.0': 'Somebody is reading and would rather you did not start talking.',
  'vc.amb.library.busy.1': 'There is a book open on the table and its owner has not moved in some time.',
  'vc.amb.library.still.0': 'Shelves, dust, and nobody.',
  'vc.amb.library.still.1': 'The room is quiet in the way rooms are when nobody has been in them.',
  'vc.amb.park.busy.0': 'People are out among the trees, going slowly.',
  'vc.amb.park.busy.1': 'Somebody is here who does not appear to have anywhere to be.',
  'vc.amb.park.still.0': 'Grass, trees, and no one under them.',
  'vc.amb.park.still.1': 'The path goes through and nobody is on it.',
  'vc.amb.house.busy.0': 'There is somebody home.',
  'vc.amb.house.busy.1': 'A door open, and the sound of somebody moving about inside.',
  'vc.amb.house.still.0': 'The house is shut and nobody has come to the door.',
  'vc.amb.house.still.1': 'No smoke, no light, nobody in.',

  // --- ambient overlays, chosen only when the world supports them ---------
  'vc.amb.phase.dawn': 'It is barely light yet.',
  'vc.amb.phase.noon': 'The day is at its height.',
  'vc.amb.phase.dusk': 'The light is going.',
  'vc.amb.phase.night': 'It is dark, and cold with it.',
  'vc.amb.hungry.village': 'There is not much food anywhere in the village, and everybody knows it.',
  'vc.amb.crowd': 'More people than usual are standing about.',
  'vc.amb.harvest': 'The harvest came in this morning.',

  // --- a character speaking as they act ------------------------------------
  //
  // Chosen by act type and by how the speaker feels about the person they are
  // acting on. Never by chance, and never contradicting the resolved act.
  'vc.act.gift.warm.0': 'It is not much. I saw it and thought of you.',
  'vc.act.gift.warm.1': 'Here. I would rather you had it than me.',
  'vc.act.gift.plain.0': 'Take it. I have no use for it.',
  'vc.act.gift.plain.1': 'For you. That is all.',
  'vc.act.give.warm.0': 'You needed it more than I did.',
  'vc.act.give.plain.0': 'Take it and we will say no more.',
  'vc.act.court.warm.0': 'I have been meaning to say something for a while now.',
  'vc.act.court.warm.1': 'I would rather stand here talking to you than be anywhere else.',
  'vc.act.court.plain.0': 'You will think me foolish, but I will say it anyway.',
  'vc.act.comfort.warm.0': 'You do not have to carry it on your own.',
  'vc.act.comfort.plain.0': 'It passes. Most of it passes.',
  'vc.act.refuse.plain.0': 'No. Not today, and not by me.',
  'vc.act.refuse.cold.0': 'You have asked and you have your answer.',
  'vc.act.accuse.plain.0': 'I am saying it in front of everybody so nobody can say I whispered it.',
  'vc.act.accuse.cold.0': 'I know what I saw, and I am not taking it back.',
  'vc.act.threaten.cold.0': 'Do it again and see what happens.',
  'vc.act.threaten.plain.0': 'I am telling you once. Once is all you get.',
  'vc.act.dismiss.plain.0': 'It is not working out. Collect what you are owed.',
  'vc.act.dismiss.cold.0': 'You need not come back tomorrow.',
  'vc.act.hire.warm.0': 'Start when you like. I will see you right.',
  'vc.act.hire.plain.0': 'You can work. We will see how you do.',
  'vc.act.seek_work.plain.0': 'I can work. I am asking properly.',
  'vc.act.seek_work.warm.0': 'You know me. Put me to something.',
  'vc.act.promise.warm.0': 'You have my word, and I do not give it often.',
  'vc.act.promise.plain.0': 'I said I would, so I will.',
  'vc.act.teach.warm.0': 'Watch once, then you do it and I will keep my mouth shut.',
  'vc.act.teach.plain.0': 'It is not difficult. It is only that nobody shows anybody.',
  'vc.act.lend.plain.0': 'Take it. I will want it back.',
  'vc.act.lend.warm.0': 'Pay me when you can. I am not counting the days.',
  'vc.act.gossip.plain.0': 'You did not hear it from me.',
  'vc.act.gossip.cold.0': 'I am only saying what everyone is saying.',
  'vc.act.distribute_relief.warm.0': 'Take a share. There is no shame in it.',
  'vc.act.distribute_relief.plain.0': 'One each, and no pushing.',
  'vc.act.steal.cold.0': 'Nobody was watching. That is all it takes.',
  'vc.act.assault.cold.0': 'You brought this on yourself.',

  // --- what it meant to the person it happened to -------------------------
  'vc.felt.repeated.warm': 'That is not the first time from them, and you have noticed.',
  'vc.felt.repeated.wary': 'They keep doing this. You have started to wonder what it is for.',
  'vc.felt.kind': 'It was kindly done, whatever else is true.',
  'vc.felt.cold': 'It sat badly with you, and it is still sitting there.',
  'vc.felt.stranger': 'You barely know them, which makes it harder to read.',
  'vc.felt.plain': 'You will think about it later.',

  // --- rumour, retold ------------------------------------------------------
  'vc.rumour.fresh': '{claim}',
  'vc.rumour.hearsay': 'They are saying {claim}.',
  'vc.rumour.thirdhand': 'Somebody heard it from somebody: {claim}.',

  // --- a bargain, once the numbers are settled ----------------------------
  'vc.bargain.seller.good': 'That is a fair price and you know it.',
  'vc.bargain.seller.steep': 'It is what it is. Everything costs more this week.',
  'vc.bargain.buyer.grumble': 'It was cheaper before.',
  'vc.bargain.wage.low': 'It is what I can pay. I am not pretending otherwise.',
  'vc.bargain.wage.fair': 'That is what the work is worth. Take it or do not.',
};

// ---------------------------------------------------------------------------
// Czech
// ---------------------------------------------------------------------------
//
// Spoken lines are written in the present tense or as direct speech wherever
// possible, which sidesteps the gendered past participle the rest of the
// dictionary has to spell as "dal(a)". A villager saying "Vezmi si to" says it
// the same way whoever they are.

const cs: Dict = {
  'vc.amb.farm.busy.0': 'Někdo se sklání nad prvními řádky, zbytek pole se táhne až k mezi.',
  'vc.amb.farm.busy.1': 'Brázdy jsou prošlapané a hlína obrácená. Někdo je tu od svítání.',
  'vc.amb.farm.still.0': 'Pole leží otevřené a nikdo v něm není.',
  'vc.amb.farm.still.1': 'Přes řádky jde vítr a není tu nikdo, kdo by to viděl.',
  'vc.amb.mill.busy.0': 'Kameny se točí a celá podlaha je bílá od prachu.',
  'vc.amb.mill.busy.1': 'Nahoře jde dovnitř zrno, dole vypadává mouka, a mluvit se dá jen s námahou.',
  'vc.amb.mill.still.0': 'Kameny stojí. Moučný prach visí tam, kde ho nikdo nerozvířil.',
  'vc.amb.mill.still.1': 'Kolo je zastavené a v mlýně je takové ticho, že je slyšet voda.',
  'vc.amb.bakery.busy.0': 'V peci se topilo a je to cítit až ke dveřím.',
  'vc.amb.bakery.busy.1': 'Na prkně leží bochníky, ještě je na nich vidět teplo.',
  'vc.amb.bakery.still.0': 'Pec je vychladlá a prkno prázdné.',
  'vc.amb.bakery.still.1': 'Na pultu nic a pod pecí ani jiskra.',
  'vc.amb.smithy.busy.0': 'Oheň je rozdmýchaný a na kovadlině se něco kuje.',
  'vc.amb.smithy.busy.1': 'Kladivo do železa, pořád dokola, ve stejném rytmu.',
  'vc.amb.smithy.still.0': 'Výheň je zahrnutá a nářadí pověšené.',
  'vc.amb.smithy.still.1': 'Studené železo a studený popel. Dnes tu nikdo nic neudeřil.',
  'vc.amb.mine.busy.0': 'Ze tmy jdou hlasy a dolů sjíždějí koše.',
  'vc.amb.mine.busy.1': 'U ústí je navršená rozbitá skála a lano je napnuté.',
  'vc.amb.mine.still.0': 'Šachta je otevřená a nevydává nic.',
  'vc.amb.mine.still.1': 'Lano visí volně. Nikdo nesfáral.',
  'vc.amb.forest.busy.0': 'Někdo pracuje mezi stromy; slyšíš to dřív, než ho uvidíš.',
  'vc.amb.forest.busy.1': 'U ohybu cesty je složené čerstvě nařezané dřevo.',
  'vc.amb.forest.still.0': 'Stromy stojí těsně u sebe a cesta jde pod ně.',
  'vc.amb.forest.still.1': 'Nic než les, a ten nikam nespěchá.',
  'vc.amb.tavern.busy.0': 'V lokále je plno a každý mluví přes každého.',
  'vc.amb.tavern.busy.1': 'Lavice přitažené, korbele dole a vzadu se o něco vede spor.',
  'vc.amb.tavern.still.0': 'Prázdné lavice a oheň udržovaný jen tak pro pořádek.',
  'vc.amb.tavern.still.1': 'Nikdo nepije. Lokál čeká na večer.',
  'vc.amb.granary.busy.0': 'Vrata jsou otevřená a zrno se přenáší.',
  'vc.amb.granary.busy.1': 'Pytle jsou naskládané až ke krovu a někdo je odhadem počítá.',
  'vc.amb.granary.still.0': 'Vrata zavřená, podlaha zametená.',
  'vc.amb.granary.still.1': 'Ať je uvnitř cokoli, dnes to odsud nikdo nebere.',
  'vc.amb.church.busy.0': 'Jsou tu lidé a mluví potichu.',
  'vc.amb.church.busy.1': 'Vepředu někdo sedí a sedí tam už dlouho.',
  'vc.amb.church.still.0': 'Prázdno a chladněji než venku.',
  'vc.amb.church.still.1': 'Není tu vůbec nikdo, a to je taky svého druhu ticho.',
  'vc.amb.manor.busy.0': 'Něco se tu vyřizuje a ty u toho nejsi.',
  'vc.amb.manor.busy.1': 'Předem chodí lidé sem a tam a nikdo z nich nespěchá.',
  'vc.amb.manor.still.0': 'Dům je zavřený a dvůr prázdný.',
  'vc.amb.manor.still.1': 'Na panském se nic nehýbe. Obvykle je to schválně.',
  'vc.amb.square.busy.0': 'Náměstím jdou lidé na všechny strany.',
  'vc.amb.square.busy.1': 'Dva hovory najednou a někdo čeká na třetí.',
  'vc.amb.square.still.0': 'Náměstí je prázdné a dlažba mokrá.',
  'vc.amb.square.still.1': 'Nikdo neprochází. Slyšíš vlastní kroky.',
  'vc.amb.cafe.busy.0': 'Na stolech šálky a nikdo nemá naspěch odejít.',
  'vc.amb.cafe.busy.1': 'Někdo tu sedí tak dlouho, že se už ani netváří, že pracuje.',
  'vc.amb.cafe.still.0': 'Židle zastrčené, stoly utřené, nikdo tu.',
  'vc.amb.cafe.still.1': 'Prázdná místnost a slabě cítit včerejškem.',
  'vc.amb.library.busy.0': 'Někdo čte a byl by rád, kdybys nezačínal mluvit.',
  'vc.amb.library.busy.1': 'Na stole je otevřená kniha a její majitel se už chvíli nepohnul.',
  'vc.amb.library.still.0': 'Police, prach a nikdo.',
  'vc.amb.library.still.1': 'Je tu ticho, jaké bývá tam, kam dlouho nikdo nevešel.',
  'vc.amb.park.busy.0': 'Mezi stromy jsou lidé a jdou pomalu.',
  'vc.amb.park.busy.1': 'Je tu někdo, kdo zjevně nikam nemusí.',
  'vc.amb.park.still.0': 'Tráva, stromy a pod nimi nikdo.',
  'vc.amb.park.still.1': 'Cesta jde skrz a nikdo po ní nejde.',
  'vc.amb.house.busy.0': 'Někdo je doma.',
  'vc.amb.house.busy.1': 'Otevřené dveře a zevnitř je slyšet, jak se někdo pohybuje.',
  'vc.amb.house.still.0': 'Dům je zavřený a ke dveřím nikdo nepřišel.',
  'vc.amb.house.still.1': 'Ani kouř, ani světlo, nikdo doma.',

  'vc.amb.phase.dawn': 'Sotva se rozednívá.',
  'vc.amb.phase.noon': 'Den je na vrcholu.',
  'vc.amb.phase.dusk': 'Světlo ubývá.',
  'vc.amb.phase.night': 'Je tma a k tomu zima.',
  'vc.amb.hungry.village': 'Jídla není nikde ve vsi dost a vědí to všichni.',
  'vc.amb.crowd': 'Postává tu víc lidí než obvykle.',
  'vc.amb.harvest': 'Ráno se sklízelo.',

  'vc.act.gift.warm.0': 'Není to nic velkého. Viděl jsem to a vzpomněl si na tebe.',
  'vc.act.gift.warm.1': 'Tady. Ať to máš radši ty než já.',
  'vc.act.gift.plain.0': 'Vezmi si to. Já to k ničemu nepotřebuju.',
  'vc.act.gift.plain.1': 'Pro tebe. Nic víc v tom není.',
  'vc.act.give.warm.0': 'Tys to potřeboval víc než já.',
  'vc.act.give.plain.0': 'Vezmi si to a nemluvme o tom.',
  'vc.act.court.warm.0': 'Chtěl jsem ti to říct už dlouho.',
  'vc.act.court.warm.1': 'Radši tu stojím s tebou než kdekoli jinde.',
  'vc.act.court.plain.0': 'Budeš si myslet, že jsem blázen, ale řeknu to stejně.',
  'vc.act.comfort.warm.0': 'Nemusíš to nést sám.',
  'vc.act.comfort.plain.0': 'Přejde to. Většina věcí přejde.',
  'vc.act.refuse.plain.0': 'Ne. Dnes ne a ode mě ne.',
  'vc.act.refuse.cold.0': 'Ptal ses a máš odpověď.',
  'vc.act.accuse.plain.0': 'Říkám to přede všemi, ať nikdo netvrdí, že jsem šeptal.',
  'vc.act.accuse.cold.0': 'Vím, co jsem viděl, a neberu to zpátky.',
  'vc.act.threaten.cold.0': 'Udělej to ještě jednou a uvidíš.',
  'vc.act.threaten.plain.0': 'Říkám to jednou. Jednou ti musí stačit.',
  'vc.act.dismiss.plain.0': 'Nejde to. Vyzvedni si, co ti patří.',
  'vc.act.dismiss.cold.0': 'Zítra už chodit nemusíš.',
  'vc.act.hire.warm.0': 'Začni, kdy chceš. Nenechám tě na holičkách.',
  'vc.act.hire.plain.0': 'Pracovat můžeš. Uvidíme, jak ti to půjde.',
  'vc.act.seek_work.plain.0': 'Umím pracovat. Ptám se po dobrém.',
  'vc.act.seek_work.warm.0': 'Znáš mě. Dej mi něco na práci.',
  'vc.act.promise.warm.0': 'Máš mé slovo, a to nedávám často.',
  'vc.act.promise.plain.0': 'Řekl jsem, že to udělám, tak to udělám.',
  'vc.act.teach.warm.0': 'Podívej se jednou, pak to zkus a já budu mlčet.',
  'vc.act.teach.plain.0': 'Není to těžké. Jenom to nikdo nikomu neukáže.',
  'vc.act.lend.plain.0': 'Vezmi si to. Budu to chtít zpátky.',
  'vc.act.lend.warm.0': 'Vrátíš, až budeš moct. Nepočítám dny.',
  'vc.act.gossip.plain.0': 'Ode mě jsi to neslyšel.',
  'vc.act.gossip.cold.0': 'Říkám jen to, co říkají všichni.',
  'vc.act.distribute_relief.warm.0': 'Vezmi si díl. Není to žádná hanba.',
  'vc.act.distribute_relief.plain.0': 'Po jednom a netlačit se.',
  'vc.act.steal.cold.0': 'Nikdo se nedíval. Víc k tomu netřeba.',
  'vc.act.assault.cold.0': 'Za tohle si můžeš sám.',

  'vc.felt.repeated.warm': 'Není to od nich poprvé a všimla sis toho.',
  'vc.felt.repeated.wary': 'Pořád to dělají. Začínáš přemýšlet, k čemu to je.',
  'vc.felt.kind': 'Bylo to myšleno dobře, ať je pravda cokoli jiného.',
  'vc.felt.cold': 'Sedlo ti to špatně a pořád to v tobě sedí.',
  'vc.felt.stranger': 'Sotva je znáš, a o to hůř se to čte.',
  'vc.felt.plain': 'Ještě si na to vzpomeneš.',

  'vc.rumour.fresh': '{claim}',
  'vc.rumour.hearsay': 'Říká se, že {claim}.',
  'vc.rumour.thirdhand': 'Někdo to slyšel od někoho: {claim}.',

  'vc.bargain.seller.good': 'Je to poctivá cena a ty to víš.',
  'vc.bargain.seller.steep': 'Je to, jak to je. Tenhle týden je všechno dražší.',
  'vc.bargain.buyer.grumble': 'Dřív to bylo levnější.',
  'vc.bargain.wage.low': 'Víc dát nemůžu. Nebudu ti nic namlouvat.',
  'vc.bargain.wage.fair': 'Tolik ta práce stojí. Ber, nebo neber.',
};

const DICTS: Record<Locale, Dict> = { en, cs };

/**
 * Render a voice key. Anything this file does not know is handed to the main
 * dictionary, so a caller may mix `vc.*` and the existing `nar.*`/`ev.*` keys
 * without caring which file a key lives in.
 */
export function vt(
  locale: Locale,
  key: string,
  params: Record<string, string | number> = {},
): string {
  const dict = DICTS[locale] ?? DICTS.en;
  const template = dict[key] ?? DICTS.en[key];
  if (template === undefined) return t(locale, key, params);
  return template.replace(/\{(\w+)\}/g, (_m, name: string) => {
    const v = params[name];
    return v === undefined ? `{${name}}` : String(v);
  });
}

/** Does this file hold the key at all? Used to decide whether a variant exists. */
export function hasVoiceKey(key: string): boolean {
  return key in en;
}

/**
 * Render one of a key's numbered variants, chosen by content rather than by
 * chance. `vc.amb.bakery.busy` with variants `.0` and `.1` picks the same one
 * for the same `pick` string every time the world is replayed.
 */
export function vtVariant(
  locale: Locale,
  base: string,
  pick: string,
  params: Record<string, string | number> = {},
): string {
  const variants: string[] = [];
  for (let i = 0; i < 8; i++) {
    if (hasVoiceKey(`${base}.${i}`)) variants.push(`${base}.${i}`);
    else break;
  }
  if (variants.length === 0) return vt(locale, base, params);
  return vt(locale, pickBy(variants, pick), params);
}

/** Every key defined here, so a test can check the two locales stay in step. */
export function voiceKeys(): Record<Locale, string[]> {
  return { en: Object.keys(en).sort(), cs: Object.keys(cs).sort() };
}
