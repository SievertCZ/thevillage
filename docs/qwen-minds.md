# Qwen ve vesnici — pět zapojení místního LLM

*2026-08-29 · actor: Claude Code · status: recommendation (Janovo zadání: „živoucí prostředí plné komunikace, situací, nevěry, lásky, křivdy, pomoci, událostí, náhody")*

**Zákon nad tím vším:** World owns reality. Qwen nikdy nerozhoduje, CO se stalo — svět je deterministický (seed → replay). Qwen dostává fakta a smí je **oblékat do slov, vykládat, navrhovat a hrát** — čtyři slovesa, pět zapojení. Technicky: jeden adaptér `src/llm/qwen.ts` (OpenAI-kompatibilní endpoint, `QWEN_BASE_URL` + `QWEN_MODEL` v .env, timeout ~8 s, **vždy fallback na dnešní šablonové věty** — svět nesmí stát, když GPU spí).

## 1. Jazyk vesnice — mluvící duše (obléká)

Dnes `speak` vybere registr a šablonu. Qwen místo šablony dostane balíček: kdo jsem (povaha, stav, motivace), co k tobě cítím (dims vztahu), co si o tobě pamatuju (poslední 3 vzpomínky), kde stojíme, co se dnes stalo — a vrátí **jednu českou větu** v puse té postavy. Kovář mluví jinak než vdova, věta po hádce nese hádku. Rozhodnutí PROMLUVIT i registr zůstávají světu; Qwen jen píše dialog. Nejlevnější krok s největším dopadem na pocit „oni žijí".

## 2. Drby — táž událost, jiná ústa (vykládá)

Veřejná událost + vypravěčova povaha a vztahy → Qwen vygeneruje **subjektivní převyprávění** („Prý ho u sýpky viděli v noci…"), které se šíří jako belief, ne jako fakt. Závistivec přibarví, přítel omluví. Nevěra se „provalí" právě takhle: svět ví, vesnice vykládá, manželka slyší verzi. Krmí přímo systém obvinění a pověsti — křivda vzniká z řeči, ne z RNG.

## 3. Kronikář a vypravěč návratů (obléká)

Týdenní kronika (`/api/chronicle`) a digest „zatímco jsi byl pryč" (`/api/since`) dnes skládají věty ze šablon. Qwen z týchž faktů napíše **literární odstavec** — kronika jak od písmáka, návrat jak dopis od souseda. Fakta předem vybraná a seřazená serverem, Qwen nesmí přidat jméno ani číslo, které v podkladu není (kontrola: každé jméno z výstupu musí být ve vstupu, jinak fallback).

## 4. Qwen-duše — vlastní obyvatelé (hraje)

Stejné dveře jako Noir: `mind:'external'`, observe → act. Tři až pět vesničanů s **osobnostní kartou** (povaha, tajnost, slabost — např. „lakomý mlynář, který se bojí bouřky") dostane každou fázi observaci a vrátí JSON čin. Lokální inference = běží pořád a zadarmo. Native mysli zůstávají páteří (deterministickou), Qwen-duše jsou koření: nepredikovatelné, umí zášť držet týdny, umí se zamilovat nelogicky. Validace činu světem je stejná jako u hráče — Qwen nemůže podvádět, jen jednat.

## 5. Dramaturg — pokušitel situací (navrhuje)

Jednou za den dostane Qwen veřejný obraz vesnice (napětí: kdo hladoví vedle plné sýpky, která námluvá stojí, kdo komu dluží) a navrhne **pokušení, ne události**: „nabídni Halovi odkoupení dluhu", „sveď schůzku k večerní návsi", „nový druh zboží: medovina na svatby". Návrhy padají do dvou legálních cest — soukromé pobídky konkrétním myslím (svět nabízí pokoj, nikdy sklon: čin zůstává na postavě) a **author API** pro nové definice (validátor, `added_by`). Nikdy instance, nikdy zásah do stavu. Tohle je režisér, kterého chtěl Jan: sledy šťastných i smutných chvilek vznikají z podnětů, ne ze skriptu.

## Pořadí nasazení

1 → 2 → 3 (čistě jazykové, nulové riziko pro determinismus) → 4 (jedna pilotní duše) → 5 (za author tokenem + denní limit). Každé zapojení má vypínač v .env a fallback; replay světa zůstává bit-po-bitu, protože slova a duše-externí činy jdou přes tytéž brány jako hráči.
